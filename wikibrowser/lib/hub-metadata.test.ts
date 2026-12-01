import { describe, expect, it } from "vitest";
import {
  buildMcpConnectSnippets,
  defaultSampleQueriesForDataset,
  formatDomainLabel,
  parseHubDatasetMetadata,
  PUBLIC_HUB_MCP_URL
} from "./hub-metadata";

describe("hub-metadata", () => {
  it("parses structured hub tags and routing cues", () => {
    const meta = parseHubDatasetMetadata(
      JSON.stringify([
        "hub:dataset",
        "domain:privacy",
        "jurisdiction:jp",
        "jurisdiction:eu",
        "source:github:cool-japan/legalis",
        "synced:2026-12-01",
        "cadence:weekly",
        "GDPR"
      ]),
      "Summary: Privacy laws.\nWhen to use: GDPR or APPI checks.\nWhen not to use: Tax rules."
    );

    expect(meta.isHubDataset).toBe(true);
    expect(meta.domain).toBe("privacy");
    expect(meta.jurisdictions).toEqual(["jp", "eu"]);
    expect(meta.source).toBe("github:cool-japan/legalis");
    expect(meta.lastSyncedAt).toBe("2026-12-01");
    expect(meta.cadence).toBe("weekly");
    expect(meta.plainTags).toEqual(["GDPR"]);
    expect(meta.whenToUse).toBe("GDPR or APPI checks.");
    expect(meta.whenNotToUse).toBe("Tax rules.");
  });

  it("builds 1-click MCP snippets targeting /hub/mcp", () => {
    const snippets = buildMcpConnectSnippets();
    expect(snippets.map((s) => s.id)).toEqual(["claude-code", "cursor", "claude-desktop", "codex"]);
    for (const snippet of snippets) {
      expect(snippet.code).toContain(PUBLIC_HUB_MCP_URL);
    }
  });

  it("formats domain labels and sample queries safely even for inherited Object prototype keys", () => {
    expect(formatDomainLabel("privacy")).toBe("Privacy & Data Law");
    expect(formatDomainLabel(null)).toBe("General");
    expect(formatDomainLabel("constructor")).toBe("constructor");
    expect(formatDomainLabel("__proto__")).toBe("__proto__");
    expect(defaultSampleQueriesForDataset("tax-jp", "Tax")).toHaveLength(3);
    expect(defaultSampleQueriesForDataset("constructor", "Demo")).toHaveLength(3);
  });
});

it("ignores inherited summary fields and treats special own keys as data", () => {
  const polluted = ["domain", "when_to_use", "when_not_to_use", "source", "last_synced_at"];
  let metadata;
  try {
    for (const key of polluted) {
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get() { throw new Error(`Inherited field was read: ${key}`); }
      });
    }
    metadata = parseHubDatasetMetadata('["constructor", "__proto__"]',
      '{"__proto__":{"domain":"spoofed"},"constructor":{"prototype":{"when_to_use":"spoofed"}}}');
  } finally {
    for (const key of polluted) Reflect.deleteProperty(Object.prototype, key);
  }
  expect(metadata).toMatchObject({
    domain: null, whenToUse: null, whenNotToUse: null, source: null, lastSyncedAt: null,
    plainTags: ["constructor", "__proto__"]
  });
});
