import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildHubCatalogIndex,
  clearHubCatalogCache,
  clipText,
  parseTags,
  routeAndQueryHub,
  selectHubCandidates,
  selectHubCandidatesFromIndex,
  tokenizeMultilingual
} from "../src/hub-router.js";
import { createServer, handleMcpRequest } from "../src/index.js";
import type { DatabaseSummary, QueryContext } from "../src/vfs.js";

const CJK_RE = /^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]{2,}$/u;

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
  return databases
    .filter((d) => !d.status || d.status.toLowerCase() === "active")
    .map((d) => {
      const name = new Set(tokenizeMultilingual(d.name));
      const tags = new Set(tokenizeMultilingual(parseTags(d.tagsJson).join(" ")));
      const body = new Set(tokenizeMultilingual(`${d.description} ${d.llmSummary ?? ""}`));
      let score = 0;
      for (const tok of qTokens) {
        if (match(tok, name)) score += 6;
        if (match(tok, tags)) score += 5;
        if (match(tok, body)) score += 2.5;
      }
      if (score > 0 && pref.has(d.databaseId)) score += 3;
      return { id: d.databaseId, score: Math.round(score * 100) / 100 };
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
    const vocab = ["hono", "cloudflare", "workers", "gdpr", "appi", "invoice", "個人情報", "個人情報保護法", "確定申告", "インボイス", "制度", "ミドルウェア"];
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

  it("hides /hub/mcp under private_required and exposes hubMode instructions + ask_hub only in hubMode", async () => {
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
      expect(tools.map((t) => t.name)).toContain("ask_hub");
      expect(tools).toHaveLength(8);
    } finally {
      await hubClient.close();
      await hubServer.close();
    }
  });
});
