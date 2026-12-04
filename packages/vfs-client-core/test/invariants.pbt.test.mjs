import assert from "node:assert/strict";
import test from "node:test";
import { splitMarkdownFrontmatter } from "../markdown-frontmatter.ts";
import { secretKeyFromPkcs8Der, secretKeyFromPkcs8Pem } from "../pkcs8-secp256k1.ts";
import { normalizeSearchHit } from "../search-normalizer.ts";

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function derWrap(tag, payload) {
  const len = payload.length;
  const header =
    len < 0x80
      ? [tag, len]
      : len < 0x100
        ? [tag, 0x81, len]
        : [tag, 0x82, (len >> 8) & 0xff, len & 0xff];
  const out = new Uint8Array(header.length + len);
  out.set(header, 0);
  out.set(payload, header.length);
  return out;
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function buildValidPkcs8Secp256k1Der(secret32) {
  const version = Uint8Array.from([0x02, 0x01, 0x00]);
  const algId = derWrap(
    0x30,
    Uint8Array.from([
      0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
      0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x0a
    ])
  );
  const ecInner = derWrap(
    0x30,
    concatBytes(Uint8Array.from([0x02, 0x01, 0x01]), derWrap(0x04, secret32))
  );
  const pkOctet = derWrap(0x04, ecInner);
  return derWrap(0x30, concatBytes(version, algId, pkOctet));
}

test("PBT: PKCS#8 secp256k1 DER round-trip and negative 32-bit length hardening", () => {
  const rng = makeRng(0x5eed1234);

  // Explicit counterexample #1: 4-byte DER length with MSB=1 (signed 32-bit overflow in `<<`)
  for (const msb of [0x80, 0x81, 0xfe, 0xff]) {
    const malicious = Uint8Array.from([0x30, 0x84, msb, 0x00, 0x00, 0x00, 0x00, 0x00]);
    assert.throws(() => secretKeyFromPkcs8Der(malicious), /DER node length exceeds input/);
  }

  for (let i = 0; i < 200; i += 1) {
    const secret = new Uint8Array(32);
    for (let j = 0; j < 32; j += 1) secret[j] = Math.floor(rng() * 256);
    const der = buildValidPkcs8Secp256k1Der(secret);
    const extracted = secretKeyFromPkcs8Der(der);
    assert.deepEqual(extracted, secret);

    const b64 = Buffer.from(der).toString("base64");
    const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
    assert.deepEqual(secretKeyFromPkcs8Pem(pem), secret);

    // Truncated DER must always throw cleanly without hanging
    const cut = Math.floor(rng() * der.length);
    assert.throws(() => secretKeyFromPkcs8Der(der.subarray(0, cut)));
  }

  // Reject non-secp256k1 curve (P-256), missing curve parameter, and raw OID bytes smuggled inside another field
  const sampleSecret = new Uint8Array(32).fill(0x42);
  const ecInner = derWrap(0x30, concatBytes(Uint8Array.from([0x02, 0x01, 0x01]), derWrap(0x04, sampleSecret)));
  const pkOctet = derWrap(0x04, ecInner);
  const version = Uint8Array.from([0x02, 0x01, 0x00]);
  const p256Alg = derWrap(
    0x30,
    Uint8Array.from([
      0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
      0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07
    ])
  );
  const missingCurveAlg = derWrap(
    0x30,
    Uint8Array.from([0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01])
  );
  const smuggledOidAlg = derWrap(
    0x30,
    concatBytes(
      Uint8Array.from([0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]),
      derWrap(0x04, Uint8Array.from([0x06, 0x05, 0x2b, 0x81, 0x04, 0x00, 0x0a]))
    )
  );
  for (const badAlg of [p256Alg, missingCurveAlg, smuggledOidAlg]) {
    const badDer = derWrap(0x30, concatBytes(version, badAlg, pkOctet));
    assert.throws(() => secretKeyFromPkcs8Der(badDer), /must use secp256k1/);
  }

  // Arbitrary fuzz bytes must never hang or return a non-32-byte key
  for (let i = 0; i < 300; i += 1) {
    const len = Math.floor(rng() * 96);
    const bytes = new Uint8Array(len);
    for (let j = 0; j < len; j += 1) bytes[j] = Math.floor(rng() * 256);
    let key = null;
    try {
      key = secretKeyFromPkcs8Der(bytes);
    } catch (err) {
      assert.ok(err instanceof Error);
    }
    if (key !== null) {
      assert.equal(key.length, 32);
    }
  }
});

test("PBT: splitMarkdownFrontmatter preserves single-char quotes, CRLF, and exact body slice", () => {
  // Explicit counterexample #3: single-character quote values and CRLF line endings
  const singleQuoteDoc = "---\r\na: '\r\nb: \"\r\nc: 'it''s'\r\n---\r\nHello\r\n";
  const parsed = splitMarkdownFrontmatter(singleQuoteDoc);
  assert.ok(parsed);
  assert.deepEqual(parsed.fields, [
    { key: "a", value: "'" },
    { key: "b", value: "\"" },
    { key: "c", value: "it's" }
  ]);
  assert.equal(parsed.body, "Hello\r\n");
  assert.ok(singleQuoteDoc.endsWith(parsed.body));

  // Regression: CRLF frontmatter + unclosed code fence preserves exact suffix offset (draft.length - body.length)
  const crlfFenceDoc = "---\r\ntitle: Draft\r\n---\r\n\r\nIntro\r\n```ts\r\nconst x = 1;\r\n";
  const fenceParsed = splitMarkdownFrontmatter(crlfFenceDoc);
  assert.ok(fenceParsed);
  assert.ok(crlfFenceDoc.endsWith(fenceParsed.body));
  const fenceLineStart = fenceParsed.body.indexOf("```ts");
  const insertOffset = crlfFenceDoc.length - fenceParsed.body.length + fenceLineStart;
  assert.equal(crlfFenceDoc.slice(insertOffset, insertOffset + 5), "```ts");

  const rng = makeRng(0xbeefcafe);
  const alphabet = "abcXYZ012_- '日本語";
  for (let i = 0; i < 200; i += 1) {
    const valLen = 1 + Math.floor(rng() * 24);
    let rawVal = "";
    for (let j = 0; j < valLen; j += 1) {
      rawVal += alphabet[Math.floor(rng() * alphabet.length)];
    }
    const eol = rng() < 0.5 ? "\n" : "\r\n";
    const quoted = `'${rawVal.replace(/'/g, "''")}'`;
    const body = `line1-${i}${eol}line2-${i}${eol}`;
    const doc = `---${eol}title: ${quoted}${eol}---${eol}${body}`;
    const res = splitMarkdownFrontmatter(doc);
    assert.ok(res);
    assert.equal(res.fields.find((f) => f.key === "title")?.value, rawVal);
    assert.equal(res.body, body);
    assert.ok(doc.endsWith(res.body));
  }
});

test("PBT: normalizeSearchHit preserves all Candid variant invariants", () => {
  const rng = makeRng(0x13579bdf);
  const kinds = [
    [{ Folder: null }, "folder"],
    [{ Source: null }, "source"],
    [{ File: null }, "file"]
  ];
  for (let i = 0; i < 150; i += 1) {
    const [rawKind, expectedKind] = kinds[Math.floor(rng() * kinds.length)];
    const hasSnippet = rng() < 0.5;
    const hasPreview = rng() < 0.5;
    const isPathPreview = rng() < 0.5;
    const hit = normalizeSearchHit({
      path: `/Knowledge/doc-${i}.md`,
      kind: rawKind,
      snippet: hasSnippet ? [`snip-${i}`] : [],
      preview: hasPreview
        ? [
            {
              field: isPathPreview ? { Path: null } : { Content: null },
              char_offset: i,
              match_reason: "fts",
              excerpt: [`ex-${i}`]
            }
          ]
        : [],
      score: i * 0.5,
      match_reasons: ["fts"]
    });
    assert.equal(hit.kind, expectedKind);
    assert.equal(hit.snippet, hasSnippet ? `snip-${i}` : null);
    assert.equal(hit.preview ? hit.preview.field : null, hasPreview ? (isPathPreview ? "path" : "content") : null);
  }
});
