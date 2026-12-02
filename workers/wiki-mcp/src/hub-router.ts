// Where: workers/wiki-mcp/src/hub-router.ts
// What: Content-cached inverted-index auto-router for Kinic Wiki Knowledge Hub (/hub/mcp).
// Why: Routes questions in O(query_tokens * matches) across requests, with noise guards and bounded outputs.

import { JevError, rerankWithJev } from "@kinic/jev-reranker";
import { compareHubListings, parseHubDatasetMetadata, parseHubRoutingMetadata, parseTagsJson, type HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";
import { clipText } from "./text.js";
import { listDatabases, listMarketListings, queryContext, resolveIcHost, type DatabaseSummary, type MarketListingSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export { parseTagsJson, type HubDatasetMetadata, type MarketListingSummary };

export type ScoredHubCandidate<T extends DatabaseSummary = DatabaseSummary> = { database: T; metadata: HubDatasetMetadata; score: number; matchedTokens: string[]; preferred: boolean };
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

const MAX_PUBLIC_CATALOG_CACHE = 8;
const MAX_CACHED_CATALOG_CHARS = 512_000;

type LockedDatabase = DatabaseSummary & MarketListingSummary;
type HubCatalog = { databases: DatabaseSummary[]; lockedDatabases: LockedDatabase[] };
const publicCatalogCache = new Map<string, { expiresAt: number; version: bigint; catalog: HubCatalog }>();
let catalogVersion = 0n;

async function loadHubCatalog(env: RuntimeEnv, deps: HubRouterDeps): Promise<HubCatalog> {
  const key = !env.KINIC_WIKI_IDENTITY && !deps.listDatabases && !deps.listMarketListings
    ? JSON.stringify([env.KINIC_WIKI_CANISTER_ID?.trim(), resolveIcHost(env)])
    : null;
  const cached = key === null ? undefined : publicCatalogCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.catalog;
  const version = key === null ? 0n : ++catalogVersion;
  const [databases, market] = await Promise.all([
    (deps.listDatabases ?? listDatabases)(env),
    (async () => deps.listMarketListings
      ? { listings: await deps.listMarketListings(env), complete: true }
      : listMarketListings(env))().catch(() => null)
  ]);
  const accessible = new Set(databases.map((db) => db.databaseId));
  const lockedByDbId = new Map<string, LockedDatabase>();
  for (const listing of market?.listings ?? []) {
    const id = listing.databaseId;
    if (accessible.has(id)) continue;
    const previous = lockedByDbId.get(id);
    if (!previous || compareHubListings(listing, previous) < 0) lockedByDbId.set(id, { ...listing, status: "active" });
  }
  const lockedDatabases = [...lockedByDbId.values()];
  const catalog = { databases, lockedDatabases };

  if (key !== null && market?.complete && (databases.length || lockedDatabases.length)
    && (publicCatalogCache.get(key)?.version ?? 0n) < version && catalogFits(databases, lockedDatabases)) {
    for (const rows of [databases, lockedDatabases]) {
      rows.forEach(Object.freeze);
      Object.freeze(rows);
    }
    publicCatalogCache.delete(key);
    if (publicCatalogCache.size === MAX_PUBLIC_CATALOG_CACHE) publicCatalogCache.delete(publicCatalogCache.keys().next().value!);
    publicCatalogCache.set(key, { expiresAt: Date.now() + PUBLIC_CATALOG_TTL_MS, version, catalog });
  }
  return catalog;
}

type HubIndex = {
  metas: HubDatasetMetadata[];
  postings: Map<string, Array<{ idx: number; weight: number }>>;
  negatives: Map<string, number[]>;
};
type IndexEntry = { rows: string[]; index: HubIndex };
const contentIndexCache = new Map<number, IndexEntry>();
const arrayIndexCache = new WeakMap<readonly DatabaseSummary[], HubIndex>();
const rowKeyCache = new WeakMap<DatabaseSummary, { key: string; hash: number }>();

function catalogFits(...groups: readonly (readonly DatabaseSummary[])[]): boolean {
  let chars = 0;
  for (const group of groups) {
    for (const db of group) {
      chars += 64 + db.databaseId.length + db.name.length + db.description.length + db.tagsJson.length + (db.llmSummary?.length ?? 0);
      if (chars > MAX_CACHED_CATALOG_CHARS) return false;
    }
  }
  return true;
}

export const parseHubMetadata = (database: DatabaseSummary): HubDatasetMetadata =>
  parseHubDatasetMetadata(database.tagsJson, database.llmSummary);

function* multilingualTerms(text: string): Generator<string> {
  const norm = text.normalize("NFKC").toLowerCase();
  for (const m of norm.matchAll(/[a-z0-9][a-z0-9._-]{1,}/gu)) {
    const t = m[0].replace(/^[._-]+|[._-]+$/gu, "");
    if (t.length >= 2 && !STOP.has(t)) yield t;
  }
  for (const re of [/\p{Script=Han}{2,}/gu, /[\p{Script=Katakana}ー]{2,}/gu]) {
    for (const m of norm.matchAll(re)) {
      const term = m[0];
      const chars = [...term];
      yield term;
      for (let i = 0; i < chars.length - 1 && chars.length > 2; i++) yield chars[i]! + chars[i + 1]!;
    }
  }
}

export function tokenizeMultilingual(text: string): string[] {
  const tokens = new Set<string>();
  for (const term of multilingualTerms(text)) {
    tokens.add(term);
    if (tokens.size === 48) break;
  }
  return [...tokens];
}

function queryTokens(question: string): string[] {
  const tokens = [...new Set(multilingualTerms(question))];
  // Keep ordinary entity order and use a stable cutoff when the query exceeds the scoring limit.
  return tokens.length <= 48 ? tokens : tokens.sort().slice(0, 48);
}

function rowKey(db: DatabaseSummary) {
  const cached = rowKeyCache.get(db);
  if (cached) return cached;
  const key = JSON.stringify([db.name, db.tagsJson, db.llmSummary, db.description]);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const row = { key, hash };
  if (Object.isFrozen(db)) rowKeyCache.set(db, row);
  return row;
}

function getHubIndex(databases: readonly DatabaseSummary[]): HubIndex {
  const l1 = arrayIndexCache.get(databases);
  if (l1) return l1;
  const cacheable = catalogFits(databases);
  const immutable = cacheable && Object.isFrozen(databases) && databases.every(Object.isFrozen);
  let hash = databases.length;
  const rows = cacheable ? databases.map((db) => {
    const row = rowKey(db);
    hash = Math.imul(hash ^ row.hash, 16777619);
    return row.key;
  }) : null;
  const hit = rows && contentIndexCache.get(hash);
  // Hash equality only locates a candidate. Ordered field equality permits reuse.
  if (rows && hit && rows.length === hit.rows.length && rows.every((key, i) => key === hit.rows[i])) {
    if (immutable) arrayIndexCache.set(databases, hit.index);
    return hit.index;
  }

  const metas: HubDatasetMetadata[] = new Array(databases.length);
  const postings = new Map<string, Array<{ idx: number; weight: number }>>();
  const negatives = new Map<string, number[]>();

  for (let idx = 0; idx < databases.length; idx++) {
    const db = databases[idx]!;
    const { metadata: meta, positiveSummary } = parseHubRoutingMetadata(db.tagsJson, db.llmSummary);
    metas[idx] = meta;
    const weights = new Map<string, number>();
    const add = (text: string | null | undefined, w: number) => {
      if (!text) return;
      for (const tok of tokenizeMultilingual(text)) weights.set(tok, (weights.get(tok) ?? 0) + w);
    };
    add(db.name, 4);
    add([meta.domain ?? "", ...meta.jurisdictions, ...meta.plainTags].join(" "), 3);
    add(meta.whenToUse, 3);
    add(positiveSummary, 2);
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
  if (rows) {
    if (!contentIndexCache.has(hash) && contentIndexCache.size === MAX_INDEX_CACHE) contentIndexCache.delete(contentIndexCache.keys().next().value!);
    contentIndexCache.set(hash, { rows, index: built });
  }
  if (immutable) arrayIndexCache.set(databases, built);
  return built;
}

type CandidateOptions = { domain?: string; preferredDatabaseIds?: string[]; maxCandidates?: number; minScore?: number };

export function selectHubCandidates(databases: readonly DatabaseSummary[], question: string, options: CandidateOptions = {}): ScoredHubCandidate[] {
  return selectHubCandidatesForTokens(databases, queryTokens(question), options).map((item) => {
    const { tags, plainTags, jurisdictions } = item.metadata;
    return { ...item, metadata: { ...item.metadata, tags: [...tags], plainTags: [...plainTags], jurisdictions: [...jurisdictions] } };
  });
}

function selectHubCandidatesForTokens<T extends DatabaseSummary>(databases: readonly T[], tokens: string[], options: CandidateOptions): ScoredHubCandidate<T>[] {
  if (!tokens.length || !databases.length) return [];

  const index = getHubIndex(databases);
  const scores = new Map<number, { weight: number; tokens: string[] }>();

  for (const tok of tokens) {
    const hits = index.postings.get(tok);
    if (!hits) continue;
    for (const { idx, weight } of hits) {
      const score = scores.get(idx);
      if (score) {
        score.weight += weight;
        score.tokens.push(tok);
      } else scores.set(idx, { weight, tokens: [tok] });
    }
  }
  for (const tok of tokens) {
    const negs = index.negatives.get(tok);
    if (!negs) continue;
    for (const idx of negs) {
      const score = scores.get(idx);
      if (score) score.weight = Math.max(0, score.weight - 3);
    }
  }

  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredSet = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const minScore = options.minScore ?? MIN_LEXICAL_SCORE;
  const results: ScoredHubCandidate<T>[] = [];

  for (const [idx, { weight: raw, tokens: matchedTokens }] of scores) {
    const database = databases[idx]!;
    const metadata = index.metas[idx]!;
    if (domainFilter && metadata.domain !== domainFilter) continue;
    const preferred = preferredSet.has(database.databaseId);
    const score = raw > 0 ? raw + (metadata.isHubDataset ? 0.5 : 0) + (preferred ? PREFERRED_BOOST : 0) : 0;
    if (score >= minScore) results.push({ database, metadata, score, matchedTokens, preferred });
  }

  return results
    .sort((a, b) => b.score - a.score || Number(b.preferred) - Number(a.preferred) || a.database.name.localeCompare(b.database.name) || a.database.databaseId.localeCompare(b.database.databaseId) || (a.database.databaseId < b.database.databaseId ? -1 : Number(a.database.databaseId > b.database.databaseId)))
    .slice(0, options.maxCandidates ?? 5);
}

const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v))) : fallback;

export async function routeAndQueryHub(env: RuntimeEnv, input: AskHubInput, deps: HubRouterDeps = {}): Promise<AskHubOutput> {
  const question = input.question.replace(/\s+/gu, " ").trim();
  if (!question) return { matched: false, reason: "empty_question", question: "", routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };

  const { databases, lockedDatabases } = await loadHubCatalog(env, deps);
  const tokens = queryTokens(question);
  const publicOrigin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "");
  const purchasable = selectHubCandidatesForTokens(lockedDatabases, tokens, { domain: input.domain, maxCandidates: 2 }).map((candidate) => {
    const { listingId, databaseId, name, priceE8s } = candidate.database;
    return { listing_id: listingId, database_id: databaseId, name, domain: candidate.metadata.domain,
      price_e8s: priceE8s, url: `${publicOrigin}/marketplace/${encodeURIComponent(listingId)}`, routing_score: candidate.score };
  });

  if (!databases.length && !purchasable.length) return { matched: false, reason: "no_visible_databases", question, routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };

  const maxDatabases = clamp(input.max_databases, 2, 1, 3);
  const candidates = selectHubCandidatesForTokens(databases, tokens, { domain: input.domain, preferredDatabaseIds: input.preferred_database_ids, maxCandidates: 5 });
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
  const perDbBudget = Math.floor(clamp(input.budget_tokens, 4_000, 1_000, 16_000) / selected.length);
  const entities = tokens.slice(0, 8);
  const depth = clamp(input.depth, 1, 0, 2);
  const fetchContext = deps.queryContext ?? queryContext;

  const summaries: HubRoutedDatasetSummary[] = selected.map((item) => ({
    database_id: item.database.databaseId, name: item.database.name, domain: item.metadata.domain, jurisdictions: [...item.metadata.jurisdictions],
    source: item.metadata.source, last_synced_at: item.metadata.lastSyncedAt, url: buildUrl(env, item.database.databaseId), routing_score: item.score, routing_method: routingMethod
  }));

  const asciiTokens = tokens.filter((t) => /^[a-z0-9][a-z0-9._-]*$/iu.test(t)).slice(0, 8);
  const fallbackTask = asciiTokens.join(" ");
  const hasAsciiFallback = fallbackTask.length > 0 && fallbackTask.toLowerCase() !== question.toLowerCase();

  const settled = await Promise.allSettled(
    selected.map(async (item) => {
      const first = await fetchContext(env, { databaseId: item.database.databaseId, task: question, entities, namespace: "/Knowledge", budgetTokens: perDbBudget, includeEvidence: input.include_evidence ?? true, depth });
      if (first.nodes.length > 0 || !hasAsciiFallback) return first;
      return fetchContext(env, { databaseId: item.database.databaseId, task: fallbackTask, entities: asciiTokens, namespace: "/Knowledge", budgetTokens: perDbBudget, includeEvidence: input.include_evidence ?? true, depth });
    })
  );

  const results: HubRoutedResultItem[] = summaries.map((summary, i) => {
    const out = settled[i]!;
    if (out.status !== "fulfilled") return { ...summary, context: null, error: out.reason instanceof Error ? out.reason.message : "context query failed" };
    const ctx = out.value;
    let clipped = false;
    let remainingChars = perDbBudget * 4; // Matches the VFS context budget approximation.
    const nodes = ctx.nodes.map(({ node }) => {
      const content = clipText(node.content, Math.min(MAX_HUB_NODE_CONTENT_CHARS, remainingChars));
      remainingChars -= content.length;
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
