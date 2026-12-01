// Where: workers/wiki-mcp/src/hub-router.ts
// What: Content-cached inverted-index auto-router for Kinic Wiki Knowledge Hub (/hub/mcp).
// Why: Routes questions in O(query_tokens * matches) across requests, with noise guards and bounded outputs.

import { JevError, rerankWithJev } from "@kinic/jev-reranker";
import { parseHubDatasetMetadata, parseTagsJson, type HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";
import { clipText } from "./text.js";
import { listDatabases, listMarketListings, queryContext, type DatabaseSummary, type MarketListingSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export { parseTagsJson, type HubDatasetMetadata, type MarketListingSummary };

export type ScoredHubCandidate = { database: DatabaseSummary; metadata: HubDatasetMetadata; score: number; matchedTokens: string[]; preferred: boolean };
export type AskHubInput = { question: string; domain?: string; preferred_database_ids?: string[]; max_databases?: number; budget_tokens?: number; include_evidence?: boolean; depth?: number };
export type HubRoutedDatasetSummary = { database_id: string; name: string; domain: string | null; jurisdictions: string[]; source: string | null; last_synced_at: string | null; url: string; routing_score: number; routing_method: "lexical" | "jev_rerank" };
export type HubPurchasableListing = { listing_id: string; database_id: string; name: string; domain: string | null; price_e8s: string; url: string; routing_score: number };
export type HubRoutedResultItem = HubRoutedDatasetSummary & {
  context: {
    task: string; namespace: string; truncated: boolean;
    nodes: Array<{ path: string; kind: string; content: string; etag: string; updated_at: string }>;
    evidence: Array<{ node_path: string; refs: Array<{ source_path: string; link_text: string; raw_href: string; source_updated_at: string | null }> }>;
  } | null;
  error: string | null;
};
export type AskHubOutput = {
  matched: boolean;
  reason: "matched" | "paid_dataset_available" | "context_unavailable" | "no_relevant_dataset" | "no_visible_databases" | "empty_question";
  question: string;
  routing_method: "lexical" | "jev_rerank" | "none";
  selected_databases: HubRoutedDatasetSummary[];
  results: HubRoutedResultItem[];
  purchasable_listings: HubPurchasableListing[];
};
export type HubRouterDeps = {
  listDatabases?: (env: RuntimeEnv) => Promise<DatabaseSummary[]>;
  listMarketListings?: (env: RuntimeEnv) => Promise<MarketListingSummary[]>;
  queryContext?: (env: RuntimeEnv, params: { databaseId: string; task: string; entities: string[]; namespace: string; budgetTokens: number; includeEvidence: boolean; depth: number }) => Promise<QueryContext>;
  rerank?: typeof rerankWithJev;
  databaseUrl?: (env: RuntimeEnv, databaseId: string) => string;
};

const STOP = new Set("a an the is are was were be been being to of in on for by with about as at from and or not this that these those it its what when where who why how which can could should would do does did please tell me explain hello hi hey thanks thank you good morning evening".split(" "));
export const MAX_HUB_NODE_CONTENT_CHARS = 8_000;
const MIN_LEXICAL_SCORE = 3;
const PREFERRED_BOOST = 1.5;
const MAX_INDEX_CACHE = 16;
const PUBLIC_CATALOG_TTL_MS = 30_000;

type PublicCatalogSnapshot = { expiresAt: number; databases: DatabaseSummary[]; listings: MarketListingSummary[] };
const publicCatalogCache = new Map<string, PublicCatalogSnapshot>();

async function loadHubCatalog(env: RuntimeEnv, deps: HubRouterDeps): Promise<{ databases: DatabaseSummary[]; marketListings: MarketListingSummary[] }> {
  const canUseCache = !env.KINIC_WIKI_IDENTITY && !deps.listDatabases && !deps.listMarketListings;
  const cacheKey = `${env.KINIC_WIKI_CANISTER_ID ?? ""}|${env.KINIC_WIKI_IC_HOST ?? ""}`;
  if (canUseCache) {
    const cached = publicCatalogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { databases: cached.databases, marketListings: cached.listings };
    }
  }
  const [databases, marketListings] = await Promise.all([
    (deps.listDatabases ?? listDatabases)(env),
    (deps.listMarketListings ?? listMarketListings)(env).catch(() => [])
  ]);
  if (canUseCache) {
    publicCatalogCache.set(cacheKey, { expiresAt: Date.now() + PUBLIC_CATALOG_TTL_MS, databases, listings: marketListings });
  }
  return { databases, marketListings };
}

type HubIndex = {
  metas: HubDatasetMetadata[];
  postings: Map<string, Array<{ idx: number; weight: number }>>;
  negatives: Map<string, number[]>;
};

const contentIndexCache = new Map<string, HubIndex>();
const arrayIndexCache = new WeakMap<readonly DatabaseSummary[], HubIndex>();
const dbHashCache = new WeakMap<DatabaseSummary, number>();

export const parseHubMetadata = (database: DatabaseSummary): HubDatasetMetadata =>
  parseHubDatasetMetadata(database.tagsJson, database.llmSummary);

export function tokenizeMultilingual(text: string): string[] {
  const norm = text.normalize("NFKC").toLowerCase();
  const tokens = new Set<string>();
  for (const m of norm.matchAll(/[a-z0-9][a-z0-9._-]{1,}/gu)) {
    const t = m[0].replace(/^[._-]+|[._-]+$/gu, "");
    if (t.length >= 2 && !STOP.has(t)) tokens.add(t);
  }
  for (const re of [/\p{Script=Han}{2,}/gu, /[\p{Script=Katakana}ー]{2,}/gu]) {
    for (const m of norm.matchAll(re)) {
      const term = m[0];
      tokens.add(term);
      for (let i = 0; i < term.length - 1 && term.length > 2; i++) tokens.add(term.slice(i, i + 2));
    }
  }
  return [...tokens].slice(0, 48);
}

function hashDb(db: DatabaseSummary): number {
  const cached = dbHashCache.get(db);
  if (cached !== undefined) return cached;
  let h = 2166136261;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 0x1f, 16777619);
  };
  mix(db.databaseId);
  mix(db.name);
  mix(db.tagsJson);
  mix(db.llmSummary ?? "");
  mix(db.description);
  const out = h >>> 0;
  dbHashCache.set(db, out);
  return out;
}

function fingerprintDatabases(databases: readonly DatabaseSummary[]): string {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < databases.length; i++) {
    const dh = hashDb(databases[i]!);
    h1 = Math.imul(h1 ^ dh, 16777619);
    h2 = Math.imul(h2 ^ (dh + i), 2246822519);
  }
  return `${databases.length}:${h1 >>> 0}:${h2 >>> 0}`;
}

function extractPositiveSummary(llmSummary: string | null): string | null {
  if (!llmSummary) return null;
  if (llmSummary.trim().startsWith("{")) {
    try {
      const p = JSON.parse(llmSummary) as Record<string, unknown>;
      return typeof p.summary === "string" ? p.summary.trim() || null : null;
    } catch { /* plain text */ }
  }
  return llmSummary.replace(/(?:^|\n)\s*when (?:not )?to use\s*:[^\n]*/gi, "").trim() || null;
}

function getHubIndex(databases: readonly DatabaseSummary[]): HubIndex {
  const l1 = arrayIndexCache.get(databases);
  if (l1) return l1;
  const key = fingerprintDatabases(databases);
  const hit = contentIndexCache.get(key);
  if (hit) {
    arrayIndexCache.set(databases, hit);
    return hit;
  }

  const metas: HubDatasetMetadata[] = new Array(databases.length);
  const postings = new Map<string, Array<{ idx: number; weight: number }>>();
  const negatives = new Map<string, number[]>();

  for (let idx = 0; idx < databases.length; idx++) {
    const db = databases[idx]!;
    const meta = parseHubMetadata(db);
    metas[idx] = meta;
    const weights = new Map<string, number>();
    const add = (text: string | null | undefined, w: number) => {
      if (!text) return;
      for (const tok of tokenizeMultilingual(text)) weights.set(tok, (weights.get(tok) ?? 0) + w);
    };
    add(db.name, 4);
    add([meta.domain ?? "", ...meta.jurisdictions, ...meta.plainTags].join(" "), 3);
    add(meta.whenToUse, 3);
    add(extractPositiveSummary(db.llmSummary), 2);
    add(db.description, 1.5);

    for (const [tok, weight] of weights) {
      let list = postings.get(tok);
      if (!list) postings.set(tok, (list = []));
      list.push({ idx, weight });
    }
    if (meta.whenNotToUse) {
      for (const tok of tokenizeMultilingual(meta.whenNotToUse)) {
        let list = negatives.get(tok);
        if (!list) negatives.set(tok, (list = []));
        list.push(idx);
      }
    }
  }

  const built: HubIndex = { metas, postings, negatives };
  if (contentIndexCache.size >= MAX_INDEX_CACHE) {
    const oldest = contentIndexCache.keys().next().value;
    if (oldest !== undefined) contentIndexCache.delete(oldest);
  }
  contentIndexCache.set(key, built);
  arrayIndexCache.set(databases, built);
  return built;
}

export function selectHubCandidates(
  databases: readonly DatabaseSummary[],
  question: string,
  options: { domain?: string; preferredDatabaseIds?: string[]; maxCandidates?: number; minScore?: number } = {}
): ScoredHubCandidate[] {
  const tokens = tokenizeMultilingual(question);
  if (!tokens.length || !databases.length) return [];

  const index = getHubIndex(databases);
  const scores = new Map<number, number>();
  const matched = new Map<number, string[]>();

  for (const tok of tokens) {
    const hits = index.postings.get(tok);
    if (!hits) continue;
    for (const { idx, weight } of hits) {
      scores.set(idx, (scores.get(idx) ?? 0) + weight);
      let m = matched.get(idx);
      if (!m) matched.set(idx, (m = []));
      m.push(tok);
    }
  }
  for (const tok of tokens) {
    const negs = index.negatives.get(tok);
    if (!negs) continue;
    for (const idx of negs) {
      if (scores.has(idx)) scores.set(idx, Math.max(0, scores.get(idx)! - 3));
    }
  }

  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredSet = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const minScore = options.minScore ?? MIN_LEXICAL_SCORE;
  const results: ScoredHubCandidate[] = [];

  for (const [idx, raw] of scores) {
    const database = databases[idx]!;
    const metadata = index.metas[idx]!;
    if (domainFilter && metadata.domain !== domainFilter) continue;
    const preferred = preferredSet.has(database.databaseId);
    const score = raw > 0 ? raw + (metadata.isHubDataset ? 0.5 : 0) + (preferred ? PREFERRED_BOOST : 0) : 0;
    if (score >= minScore) results.push({ database, metadata, score, matchedTokens: matched.get(idx) ?? [], preferred });
  }

  return results
    .sort((a, b) => b.score - a.score || Number(b.preferred) - Number(a.preferred) || a.database.name.localeCompare(b.database.name) || a.database.databaseId.localeCompare(b.database.databaseId))
    .slice(0, options.maxCandidates ?? 5);
}

const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v))) : fallback;

const parseBigIntSafe = (value: string): bigint => (/^\d+$/u.test(value.trim()) ? BigInt(value.trim()) : BigInt(Number.MAX_SAFE_INTEGER));

export async function routeAndQueryHub(env: RuntimeEnv, input: AskHubInput, deps: HubRouterDeps = {}): Promise<AskHubOutput> {
  const question = input.question.replace(/\s+/gu, " ").trim();
  if (!question) return { matched: false, reason: "empty_question", question: "", routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };

  const { databases, marketListings } = await loadHubCatalog(env, deps);

  const publicOrigin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "");
  const accessibleIds = new Set(databases.map((d) => d.databaseId));
  const lockedByDbId = new Map<string, MarketListingSummary>();
  for (const l of marketListings) {
    if (accessibleIds.has(l.databaseId)) continue;
    const prior = lockedByDbId.get(l.databaseId);
    const lPrice = parseBigIntSafe(l.priceE8s);
    const pPrice = prior ? parseBigIntSafe(prior.priceE8s) : 0n;
    if (!prior || lPrice < pPrice || (lPrice === pPrice && l.listingId < prior.listingId)) lockedByDbId.set(l.databaseId, l);
  }
  const lockedListings = [...lockedByDbId.values()];
  const purchasable: HubPurchasableListing[] = lockedListings.length
    ? selectHubCandidates(
        lockedListings.map((l) => ({ databaseId: l.databaseId, name: l.name, description: l.description, llmSummary: l.llmSummary, tagsJson: l.tagsJson, status: "active" })),
        question,
        { domain: input.domain, maxCandidates: 2 }
      ).map((c) => {
        const l = lockedByDbId.get(c.database.databaseId)!;
        return { listing_id: l.listingId, database_id: l.databaseId, name: l.name, domain: c.metadata.domain, price_e8s: l.priceE8s, url: `${publicOrigin}/marketplace/${encodeURIComponent(l.listingId)}`, routing_score: c.score };
      })
    : [];

  if (!databases.length && !purchasable.length) return { matched: false, reason: "no_visible_databases", question, routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };

  const maxDatabases = clamp(input.max_databases, 2, 1, 3);
  const candidates = selectHubCandidates(databases, question, { domain: input.domain, preferredDatabaseIds: input.preferred_database_ids, maxCandidates: 5 });
  if (!candidates.length) {
    return { matched: false, reason: purchasable.length ? "paid_dataset_available" : "no_relevant_dataset", question, routing_method: "lexical", selected_databases: [], results: [], purchasable_listings: purchasable };
  }

  let selected = candidates.slice(0, maxDatabases);
  let routingMethod: "lexical" | "jev_rerank" = "lexical";
  if (candidates.length > 1 && (deps.rerank !== undefined || (env.MCP_SEARCH_RERANK_ENABLED === "true" && Boolean(env.TYPESAFE_API_KEY?.trim())))) {
    try {
      const byId = new Map(candidates.map((c) => [c.database.databaseId, c]));
      const reranked = await (deps.rerank ?? rerankWithJev)({
        intent: question,
        candidates: candidates.map((c) => ({ path: c.database.databaseId, preview: [c.database.name, c.metadata.domain ? `domain:${c.metadata.domain}` : "", c.database.description, c.metadata.whenToUse ?? ""].filter(Boolean).join(" | ") })),
        apiKey: env.TYPESAFE_API_KEY ?? "injected-test-key",
        workflow: "mcp_search",
        selectionCount: maxDatabases,
        rerankEvenIfWithinLimit: true,
        timeoutMs: 1_000,
        maxRequestBytes: 32_768,
        maxResponseBytes: 32_768
      });
      const resolved = reranked.candidates.slice(0, maxDatabases).map((i) => byId.get(i.path)).filter((x): x is ScoredHubCandidate => !!x);
      if (resolved.length) { selected = resolved; routingMethod = "jev_rerank"; }
    } catch (error) {
      console.log(JSON.stringify({ event: "mcp_hub_route_fallback", reason: error instanceof JevError ? error.code : "jev_unavailable" }));
    }
  }

  const buildUrl = deps.databaseUrl ?? ((_e, id) => `${publicOrigin}/db/${encodeURIComponent(id)}`);
  const perDbBudget = Math.max(1, Math.floor(clamp(input.budget_tokens, 4_000, 1_000, 16_000) / selected.length));
  const entities = tokenizeMultilingual(question).slice(0, 8);
  const fetchContext = deps.queryContext ?? queryContext;

  const summaries: HubRoutedDatasetSummary[] = selected.map((item) => ({
    database_id: item.database.databaseId, name: item.database.name, domain: item.metadata.domain, jurisdictions: item.metadata.jurisdictions,
    source: item.metadata.source, last_synced_at: item.metadata.lastSyncedAt, url: buildUrl(env, item.database.databaseId), routing_score: item.score, routing_method: routingMethod
  }));

  const settled = await Promise.allSettled(
    selected.map((item) => fetchContext(env, { databaseId: item.database.databaseId, task: question, entities, namespace: "/Knowledge", budgetTokens: perDbBudget, includeEvidence: input.include_evidence ?? true, depth: clamp(input.depth, 1, 0, 2) }))
  );

  const results: HubRoutedResultItem[] = summaries.map((summary, i) => {
    const out = settled[i]!;
    if (out.status !== "fulfilled") return { ...summary, context: null, error: out.reason instanceof Error ? out.reason.message : "context query failed" };
    const ctx = out.value;
    let clipped = false;
    const nodes = ctx.nodes.map(({ node }) => {
      const content = clipText(node.content, MAX_HUB_NODE_CONTENT_CHARS);
      if (content.length !== node.content.length) clipped = true;
      return { path: node.path, kind: node.kind, content, etag: node.etag, updated_at: node.updatedAt };
    });
    return {
      ...summary,
      context: {
        task: ctx.task, namespace: ctx.namespace, truncated: ctx.truncated || clipped, nodes,
        evidence: ctx.evidence.map((ev) => ({ node_path: ev.nodePath, refs: ev.refs.map((r) => ({ source_path: r.sourcePath, link_text: r.linkText, raw_href: r.rawHref, source_updated_at: r.sourceUpdatedAt })) }))
      },
      error: null
    };
  });

  const anySuccess = results.some((r) => r.context !== null);
  return { matched: anySuccess, reason: anySuccess ? "matched" : "context_unavailable", question, routing_method: routingMethod, selected_databases: summaries, results, purchasable_listings: purchasable };
}
