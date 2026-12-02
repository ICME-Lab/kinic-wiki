import assert from "node:assert/strict";
import test from "node:test";
import { parseHubRoutingMetadata, parseTagsJson } from "../hub-metadata.ts";

test("mixed-case tags keep order, last domain, and first unique jurisdiction", () => {
  let seed = 20261201;
  const next = (size) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % size;
  const caseMix = (word) => [...word].map((c) => next(7) < 3 ? c.toUpperCase() : c).join("");
  for (let run = 0; run < 200; run++) {
    const input = [];
    const plain = [];
    const jurisdictions = new Set();
    let domain = null;
    let isHubDataset = false;
    for (let i = next(50); i > 0; i--) {
      const code = ["jp", "eu", "global", "us"][next(4)];
      switch (next(7)) {
        case 0: input.push(null, false, { tag: "domain:ignored" }, 42, " "); break;
        case 1: input.push(caseMix("hub:dataset")); isHubDataset = true; break;
        case 2: input.push(caseMix("domain:") + " " + caseMix(code)); domain = code; break;
        case 3:
        case 4: input.push(caseMix("jurisdiction:") + " " + caseMix(code)); jurisdictions.add(code); break;
        default: {
          const tag = `Tag ${i}`;
          input.push(` ${tag}\t`);
          plain.push(tag);
        }
      }
    }
    const json = JSON.stringify(input);
    const { metadata } = parseHubRoutingMetadata(json);
    assert.deepEqual(metadata.tags, input.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean));
    assert.deepEqual(metadata.plainTags, plain);
    assert.deepEqual(metadata.jurisdictions, [...jurisdictions]);
    assert.equal(metadata.domain, domain);
    assert.equal(metadata.isHubDataset, isHubDataset);
  }
});

test("valid objects, malformed JSON, and empty guidance never turn negative hints into positive text", () => {
  for (const badTags of ["{", "null", "17", '"hub:dataset"', '{"domain":"privacy"}']) {
    assert.deepEqual(parseTagsJson(badTags), []);
  }
  for (const newline of ["\n", "\r\n", "\r"]) {
    for (let i = 0; i < 50; i++) {
      const keyword = `negative_${i}`;
      const json = JSON.stringify({ domain: " FALLBACK ", when_to_use: false, when_not_to_use: keyword, summary: "positive" });
      for (const [input, expected] of [
        [json, "positive"],
        [[ "{ malformed", "When to use:", `When NOT to use: ${keyword}`, "positive" ].join(newline), "{ malformed" + newline.repeat(3) + "positive"]
      ]) {
        const { metadata, positiveSummary } = parseHubRoutingMetadata('["DOMAIN:chosen"]', input);
        assert.equal(metadata.domain, "chosen");
        assert.equal(metadata.whenToUse, null);
        assert.equal(metadata.whenNotToUse, keyword);
        assert.equal(positiveSummary, expected);
      }
    }
  }
});

test("whitespace-only structured tags never overwrite values with empty strings or leak into plainTags", () => {
  const prefixes = ["domain", "jurisdiction", "source", "synced", "cadence"];
  const spaces = ["", " ", "   ", "\t"];
  const fallbackSummary = JSON.stringify({ domain: "fallback-domain", source: "fallback-source", last_synced_at: "2026-12-01" });
  for (const p of prefixes) {
    for (const s of spaces) {
      const { metadata } = parseHubRoutingMetadata(JSON.stringify([`${p}:${s}`]), fallbackSummary);
      assert.equal(metadata.plainTags.length, 0, `${p}:${JSON.stringify(s)} must not leak into plainTags`);
      assert.notEqual(metadata.domain, "");
      assert.notEqual(metadata.source, "");
      assert.notEqual(metadata.lastSyncedAt, "");
      assert.notEqual(metadata.cadence, "");
      assert.equal(metadata.domain, "fallback-domain");
      assert.equal(metadata.source, "fallback-source");
      assert.equal(metadata.lastSyncedAt, "2026-12-01");
    }
  }
  const { metadata: preserved } = parseHubRoutingMetadata(
    JSON.stringify(["domain:tax-jp", "domain:   ", "source:nta", "source:\t", "synced:2026-12-02", "synced:  ", "cadence:weekly", "cadence: "])
  );
  assert.equal(preserved.domain, "tax-jp");
  assert.equal(preserved.source, "nta");
  assert.equal(preserved.lastSyncedAt, "2026-12-02");
  assert.equal(preserved.cadence, "weekly");
  assert.deepEqual(preserved.plainTags, []);
});
