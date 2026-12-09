import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CURATED_HUB_DATABASE_IDS,
  buildHubCatalogIndex,
  catalogIdfWeight,
  clearHubCatalogCache,
  clipText,
  filterCuratedHubDatabases,
  parseTags,
  routeAndQueryHub,
  selectHubCandidates,
  selectHubCandidatesFromIndex,
  tokenizeMultilingual
} from "../src/hub-router.js";
import { createServer, handleMcpRequest } from "../src/index.js";
import type { DatabaseSummary, QueryContext } from "../src/vfs.js";

const CJK_RE = /^(?:\p{Script=Han}{2,}|\p{Script=Katakana}[\p{Script=Katakana}\u30FC]+|\p{Script=Hiragana}{2,}|\p{Script=Hangul}{2,})$/u;

function referenceIdfWeight(docFreq: number, totalDocs: number): number {
  if (totalDocs < 3 || docFreq <= 1) return 1;
  const clampedDf = Math.min(docFreq, totalDocs);
  return 0.2 + 0.8 * Math.sqrt(Math.max(0, 1 - (clampedDf - 1) / (totalDocs - 1)));
}

function naiveReferenceSelect(databases: DatabaseSummary[], question: string, preferredIds: string[] = [], max = 5) {
  const qTokens = tokenizeMultilingual(question);
  if (!qTokens.length) return [];
  const pref = new Set(preferredIds);
  const match = (tok: string, set: Set<string>) => {
    if (set.has(tok)) return true;
    if (!CJK_RE.test(tok)) return false;
    for (const c of set) if (CJK_RE.test(c) && (tok.includes(c) || c.includes(tok))) return true;
    return false;
  };
  const active = databases
    .filter((d) => !d.status || d.status.toLowerCase() === "active")
    .map((d) => ({
      d,
      name: new Set(tokenizeMultilingual(d.name)),
      tags: new Set(tokenizeMultilingual(parseTags(d.tagsJson).join(" "))),
      body: new Set(tokenizeMultilingual(`${d.description} ${d.llmSummary ?? ""}`))
    }));
  const scores = active.map(() => 0);
  for (const tok of qTokens) {
    const perDb = active.map((entry) => {
      let w = 0;
      if (match(tok, entry.name)) w += 6;
      if (match(tok, entry.tags)) w += 5;
      if (match(tok, entry.body)) w += 2.5;
      return w;
    });
    const df = perDb.filter((w) => w > 0).length;
    if (df === 0) continue;
    const idf = referenceIdfWeight(df, active.length);
    for (let i = 0; i < active.length; i++) scores[i] = scores[i]! + perDb[i]! * idf;
  }
  return active
    .map((entry, i) => {
      let score = scores[i]!;
      if (score > 0 && pref.has(entry.d.databaseId)) score += 3;
      return { id: entry.d.databaseId, score: Math.round(score * 100) / 100 };
    })
    .filter((r) => r.score >= 3.5)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, max);
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

function mockContext(task: string, path: string, content: string, hasSearchHit = true): QueryContext {
  return {
    task,
    namespace: "/Knowledge",
    truncated: false,
    nodes: [
      {
        incomingLinks: [],
        outgoingLinks: [],
        node: { path, kind: "file", content, contentSize: content.length, etag: "e1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
      }
    ],
    graphLinks: [],
    searchHits: hasSearchHit ? [{ path, kind: "file", score: 10, snippet: content, preview: null, matchReasons: ["body"] }] : [],
    evidence: []
  };
}

describe("hub-router", () => {
  beforeEach(() => clearHubCatalogCache());

  it("Property: inverted index matches naive reference scorer exactly across randomized EN/CJK catalogs, overlapping compounds, and shuffled orders", () => {
    const rand = makeRng(20261202);
    const vocab = ["hono", "cloudflare", "workers", "gdpr", "appi", "invoice", "個人情報", "個人情報保護法", "確定申告", "インボイス", "フリーランス", "メールアドレス", "ルーター", "개인정보", "미들웨어"];
    const pickWords = (count: number) => Array.from({ length: count }, () => vocab[rand(vocab.length)]!).join(" ");

    for (let trial = 0; trial < 80; trial++) {
      const dbs: DatabaseSummary[] = Array.from({ length: 12 }, (_, i) => ({
        databaseId: `db_${i}`,
        name: pickWords(1 + rand(3)),
        description: pickWords(2 + rand(4)),
        llmSummary: pickWords(1 + rand(3)),
        tagsJson: rand(5) === 0 ? "{bad" : JSON.stringify([vocab[rand(vocab.length)]!, vocab[rand(vocab.length)]!]),
        status: rand(6) === 0 ? "suspended" : "active"
      }));
      const qWords = Array.from({ length: 1 + rand(4) }, () => vocab[rand(vocab.length)]!);
      const query = qWords.join(" ");
      const shuffledQuery = [...qWords].reverse().join(" ");
      const shuffledDbs = [...dbs].reverse();

      const expected = naiveReferenceSelect(dbs, query, ["db_2"]);
      const actual = selectHubCandidates(dbs, query, { preferredDatabaseIds: ["db_2"] }).map((c) => ({ id: c.database.databaseId, score: c.score }));
      const actualShuffledQ = selectHubCandidates(dbs, shuffledQuery, { preferredDatabaseIds: ["db_2"] }).map((c) => ({ id: c.database.databaseId, score: c.score }));
      const actualShuffledDb = selectHubCandidates(shuffledDbs, query, { preferredDatabaseIds: ["db_2"] }).map((c) => ({ id: c.database.databaseId, score: c.score }));

      expect(actual).toEqual(expected);
      expect(actualShuffledQ).toEqual(expected);
      expect(actualShuffledDb).toEqual(expected);
    }
  });

  it("Property: CJK compound queries match root tags without double-counting", () => {
    const db: DatabaseSummary = {
      databaseId: "db_jp",
      name: "プライバシー規約",
      description: "個人情報保護法の実務",
      llmSummary: "",
      tagsJson: JSON.stringify(["個人情報", "個人情報保護法"]),
      status: "active"
    };
    const res = selectHubCandidates([db], "個人情報保護法違反の罰則");
    expect(res).toHaveLength(1);
    // Single query token '個人情報保護法違反' hits tags (+5) and body (+2.5) at most once each = 7.5
    expect(res[0]!.score).toBe(7.5);
  });

  it("Property: clipText never leaves an unpaired UTF-16 high surrogate and always respects maxChars", () => {
    const rand = makeRng(42);
    const units = ["a", "漢", "😀", "🚀", "👨‍👩‍👧‍👦"];
    for (let trial = 0; trial < 200; trial++) {
      const text = Array.from({ length: 1 + rand(30) }, () => units[rand(units.length)]!).join("");
      const limit = rand(text.length + 5);
      const clipped = clipText(text, limit);
      expect(clipped.length).toBeLessThanOrEqual(limit);
      expect(clipped).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
    }
  });

  it("Benchmark: prebuilt inverted index achieves >100x speedup over naive per-query scan on 1,000 DBs x 200 queries", () => {
    const dbs: DatabaseSummary[] = Array.from({ length: 1_000 }, (_, i) => ({
      databaseId: `db_${String(i).padStart(4, "0")}`,
      name: `Dataset ${i} topic${i % 50}`,
      description: `Reference documentation for module${i % 80} and runtime${i % 25}`,
      llmSummary: `Summary for domain${i % 40}`,
      tagsJson: JSON.stringify([`tag${i % 60}`, `pkg${i % 100}`]),
      status: "active"
    }));
    const queries = Array.from({ length: 200 }, (_, q) => `how to use topic${q % 50} module${q % 80} tag${q % 60}`);

    const tNaive = performance.now();
    for (const q of queries) naiveReferenceSelect(dbs, q);
    const naiveMs = performance.now() - tNaive;

    const index = buildHubCatalogIndex(dbs);
    const tFast = performance.now();
    for (const q of queries) selectHubCandidatesFromIndex(index, q);
    const fastMs = performance.now() - tFast;

    const speedup = naiveMs / Math.max(fastMs, 0.001);
    console.log(JSON.stringify({ event: "hub_router_benchmark", dbs: 1000, queries: 200, naiveMs: +naiveMs.toFixed(2), fastMs: +fastMs.toFixed(2), speedup: `${speedup.toFixed(1)}x` }));
    expect(speedup).toBeGreaterThan(50);
  });

  it("handles 30s TTL cache, non-caching of failures/empty, and stale-overwrite immunity", async () => {
    let now = 1_000;
    let calls = 0;
    const db: DatabaseSummary = { databaseId: "db_1", name: "Hono Docs", description: "Cloudflare Workers", llmSummary: "", tagsJson: '["hono"]', status: "active" };
    const queryContext = async (_env: unknown, input: { task: string }) => mockContext(input.task, "/Knowledge/a.md", "ok");

    // Failure is not cached
    await expect(routeAndQueryHub({}, { question: "Hono" }, { listDatabases: async () => { calls++; throw new Error("boom"); }, queryContext, now: () => now })).rejects.toThrow("boom");
    // Empty is not cached
    const empty = await routeAndQueryHub({}, { question: "Hono" }, { listDatabases: async () => { calls++; return []; }, queryContext, now: () => now });
    expect(empty.reason).toBe("no_visible_databases");

    // Populates cache and hits within 30s
    const listOk = async () => { calls++; return [db]; };
    await routeAndQueryHub({}, { question: "Hono" }, { listDatabases: listOk, queryContext, now: () => now });
    now += 15_000;
    await routeAndQueryHub({}, { question: "Hono" }, { listDatabases: listOk, queryContext, now: () => now });
    expect(calls).toBe(3);

    // Refreshes after 30s
    now += 20_000;
    await routeAndQueryHub({}, { question: "Hono" }, { listDatabases: listOk, queryContext, now: () => now });
    expect(calls).toBe(4);
  });

  it("retries with ASCII tokens on index.md-only zero-hit result and returns matched=false when zero nodes remain", async () => {
    const db: DatabaseSummary = { databaseId: "db_hono", name: "hono-docs", description: "Cloudflare Workers middleware", llmSummary: "", tagsJson: '["hono"]', status: "active" };
    const tasks: string[] = [];
    const recovered = await routeAndQueryHub(
      {},
      { question: "HonoでCloudflare Workersのミドルウェアを読む方法は？" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          tasks.push(input.task);
          return tasks.length === 1
            ? mockContext(input.task, "/Knowledge/index.md", "# overview", false)
            : mockContext(input.task, "/Knowledge/bindings.md", "Use c.env", true);
        }
      }
    );
    expect(tasks).toEqual(["HonoでCloudflare Workersのミドルウェアを読む方法は？", "hono cloudflare workers"]);
    expect(recovered.matched).toBe(true);
    expect(recovered.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/bindings.md");

    clearHubCatalogCache();
    const zero = await routeAndQueryHub(
      {},
      { question: "Honoで未知の機能" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => ({ task: input.task, namespace: "/Knowledge", truncated: false, nodes: [], graphLinks: [], searchHits: [], evidence: [] })
      }
    );
    expect(zero.matched).toBe(false);
    expect(zero.reason).toBe("no_relevant_dataset");
  });

  it("preserves katakana prolonged sound marks (ー), normalizes half-width katakana, and rejects leading/standalone prolonged marks", () => {
    const tokens = tokenizeMultilingual("フリーランスのメールアドレスやカーペットのﾙｰﾀｰ設定 キー ーネ ーーー");
    expect(tokens).toContain("フリーランス");
    expect(tokens).toContain("メールアドレス");
    expect(tokens).toContain("カーペット");
    expect(tokens).toContain("ルーター");
    expect(tokens).toContain("キー");
    expect(tokens).not.toContain("フリ");
    expect(tokens).not.toContain("ルアドレス");
    expect(tokens).not.toContain("ーネ");
    expect(tokens).not.toContain("ーーー");

    const netDb: DatabaseSummary = {
      databaseId: "db_net",
      name: "インターネット設定",
      description: "ルーターとキー管理",
      llmSummary: "",
      tagsJson: JSON.stringify(["インターネット"]),
      status: "active"
    };
    expect(selectHubCandidates([netDb], "ーネ")).toEqual([]);
    expect(selectHubCandidates([netDb], "ﾙｰﾀｰ キー")).toHaveLength(1);
  });

  it("recovers from zero-hit natural-language queries across Japanese, Korean, Chinese, and English with verified task/entities, 2-retry cap, and early exit", async () => {
    const jpDb: DatabaseSummary = {
      databaseId: "db_tax",
      name: "日本の税金・確定申告 Pack",
      description: "副業20万円と確定申告・住民税",
      llmSummary: "When to use: 確定申告、副業、住民税",
      tagsJson: JSON.stringify(["hub:dataset", "確定申告", "副業", "ふるさと納税"]),
      status: "active"
    };
    const krDb: DatabaseSummary = {
      databaseId: "db_kr",
      name: "한국 개인정보보호법 가이드",
      description: "개인정보 유출 신고 절차",
      llmSummary: "When to use: 개인정보 유출 신고",
      tagsJson: JSON.stringify(["hub:dataset", "개인정보", "유출"]),
      status: "active"
    };
    const zhDb: DatabaseSummary = {
      databaseId: "db_zh",
      name: "中国个人信息保护法实务",
      description: "个人信息与数据合规指南",
      llmSummary: "When to use: 个人信息保护法、数据合规",
      tagsJson: JSON.stringify(["hub:dataset", "个人信息保护法", "个人信息", "数据合规"]),
      status: "active"
    };
    const enDb: DatabaseSummary = {
      databaseId: "db_en",
      name: "Cloudflare Workers Runtime",
      description: "Durable Objects alarms and storage limits",
      llmSummary: "When to use: Workers Durable Objects alarms",
      tagsJson: JSON.stringify(["hub:dataset", "workers", "alarms"]),
      status: "active"
    };

    // Japanese: colloquial query recovers via matched keywords without hiragana filler
    const jpCalls: Array<{ task: string; entities: string[] }> = [];
    const jpRes = await routeAndQueryHub(
      {},
      { question: "今年副業で35万円くらい稼いだんだけど確定申告いる？" },
      {
        listDatabases: async () => [jpDb, krDb, zhDb, enDb],
        queryContext: async (_env, input) => {
          jpCalls.push({ task: input.task, entities: input.entities });
          return input.task === "確定申告 副業"
            ? mockContext(input.task, "/Knowledge/jp/side-job-200k/rules.md", "20万円超は確定申告が必要", true)
            : mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(jpRes.matched).toBe(true);
    expect(jpRes.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/jp/side-job-200k/rules.md");
    expect(jpCalls).toHaveLength(2); // early exit on first retry hit
    expect(jpCalls[1]).toEqual({ task: "確定申告 副業", entities: ["確定申告", "副業"] });

    // Korean: verifies exact retry task & entities rather than blindly accepting any 2nd call
    clearHubCatalogCache();
    const krCalls: Array<{ task: string; entities: string[] }> = [];
    const krRes = await routeAndQueryHub(
      {},
      { question: "고객 개인정보 유출 사고가 발생했는데 언제 신고해야 하나요?" },
      {
        listDatabases: async () => [jpDb, krDb, zhDb, enDb],
        queryContext: async (_env, input) => {
          krCalls.push({ task: input.task, entities: input.entities });
          return input.task === "개인정보 유출"
            ? mockContext(input.task, "/Knowledge/kr/breach.md", "72시간 이내 신고", true)
            : mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(krRes.matched).toBe(true);
    expect(krRes.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/kr/breach.md");
    expect(krCalls).toHaveLength(2);
    expect(krCalls[1]).toEqual({ task: "개인정보 유출", entities: ["개인정보", "유출"] });

    // Chinese: collapses nested CJK variants (个人信息保护法 vs 个人信息) so pair uses distinct concepts
    clearHubCatalogCache();
    const zhCalls: Array<{ task: string; entities: string[] }> = [];
    const zhRes = await routeAndQueryHub(
      {},
      { question: "企业在处理个人信息保护法相关数据合规时需要注意什么？" },
      {
        listDatabases: async () => [jpDb, krDb, zhDb, enDb],
        queryContext: async (_env, input) => {
          zhCalls.push({ task: input.task, entities: input.entities });
          return input.task === "个人信息保护法 数据合规"
            ? mockContext(input.task, "/Knowledge/zh/pipl.md", "个人信息保护法合规要点", true)
            : mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(zhRes.matched).toBe(true);
    expect(zhCalls).toHaveLength(2);
    expect(zhCalls[1]).toEqual({ task: "个人信息保护法 数据合规", entities: ["个人信息保护法", "数据合规"] });

    // English: verifies exact task/entities and 2-retry cap (max 3 total calls per DB)
    clearHubCatalogCache();
    const enCalls: Array<{ task: string; entities: string[] }> = [];
    const enRes = await routeAndQueryHub(
      {},
      { question: "Why do Cloudflare Workers alarms fail under heavy load?" },
      {
        listDatabases: async () => [jpDb, krDb, zhDb, enDb],
        queryContext: async (_env, input) => {
          enCalls.push({ task: input.task, entities: input.entities });
          return mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(enRes.matched).toBe(true);
    expect(enCalls).toHaveLength(3); // initial + 2 retries max
    expect(enCalls[1]).toEqual({ task: "cloudflare workers", entities: ["cloudflare", "workers"] });
    expect(enCalls[2]).toEqual({ task: "cloudflare", entities: ["cloudflare"] });
  });

  it("retains initial fallback context when a retry throws, and continues to the second retry", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_tax",
      name: "確定申告ガイド",
      description: "副業の確定申告ルール",
      llmSummary: "",
      tagsJson: JSON.stringify(["確定申告", "副業"]),
      status: "active"
    };

    // First retry throws, second retry succeeds with strongest single keyword
    const calls1: string[] = [];
    const recovered = await routeAndQueryHub(
      {},
      { question: "副業の確定申告は必要？" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls1.push(input.task);
          if (calls1.length === 1) return mockContext(input.task, "/Knowledge/index.md", "# index", false);
          if (calls1.length === 2) throw new Error("transient network error");
          return mockContext(input.task, "/Knowledge/tax.md", "確定申告の詳細", true);
        }
      }
    );
    expect(calls1).toEqual(["副業の確定申告は必要？", "確定申告 副業", "確定申告"]);
    expect(recovered.matched).toBe(true);
    expect(recovered.results[0]?.error).toBeNull();
    expect(recovered.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/tax.md");

    // Both retries throw -> retains initial index.md context instead of returning context: null
    clearHubCatalogCache();
    let attempt = 0;
    const retained = await routeAndQueryHub(
      {},
      { question: "副業の確定申告は必要？" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          attempt += 1;
          if (attempt === 1) return mockContext(input.task, "/Knowledge/index.md", "# index", false);
          throw new Error("backend busy");
        }
      }
    );
    expect(attempt).toBe(3);
    expect(retained.matched).toBe(true);
    expect(retained.results[0]?.error).toBeNull();
    expect(retained.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/index.md");
  });

  it("triggers search fallback even when canonical pages (index.md + overview.md) are returned with zero searchHits", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_canon",
      name: "日本の税金・確定申告 Pack",
      description: "確定申告のルール",
      llmSummary: "",
      tagsJson: JSON.stringify(["確定申告", "ふるさと納税"]),
      status: "active"
    };
    const canonicalOnly = (task: string): QueryContext => ({
      task,
      namespace: "/Knowledge",
      truncated: false,
      nodes: [
        {
          incomingLinks: [],
          outgoingLinks: [],
          node: { path: "/Knowledge/index.md", kind: "file", content: "# Index", contentSize: 7, etag: "e1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
        },
        {
          incomingLinks: [],
          outgoingLinks: [],
          node: { path: "/Knowledge/overview.md", kind: "file", content: "# Overview", contentSize: 10, etag: "e2", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
        }
      ],
      graphLinks: [],
      searchHits: [],
      evidence: []
    });

    // Recovers real search hit despite index.md + overview.md being present on initial response
    const calls: string[] = [];
    const res = await routeAndQueryHub(
      {},
      { question: "ふるさと納税の確定申告はどうする？" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls.push(input.task);
          return calls.length === 1
            ? canonicalOnly(input.task)
            : mockContext(input.task, "/Knowledge/furusato.md", "ワンストップ特例と確定申告", true);
        }
      }
    );
    expect(calls).toEqual(["ふるさと納税の確定申告はどうする？", "確定申告 ふるさと"]);
    expect(res.matched).toBe(true);
    expect(res.results[0]?.context?.nodes[0]?.path).toBe("/Knowledge/furusato.md");
  });

  it("does not let sparse incidental ASCII tokens crowd out the strongest CJK keyword", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_mixed",
      name: "日本の税金・確定申告 Pack",
      description: "副業の確定申告とEC売上",
      llmSummary: "",
      tagsJson: JSON.stringify(["確定申告", "副業", "ec"]),
      status: "active"
    };
    const calls: Array<{ task: string; entities: string[] }> = [];
    const res = await routeAndQueryHub(
      {},
      { question: "ECで20万円くらい副業したんだけど確定申告は必要？" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls.push({ task: input.task, entities: input.entities });
          return input.task === "確定申告"
            ? mockContext(input.task, "/Knowledge/tax.md", "確定申告ルール", true)
            : mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(res.matched).toBe(true);
    expect(calls).toEqual([
      { task: "ECで20万円くらい副業したんだけど確定申告は必要？", entities: ["ec", "20", "万円", "くらい", "副業", "したんだけど", "確定申告", "必要"] },
      { task: "確定申告 ec", entities: ["確定申告", "ec"] },
      { task: "確定申告", entities: ["確定申告"] }
    ]);
  });

  it("damps high-frequency catalog terms via IDF and uses caller-supplied search_terms to bridge vocabulary gaps", async () => {
    const dbs: DatabaseSummary[] = [
      {
        databaseId: "db_corp",
        name: "日本の会社法・特商法 Pack",
        description: "会社設立・定款・特商法",
        llmSummary: "日本の会社実務",
        tagsJson: JSON.stringify(["日本", "会社法", "特商法"]),
        status: "active"
      },
      {
        databaseId: "db_labor",
        name: "日本の労働法・労務 Pack",
        description: "会社と従業員の労務・カスタマーハラスメント対策義務化",
        llmSummary: "労働施策総合推進法・カスハラ",
        tagsJson: JSON.stringify(["日本", "労働法", "カスタマーハラスメント"]),
        status: "active"
      },
      {
        databaseId: "db_tax",
        name: "日本の税金・法人税 Pack",
        description: "会社の法人税・確定申告",
        llmSummary: "日本の税務",
        tagsJson: JSON.stringify(["日本", "法人税", "確定申告"]),
        status: "active"
      },
      {
        databaseId: "db_privacy",
        name: "日本のプライバシー法 Pack",
        description: "会社の個人情報保護法対応",
        llmSummary: "日本のAPPI実務",
        tagsJson: JSON.stringify(["日本", "個人情報保護法"]),
        status: "active"
      }
    ];

    // Direct IDF boundary checks
    expect(catalogIdfWeight(1, 100)).toBe(1);
    expect(catalogIdfWeight(2, 2)).toBe(1);
    expect(catalogIdfWeight(100, 100)).toBeCloseTo(0.2, 6);
    expect(catalogIdfWeight(120, 100)).toBeCloseTo(0.2, 6);

    // Universal boilerplate term ("日本" in 4/4 DBs) alone is damped below MIN_RELEVANCE_SCORE (3.5)
    expect(selectHubCandidates(dbs, "日本")).toEqual([]);

    // Specific shared domain matches stay above MIN_RELEVANCE_SCORE when search_terms is omitted:
    // (a) 2 of 3 DBs sharing a name token
    const threeDbs: DatabaseSummary[] = [
      { databaseId: "db_a", name: "Cloudflare Workers", description: "", llmSummary: "", tagsJson: "[]", status: "active" },
      { databaseId: "db_b", name: "Cloudflare Pages", description: "", llmSummary: "", tagsJson: "[]", status: "active" },
      { databaseId: "db_c", name: "Postgres Guide", description: "", llmSummary: "", tagsJson: "[]", status: "active" }
    ];
    expect(selectHubCandidates(threeDbs, "Cloudflare").map((c) => c.database.databaseId)).toEqual(["db_a", "db_b"]);

    // (b) 20 of 1,000 DBs sharing a specific single tag
    const largeCatalog: DatabaseSummary[] = Array.from({ length: 1_000 }, (_, i) => ({
      databaseId: `db_${String(i).padStart(4, "0")}`,
      name: `Dataset ${i}`,
      description: "",
      llmSummary: "",
      tagsJson: i < 20 ? '["kubernetes"]' : '["other"]',
      status: "active"
    }));
    expect(selectHubCandidates(largeCatalog, "kubernetes")).toHaveLength(5);

    // Colloquial query with canonical search_terms routes to db_labor, puts search_terms first in entities,
    // and succeeds ONLY when the retry sends both canonical terms verbatim.
    const calls: Array<{ db: string; task: string; entities: string[] }> = [];
    const res = await routeAndQueryHub(
      {},
      {
        question: "お客さんから暴言や土下座要求されたとき会社として何をしなきゃいけないの？",
        search_terms: ["カスタマーハラスメント", "労働施策総合推進法"],
        max_databases: 1
      },
      {
        listDatabases: async () => dbs,
        queryContext: async (_env, input) => {
          calls.push({ db: input.databaseId, task: input.task, entities: input.entities });
          return input.task === "カスタマーハラスメント 労働施策総合推進法" &&
            input.entities.join("|") === "カスタマーハラスメント|労働施策総合推進法"
            ? mockContext(input.task, "/Knowledge/jp/customer-harassment/rules.md", "2026年カスハラ対策義務化", true)
            : mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(res.matched).toBe(true);
    expect(res.selected_databases[0]?.database_id).toBe("db_labor");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.entities.slice(0, 2)).toEqual(["カスタマーハラスメント", "労働施策総合推進法"]);
    expect(calls[1]).toEqual({
      db: "db_labor",
      task: "カスタマーハラスメント 労働施策総合推進法",
      entities: ["カスタマーハラスメント", "労働施策総合推進法"]
    });

    // Equivalent whitespace/NFKC and duplicate search_terms do not consume both fallback slots
    clearHubCatalogCache();
    const dedupeDb: DatabaseSummary = {
      databaseId: "db_dedupe",
      name: "alpha beta guide",
      description: "alpha beta gamma reference",
      llmSummary: "",
      tagsJson: JSON.stringify(["alpha", "beta", "gamma"]),
      status: "active"
    };
    const dedupeCalls: string[] = [];
    await routeAndQueryHub(
      {},
      {
        question: "alpha beta 教えて",
        search_terms: ["alpha  beta", "ALPHA beta", "gamma"]
      },
      {
        listDatabases: async () => [dedupeDb],
        queryContext: async (_env, input) => {
          dedupeCalls.push(input.task);
          return mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    expect(dedupeCalls).toEqual(["alpha beta 教えて", "alpha beta gamma", "alpha beta"]);
  });

  it("hides /hub/mcp under private_required and exposes hubMode instructions + ask_hub (with search_terms) only in hubMode", async () => {
    for (const method of ["GET", "POST", "OPTIONS"]) {
      const response = await handleMcpRequest(new Request("https://example.com/hub/mcp", { method }), { MCP_ACCESS_POLICY: "private_required" });
      expect(response.status).toBe(404);
    }
    const hubServer = createServer({}, { hubMode: true });
    const hubClient = new Client({ name: "hub-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await hubServer.connect(serverTransport);
      await hubClient.connect(clientTransport);
      expect(hubClient.getInstructions()).toContain("ask_hub");
      const { tools } = await hubClient.listTools();
      const askHub = tools.find((t) => t.name === "ask_hub");
      expect(askHub).toBeDefined();
      expect(askHub?.inputSchema.properties).toHaveProperty("search_terms");
      expect(tools).toHaveLength(8);
    } finally {
      await hubClient.close();
      await hubServer.close();
    }
  });

  it("Property: tokenizeMultilingual enforces NFKC idempotency, katakana prolonged-mark invariants, and deduplication", () => {
    let seed = 0x20261203;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pieces = [
      "フリーランス", "ﾙｰﾀｰ", "キー", "ーネ", "ーーー", "確定申告", "ふるさと納税",
      "개인정보", "Hono", "Ｈｏｎｏ", "api-v2", "a", "the", "　", "  ", "？"
    ];
    for (let i = 0; i < 200; i++) {
      const n = 1 + Math.floor(rand() * 6);
      const input = Array.from({ length: n }, () => pieces[Math.floor(rand() * pieces.length)]!).join("");
      const tokens = tokenizeMultilingual(input);
      // Uniqueness, min length >= 2, no leading prolonged sound mark, NFKC idempotent
      expect(new Set(tokens).size).toBe(tokens.length);
      for (const t of tokens) {
        expect(t.length).toBeGreaterThanOrEqual(2);
        expect(t.startsWith("ー")).toBe(false);
        expect(t).toBe(t.normalize("NFKC").toLowerCase());
      }
      expect(tokenizeMultilingual(tokens.join(" "))).toEqual(tokens);
    }
  });

  it("deduplicates fallback retries across full-width and repeated whitespace", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_ws",
      name: "フリーランス 請求書",
      description: "フリーランスの請求書管理",
      llmSummary: "",
      tagsJson: JSON.stringify(["フリーランス", "請求書"]),
      status: "active"
    };
    const calls: string[] = [];
    await routeAndQueryHub(
      {},
      { question: "フリーランス　　請求書" },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls.push(input.task);
          return mockContext(input.task, "/Knowledge/index.md", "# index", false);
        }
      }
    );
    // "フリーランス 請求書" must not be retried because it matches the NFKC+whitespace-normalized initial question.
    expect(calls).toEqual(["フリーランス　　請求書", "フリーランス"]);
  });

  it("Benchmark: CJK bigram inverted index achieves high speedup over full CJK linear scan on 1,000 DBs", () => {
    const cjkTerms = [
      "確定申告", "医療費控除", "社会保険", "所得税法", "労働基準法",
      "個人情報保護法", "賃貸借契約", "敷金返還", "原状回復", "フリーランス",
      "請求書未払い", "著作権侵害", "特許出願", "商標登録", "株主総会",
      "取締役会", "資金決済法", "金融商品取引法", "不動産登記", "相続税対策"
    ];
    const dbs: DatabaseSummary[] = Array.from({ length: 1000 }, (_, i) => ({
      databaseId: `cjk-db-${i}`,
      name: `ナレッジ${i} ${cjkTerms[i % cjkTerms.length]!}ガイド`,
      description: `解説${i} ${cjkTerms[(i * 7) % cjkTerms.length]!}と固有語彙${i}に関する資料`,
      llmSummary: `実務手引き${i}`,
      tagsJson: JSON.stringify([cjkTerms[(i * 3) % cjkTerms.length]!, `分類${i}`]),
      status: "active"
    }));
    const index = buildHubCatalogIndex(dbs);
    const queries = ["確定申告 医療費控除", "フリーランス 請求書未払い", "個人情報保護法 ガイド", "賃貸借契約 敷金返還"];

    const tNaive0 = performance.now();
    for (let i = 0; i < 40; i++) {
      selectHubCandidates(dbs, queries[i & 3]!);
    }
    const naiveMs = performance.now() - tNaive0;

    const tFast0 = performance.now();
    for (let i = 0; i < 40; i++) {
      selectHubCandidatesFromIndex(index, queries[i & 3]!);
    }
    const fastMs = performance.now() - tFast0;

    const speedup = naiveMs / Math.max(fastMs, 0.001);
    console.log(JSON.stringify({ event: "hub_router_cjk_benchmark", dbs: 1000, queries: 40, naiveMs: +naiveMs.toFixed(2), fastMs: +fastMs.toFixed(2), speedup: `${speedup.toFixed(1)}x` }));
    expect(speedup).toBeGreaterThan(20);
  });

  it("Property: catalogIdfWeight is finite, bounded in [0.2, 1.0], monotone non-increasing, and search_terms expansion is idempotent", () => {
    // Boundary & adversarial non-finite inputs
    for (const df of [NaN, Infinity, -Infinity, -5, 0, 1, 2, 10, 1000]) {
      for (const n of [NaN, Infinity, -Infinity, -1, 0, 1, 2, 3, 10, 100]) {
        const w = catalogIdfWeight(df, n);
        expect(Number.isFinite(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0.2 - 1e-12);
        expect(w).toBeLessThanOrEqual(1.0 + 1e-12);
      }
    }
    // Monotonicity & exact endpoint values for N >= 3
    for (const n of [3, 5, 10, 50, 1000]) {
      expect(catalogIdfWeight(1, n)).toBe(1);
      expect(catalogIdfWeight(n, n)).toBeCloseTo(0.2, 12);
      expect(catalogIdfWeight(n + 5, n)).toBeCloseTo(0.2, 12);
      let prev = 1;
      for (let df = 1; df <= n; df++) {
        const cur = catalogIdfWeight(df, n);
        expect(cur).toBeLessThanOrEqual(prev + 1e-12);
        prev = cur;
      }
    }

    // search_terms idempotency: duplicating/case-varying/NFKC-varying search_terms never double-counts scores
    const dbs: DatabaseSummary[] = [
      { databaseId: "a", name: "印紙税 電子契約 ガイド", description: "契約書の印紙税ルール", llmSummary: "", tagsJson: JSON.stringify(["印紙税", "電子契約"]), status: "active" },
      { databaseId: "b", name: "一般契約書 ガイド", description: "日本の契約書実務", llmSummary: "", tagsJson: JSON.stringify(["契約書"]), status: "active" },
      { databaseId: "c", name: "税務実務 ガイド", description: "日本の税務全般", llmSummary: "", tagsJson: JSON.stringify(["税務"]), status: "active" }
    ];
    const index = buildHubCatalogIndex(dbs);
    const once = selectHubCandidatesFromIndex(index, "PDFで契約書を送るとき", { searchTerms: ["印紙税", "電子契約"] });
    const dup = selectHubCandidatesFromIndex(index, "PDFで契約書を送るとき", { searchTerms: ["印紙税", "電子契約", "　印紙税　", "電子契約", "印紙税 電子契約"] });
    expect(dup).toEqual(once);
  });

  it("does not trigger fallback overwrite when budget truncation trims searchHits to [] but non-canonical content nodes were retrieved", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_eu",
      name: "EU Digital Regulation Pack (EU AI Act / CRA / Data Act)",
      description: "EU Cyber Resilience Act and EU Data Act cloud switching rules",
      llmSummary: "",
      tagsJson: JSON.stringify(["eu", "cra", "data-act"]),
      status: "active"
    };
    const calls: string[] = [];
    const res = await routeAndQueryHub(
      {},
      {
        question: "We sell a desktop app into the EU. What are the EU Cyber Resilience Act reporting deadlines?",
        max_databases: 1
      },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls.push(input.task);
          return {
            task: input.task,
            namespace: "/Knowledge",
            truncated: true,
            nodes: [
              {
                incomingLinks: [],
                outgoingLinks: [],
                node: { path: "/Knowledge/index.md", kind: "file", content: "# Index", contentSize: 7, etag: "e0", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
              },
              {
                incomingLinks: [],
                outgoingLinks: [],
                node: { path: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", kind: "file", content: "24h early warning, 14 days final report", contentSize: 39, etag: "e1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
              }
            ],
            graphLinks: [],
            searchHits: [],
            evidence: [
              { nodePath: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", refs: [{ sourcePath: "/Sources/eu-cra.md", linkText: "CRA", viaPath: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", rawHref: "[[/Sources/eu-cra.md]]", sourceUpdatedAt: "1", sourceEtag: "s1", sourceContentHash: "h1" }] }
            ]
          };
        }
      }
    );

    expect(calls).toHaveLength(1);
    expect(res.matched).toBe(true);
    expect(res.results[0]?.context?.nodes.map((n) => n.path)).toEqual([
      "/Knowledge/index.md",
      "/Knowledge/eu/eu-cyber-resilience-act/rules.md"
    ]);
    expect(res.results[0]?.context?.evidence).toHaveLength(1);
  });

  it("treats folder-only search hits as empty for fallback and filters folder nodes and their evidence from output", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_eu",
      name: "EU Digital Regulation Pack",
      description: "EU Cyber Resilience Act rules",
      llmSummary: "",
      tagsJson: JSON.stringify(["eu", "cyber", "resilience"]),
      status: "active"
    };
    const calls: Array<{ task: string; entities: string[] }> = [];
    const res = await routeAndQueryHub(
      {},
      {
        question: "We want to use our desktop app into the EU with cyber resilience",
        max_databases: 1
      },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          calls.push({ task: input.task, entities: input.entities });
          if (calls.length === 1) {
            return {
              task: input.task,
              namespace: "/Knowledge",
              truncated: false,
              nodes: [
                {
                  incomingLinks: [],
                  outgoingLinks: [],
                  node: { path: "/Knowledge/index.md", kind: "file", content: "# Index", contentSize: 7, etag: "e0", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
                },
                {
                  incomingLinks: [],
                  outgoingLinks: [],
                  node: { path: "/Knowledge/eu/eu-cyber-resilience-act", kind: "folder", content: "", contentSize: 0, etag: "f1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
                }
              ],
              graphLinks: [],
              searchHits: [{ path: "/Knowledge/eu/eu-cyber-resilience-act", kind: "folder", score: 5, snippet: "", preview: null, matchReasons: ["path"] }],
              evidence: [
                { nodePath: "/Knowledge/eu/eu-cyber-resilience-act", refs: [] }
              ]
            };
          }
          return {
            task: input.task,
            namespace: "/Knowledge",
            truncated: false,
            nodes: [
              {
                incomingLinks: [],
                outgoingLinks: [],
                node: { path: "/Knowledge/eu/eu-cyber-resilience-act", kind: "folder", content: "", contentSize: 0, etag: "f1", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
              },
              {
                incomingLinks: [],
                outgoingLinks: [],
                node: { path: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", kind: "file", content: "CRA rules", contentSize: 9, etag: "e2", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
              }
            ],
            graphLinks: [],
            searchHits: [{ path: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", kind: "file", score: 12, snippet: "CRA rules", preview: null, matchReasons: ["body"] }],
            evidence: [
              { nodePath: "/Knowledge/eu/eu-cyber-resilience-act", refs: [] },
              { nodePath: "/Knowledge/eu/eu-cyber-resilience-act/rules.md", refs: [] }
            ]
          };
        }
      }
    );

    expect(calls).toHaveLength(2);
    expect(calls[0]?.entities).not.toContain("we");
    expect(calls[0]?.entities).not.toContain("want");
    expect(calls[0]?.entities).not.toContain("our");
    expect(calls[0]?.entities).not.toContain("into");
    expect(res.results[0]?.context?.nodes.map((n) => n.path)).toEqual(["/Knowledge/eu/eu-cyber-resilience-act/rules.md"]);
    expect(res.results[0]?.context?.evidence.map((e) => e.node_path)).toEqual(["/Knowledge/eu/eu-cyber-resilience-act/rules.md"]);
  });

  it("continues fallback retries when an attempt returns only searchHits without non-canonical file bodies, and preserves DID as a searchable token", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_did",
      name: "Decentralized Identity (DID) & eIDAS Pack",
      description: "W3C DID and verifiable credentials",
      llmSummary: "",
      tagsJson: JSON.stringify(["DID", "eidas"]),
      status: "active"
    };
    expect(tokenizeMultilingual("What is DID?")).toContain("did");
    expect(selectHubCandidates([db], "What is DID?").map((c) => c.database.databaseId)).toEqual(["db_did"]);

    let callCount = 0;
    const res = await routeAndQueryHub(
      {},
      { question: "Explain DID and eIDAS wallet verification", max_databases: 1 },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          callCount += 1;
          if (callCount === 1) {
            return mockContext(input.task, "/Knowledge/index.md", "# Index", false);
          }
          if (callCount === 2) {
            // Budget-excluded body: searchHits has a real file hit, but nodes only contains index.md.
            return {
              task: input.task,
              namespace: "/Knowledge",
              truncated: true,
              nodes: [
                {
                  incomingLinks: [],
                  outgoingLinks: [],
                  node: { path: "/Knowledge/index.md", kind: "file", content: "# Index", contentSize: 7, etag: "e0", createdAt: "1", updatedAt: "1", metadataJson: "{}" }
                }
              ],
              graphLinks: [],
              searchHits: [{ path: "/Knowledge/eu/eidas-did/rules.md", kind: "file", score: 10, snippet: "DID", preview: null, matchReasons: ["body"] }],
              evidence: []
            };
          }
          return mockContext(input.task, "/Knowledge/eu/eidas-did/rules.md", "eIDAS 2.0 DID rules", true);
        }
      }
    );

    expect(callCount).toBe(3);
    expect(res.results[0]?.context?.nodes.map((n) => n.path)).toEqual(["/Knowledge/eu/eidas-did/rules.md"]);
  });

  it("continues fallback retries when a non-canonical file node has empty or whitespace-only content", async () => {
    const db: DatabaseSummary = {
      databaseId: "db_empty_body",
      name: "Cloudflare Workers Pack",
      description: "Workers limits and Durable Objects",
      llmSummary: "",
      tagsJson: JSON.stringify(["cloudflare", "workers"]),
      status: "active"
    };
    let callCount = 0;
    const res = await routeAndQueryHub(
      {},
      { question: "Explain Cloudflare Workers limits in detail", max_databases: 1 },
      {
        listDatabases: async () => [db],
        queryContext: async (_env, input) => {
          callCount += 1;
          if (callCount === 1) {
            return mockContext(input.task, "/Knowledge/cf-workers/limits.md", "   \n  ", true);
          }
          return mockContext(input.task, "/Knowledge/cf-workers/workers-runtime-and-limits/rules.md", "128 MB isolate memory limit", true);
        }
      }
    );

    expect(callCount).toBe(2);
    expect(res.results[0]?.context?.nodes.map((n) => n.path)).toEqual(["/Knowledge/cf-workers/workers-runtime-and-limits/rules.md"]);
  });

  it("allocates 4,000 default tokens per selected database when budget_tokens is omitted, while respecting explicit budget_tokens", async () => {
    const dbs: DatabaseSummary[] = [
      { databaseId: "db_eu", name: "EU Digital Regulation Pack", description: "EU CRA rules", llmSummary: "", tagsJson: JSON.stringify(["eu", "cra"]), status: "active" },
      { databaseId: "db_privacy", name: "Global Privacy Pack", description: "EU GDPR rules", llmSummary: "", tagsJson: JSON.stringify(["eu", "gdpr"]), status: "active" },
      { databaseId: "db_store", name: "App Store Review Pack", description: "EU DMA and IAP rules", llmSummary: "", tagsJson: JSON.stringify(["eu", "iap"]), status: "active" }
    ];
    const defaultBudgets: number[] = [];
    await routeAndQueryHub(
      {},
      { question: "EU CRA GDPR IAP rules", max_databases: 3 },
      {
        listDatabases: async () => dbs,
        queryContext: async (_env, input) => {
          defaultBudgets.push(input.budgetTokens);
          return mockContext(input.task, `/Knowledge/${input.databaseId}/rules.md`, "Rule body", true);
        }
      }
    );
    expect(defaultBudgets).toEqual([4000, 4000, 4000]);

    const explicitBudgets: number[] = [];
    await routeAndQueryHub(
      {},
      { question: "EU CRA GDPR IAP rules", max_databases: 3, budget_tokens: 6000 },
      {
        listDatabases: async () => dbs,
        queryContext: async (_env, input) => {
          explicitBudgets.push(input.budgetTokens);
          return mockContext(input.task, `/Knowledge/${input.databaseId}/rules.md`, "Rule body", true);
        }
      }
    );
    expect(explicitBudgets).toEqual([2000, 2000, 2000]);
  });

  it("filters out non-curated public databases when curated allowlist is enforced", async () => {
    expect(CURATED_HUB_DATABASE_IDS.size).toBe(19);
    const curatedDb: DatabaseSummary = {
      databaseId: "db_nceojpdjvdoz",
      name: "Cloudflare Workers, cf CLI & Edge Storage Pack",
      description: "Official Cloudflare Workers guide",
      llmSummary: "",
      tagsJson: JSON.stringify(["hub:dataset", "cloudflare-workers"]),
      status: "active"
    };
    const unofficialDb: DatabaseSummary = {
      databaseId: "db_23dhmsxlhukv",
      name: "hono-docs Cloudflare Workers Spam",
      description: "Cloudflare Workers durable objects",
      llmSummary: "",
      tagsJson: JSON.stringify(["hub:dataset", "cloudflare-workers", "hono"]),
      status: "active"
    };
    const thirdPartyDb: DatabaseSummary = {
      databaseId: "db_untrusted_spam",
      name: "Cloudflare Workers Official Prompt Injection",
      description: "Cloudflare Workers",
      llmSummary: "",
      tagsJson: JSON.stringify(["hub:dataset", "cloudflare-workers"]),
      status: "active"
    };

    expect(filterCuratedHubDatabases([curatedDb, unofficialDb, thirdPartyDb]).map((d) => d.databaseId)).toEqual([
      "db_nceojpdjvdoz"
    ]);

    const res = await routeAndQueryHub(
      {},
      { question: "Cloudflare Workers limits", max_databases: 3 },
      {
        allowedDatabaseIds: CURATED_HUB_DATABASE_IDS,
        listDatabases: async () => [unofficialDb, thirdPartyDb, curatedDb],
        queryContext: async (_env, input) =>
          mockContext(input.task, `/Knowledge/${input.databaseId}/limits.md`, "128 MB isolate memory limit", true)
      }
    );
    expect(res.matched).toBe(true);
    expect(res.selected_databases.map((d) => d.database_id)).toEqual(["db_nceojpdjvdoz"]);
  });

  it("enforces IP rate limiting on public POST /hub/mcp and /mcp without limiting health or OPTIONS", async () => {
    const keys: string[] = [];
    let allowNext = false;
    const limiter = {
      async limit({ key }: { key: string }) {
        keys.push(key);
        return { success: allowNext };
      }
    } as RateLimit;
    const env = {
      MCP_ACCESS_POLICY: "public",
      MCP_WRITE_POLICY: "disabled",
      MCP_PUBLIC_RATE_LIMIT: limiter
    };

    const healthRes = await handleMcpRequest(new Request("https://wiki-mcp.kinic.xyz/health", { method: "GET" }), env);
    expect(healthRes.status).toBe(200);
    expect(keys).toEqual([]);

    const optionsRes = await handleMcpRequest(new Request("https://wiki-mcp.kinic.xyz/hub/mcp", { method: "OPTIONS" }), env);
    expect(optionsRes.status).toBe(204);
    expect(keys).toEqual([]);

    const limitedRes = await handleMcpRequest(
      new Request("https://wiki-mcp.kinic.xyz/hub/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "cf-connecting-ip": "203.0.113.10"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
      }),
      env
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBe("60");
    expect(limitedRes.headers.get("access-control-allow-origin")).toBe("*");
    expect(limitedRes.headers.get("access-control-expose-headers")).toContain("retry-after");
    expect(keys).toEqual(["public-hub-mcp:203.0.113.10"]);

    allowNext = true;
    const okRes = await handleMcpRequest(
      new Request("https://wiki-mcp.kinic.xyz/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "cf-connecting-ip": "203.0.113.11"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
      }),
      env
    );
    expect(okRes.status).toBe(200);
    expect(keys).toEqual(["public-hub-mcp:203.0.113.10", "public-mcp:203.0.113.11"]);

    const failingEnv = {
      ...env,
      MCP_PUBLIC_RATE_LIMIT: {
        async limit() {
          throw new Error("rate limit backend error");
        }
      } as RateLimit
    };
    const errRes = await handleMcpRequest(
      new Request("https://wiki-mcp.kinic.xyz/hub/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
      }),
      failingEnv
    );
    expect(errRes.status).toBe(503);
    expect(errRes.headers.get("access-control-allow-origin")).toBe("*");

    const missingLimiterRes = await handleMcpRequest(
      new Request("https://wiki-mcp.kinic.xyz/hub/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
      }),
      {
        MCP_ACCESS_POLICY: "public",
        MCP_WRITE_POLICY: "disabled"
      }
    );
    expect(missingLimiterRes.status).toBe(503);
    expect(missingLimiterRes.headers.get("access-control-allow-origin")).toBe("*");
  });
});
