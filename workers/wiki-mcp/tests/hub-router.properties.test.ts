import { describe, expect, it, vi } from "vitest";
import {
  MAX_HUB_NODE_CONTENT_CHARS,
  routeAndQueryHub,
  selectHubCandidates,
  tokenizeMultilingual
} from "../src/hub-router.js";
import type { DatabaseSummary, QueryContext } from "../src/vfs.js";

// Deterministic PRNG (Mulberry32) for reproducible property-based tests.
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

function shuffle<T>(rng: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const KATAKANA_TERMS = ["インボイス", "フリーランス", "プライバシー", "セキュリティ", "コンプライアンス", "トークン"];
const HAN_TERMS = ["制度", "確定申告", "個人情報保護法", "契約書", "監査基準", "労働基準法"];
const ASCII_TERMS = ["gdpr", "appi", "owasp", "oauth", "mcp", "stripe", "canister", "rust", "tax", "audit"];
const STOP_ONLY = ["a", "the", "is", "how", "what", "please", "hello", "thanks", "good", "morning"];

function makeDb(id: string, posTerms: string[], negTerms: string[], domain: string): DatabaseSummary {
  return {
    databaseId: id,
    name: `${posTerms[0] ?? "Pack"} ${domain} Dataset`,
    description: `Curated reference covering ${posTerms.join(" ")}.`,
    llmSummary: `Summary: Covers ${posTerms.join(", ")}.\nWhen to use: Questions about ${posTerms.join(", ")}.\nWhen not to use: ${negTerms.join(", ")}.`,
    tagsJson: JSON.stringify(["hub:dataset", `domain:${domain}`, ...posTerms]),
    status: "active"
  };
}

describe("hub-router property-based tests & formal invariants", () => {
  it("Property 1 (Japanese compound regression): Katakana+Han compounds always yield both constituent terms", () => {
    const rng = createRng(20261201);
    for (let i = 0; i < 300; i++) {
      const kata = pick(rng, KATAKANA_TERMS);
      const han = pick(rng, HAN_TERMS);
      const ascii = pick(rng, ASCII_TERMS);
      const tokens = tokenizeMultilingual(`${ascii}の${kata}${han}について`);

      expect(tokens).toContain(kata);
      expect(tokens).toContain(han);
      expect(tokens).toContain(ascii);
      expect(tokens.length).toBeLessThanOrEqual(48);
      expect(new Set(tokens).size).toBe(tokens.length);
    }
  });

  it("Property 2 (Query commutativity invariant): permuting query token order never changes ranking or scores", () => {
    const rng = createRng(42);
    const dbs = [
      makeDb("db_1", ["gdpr", "appi", "breach"], ["tax", "invoice"], "privacy"),
      makeDb("db_2", ["tax", "invoice", "確定申告"], ["gdpr", "breach"], "tax-jp"),
      makeDb("db_3", ["mcp", "oauth", "owasp"], ["tax", "gdpr"], "security")
    ];

    for (let i = 0; i < 200; i++) {
      const words = [
        pick(rng, ASCII_TERMS),
        pick(rng, ASCII_TERMS),
        pick(rng, ASCII_TERMS),
        pick(rng, KATAKANA_TERMS)
      ];
      const base = selectHubCandidates(dbs, words.join(" ")).map((c) => [c.database.databaseId, c.score]);
      const permuted = selectHubCandidates(dbs, shuffle(rng, words).join(" ")).map((c) => [c.database.databaseId, c.score]);
      expect(permuted).toEqual(base);
    }
  });

  it("Property 3 (Database permutation invariance & deterministic total order): shuffling input DBs preserves output", () => {
    const rng = createRng(1337);
    const dbs = Array.from({ length: 12 }, (_, idx) =>
      makeDb(
        `db_${idx.toString().padStart(2, "0")}`,
        [ASCII_TERMS[idx % ASCII_TERMS.length]!, ASCII_TERMS[(idx + 3) % ASCII_TERMS.length]!],
        [ASCII_TERMS[(idx + 5) % ASCII_TERMS.length]!],
        idx % 2 === 0 ? "privacy" : "security"
      )
    );

    for (let i = 0; i < 200; i++) {
      const q = `${pick(rng, ASCII_TERMS)} ${pick(rng, ASCII_TERMS)}`;
      const baseline = selectHubCandidates(dbs, q).map((c) => [c.database.databaseId, c.score]);
      const shuffled = selectHubCandidates(shuffle(rng, dbs), q).map((c) => [c.database.databaseId, c.score]);
      expect(shuffled).toEqual(baseline);
      for (const [, score] of shuffled) {
        expect(Number(score)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("Property 4 (When-not-to-use non-pollution invariant): negative-only terms never produce a positive match", () => {
    const rng = createRng(9001);
    for (let i = 0; i < 100; i++) {
      const negOnly = `forbidden_term_${i}`;
      const db = makeDb(`db_neg_${i}`, ["gdpr", "privacy"], [negOnly], "privacy");
      const hits = selectHubCandidates([db], `${negOnly} ${pick(rng, STOP_ONLY)}`);
      expect(hits).toEqual([]);
    }
  });

  it("Property 5 (Bounded output & truncated equivalence): every node <= MAX_HUB_NODE_CONTENT_CHARS", async () => {
    const rng = createRng(777);
    const db = makeDb("db_size", ["gdpr", "privacy", "breach"], ["tax"], "privacy");

    for (let i = 0; i < 60; i++) {
      const lengths = [
        Math.floor(rng() * 15_000),
        Math.floor(rng() * 15_000)
      ];
      const upstreamTruncated = rng() > 0.5;
      const expectedTruncated = upstreamTruncated || lengths.some((len) => len > MAX_HUB_NODE_CONTENT_CHARS);

      const result = await routeAndQueryHub(
        {},
        { question: "gdpr privacy breach", max_databases: 1 },
        {
          listDatabases: async () => [db],
          queryContext: async (): Promise<QueryContext> => ({
            task: "gdpr privacy breach",
            namespace: "/Knowledge",
            truncated: upstreamTruncated,
            nodes: lengths.map((len, idx) => ({
              node: {
                path: `/Knowledge/n${idx}.md`,
                kind: "file",
                content: "x".repeat(len),
                contentSize: len,
                createdAt: "0",
                updatedAt: "0",
                etag: `e${idx}`,
                metadataJson: "{}"
              },
              incomingLinks: [],
              outgoingLinks: []
            })),
            graphLinks: [],
            evidence: [],
            searchHits: []
          })
        }
      );

      expect(result.matched).toBe(true);
      const ctx = result.results[0]!.context!;
      expect(ctx.truncated).toBe(expectedTruncated);
      for (const node of ctx.nodes) {
        expect(node.content.length).toBeLessThanOrEqual(MAX_HUB_NODE_CONTENT_CHARS);
      }
    }
  });

  it("Property 6 (Noise guard safety): stop-word-only queries never call queryContext", async () => {
    const rng = createRng(555);
    const dbs = [makeDb("db_p", ["gdpr", "privacy"], ["tax"], "privacy")];
    const queryContextMock = vi.fn();

    for (let i = 0; i < 50; i++) {
      const q = Array.from({ length: 4 }, () => pick(rng, STOP_ONLY)).join(" ");
      const res = await routeAndQueryHub({}, { question: q }, { listDatabases: async () => dbs, queryContext: queryContextMock });
      expect(res.matched).toBe(false);
    }
    expect(queryContextMock).not.toHaveBeenCalled();
  });

  it("Benchmark: inverted index + WeakMap cache achieves >20x speedup over naive per-query scan on 1,000 DBs", () => {
    const dbs: DatabaseSummary[] = Array.from({ length: 1_000 }, (_, i) =>
      makeDb(
        `db_${i}`,
        [`topic_${i}`, i % 200 === 0 ? "gdpr" : `domain_kw_${i}`],
        [`neg_${i}`],
        `dom_${i % 25}`
      )
    );
    const queries = Array.from({ length: 200 }, (_, i) => `gdpr topic_${(i * 7) % 1_000} details`);

    // Baseline: naive scan (re-parse JSON + NFKC + lowercase + includes across all 1,000 DBs per query).
    const naiveStart = performance.now();
    for (const q of queries) {
      const toks = tokenizeMultilingual(q);
      for (const db of dbs) {
        const tags = (JSON.parse(db.tagsJson) as string[]).join(" ");
        const hay = `${db.name} ${tags} ${db.llmSummary ?? ""} ${db.description}`.normalize("NFKC").toLowerCase();
        let score = 0;
        for (const t of toks) if (hay.includes(t)) score += 1;
        void score;
      }
    }
    const naiveMs = performance.now() - naiveStart;

    // Warm the index once (amortized across queries on the same DB list), then run 200 queries.
    selectHubCandidates(dbs, queries[0]!);
    const fastStart = performance.now();
    for (const q of queries) {
      const hits = selectHubCandidates(dbs, q);
      expect(hits.length).toBeGreaterThan(0);
    }
    const fastMs = performance.now() - fastStart;

    const speedup = naiveMs / Math.max(fastMs, 0.01);
    console.log(JSON.stringify({ event: "hub_router_benchmark", dbs: 1000, queries: 200, naiveMs: +naiveMs.toFixed(2), fastMs: +fastMs.toFixed(2), speedup: `${speedup.toFixed(1)}x` }));
    expect(speedup).toBeGreaterThan(20);
  });
});
