import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import {
  parseHubMetadata,
  routeAndQueryHub,
  selectHubCandidates,
  tokenizeMultilingual
} from "../src/hub-router.js";
import { createServer, handleMcpRequest } from "../src/index.js";
import type { DatabaseSummary, QueryContext } from "../src/vfs.js";

const SAMPLE_DATABASES: DatabaseSummary[] = [
  {
    databaseId: "db_privacy_global",
    name: "Global Privacy & Data Law Pack",
    description: "Cross-border data protection rules for Japan APPI, EU GDPR, Singapore PDPA, and US privacy laws.",
    llmSummary:
      "Summary: Privacy compliance rules and breach notification timelines.\n" +
      "When to use: Questions about GDPR, APPI, PDPA, personal data consent, cross-border transfers, or breach deadlines.\n" +
      "When not to use: Tax filing, invoice rules, or general programming tutorials.",
    tagsJson: JSON.stringify([
      "hub:dataset",
      "domain:privacy",
      "jurisdiction:jp",
      "jurisdiction:eu",
      "jurisdiction:sg",
      "source:github:cool-japan/legalis",
      "synced:2026-12-01",
      "cadence:weekly",
      "GDPR",
      "APPI",
      "個人情報保護法"
    ]),
    status: "active"
  },
  {
    databaseId: "db_tax_jp",
    name: "Japan Freelance & Tax Pack",
    description: "日本の確定申告・青色申告・インボイス制度・フリーランス新法の実務ルールと一次ソース。",
    llmSummary:
      "Summary: Japanese freelance tax and invoicing rules.\n" +
      "When to use: 確定申告、インボイス、青色申告、消費税、フリーランス新法に関する質問。\n" +
      "When not to use: EU GDPR や海外プライバシー規制の質問。",
    tagsJson: JSON.stringify([
      "hub:dataset",
      "domain:tax-jp",
      "jurisdiction:jp",
      "source:official:nta.go.jp",
      "synced:2026-11-30",
      "確定申告",
      "インボイス",
      "フリーランス"
    ]),
    status: "active"
  },
  {
    databaseId: "db_llm_mcp",
    name: "LLM API & MCP Spec Pack",
    description: "Latest Model Context Protocol specs, OpenAI, Anthropic, and Gemini API rate limits and breaking changes.",
    llmSummary:
      "Summary: Up-to-date LLM API and MCP protocol reference.\n" +
      "When to use: MCP server implementation, tool schemas, rate limits, pricing, or model API changes.\n" +
      "When not to use: Legal statutes or tax regulations.",
    tagsJson: JSON.stringify([
      "hub:dataset",
      "domain:llm-api",
      "jurisdiction:global",
      "source:github:modelcontextprotocol/specification",
      "synced:2026-12-01",
      "MCP",
      "OpenAI",
      "Anthropic"
    ]),
    status: "active"
  }
];

function sampleContext(databaseId: string, path: string, content: string): QueryContext {
  return {
    task: "test",
    namespace: "/Knowledge",
    truncated: false,
    nodes: [
      {
        node: {
          path,
          kind: "file",
          content,
          contentSize: content.length,
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
          etag: "etag-1",
          metadataJson: "{}"
        },
        incomingLinks: [],
        outgoingLinks: []
      }
    ],
    graphLinks: [],
    evidence: [
      {
        nodePath: path,
        refs: [
          {
            linkText: "Official source",
            viaPath: path,
            sourceContentHash: "abc123",
            sourcePath: `/Sources/${databaseId}/statute.md`,
            sourceUpdatedAt: "2026-12-01T00:00:00Z",
            sourceEtag: "etag-src-1",
            rawHref: "https://example.org/statute"
          }
        ]
      }
    ],
    searchHits: []
  };
}

describe("hub-router", () => {
  it("parses structured hub tags and routing cues from DatabaseSummary", () => {
    const meta = parseHubMetadata(SAMPLE_DATABASES[0]!);
    expect(meta.isHubDataset).toBe(true);
    expect(meta.domain).toBe("privacy");
    expect(meta.jurisdictions).toEqual(["jp", "eu", "sg"]);
    expect(meta.source).toBe("github:cool-japan/legalis");
    expect(meta.lastSyncedAt).toBe("2026-12-01");
    expect(meta.cadence).toBe("weekly");
    expect(meta.whenToUse).toContain("GDPR");
    expect(meta.whenNotToUse).toContain("Tax filing");
  });

  it("tokenizes both English and Japanese queries cleanly", () => {
    const en = tokenizeMultilingual("What is the EU GDPR breach notification deadline?");
    expect(en).toContain("gdpr");
    expect(en).toContain("breach");
    expect(en).not.toContain("what");

    const ja = tokenizeMultilingual("日本の確定申告とインボイス制度について教えて");
    expect(ja).toContain("確定申告");
    expect(ja).toContain("インボイス");
    expect(ja).toContain("確定");
  });

  it("routes English and Japanese queries to the right dataset and guards against chitchat noise", () => {
    const privacy = selectHubCandidates(SAMPLE_DATABASES, "EU GDPR personal data breach notification deadline");
    expect(privacy[0]?.database.databaseId).toBe("db_privacy_global");

    const tax = selectHubCandidates(SAMPLE_DATABASES, "フリーランスの確定申告とインボイス制度のルールは？");
    expect(tax[0]?.database.databaseId).toBe("db_tax_jp");

    const chitchat = selectHubCandidates(SAMPLE_DATABASES, "hello, how are you doing today?");
    expect(chitchat).toEqual([]);
  });

  it("supports domain filters and preferred database boosting", () => {
    const filtered = selectHubCandidates(SAMPLE_DATABASES, "MCP API rate limits", { domain: "llm-api" });
    expect(filtered.map((c) => c.database.databaseId)).toEqual(["db_llm_mcp"]);

    const wrongDomain = selectHubCandidates(SAMPLE_DATABASES, "MCP API rate limits", { domain: "privacy" });
    expect(wrongDomain).toEqual([]);

    const boosted = selectHubCandidates(SAMPLE_DATABASES, "Japan rules", {
      preferredDatabaseIds: ["db_tax_jp"]
    });
    const taxScore = boosted.find((c) => c.database.databaseId === "db_tax_jp")?.score ?? 0;
    const unboosted = selectHubCandidates(SAMPLE_DATABASES, "Japan rules");
    const baseTaxScore = unboosted.find((c) => c.database.databaseId === "db_tax_jp")?.score ?? 0;
    expect(taxScore).toBeGreaterThan(baseTaxScore);
  });

  it("returns matched=false without querying context when no dataset is relevant", async () => {
    const queryContextMock = vi.fn();
    const result = await routeAndQueryHub(
      {},
      { question: "good morning, thanks!" },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        queryContext: queryContextMock
      }
    );

    expect(result.matched).toBe(false);
    expect(result.reason).toBe("no_relevant_dataset");
    expect(result.selected_databases).toEqual([]);
    expect(queryContextMock).not.toHaveBeenCalled();
  });

  it("queries top selected databases in parallel and preserves successful results on partial failure", async () => {
    const queryContextMock = vi.fn(async (_env, params: { databaseId: string }) => {
      if (params.databaseId === "db_tax_jp") {
        throw new Error("temporary canister timeout");
      }
      return sampleContext(params.databaseId, "/Knowledge/eu/gdpr/rules.md", "Notify DPA within 72 hours.");
    });

    const result = await routeAndQueryHub(
      { KINIC_WIKI_PUBLIC_ORIGIN: "https://wiki.kinic.xyz" },
      { question: "Japan APPI and GDPR privacy rules", max_databases: 2 },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        queryContext: queryContextMock
      }
    );

    expect(result.matched).toBe(true);
    expect(result.selected_databases[0]?.database_id).toBe("db_privacy_global");
    expect(result.selected_databases[0]?.source).toBe("github:cool-japan/legalis");
    expect(result.selected_databases[0]?.last_synced_at).toBe("2026-12-01");
    expect(result.results[0]?.context?.nodes[0]?.content).toContain("72 hours");
    expect(result.results[0]?.context?.evidence[0]?.refs[0]?.raw_href).toBe("https://example.org/statute");
    expect(result.results[0]?.error).toBeNull();
  });

  it("uses injected reranker when multiple candidates match and falls back on reranker failure", async () => {
    const rerankMock = vi.fn(async ({ candidates }: { candidates: Array<Record<string, unknown>> }) => ({
      candidates: [...candidates].reverse(),
      scores: [0.95, 0.4]
    }));

    const reranked = await routeAndQueryHub(
      {},
      { question: "Japan rules compliance", max_databases: 1 },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        queryContext: async (_env, params) => sampleContext(params.databaseId, "/Knowledge/index.md", "ok"),
        rerank: rerankMock as never
      }
    );

    expect(rerankMock).toHaveBeenCalledTimes(1);
    expect(reranked.routing_method).toBe("jev_rerank");

    const fallback = await routeAndQueryHub(
      {},
      { question: "Japan rules compliance", max_databases: 1 },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        queryContext: async (_env, params) => sampleContext(params.databaseId, "/Knowledge/index.md", "ok"),
        rerank: (async () => {
          throw new Error("network down");
        }) as never
      }
    );

    expect(fallback.matched).toBe(true);
    expect(fallback.routing_method).toBe("lexical");
  });

  it("surfaces matching unpurchased Marketplace listings as purchasable_listings", async () => {
    const queryContextMock = vi.fn();
    const res = await routeAndQueryHub(
      { KINIC_WIKI_PUBLIC_ORIGIN: "https://wiki.kinic.xyz" },
      { question: "OWASP smart contract security audit checklist" },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        listMarketListings: async () => [
          {
            listingId: "lst_sec_pro",
            databaseId: "db_sec_paid",
            priceE8s: "200000000",
            name: "OWASP & Smart Contract Security Audit Pack",
            description: "Paid security audit checklists and vulnerability patterns.",
            llmSummary: "When to use: OWASP and smart contract security audit questions.",
            tagsJson: JSON.stringify(["hub:dataset", "domain:security", "OWASP"])
          }
        ],
        queryContext: queryContextMock
      }
    );

    expect(res.matched).toBe(false);
    expect(res.reason).toBe("paid_dataset_available");
    expect(res.purchasable_listings).toHaveLength(1);
    expect(res.purchasable_listings[0]?.listing_id).toBe("lst_sec_pro");
    expect(res.purchasable_listings[0]?.url).toBe("https://wiki.kinic.xyz/marketplace/lst_sec_pro");
    expect(queryContextMock).not.toHaveBeenCalled();
  });

  it("returns matched=false with context_unavailable when all selected context calls fail, and never indexes JSON when_not_to_use positively", async () => {
    const jsonDb: DatabaseSummary = {
      databaseId: "db_json_neg",
      name: "Privacy Pack",
      description: "Privacy rules",
      llmSummary: JSON.stringify({ summary: "Privacy compliance", when_to_use: "GDPR", when_not_to_use: "cryptocurrency_only_term" }),
      tagsJson: JSON.stringify(["hub:dataset", "domain:privacy"]),
      status: "active"
    };
    expect(selectHubCandidates([jsonDb], "cryptocurrency_only_term")).toEqual([]);

    const res = await routeAndQueryHub(
      {},
      { question: "GDPR privacy rules" },
      {
        listDatabases: async () => [jsonDb],
        listMarketListings: async () => [],
        queryContext: async () => {
          throw new Error("canister down");
        }
      }
    );
    expect(res.matched).toBe(false);
    expect(res.reason).toBe("context_unavailable");
  });

  it("retries queryContext with extracted ASCII tokens when a mixed-language query returns zero nodes", async () => {
    const tasks: string[] = [];
    const res = await routeAndQueryHub(
      {},
      { question: "HonoでCloudflare Workersのミドルウェアから環境変数を読む方法は？" },
      {
        listDatabases: async () => [
          {
            databaseId: "db_hono",
            name: "hono-docs",
            description: "Hono development knowledge base for Cloudflare Workers middleware and bindings.",
            llmSummary: "",
            tagsJson: JSON.stringify(["hub:dataset", "domain:dev"]),
            status: "active"
          }
        ],
        listMarketListings: async () => [],
        queryContext: async (_env, input) => {
          tasks.push(input.task);
          if (tasks.length === 1) {
            return { task: input.task, namespace: "/Knowledge", truncated: false, nodes: [], graphLinks: [], searchHits: [], evidence: [] };
          }
          return {
            task: input.task,
            namespace: "/Knowledge",
            truncated: false,
            nodes: [{ score: 10, incomingLinks: [], outgoingLinks: [], node: { path: "/Knowledge/bindings.md", kind: "file", content: "Use c.env.USERNAME in middleware.", contentSize: 33, etag: "e1", createdAt: "1", updatedAt: "1", metadataJson: "{}" } }],
            graphLinks: [],
            searchHits: [],
            evidence: []
          };
        }
      }
    );
    expect(tasks).toEqual([
      "HonoでCloudflare Workersのミドルウェアから環境変数を読む方法は？",
      "hono cloudflare workers"
    ]);
    expect(res.matched).toBe(true);
    expect(res.results[0]?.context?.nodes).toHaveLength(1);
    expect(res.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/bindings.md");
  });

  it("always hides /hub/mcp under private_required, including preflight and invalid auth configuration", async () => {
    for (const method of ["GET", "HEAD", "POST", "OPTIONS", "DELETE"]) {
      for (const origin of ["https://example.com", "https://other.example"]) {
        const response = await handleMcpRequest(new Request(`${origin}/hub/mcp`, {
          method, headers: { authorization: "Bearer unused" }
        }), { MCP_ACCESS_POLICY: "private_required" });
        expect(response.status).toBe(404);
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    }
  });

  it("registers ask_hub only when hubMode is enabled, preserving standard /mcp tool contract", async () => {
    const hubServer = createServer({}, { hubMode: true });
    const hubClient = new Client({ name: "hub-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await hubServer.connect(serverTransport);
      await hubClient.connect(clientTransport);
      const { tools } = await hubClient.listTools();
      expect(tools.map((t) => t.name)).toContain("ask_hub");
      expect(tools).toHaveLength(8);
    } finally {
      await hubClient.close();
      await hubServer.close();
    }
  });
});
