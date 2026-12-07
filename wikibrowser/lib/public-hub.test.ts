import { describe, expect, it } from "vitest";
import {
  buildCursorMcpInstallUrl,
  CLAUDE_MCP_ADD_COMMAND,
  escapeLlmsMarkdownText,
  extractKnowledgePathsFromIndex,
  formatLlmsTxt,
  parseMcpJsonRpcResponse,
  PUBLIC_HUB_MCP_URL,
  safePublicHubNodeHref
} from "./public-hub";

describe("public-hub helpers", () => {
  it("builds a valid Cursor MCP deeplink containing base64 URL config", () => {
    const link = buildCursorMcpInstallUrl();
    expect(link.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?name=kinic-hub&config=")).toBe(true);
    const encoded = decodeURIComponent(link.split("config=")[1] ?? "");
    const decoded = JSON.parse(atob(encoded)) as { url: string };
    expect(decoded.url).toBe(PUBLIC_HUB_MCP_URL);
  });

  it("extracts unique safe /Knowledge/*.md paths from index markdown and ignores traversal or duplicates", () => {
    const md = [
      "# Index",
      "- [[/Knowledge/eu/eu-ai-act/rules.md]] — AI Act",
      "- [[/Knowledge/eu/eu-ai-act/rules.md|Duplicate]]",
      "- [[/Knowledge/eu/eu-cra/rules.md#section]] — CRA",
      "- [[/Knowledge/../Sources/secret.md]]",
      "- [[/Sources/eu-oj.md]]"
    ].join("\n");
    expect(extractKnowledgePathsFromIndex(md)).toEqual([
      "/Knowledge/eu/eu-ai-act/rules.md",
      "/Knowledge/eu/eu-cra/rules.md"
    ]);
  });

  it("encodes path segments safely for demo links and rejects traversal", () => {
    expect(safePublicHubNodeHref("db_demo", "/Knowledge/c#/faq?v=1.md")).toBe(
      "/db/db_demo/Knowledge/c%23/faq%3Fv%3D1.md"
    );
    expect(safePublicHubNodeHref("db_demo", "/Knowledge/../secret.md")).toBeNull();
    expect(safePublicHubNodeHref("db_demo", "relative/path.md")).toBeNull();
  });

  it("parses multi-event and multi-line SSE JSON-RPC responses by matching request id", () => {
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

  it("escapes markdown link syntax in /llms.txt database metadata and excludes inactive DBs", () => {
    expect(escapeLlmsMarkdownText("Evil [link](https://evil.example) `code`")).toBe(
      "Evil \\[link\\]\\(https://evil.example\\) \\`code\\`"
    );
    const out = formatLlmsTxt([
      {
        databaseId: "db_active",
        name: "EU [Digital] Pack",
        description: "See [fake](https://evil.example)",
        status: "active"
      },
      { databaseId: "db_paused", name: "Suspended Pack", description: "Hidden", status: "suspended" }
    ]);
    expect(out).toContain(PUBLIC_HUB_MCP_URL);
    expect(out).toContain(CLAUDE_MCP_ADD_COMMAND);
    expect(out).toContain("- [EU \\[Digital\\] Pack](https://wiki.kinic.xyz/db/db_active/Knowledge): See \\[fake\\]\\(https://evil.example\\)");
    expect(out).not.toContain("db_paused");
  });
});
