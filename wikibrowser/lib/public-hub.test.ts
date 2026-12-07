import { describe, expect, it } from "vitest";
import {
  buildCursorMcpInstallUrl,
  CLAUDE_MCP_ADD_COMMAND,
  extractKnowledgePathsFromIndex,
  formatLlmsTxt,
  PUBLIC_HUB_MCP_URL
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

  it("formats /llms.txt with MCP instructions and only active public databases", () => {
    const out = formatLlmsTxt([
      { databaseId: "db_active", name: "EU Digital Regulation Pack", description: "EU AI Act & CRA", status: "active" },
      { databaseId: "db_paused", name: "Suspended Pack", description: "Hidden", status: "suspended" }
    ]);
    expect(out).toContain(PUBLIC_HUB_MCP_URL);
    expect(out).toContain(CLAUDE_MCP_ADD_COMMAND);
    expect(out).toContain("https://wiki.kinic.xyz/db/db_active");
    expect(out).toContain("EU Digital Regulation Pack");
    expect(out).not.toContain("db_paused");
  });
});
