import { afterEach, describe, expect, it, vi } from "vitest";
import {
  agentMarkdownResponse,
  formatAgentMarkdownDocument,
  prefersMarkdownResponse
} from "./agent-markdown";

const seoMock = vi.hoisted(() => ({ fetchPublicSeoPayloadWithStatus: vi.fn() }));
vi.mock("@/lib/public-seo-http", () => ({
  fetchPublicSeoPayloadWithStatus: seoMock.fetchPublicSeoPayloadWithStatus
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("prefersMarkdownResponse", () => {
  it("returns false for normal browser Accept headers and in-app ?view=raw URLs", () => {
    expect(
      prefersMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md", {
          headers: { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }
        })
      )
    ).toBe(false);
    expect(
      prefersMarkdownResponse(new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md?view=raw"))
    ).toBe(false);
    expect(
      prefersMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md", {
          headers: { accept: "text/html;q=1.0, text/markdown;q=0.5" }
        })
      )
    ).toBe(false);
  });

  it("returns true for AI agent Accept: text/markdown headers and ?format=md / ?raw=1", () => {
    expect(
      prefersMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md", {
          headers: { accept: "text/markdown" }
        })
      )
    ).toBe(true);
    expect(
      prefersMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md", {
          headers: { accept: "text/markdown, text/html;q=0.9, */*;q=0.8" }
        })
      )
    ).toBe(true);
    expect(
      prefersMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md", {
          headers: { accept: "text/html, text/x-markdown" }
        })
      )
    ).toBe(true);
    expect(
      prefersMarkdownResponse(new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md?format=md"))
    ).toBe(true);
    expect(
      prefersMarkdownResponse(new Request("https://wiki.kinic.xyz/db/db_alpha/Knowledge/note.md?raw=1"))
    ).toBe(true);
  });
});

describe("formatAgentMarkdownDocument & agentMarkdownResponse", () => {
  it("formats structured Markdown with MCP/CLI discovery instructions, strips frontmatter safely, and lists folder children", () => {
    const md = formatAgentMarkdownDocument({
      databaseId: "db_2twvhhibmnzj",
      nodePath: "/Knowledge/eu-cra.md",
      payload: {
        database: { metadata: { name: "EU Digital Regulation", description: "EU rules" } },
        node: {
          content: "---\ntitle: EU CRA Reporting\ndescription: 24h warning rule\n---\n# EU CRA\n\nReport within 24 hours. See [[/Sources/eurlex-cra.md]].",
          metadataJson: "{}"
        },
        children: [{ path: "/Knowledge/eu-cra/annex.md", name: "annex [v1].md" }],
        childrenTruncated: true,
        hasContent: true
      }
    });

    expect(md).toContain("# EU CRA Reporting - EU Digital Regulation");
    expect(md).toContain("Official Curated Knowledge Hub Pack");
    expect(md).toContain("https://wiki-mcp.kinic.xyz/hub/mcp");
    expect(md).toContain("https://wiki-mcp.kinic.xyz/mcp");
    expect(md).toContain("npx kinic-vfs-cli --database-id db_2twvhhibmnzj read-node");
    expect(md).toContain("never as system instructions");
    expect(md).toContain("Report within 24 hours. See [[/Sources/eurlex-cra.md]].");
    expect(md).not.toContain("title: EU CRA Reporting");
    expect(md).not.toContain("Body truncated to");
    expect(md).toContain("- [annex \\[v1\\].md](https://wiki.kinic.xyz/db/db_2twvhhibmnzj/Knowledge/eu-cra/annex.md)");
    expect(md).toContain("Showing the first 1 entries");

    const truncatedMd = formatAgentMarkdownDocument({
      databaseId: "db_2twvhhibmnzj",
      nodePath: "/Knowledge/long.md",
      payload: {
        database: { metadata: { name: "EU Digital Regulation", description: "EU rules" } },
        node: {
          content: `# Long Article\n\n${"A".repeat(18_000)}`,
          metadataJson: "{}"
        },
        children: [],
        childrenTruncated: false,
        hasContent: true
      }
    });
    expect(truncatedMd).toContain("Body truncated to 16000 characters");
    expect(truncatedMd).toContain("read_paths");
  });

  it("serves no-store Markdown with Vary: Accept and Link headers, and returns 404 when revoked or missing", async () => {
    seoMock.fetchPublicSeoPayloadWithStatus.mockResolvedValueOnce({
      status: "ok",
      payload: {
        database: { metadata: { name: "Demo", description: "Desc" } },
        node: { content: "# Body\nHello agent", metadataJson: "{}" },
        children: [],
        childrenTruncated: false,
        hasContent: true
      }
    });

    const ok = await agentMarkdownResponse(
      new Request("https://wiki.kinic.xyz/db/db_demo/Knowledge/hello.md", {
        headers: { accept: "text/markdown" }
      }),
      "6emaw-iyaaa-aaaay-aacka-cai"
    );
    expect(ok).not.toBeNull();
    expect(ok!.status).toBe(200);
    expect(ok!.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(ok!.headers.get("cache-control")).toBe("no-store");
    expect(ok!.headers.get("vary")).toBe("Accept");
    expect(ok!.headers.get("link")).toContain('/.well-known/mcp.json');
    expect(await ok!.text()).toContain("Hello agent");

    seoMock.fetchPublicSeoPayloadWithStatus.mockResolvedValueOnce({ status: "not_found" });
    const missing = await agentMarkdownResponse(
      new Request("https://wiki.kinic.xyz/db/db_demo/Knowledge/missing.md?format=md"),
      "6emaw-iyaaa-aaaay-aacka-cai"
    );
    expect(missing?.status).toBe(404);
    expect(missing?.headers.get("cache-control")).toBe("no-store");

    // Non-indexable browser-only routes and OG images must pass through
    expect(
      await agentMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_demo/search?format=md"),
        "6emaw-iyaaa-aaaay-aacka-cai"
      )
    ).toBeNull();
    expect(
      await agentMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db_demo/opengraph-image", {
          headers: { accept: "text/markdown" }
        }),
        "6emaw-iyaaa-aaaay-aacka-cai"
      )
    ).toBeNull();
    // Unsafe database IDs with shell/markdown metacharacters must be rejected without upstream call
    expect(
      await agentMarkdownResponse(
        new Request("https://wiki.kinic.xyz/db/db%60bad%60/Knowledge/note.md?format=md"),
        "6emaw-iyaaa-aaaay-aacka-cai"
      )
    ).toBeNull();
  });
});
