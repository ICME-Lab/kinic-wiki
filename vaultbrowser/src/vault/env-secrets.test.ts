import { describe, expect, it } from "vitest";
import {
  ENV_MIME,
  envEntriesProblem,
  isEnvMetadata,
  mergeEnvEntries,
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

  it("parses .env syntax including export prefix, quotes, escapes, and comments", () => {
    const raw = [
      "# Production secrets",
      "",
      "OPENAI_API_KEY=sk-test-123",
      'export STRIPE_SECRET="rk_live_abc#123"',
      "PRIVATE_KEY=\"line1\\nline2\"",
      "SINGLE_QUOTED='hello world'",
      "EMPTY_VAL=",
    ].join("\n");

    expect(parseEnvText(raw)).toEqual([
      { key: "OPENAI_API_KEY", value: "sk-test-123" },
      { key: "STRIPE_SECRET", value: "rk_live_abc#123" },
      { key: "PRIVATE_KEY", value: "line1\nline2" },
      { key: "SINGLE_QUOTED", value: "hello world" },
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

  it("merges pasted env entries by updating existing keys and appending new ones", () => {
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
  });

  it("validates missing keys, invalid characters, and duplicate keys", () => {
    expect(envEntriesProblem([{ key: "", value: "" }])).toMatch(/at least one/i);
    expect(envEntriesProblem([{ key: "", value: "secret" }])).toMatch(/needs a key/i);
    expect(envEntriesProblem([{ key: "BAD KEY", value: "1" }])).toMatch(/Invalid variable key/);
    expect(
      envEntriesProblem([
        { key: "DUP", value: "1" },
        { key: "DUP", value: "2" },
      ]),
    ).toMatch(/Duplicate variable key: DUP/);
    expect(envEntriesProblem([{ key: "OK_KEY", value: "secret" }])).toBeUndefined();
  });
});
