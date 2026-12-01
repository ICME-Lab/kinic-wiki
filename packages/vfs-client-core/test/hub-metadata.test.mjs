import assert from "node:assert/strict";
import test from "node:test";
import { compareHubListings, parseHubRoutingMetadata, parseTagsJson } from "../hub-metadata.ts";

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

test("listing prices sort numerically across the Nat64 range and malformed prices sort last", () => {
  const values = ["0", "00", "9", "010", "9007199254740992", "18446744073709551615", "bad"];
  const prices = values.map((priceE8s, i) => ({ priceE8s, listingId: `listing-${i}` }));
  for (const [i, a] of prices.entries()) {
    for (const [j, b] of prices.entries()) {
      assert.equal(Math.sign(compareHubListings(a, b)), Math.sign(i - j));
    }
  }
});
