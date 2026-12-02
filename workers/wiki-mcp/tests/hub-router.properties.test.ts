import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { parseHubRoutingMetadata } from "@kinic/vfs-client-core/hub-metadata";
import {
  clearHubCatalogCache,
  routeAndQueryHub,
  selectHubCandidates,
  tokenizeMultilingual
} from "../src/hub-router.js";
import type { DatabaseSummary, QueryContext } from "../src/vfs.js";

function makeRng(seed = 20261202) {
  let s = seed >>> 0;
  return (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n);
}

const VOCAB = [
  "gdpr", "appi", "pdpa", "hono", "cloudflare", "workers", "middleware", "oauth", "jwt", "ssrf",
  "invoice", "tax", "deduction", "freelance", "icp", "canister", "sqlite", "fts5", "rust", "wasm",
  "確定申告", "青色申告", "基礎控除", "インボイス", "フリーランス", "住民税", "源泉徴収", "減価償却", "電子帳簿", "個人情報保護法"
];
const DOMAINS = ["privacy", "tax", "dev", "security", "web3"];

function naiveSelectHubCandidates(
  databases: readonly DatabaseSummary[],
  question: string,
  options: { domain?: string; preferredDatabaseIds?: string[]; maxCandidates?: number } = {}
) {
  const tokens = tokenizeMultilingual(question);
  if (!tokens.length) return [];
  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredIds = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const maxCandidates = options.maxCandidates === undefined ? 5 : Math.min(10, Math.max(1, Math.trunc(options.maxCandidates)));
  const scored = [];
  for (const database of databases) {
    if (database.status && database.status.toLowerCase() !== "active") continue;
    const { metadata, positiveSummary } = parseHubRoutingMetadata(database.tagsJson, database.llmSummary);
    if (domainFilter && metadata.domain?.toLowerCase() !== domainFilter) continue;
    const nameTokens = new Set(tokenizeMultilingual(database.name));
    const tagTokens = new Set(tokenizeMultilingual([metadata.domain ?? "", ...metadata.jurisdictions, ...metadata.plainTags].join(" ")));
    const bodyTokens = new Set(tokenizeMultilingual(`${database.description} ${positiveSummary ?? ""} ${metadata.whenToUse ?? ""}`));
    const negativeTokens = metadata.whenNotToUse ? new Set(tokenizeMultilingual(metadata.whenNotToUse)) : null;
    let score = 0;
    let pos = 0;
    for (const tok of tokens) {
      let ts = 0;
      if (nameTokens.has(tok)) ts += 6;
      if (tagTokens.has(tok)) ts += 5;
      if (bodyTokens.has(tok)) ts += 2.5;
      if (ts > 0) { score += ts; pos++; }
    }
    if (negativeTokens) for (const tok of tokens) if (negativeTokens.has(tok)) score -= 4;
    if (pos === 0 || score <= 0) continue;
    if (metadata.isHubDataset) score += 1.5;
    if (preferredIds.has(database.databaseId)) score += 3;
    score = Math.round(score * 100) / 100;
    if (score >= 3.5) scored.push({ database, metadata, score });
  }
  scored.sort((a, b) => b.score - a.score || a.database.databaseId.localeCompare(b.database.databaseId));
  return scored.slice(0, maxCandidates);
}

function genDatabases(count: number, rng: (n: number) => number): DatabaseSummary[] {
  const dbs: DatabaseSummary[] = [];
  for (let i = 0; i < count; i++) {
    const pick = () => VOCAB[rng(VOCAB.length)]!;
    const domain = DOMAINS[rng(DOMAINS.length)]!;
    const status = rng(12) === 0 ? "suspended" : "active";
    dbs.push({
      databaseId: `db_${String(i).padStart(4, "0")}`,
      name: `${pick()} ${pick()} Pack`,
      description: `Rules for ${pick()} ${pick()} and ${pick()}.`,
      llmSummary: `Summary: ${pick()} guide.\nWhen to use: ${pick()} ${pick()}\nWhen not to use: ${pick()}`,
      tagsJson: JSON.stringify([rng(5) > 0 ? "hub:dataset" : "misc", `domain:${domain}`, pick(), pick()]),
      status
    });
  }
  return dbs;
}

function makeCtx(task: string, paths: Array<[string, string]>): QueryContext {
  return {
    task,
    namespace: "/Knowledge",
    truncated: false,
    nodes: paths.map(([path, content]) => ({
      incomingLinks: [],
      outgoingLinks: [],
      node: { path, kind: "file", content, contentSize: content.length, etag: "e1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
    })),
    graphLinks: [],
    searchHits: [],
    evidence: []
  };
}

describe("hub-router property-based tests & formal invariants", () => {
  it("Property: inverted-index selectHubCandidates is bit-for-bit equivalent to naive scan across 150 random queries", () => {
    const rng = makeRng(42);
    const dbs = genDatabases(120, rng);
    for (let i = 0; i < 150; i++) {
      const q = Array.from({ length: 1 + rng(6) }, () => VOCAB[rng(VOCAB.length)]!).join(rng(2) ? " " : "と");
      const opts = {
        domain: rng(3) === 0 ? DOMAINS[rng(DOMAINS.length)] : undefined,
        preferredDatabaseIds: rng(3) === 0 ? [dbs[rng(dbs.length)]!.databaseId] : undefined,
        maxCandidates: 1 + rng(6)
      };
      const expected = naiveSelectHubCandidates(dbs, q, opts);
      const actual = selectHubCandidates(dbs, q, opts);
      expect(actual.map((x) => [x.database.databaseId, x.score])).toEqual(
        expected.map((x) => [x.database.databaseId, x.score])
      );
    }
  });

  it("Invariant: index-only first response triggers fallback for BOTH mixed-language and pure-Japanese queries", async () => {
    const jpDb: DatabaseSummary = {
      databaseId: "db_tax_jp",
      name: "日本の税金・確定申告 Pack",
      description: "基礎控除・インボイス・青色申告ルール",
      llmSummary: "When to use: 基礎控除 インボイス 確定申告",
      tagsJson: JSON.stringify(["hub:dataset", "domain:tax-jp", "基礎控除", "インボイス"]),
      status: "active"
    };
    const seenTasks: string[] = [];
    const res = await routeAndQueryHub(
      {},
      { question: "令和7年から基礎控除はいくらに引き上げられた？" },
      {
        listDatabases: async () => [jpDb],
        queryContext: async (_env, params) => {
          seenTasks.push(params.task);
          if (seenTasks.length === 1) {
            // Simulates real canister returning only /Knowledge/index.md on 0 search hits
            return makeCtx(params.task, [["/Knowledge/index.md", "# Index"]]);
          }
          return makeCtx(params.task, [["/Knowledge/jp/basic-deduction/rules.md", "基礎控除95万円"]]);
        }
      }
    );
    expect(seenTasks.length).toBe(2);
    expect(seenTasks[1]).toContain("基礎控除");
    expect(res.matched).toBe(true);
    expect(res.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/jp/basic-deduction/rules.md");
  });

  it("Invariant: failing fallback queryContext preserves succeeded first response instead of turning it into an error", async () => {
    const jpDb: DatabaseSummary = {
      databaseId: "db_tax_jp",
      name: "日本の税金・確定申告 Pack",
      description: "基礎控除・インボイス・青色申告ルール",
      llmSummary: "When to use: 基礎控除 インボイス",
      tagsJson: JSON.stringify(["hub:dataset", "domain:tax-jp", "基礎控除"]),
      status: "active"
    };
    let calls = 0;
    const res = await routeAndQueryHub(
      {},
      { question: "基礎控除について詳しく教えてください" },
      {
        listDatabases: async () => [jpDb],
        queryContext: async (_env, params) => {
          calls++;
          if (calls === 1) return makeCtx(params.task, [["/Knowledge/index.md", "# Index"]]);
          throw new Error("transient fallback timeout");
        }
      }
    );
    expect(calls).toBe(2);
    expect(res.matched).toBe(true);
    expect(res.reason).toBe("matched");
    expect(res.results[0]?.error).toBeNull();
    expect(res.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/index.md");
  });

  it("Property: node content clipping enforces per-node and total budgets without splitting UTF-16 surrogate pairs", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_emoji",
      name: "Emoji Unicode Pack",
      description: "Unicode surrogate safety test",
      llmSummary: "When to use: emoji unicode",
      tagsJson: JSON.stringify(["hub:dataset", "domain:dev", "emoji", "unicode"]),
      status: "active"
    };
    const bigEmoji = "🧾".repeat(5_000); // 10,000 UTF-16 code units, every char is a surrogate pair
    const res = await routeAndQueryHub(
      {},
      { question: "emoji unicode", budget_tokens: 1_000 },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, params) =>
          makeCtx(params.task, [
            ["/Knowledge/a.md", `a${bigEmoji}`],
            ["/Knowledge/b.md", bigEmoji]
          ])
      }
    );
    const nodes = res.results[0]?.context?.nodes ?? [];
    expect(res.results[0]?.context?.truncated).toBe(true);
    let total = 0;
    for (const n of nodes) {
      expect(n.content.length).toBeLessThanOrEqual(8_000);
      total += n.content.length;
      if (n.content.length > 0) {
        const lastCode = n.content.charCodeAt(n.content.length - 1);
        expect(lastCode < 0xd800 || lastCode > 0xdbff).toBe(true);
      }
    }
    expect(total).toBeLessThanOrEqual(4_000);
  });

  it("Benchmark: inverted-index selectHubCandidates is >100x faster than naive per-query scan on 1,000 DBs", () => {
    clearHubCatalogCache();
    const rng = makeRng(999);
    const topics = Array.from({ length: 200 }, (_, i) => i < VOCAB.length ? VOCAB[i]! : `topic${i}`);
    const dbs: DatabaseSummary[] = Array.from({ length: 1_000 }, (_, i) => {
      const pick = () => topics[rng(topics.length)]!;
      return {
        databaseId: `db_${String(i).padStart(4, "0")}`,
        name: `${pick()} ${pick()} Pack`,
        description: `Rules for ${pick()} ${pick()} and ${pick()}.`,
        llmSummary: `Summary: ${pick()} guide.\nWhen to use: ${pick()} ${pick()}\nWhen not to use: ${pick()}`,
        tagsJson: JSON.stringify(["hub:dataset", `domain:${DOMAINS[rng(DOMAINS.length)]!}`, pick(), pick()]),
        status: "active"
      };
    });
    const queries = Array.from({ length: 200 }, () => `${topics[rng(topics.length)]!} ${topics[rng(topics.length)]!} ${topics[rng(topics.length)]!}`);

    // Warm up JIT & L1 index
    for (let i = 0; i < 20; i++) selectHubCandidates(dbs, queries[i]!);
    naiveSelectHubCandidates(dbs, queries[0]!);

    const t0 = performance.now();
    for (const q of queries) naiveSelectHubCandidates(dbs, q);
    const naiveMs = performance.now() - t0;

    const t1 = performance.now();
    for (const q of queries) selectHubCandidates(dbs, q);
    const indexedMs = performance.now() - t1;

    const speedup = naiveMs / Math.max(indexedMs, 0.001);
    console.log(JSON.stringify({ event: "hub_router_benchmark", dbs: 1000, queries: 200, naiveMs: +naiveMs.toFixed(2), indexedMs: +indexedMs.toFixed(2), speedup: `${speedup.toFixed(1)}x` }));
    expect(speedup).toBeGreaterThan(100);
  });
});
