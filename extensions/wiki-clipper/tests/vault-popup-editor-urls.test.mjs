import assert from "node:assert/strict";
import test from "node:test";
import { buildSavedUrls } from "../popup/editor-urls.ts";

test("replacing the primary URL removes the old primary URL while preserving additional URLs", () => {
  const result = buildSavedUrls(
    "https://new.example.com",
    "https://old.example.com",
    ["https://old.example.com", "https://extra.example.com"]
  );

  assert.deepEqual(result, [
    "https://new.example.com",
    "https://extra.example.com"
  ]);
});

test("clearing the primary URL removes the old primary URL while preserving additional URLs", () => {
  const result = buildSavedUrls("", "https://old.example.com", [
    "https://old.example.com",
    "https://extra.example.com"
  ]);

  assert.deepEqual(result, ["https://extra.example.com"]);
});

test("replacing the primary URL with an existing additional URL deduplicates the list", () => {
  const result = buildSavedUrls(
    "https://extra.example.com",
    "https://old.example.com",
    ["https://old.example.com", "https://extra.example.com", "https://other.example.com"]
  );

  assert.deepEqual(result, [
    "https://extra.example.com",
    "https://other.example.com"
  ]);
});

test("creating a new login uses the trimmed primary URL or an empty list", () => {
  assert.deepEqual(buildSavedUrls("  https://app.example.com  "), [
    "https://app.example.com"
  ]);
  assert.deepEqual(buildSavedUrls("   "), []);
});
