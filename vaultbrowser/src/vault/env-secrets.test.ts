import { describe, expect, it } from "vitest";
import {
  ENV_MIME,
  MAX_ENV_BYTES,
  envEntriesProblem,
  isEnvMetadata,
  mergeEnvEntries,
  mergeEnvEntriesWithStats,
  parseEnvText,
  serializeEnvEntries,
} from "./env-secrets";

describe("env-secrets", () => {
  it("detects env document metadata strictly by note kind and text/x-dotenv mime", () => {
    expect(isEnvMetadata({ kind: "note", title: ".env.prod", mime: ENV_MIME })).toBe(true);
    expect(isEnvMetadata({ kind: "note", title: "Plain note" })).toBe(false);
    expect(isEnvMetadata({ kind: "credential", title: "Login", mime: ENV_MIME })).toBe(false);
    expect(isEnvMetadata(undefined)).toBe(false);
  });

  it("parses .env syntax including export prefix, quotes, escapes, and inline comments", () => {
    const raw = [
      "# Production secrets",
      "",
      "OPENAI_API_KEY=sk-test-123 # inline comment",
      'export\tSTRIPE_SECRET="rk_live_abc#123" # quoted comment',
      'ESCAPED_QUOTE="say \\"hi\\"" # trailing',
      "PRIVATE_KEY=\"line1\\nline2\"",
      "SINGLE_QUOTED='hello world' # single comment",
      "URL_WITH_HASH=https://example.com#section",
      "COLOR=#ff0000",
      "EMPTY_VAL=",
    ].join("\n");

    expect(parseEnvText(raw)).toEqual([
      { key: "OPENAI_API_KEY", value: "sk-test-123" },
      { key: "STRIPE_SECRET", value: "rk_live_abc#123" },
      { key: "ESCAPED_QUOTE", value: 'say "hi"' },
      { key: "PRIVATE_KEY", value: "line1\nline2" },
      { key: "SINGLE_QUOTED", value: "hello world" },
      { key: "URL_WITH_HASH", value: "https://example.com#section" },
      { key: "COLOR", value: "#ff0000" },
      { key: "EMPTY_VAL", value: "" },
    ]);
  });

  it("round-trips serialized entries with special characters and multiline values", () => {
    const entries = [
      { key: "SIMPLE", value: "abc123" },
      { key: "WITH_SPACE", value: "hello world" },
      { key: "WITH_HASH", value: "val#comment" },
      { key: "MULTILINE", value: "first\nsecond" },
      { key: "QUOTED", value: 'a"b\\c' },
    ];
    const serialized = serializeEnvEntries(entries);
    expect(parseEnvText(serialized)).toEqual(entries);
  });

  it("merges pasted env entries and reports accurate added/updated counts", () => {
    const merged = mergeEnvEntries(
      [
        { key: "API_KEY", value: "old" },
        { key: "", value: "" },
      ],
      [
        { key: "API_KEY", value: "new" },
        { key: "DB_URL", value: "postgres://localhost/app" },
      ],
    );
    expect(merged).toEqual([
      { key: "API_KEY", value: "new" },
      { key: "DB_URL", value: "postgres://localhost/app" },
    ]);

    const stats = mergeEnvEntriesWithStats(
      [{ key: "API_KEY", value: "v1" }],
      [
        { key: "API_KEY", value: "v2" },
        { key: "NEW_KEY", value: "a" },
        { key: "NEW_KEY", value: "b" },
      ],
    );
    expect(stats).toEqual({
      entries: [
        { key: "API_KEY", value: "v2" },
        { key: "NEW_KEY", value: "b" },
      ],
      added: 1,
      updated: 1,
    });
  });

  it("validates missing keys, invalid characters, duplicate keys, and size limit", () => {
    expect(envEntriesProblem([{ key: "", value: "" }])).toMatch(/at least one/i);
    expect(envEntriesProblem([{ key: "", value: "secret" }])).toMatch(/needs a key/i);
    expect(envEntriesProblem([{ key: "BAD KEY", value: "1" }])).toMatch(/Invalid variable key/);
    expect(
      envEntriesProblem([
        { key: "DUP", value: "1" },
        { key: "DUP", value: "2" },
      ]),
    ).toMatch(/Duplicate variable key: DUP/);
    expect(
      envEntriesProblem([{ key: "HUGE", value: "x".repeat(MAX_ENV_BYTES + 1) }]),
    ).toMatch(/256 KiB/);
    expect(envEntriesProblem([{ key: "OK_KEY", value: "secret" }])).toBeUndefined();
  });
});
