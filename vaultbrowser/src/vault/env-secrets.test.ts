import { describe, expect, it } from "vitest";
import { exportVaultToJson, parseImportFile } from "@kinic/vault-crypto/portability";
import {
  ENV_MIME,
  MAX_ENV_BYTES,
  MAX_ENV_ENTRIES,
  envEntriesProblem,
  isEnvMetadata,
  mergeEnvEntries,
  mergeEnvEntriesWithStats,
  parseEnvText,
  parseEnvTextStrict,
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

  it("parses real multiline quoted values and rejects unterminated quotes", () => {
    const pem = "-----BEGIN KEY-----\nLINE1\nLINE2\n-----END KEY-----";
    const raw = [
      `PEM_DOUBLE="${pem}" # inline`,
      `PEM_SINGLE='${pem}'`,
      "AFTER=ok",
    ].join("\n");

    const parsed = parseEnvTextStrict(raw);
    expect(parsed.error).toBeUndefined();
    expect(parsed.entries).toEqual([
      { key: "PEM_DOUBLE", value: pem },
      { key: "PEM_SINGLE", value: pem },
      { key: "AFTER", value: "ok" },
    ]);

    const unterminatedDouble = parseEnvTextStrict('BROKEN="line1\nline2');
    expect(unterminatedDouble.error).toMatch(/Unterminated double-quoted/i);
    expect(unterminatedDouble.entries).toEqual([]);

    const unterminatedSingle = parseEnvTextStrict("BROKEN='line1\nline2");
    expect(unterminatedSingle.error).toMatch(/Unterminated single-quoted/i);
    expect(unterminatedSingle.entries).toEqual([]);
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

  it("validates missing keys, invalid characters, leading '#', duplicate keys, and size limit", () => {
    expect(envEntriesProblem([{ key: "", value: "" }])).toMatch(/at least one/i);
    expect(envEntriesProblem([{ key: "", value: "secret" }])).toMatch(/needs a key/i);
    expect(envEntriesProblem([{ key: "BAD KEY", value: "1" }])).toMatch(/Invalid variable key/);
    expect(envEntriesProblem([{ key: "#TOKEN", value: "secret" }])).toMatch(/Invalid variable key/);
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

  it("strips leading UTF-8 BOM before parsing export lines and handles many non-assignment lines linearly", () => {
    const withBom = "\uFEFFexport FIRST=1\nSECOND=2";
    expect(parseEnvTextStrict(withBom)).toEqual({
      entries: [
        { key: "FIRST", value: "1" },
        { key: "SECOND", value: "2" },
      ],
    });

    const manyNonAssignment = `${"plain-line-without-equals\n".repeat(4000)}TAIL=ok`;
    expect(parseEnvTextStrict(manyNonAssignment)).toEqual({
      entries: [{ key: "TAIL", value: "ok" }],
    });
  });

  it("rejects NUL/control characters, enforces MAX_ENV_ENTRIES, and handles long whitespace without ReDoS", () => {
    expect(parseEnvTextStrict("A=hello\u0000world").error).toMatch(/NUL or unsupported control/i);
    expect(envEntriesProblem([{ key: "A\u0000B", value: "1" }])).toMatch(/NUL or control characters/i);
    expect(envEntriesProblem([{ key: "KEY\u000b", value: "1" }])).toMatch(/NUL or control characters/i);
    expect(
      envEntriesProblem([
        { key: "GOOD", value: "1" },
        { key: "\u000b", value: "" },
      ]),
    ).toMatch(/NUL or control characters/i);
    expect(envEntriesProblem([{ key: "OK", value: "bad\u0007val" }])).toMatch(/NUL or control characters/i);

    expect(
      parseEnvTextStrict("GOOD=one\nBAD KEY=two", { rejectInvalidLines: true }).error,
    ).toMatch(/invalid variable key/i);
    expect(
      parseEnvTextStrict("GOOD=one\nnot-an-assignment", { rejectInvalidLines: true }).error,
    ).toMatch(/without '='/i);

    const tooMany = Array.from({ length: MAX_ENV_ENTRIES + 1 }, (_, i) => `K_${i}=1`).join("\n");
    expect(parseEnvTextStrict(tooMany).error).toMatch(/Too many environment variables/i);

    const longSpaces = `KEY=value${" ".repeat(100_000)}end`;
    const started = performance.now();
    const parsed = parseEnvTextStrict(longSpaces);
    expect(performance.now() - started).toBeLessThan(200);
    expect(parsed.error).toBeUndefined();
    expect(parsed.entries).toEqual([{ key: "KEY", value: `value${" ".repeat(100_000)}end` }]);
  });

  it("preserves text/x-dotenv mime through Kinic Vault JSON export/import", () => {
    const json = exportVaultToJson(
      [
        {
          kind: "note",
          title: ".env.production",
          body: "API_KEY=sk-secret",
          mime: ENV_MIME,
          favorite: true,
          tags: ["prod"],
        },
        {
          kind: "note",
          title: "Plain note",
          body: "hello",
        },
      ],
      0,
    );

    const restored = parseImportFile(json, "vault.json");
    expect(restored.items).toHaveLength(2);
    expect(isEnvMetadata(restored.items[0]?.metadata)).toBe(true);
    expect(restored.items[0]?.metadata.favorite).toBe(true);
    expect(restored.items[0]?.metadata.tags).toEqual(["prod"]);
    expect(isEnvMetadata(restored.items[1]?.metadata)).toBe(false);
  });
});
