import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHubCatalogCache,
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
      "When not to use: Tax filing, invoice rules, 確定申告, or general programming tutorials.",
    tagsJson: JSON.stringify([
      "hub:dataset",
      "domain:privacy",
      "jurisdiction:jp",
      "jurisdiction:eu",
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
      "Summary: Japan tax filing, invoice system, and Freelance Act rules.\n" +
      "When to use: 確定申告、青色申告、インボイス制度、適格請求書、フリーランス新法に関する質問。\n" +
      "When not to use: EU GDPR or general TypeScript coding.",
    tagsJson: JSON.stringify([
      "hub:dataset",
      "domain:tax",
      "jurisdiction:jp",
      "source:official:nta-go-jp",
      "synced:2026-12-01",
      "cadence:monthly",
      "確定申告",
      "インボイス"
    ]),
    status: "active"
  },
  {
    databaseId: "db_suspended",
    name: "Archived Privacy Pack",
    description: "Old GDPR notes",
    llmSummary: "",
    tagsJson: JSON.stringify(["hub:dataset", "domain:privacy", "GDPR"]),
    status: "suspended"
  }
];

function mockContext(task: string, path: string, content: string, hasSearchHit = true): QueryContext {
  return {
    task,
    namespace: "/Knowledge",
    truncated: false,
    nodes: [
      {
        incomingLinks: [],
        outgoingLinks: [],
        node: {
          path,
          kind: "file",
          content,
          contentSize: content.length,
          etag: "etag-1",
          createdAt: "1",
          updatedAt: "1",
          metadataJson: "{}"
        }
      }
    ],
    graphLinks: [],
    searchHits: hasSearchHit
      ? [{ path, kind: "file", score: 10, snippet: content, preview: null, matchReasons: ["body"] }]
      : [],
    evidence: [
      {
        nodePath: path,
        refs: [
          {
            sourcePath: "/Sources/primary.md",
            linkText: "Primary source",
            rawHref: "/Sources/primary.md",
            viaPath: path,
            sourceContentHash: "abc",
            sourceUpdatedAt: "1",
            sourceEtag: "e-src"
          }
        ]
      }
    ]
  };
}

describe("hub-router", () => {
  beforeEach(() => {
    clearHubCatalogCache();
  });

  it("tokenizes multilingual English and Japanese compound queries", () => {
    expect(tokenizeMultilingual("GDPR 72時間 ルールとインボイス制度")).toEqual(
      expect.arrayContaining(["gdpr", "時間", "インボイス", "制度"])
    );
  });

  it("routes English, Japanese, and CJK compound queries to the right active database and skips suspended ones", () => {
    const gdpr = selectHubCandidates(SAMPLE_DATABASES, "What is the EU GDPR breach notification deadline?");
    expect(gdpr.map((c) => c.database.databaseId)).toEqual(["db_privacy_global"]);

    const compoundJp = selectHubCandidates(SAMPLE_DATABASES, "個人情報保護法違反の罰則を教えて");
    expect(compoundJp.map((c) => c.database.databaseId)).toEqual(["db_privacy_global"]);

    const tax = selectHubCandidates(SAMPLE_DATABASES, "インボイス制度の確定申告ルールを教えて");
    expect(tax.map((c) => c.database.databaseId)).toEqual(["db_tax_jp"]);
  });

  it("returns no candidates for out-of-scope questions (noise guard)", () => {
    expect(selectHubCandidates(SAMPLE_DATABASES, "Hello, how are you today?")).toEqual([]);
    expect(selectHubCandidates(SAMPLE_DATABASES, "How do I merge two pandas DataFrames in Python?")).toEqual([]);
  });

  it("penalizes matches hitting English or CJK compound when_not_to_use cues", () => {
    expect(selectHubCandidates([SAMPLE_DATABASES[0]!], "tax filing invoice rules tutorial")).toEqual([]);
    expect(selectHubCandidates([SAMPLE_DATABASES[0]!], "確定申告書の作成方法")).toEqual([]);
  });

  it("caches public catalog for 30 seconds and refreshes after expiry", async () => {
    let now = 1_000;
    let calls = 0;
    const listDatabases = async () => {
      calls += 1;
      return SAMPLE_DATABASES;
    };
    const queryContext = async (_env: unknown, input: { task: string }) => mockContext(input.task, "/Knowledge/gdpr.md", "72h");

    await routeAndQueryHub({}, { question: "EU GDPR deadline" }, { listDatabases, queryContext, now: () => now });
    now += 15_000;
    await routeAndQueryHub({}, { question: "EU GDPR deadline" }, { listDatabases, queryContext, now: () => now });
    expect(calls).toBe(1);

    now += 20_000;
    await routeAndQueryHub({}, { question: "EU GDPR deadline" }, { listDatabases, queryContext, now: () => now });
    expect(calls).toBe(2);
  });

  it("returns matched=false with context_unavailable when all context fetches fail", async () => {
    const res = await routeAndQueryHub(
      {},
      { question: "EU GDPR breach notification deadline" },
      {
        listDatabases: async () => SAMPLE_DATABASES,
        queryContext: async () => {
          throw new Error("canister timeout");
        }
      }
    );
    expect(res.matched).toBe(false);
    expect(res.reason).toBe("context_unavailable");
    expect(res.results[0]?.error).toBe("canister timeout");
  });

  it("retries with ASCII tokens when mixed-language query returns only /Knowledge/index.md with zero search hits", async () => {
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
        queryContext: async (_env, input) => {
          tasks.push(input.task);
          if (tasks.length === 1) {
            return mockContext(input.task, "/Knowledge/index.md", "# hono-docs overview", false);
          }
          return mockContext(input.task, "/Knowledge/bindings.md", "Use c.env.USERNAME in middleware.", true);
        }
      }
    );
    expect(tasks).toEqual([
      "HonoでCloudflare Workersのミドルウェアから環境変数を読む方法は？",
      "hono cloudflare workers"
    ]);
    expect(res.matched).toBe(true);
    expect(res.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/bindings.md");
  });

  it("returns matched=false when both initial and ASCII fallback queries return zero nodes", async () => {
    const res = await routeAndQueryHub(
      {},
      { question: "HonoでCloudflare Workersの未知の機能" },
      {
        listDatabases: async () => [
          {
            databaseId: "db_hono",
            name: "hono-docs",
            description: "Hono development knowledge base for Cloudflare Workers.",
            llmSummary: "",
            tagsJson: JSON.stringify(["hub:dataset", "domain:dev"]),
            status: "active"
          }
        ],
        queryContext: async (_env, input) => ({
          task: input.task,
          namespace: "/Knowledge",
          truncated: false,
          nodes: [],
          graphLinks: [],
          searchHits: [],
          evidence: []
        })
      }
    );
    expect(res.matched).toBe(false);
    expect(res.reason).toBe("no_relevant_dataset");
  });

  it("always hides /hub/mcp under private_required", async () => {
    for (const method of ["GET", "POST", "OPTIONS"]) {
      const response = await handleMcpRequest(
        new Request("https://example.com/hub/mcp", { method, headers: { authorization: "Bearer unused" } }),
        { MCP_ACCESS_POLICY: "private_required" }
      );
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("registers ask_hub and hub routing instructions only when hubMode is enabled", async () => {
    const hubServer = createServer({}, { hubMode: true });
    const hubClient = new Client({ name: "hub-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await hubServer.connect(serverTransport);
      await hubClient.connect(clientTransport);
      expect(hubClient.getInstructions()).toContain("ask_hub");
      const { tools } = await hubClient.listTools();
      expect(tools.map((t) => t.name)).toContain("ask_hub");
      expect(tools).toHaveLength(8);
    } finally {
      await hubClient.close();
      await hubServer.close();
    }
  });
});
