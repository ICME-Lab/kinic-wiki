import { describe, expect, it } from "vitest";
import {
  buildCredentialMetadata,
  createDomainIndex,
  credentialLogins,
  extractDomains,
  matchesDomain,
  normalizeDomain,
  normalizeTags,
  parseCredential,
  serializeCredential,
  truncateMetadataText,
} from "../src/credential.ts";

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomString(rng: () => number, alphabet: string, maxLen: number): string {
  const len = Math.floor(rng() * (maxLen + 1));
  let out = "";
  for (let i = 0; i < len; i++) {
    out += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return out;
}

describe("vault-crypto credential & domain property-based invariants", () => {
  it("I-8a: normalizeDomain is idempotent for all valid inputs", () => {
    const rng = mulberry32(0x20261130);
    const corpus = [
      "example.com",
      "example.com.",
      "example.com..",
      "example.com...",
      "https://Sub.Example.COM:8443/path?q=1",
      "http://localhost:3000",
      "https://[::1]:8080/",
      "127.0.0.1",
      "co.jp",
      "co.jp.",
      "co.jp..",
      "javascript:alert(1)",
      "data:text/html,hi",
      "android://com.example.app",
      "a..b.example.com",
      ".example.com",
    ];
    for (const sample of corpus) {
      const once = normalizeDomain(sample);
      if (once !== null) {
        expect(normalizeDomain(once)).toBe(once);
      }
    }
    const labels = ["a", "sub", "example", "com", "co", "jp", "127", "0", "1", "0x7f", "0x1", "0x", "0177", "xn--b", "", "."];
    const schemes = ["", "https://", "http://", "android://", "javascript:"];
    for (let i = 0; i < 600; i++) {
      const scheme = schemes[Math.floor(rng() * schemes.length)];
      const parts = Array.from(
        { length: 1 + Math.floor(rng() * 5) },
        () => labels[Math.floor(rng() * labels.length)],
      );
      const raw = scheme + parts.join(".");
      const once = normalizeDomain(raw);
      if (once !== null) {
        expect(normalizeDomain(once)).toBe(once);
        expect(normalizeDomain(`https://${once}`)).toBe(once);
        expect(once).toBe(once.toLowerCase());
        expect(once.endsWith(".")).toBe(false);
      }
      // Fast-path parity: bare host without scheme must match `https://${raw}` identically.
      if (scheme === "" && !raw.includes(":")) {
        expect(normalizeDomain(raw), `scheme parity for ${raw}`).toBe(normalizeDomain(`https://${raw}`));
      }
    }
  });

  it("I-8b: matchesDomain is reflexive, rejects public suffixes as wildcard parents, and never matches unrelated suffixes", () => {
    const rng = mulberry32(0xdecafbad);
    const tlds = ["com", "org", "net", "io", "dev"];
    const publicSuffixes = ["co.jp", "co.uk", "github.io", "icp0.io", "vercel.app", "pages.dev"];

    for (let i = 0; i < 200; i++) {
      const label = randomString(rng, "abcdefghijklmnopqrstuvwxyz0123456789", 10) || "site";
      const tld = tlds[Math.floor(rng() * tlds.length)];
      const domain = `${label}.${tld}`;
      // Reflexive
      expect(matchesDomain([domain], `https://${domain}/login`)).toBe(true);
      // Subdomain match is opt-in only (exact host match by default)
      expect(matchesDomain([domain], `https://auth.${domain}/login`)).toBe(false);
      expect(
        matchesDomain([domain], `https://auth.${domain}/login`, { allowSubdomains: true }),
      ).toBe(true);
      // Non-boundary suffix must NOT match
      expect(matchesDomain([domain], `https://evil${domain}/login`)).toBe(false);
      // Subdomain stored must NOT match parent
      expect(matchesDomain([`auth.${domain}`], `https://${domain}/login`)).toBe(false);
    }

    for (const suffix of publicSuffixes) {
      expect(matchesDomain([suffix], `https://victim.${suffix}`)).toBe(false);
      expect(matchesDomain([`${suffix}.`], `https://victim.${suffix}`)).toBe(false);
    }
  });

  it("I-8c: truncateMetadataText never leaves lone surrogates and respects UTF-16 length limit", () => {
    const rng = mulberry32(0x1337c0de);
    const chunks = ["a", "Z", "日本語", "🗝", "🔐", "👨‍👩‍👧‍👦", "\uD800", "\uDFFF"];
    for (let i = 0; i < 300; i++) {
      const text = Array.from(
        { length: Math.floor(rng() * 30) },
        () => chunks[Math.floor(rng() * chunks.length)],
      ).join("");
      const limit = Math.floor(rng() * 40);
      const out = truncateMetadataText(text, limit);
      expect(out.length).toBeLessThanOrEqual(limit);
      // Well-formed UTF-16 check (no lone surrogates)
      expect(new TextDecoder().decode(new TextEncoder().encode(out))).toBe(out);
    }
  });

  it("I-8d: serializeCredential -> parseCredential round-trip preserves logins, tags, and domains", () => {
    const rng = mulberry32(0x5eed1234);
    for (let i = 0; i < 100; i++) {
      const label = randomString(rng, "abcXYZ0123 -_", 20);
      const username = randomString(rng, "abc012@._-", 20);
      const password = randomString(rng, "abcXYZ012!@#$%", 24);
      const url = `https://s${i}.example.com/login`;
      const extraUrl = `https://app${i}.example.org/signin`;
      const additionalLogins =
        i % 2 === 0
          ? [{ username: `alt${i}`, password: `pw${i}`, URL: `https://alt${i}.example.net` }]
          : [];
      const tags = normalizeTags(["Work", "work", `tag-${i % 5}`, "  "]);

      const serialized = serializeCredential({
        label,
        username,
        password,
        URL: url,
        urls: [url, extraUrl],
        additionalLogins,
        totp: i % 3 === 0 ? "JBSWY3DPEHPK3PXP" : "",
        notes: `note-${i}`,
        favorite: i % 2 === 0,
        tags,
      });
      const parsed = parseCredential(serialized);
      expect(parsed.username).toBe(username);
      expect(parsed.password).toBe(password);
      expect(parsed.URL).toBe(url);
      expect(parsed.tags).toEqual(tags);
      expect(credentialLogins(parsed).length).toBe(1 + additionalLogins.length);

      const meta = buildCredentialMetadata(label, parsed);
      expect(meta.domains).toEqual(
        extractDomains(credentialLogins(parsed).flatMap((login) => login.urls)),
      );
      expect(meta.tags!.length).toBeLessThanOrEqual(32);
    }
  });

  it("I-8e (Differential PBT): createDomainIndex.match is 100% equivalent to linear matchesDomain scan", () => {
    const rng = mulberry32(0x42424242);
    const pool = [
      "github.com",
      "gist.github.com",
      "api.github.com",
      "example.com",
      "a.b.example.com",
      "co.jp",
      "bank.co.jp",
      "icp0.io",
      "canister.icp0.io",
      "localhost",
      "127.0.0.1",
      "https://Sub.Example.org/login",
      "invalid host",
    ];
    const items = Array.from({ length: 80 }, (_, id) => ({
      id,
      domains: Array.from(
        { length: Math.floor(rng() * 4) },
        () => pool[Math.floor(rng() * pool.length)]!,
      ),
    }));
    const index = createDomainIndex(items, (item) => item.domains);

    const queries = [
      ...pool,
      "https://deep.a.b.example.com/path",
      "https://sub.bank.co.jp/",
      "https://sub.canister.icp0.io/",
      "https://evilgithub.com/",
      "javascript:alert(1)",
      "",
    ];
    for (const q of queries) {
      const expected = items.filter((item) => matchesDomain(item.domains, q));
      const actual = index.match(q);
      expect(actual).toEqual(expected);
    }
  });
});
