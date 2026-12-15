import { describe, expect, it } from "vitest";
import {
  buildAiChatLaunchUrls,
  buildCursorMcpInstallUrl,
  buildGroundedPromptForAi,
  buildHubClipMarkdown,
  buildHubShareUrl,
  buildLandingJsonLd,
  buildProductsLandingJsonLd,
  buildVaultLandingJsonLd,
  buildWikiDatabaseJsonLd,
  CLAUDE_MCP_ADD_COMMAND,
  escapeLlmsMarkdownText,
  extractKnowledgePathsFromIndex,
  FEATURED_HUB_PACKS,
  formatHubSnippetPlainText,
  formatLlmsTxt,
  hasHubDatasetTag,
  HUB_CLIP_STORAGE_KEY,
  HUB_DATASET_TAG,
  hubClipTargetPath,
  parseAskHubToolResult,
  parseMcpJsonRpcResponse,
  PRODUCT_CATALOG_ITEMS,
  PUBLIC_HUB_MCP_URL,
  readHubShareQuery,
  readPendingHubClip,
  safePublicHubNodeHref,
  serializeJsonLd
} from "./public-hub";

describe("public-hub helpers", () => {
  it("builds a valid Cursor MCP deeplink containing base64 URL config", () => {
    const link = buildCursorMcpInstallUrl();
    expect(link.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?name=kinic-hub&config=")).toBe(true);
    const encoded = decodeURIComponent(link.split("config=")[1] ?? "");
    const decoded = JSON.parse(atob(encoded)) as { url: string };
    expect(decoded.url).toBe(PUBLIC_HUB_MCP_URL);
  });

  it("extracts unique safe /Knowledge/*.md paths from index markdown and ignores traversal, duplicates, and multi-line broken links", () => {
    const md = [
      "# Index",
      "- [[/Knowledge/eu/eu-ai-act/rules.md]] — AI Act",
      "- [[/Knowledge/eu/eu-ai-act/rules.md|Duplicate]]",
      "- [[/Knowledge/eu/eu-cra/rules.md#section]] — CRA",
      "- [[/Knowledge/broken\n/line.md]]",
      "- [[/Knowledge/../Sources/secret.md]]",
      "- [[/Sources/eu-oj.md]]"
    ].join("\n");
    expect(extractKnowledgePathsFromIndex(md)).toEqual([
      "/Knowledge/eu/eu-ai-act/rules.md",
      "/Knowledge/eu/eu-cra/rules.md"
    ]);
  });

  it("encodes path segments safely for demo links and rejects traversal or invalid db ids", () => {
    expect(safePublicHubNodeHref("db_demo", "/Knowledge/c#/faq?v=1.md")).toBe(
      "/db/db_demo/Knowledge/c%23/faq%3Fv%3D1.md"
    );
    expect(safePublicHubNodeHref("db_demo", "/Knowledge/../secret.md")).toBeNull();
    expect(safePublicHubNodeHref("db_demo", "relative/path.md")).toBeNull();
    expect(safePublicHubNodeHref("   ", "/Knowledge/a.md")).toBeNull();
  });

  it("parses multi-event and multi-line SSE JSON-RPC responses by strictly matching request id", () => {
    const sse = [
      "event: message",
      'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
      "",
      "event: message",
      'data: {"jsonrpc":"2.0",',
      'data: "id":2,"result":{"content":[{"text":"ok"}]}}',
      ""
    ].join("\n");
    const parsed = parseMcpJsonRpcResponse(sse, 2);
    expect(parsed.id).toBe(2);
    expect(parsed.result?.content?.[0]?.text).toBe("ok");
    expect(() => parseMcpJsonRpcResponse(sse, 99)).toThrow(/No matching JSON-RPC/);
    expect(() => parseMcpJsonRpcResponse('{"jsonrpc":"2.0","id":1,"result":{}}', 2)).toThrow(/No matching JSON-RPC/);
  });

  it("escapes markdown/URLs, clips length, skips unroutable ids, and filters curated Hub datasets in /llms.txt", () => {
    expect(hasHubDatasetTag(JSON.stringify([HUB_DATASET_TAG]))).toBe(true);
    expect(hasHubDatasetTag(JSON.stringify(["other"]))).toBe(false);
    expect(hasHubDatasetTag("{bad")).toBe(false);

    expect(escapeLlmsMarkdownText("Evil [link](https://evil.example) https://bare.example `code` *bold*")).toBe(
      "Evil \\[link\\]\\(\\) \\`code\\` \\*bold\\*"
    );
    expect(escapeLlmsMarkdownText("a".repeat(250), 200).length).toBeLessThanOrEqual(200);

    const out = formatLlmsTxt(
      [
        {
          databaseId: "db_2twvhhibmnzj",
          name: "EU [Digital] Pack",
          description: "See [fake](https://evil.example) https://spam.example",
          status: "active",
          tagsJson: JSON.stringify([HUB_DATASET_TAG])
        },
        {
          databaseId: "   ",
          name: "Broken ID",
          description: "Must not throw",
          status: "active",
          tagsJson: JSON.stringify([HUB_DATASET_TAG])
        },
        {
          databaseId: "db_self_tagged_untrusted",
          name: "Self-tagged User DB",
          description: "Owner added hub:dataset tag themselves; must be excluded",
          status: "active",
          tagsJson: JSON.stringify([HUB_DATASET_TAG])
        },
        {
          databaseId: "db_6s2zpppid3nk",
          name: "Suspended Pack",
          description: "Hidden",
          status: "suspended",
          tagsJson: JSON.stringify([HUB_DATASET_TAG])
        }
      ],
      undefined,
      { curatedOnly: true }
    );
    expect(out).toContain(PUBLIC_HUB_MCP_URL);
    expect(out).toContain(CLAUDE_MCP_ADD_COMMAND);
    expect(out).toContain("https://wiki-private-mcp.kinic.xyz/mcp");
    expect(out).toContain("npm install -g kinic-vfs-cli");
    expect(out).toContain("kinic-vfs-cli env list/pull/push/run");
    expect(out).not.toContain("kinic-vfs-cli vault env");
    expect(out).toContain("https://wiki.kinic.xyz/.well-known/mcp.json");
    expect(out).toContain("Accept: text/markdown");
    expect(out).toContain("- [EU \\[Digital\\] Pack](https://wiki.kinic.xyz/db/db_2twvhhibmnzj/Knowledge): See \\[fake\\]\\(\\)");
    expect(out).not.toContain("db_self_tagged_untrusted");
    expect(out).not.toContain("db_6s2zpppid3nk");
    expect(out).not.toContain("spam.example");
  });

  it("builds a grounded AI prompt and hub clip markdown with primary-source citations", () => {
    const prompt = buildGroundedPromptForAi("インボイス2割特例について", [
      {
        databaseId: "db_bcp72pehz52u",
        databaseName: "Japan Tax & Invoice Pack",
        nodes: [
          {
            path: "/Knowledge/invoice-20pct.md",
            href: "/db/db_bcp72pehz52u/Knowledge/invoice-20pct.md",
            content: "2割特例は小規模事業者の消費税負担を軽減する経過措置。"
          }
        ]
      }
    ]);
    expect(prompt).toContain("Question: インボイス2割特例について");
    expect(prompt).toContain("Pack: Japan Tax & Invoice Pack");
    expect(prompt).toContain("https://wiki.kinic.xyz/db/db_bcp72pehz52u/Knowledge/invoice-20pct.md");

    expect(hubClipTargetPath("/Knowledge/eu/cra-2026.md")).toBe("/Knowledge/hub-clips/cra-2026.md");
    const clipMd = buildHubClipMarkdown(
      {
        databaseId: "db_2twvhhibmnzj",
        databaseName: "EU Digital Regulation",
        nodePath: "/Knowledge/eu/cra-2026.md",
        href: "/db/db_2twvhhibmnzj/Knowledge/eu/cra-2026.md",
        excerpt: "CRA reporting begins September 2026.",
        question: "CRA deadlines",
        clippedAt: "2026-12-08T00:00:00.000Z"
      },
      new Date("2026-12-08T00:00:00.000Z")
    );
    expect(clipMd).toContain('source_pack: "EU Digital Regulation"');
    expect(clipMd).toContain("https://wiki.kinic.xyz/db/db_2twvhhibmnzj/Knowledge/eu/cra-2026.md");
    expect(clipMd).toContain("CRA reporting begins September 2026.");

    const jpPath = hubClipTargetPath("/Knowledge/インボイス制度.md", "db_bcp72pehz52u", new Date("2026-12-08T09:00:00.000Z"));
    expect(jpPath).toBe("/Knowledge/hub-clips/db_bcp72pehz52u-20261208-090000.md");
  });

  it("parses multi-database ask_hub results and handles isError, invalid JSON, and empty results safely", () => {
    const multi = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [
          {
            text: JSON.stringify({
              results: [
                {
                  database_id: "db_eu",
                  name: "EU Law",
                  context: {
                    nodes: [
                      { path: "/Knowledge/index.md", kind: "file", content: "ignored" },
                      { path: "/Knowledge/cra.md", kind: "file", content: "# CRA\nReport within 24h." }
                    ]
                  }
                },
                {
                  database_id: "db_stripe",
                  name: "Stripe",
                  context: {
                    nodes: [{ path: "/Knowledge/billing.md", kind: "file", content: "Use Billing Meters." }]
                  }
                }
              ]
            })
          }
        ]
      }
    });
    const groups = parseAskHubToolResult(multi, 1);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.databaseId).toBe("db_eu");
    expect(groups[1]?.databaseId).toBe("db_stripe");

    expect(() =>
      parseAskHubToolResult(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { isError: true, content: [{ text: "boom" }] } }), 2)
    ).toThrow(/Couldn't answer/);
    expect(() =>
      parseAskHubToolResult(JSON.stringify({ jsonrpc: "2.0", id: 3, result: { content: [{ text: "not-json" }] } }), 3)
    ).toThrow(/Unexpected response/);
    expect(() =>
      parseAskHubToolResult(JSON.stringify({ jsonrpc: "2.0", id: 4, result: { content: [{ text: JSON.stringify({ results: [] }) }] } }), 4)
    ).toThrow(/No matching rules/);
  });

  it("re-validates pending hub clips from sessionStorage and reconstructs safe hrefs", () => {
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => store.set(key, value),
          removeItem: (key: string) => store.delete(key)
        }
      }
    });
    try {
      store.set(HUB_CLIP_STORAGE_KEY, "{invalid");
      expect(readPendingHubClip()).toBeNull();

      store.set(
        HUB_CLIP_STORAGE_KEY,
        JSON.stringify({
          databaseId: "db_eu",
          databaseName: "EU Law",
          nodePath: "/Knowledge/cra.md",
          href: "javascript:alert(1)",
          excerpt: "Safe excerpt"
        })
      );
      const valid = readPendingHubClip();
      expect(valid?.href).toBe("/db/db_eu/Knowledge/cra.md");

      store.set(
        HUB_CLIP_STORAGE_KEY,
        JSON.stringify({
          databaseId: "db_eu",
          databaseName: "EU Law",
          nodePath: "/Sources/secret.md",
          href: "/db/db_eu/Sources/secret.md",
          excerpt: "Not knowledge"
        })
      );
      expect(readPendingHubClip()).toBeNull();
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    }
  });

  it("serializes JSON-LD safely and builds landing DataCatalog and article TechArticle graphs", () => {
    const escaped = serializeJsonLd({ text: "</script><img src=x>" });
    expect(escaped).not.toContain("<");
    expect(escaped).toContain("\\u003c/script>");

    const landing = buildLandingJsonLd("https://wiki.kinic.xyz/") as { "@graph": Array<Record<string, unknown>> };
    expect(landing["@graph"]).toHaveLength(2);
    const catalog = landing["@graph"][1] as { "@type": string; dataset: Array<{ url: string }> };
    expect(catalog["@type"]).toBe("DataCatalog");
    expect(catalog.dataset).toHaveLength(FEATURED_HUB_PACKS.length);
    expect(catalog.dataset[0]?.url).toBe(`https://wiki.kinic.xyz/db/${FEATURED_HUB_PACKS[0]!.databaseId}/Knowledge`);

    const rootGraph = buildWikiDatabaseJsonLd({
      databaseId: "db_2twvhhibmnzj",
      nodePath: "/Knowledge",
      title: "EU Digital Regulation",
      description: "EU AI Act & CRA.",
      canonicalPath: "/db/db_2twvhhibmnzj"
    }) as { "@graph": Array<Record<string, unknown>> };
    expect(rootGraph["@graph"][0]?.["@type"]).toBe("Dataset");

    const articleGraph = buildWikiDatabaseJsonLd({
      databaseId: "db_2twvhhibmnzj",
      nodePath: "/Knowledge/eu-cra.md",
      title: "EU CRA Deadlines",
      description: "Reporting timeline.",
      canonicalPath: "/db/db_2twvhhibmnzj/Knowledge/eu-cra.md"
    }) as { "@graph": Array<Record<string, unknown>> };
    expect(articleGraph["@graph"][0]?.["@type"]).toBe("TechArticle");
    expect(articleGraph["@graph"][1]?.["@type"]).toBe("BreadcrumbList");

    const vaultGraph = buildVaultLandingJsonLd("https://wiki.kinic.xyz/");
    expect(vaultGraph["@type"]).toBe("SoftwareApplication");
    expect(vaultGraph.url).toBe("https://wiki.kinic.xyz/vault");

    const productsGraph = buildProductsLandingJsonLd("https://wiki.kinic.xyz/") as {
      "@type": string;
      url: string;
      mainEntity: { "@type": string; itemListElement: Array<{ position: number; name: string; url: string }> };
    };
    expect(productsGraph["@type"]).toBe("CollectionPage");
    expect(productsGraph.url).toBe("https://wiki.kinic.xyz/products");
    expect(productsGraph.mainEntity["@type"]).toBe("ItemList");
    expect(productsGraph.mainEntity.itemListElement).toHaveLength(PRODUCT_CATALOG_ITEMS.length);
    expect(productsGraph.mainEntity.itemListElement.map((item) => item.position)).toEqual(
      PRODUCT_CATALOG_ITEMS.map((_, index) => index + 1)
    );
    expect(productsGraph.mainEntity.itemListElement.map((item) => item.name)).toEqual([
      "Kinic Wiki & Dashboard",
      "Kinic Vault",
      "KinicWiki for iOS",
      "Public Knowledge Hub",
      "Kinic Wiki Clipper",
      "Marketplace & Skill Registry",
      "AI Connectors & Remote MCP",
      "Kinic VFS CLI (kinic-vfs-cli)",
      "Agent Hooks & Workflow Skills",
      "Wiki Canister API"
    ]);
    expect(productsGraph.mainEntity.itemListElement[0]?.url).toBe("https://wiki.kinic.xyz/dashboard");
  });

  it("builds and parses shareable hub query URLs and bounded ChatGPT/Claude launch links", () => {
    const share = buildHubShareUrl("  EU CRA deadlines  ");
    expect(share).toBe("https://wiki.kinic.xyz/?q=EU+CRA+deadlines#knowledge-hub");
    expect(readHubShareQuery("?q=EU+CRA+deadlines")).toBe("EU CRA deadlines");
    expect(readHubShareQuery("?q=%20%20")).toBeNull();

    const longQuery = "a".repeat(400);
    expect(readHubShareQuery(`?q=${longQuery}`)?.length).toBe(240);

    const launch = buildAiChatLaunchUrls("EU CRA deadlines", [
      {
        databaseId: "db_2twvhhibmnzj",
        databaseName: "EU Digital Regulation",
        nodes: [
          {
            path: "/Knowledge/eu-cra.md",
            href: "/db/db_2twvhhibmnzj/Knowledge/eu-cra.md",
            content: "24-hour early warning deadline applies from September 2026."
          }
        ]
      }
    ]);
    expect(launch.chatgpt.startsWith("https://chatgpt.com/?q=")).toBe(true);
    expect(launch.claude.startsWith("https://claude.ai/new?q=")).toBe(true);
    const decoded = decodeURIComponent(launch.chatgpt.split("?q=")[1] ?? "");
    expect(decoded).toContain("Question: EU CRA deadlines");
    expect(decoded).toContain("https://wiki.kinic.xyz/db/db_2twvhhibmnzj/Knowledge/eu-cra.md");

    expect(
      formatHubSnippetPlainText(
        "# EU GDPR - **Domain**: `privacy` · **Primary Source**: [[/Sources/eurlex-gdpr.md|EUR-Lex GDPR]] and [Guide](https://example.com)"
      )
    ).toBe("EU GDPR - Domain: privacy · Primary Source: EUR-Lex GDPR and Guide");
  });
});
