// Where: workers/wiki-mcp/src/hub-router.ts
// What: Inverted-index auto-routing engine for Kinic Wiki Knowledge Hub (/hub/mcp and ask_hub).
// Why: Routes questions to relevant datasets in O(query_tokens * matches) with noise guards and bounded outputs.

import { JevError, rerankWithJev } from "@kinic/jev-reranker";
import { parseHubDatasetMetadata, parseTagsJson, type HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";
import { clipText } from "./text.js";
import { listDatabases, listMarketListings, queryContext, type DatabaseSummary, type MarketListingSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export { parseTagsJson, type HubDatasetMetadata, type MarketListingSummary };

export type ScoredHubCandidate = {
  database: DatabaseSummary;
  metadata: HubDatasetMetadata;
  score: number;
  matchedTokens: string[];
  preferred: boolean;
};

export type AskHubInput = {
  question: string;
  domain?: string;
  preferred_database_ids?: string[];
  max_databases?: number;
  budget_tokens?: number;
  include_evidence?: boolean;
  depth?: number;
};

export type HubRoutedDatasetSummary = {
  database_id: string;
  name: string;
  domain: string | null;
  jurisdictions: string[];
  source: string | null;
  last_synced_at: string | null;
  url: string;
  routing_score: number;
  routing_method: "lexical" | "jev_rerank";
};

export type HubRoutedResultItem = HubRoutedDatasetSummary & {
  context: {
    task: string;
    namespace: string;
    truncated: boolean;
    nodes: Array<{ path: string; kind: string; content: string; etag: string; updated_at: string }>;
    evidence: Array<{
      node_path: string;
      refs: Array<{ source_path: string; link_text: string; raw_href: string; source_updated_at: string | null }>;
    }>;
  } | null;
  error: string | null;
};

export type HubPurchasableListing = {
  listing_id: string;
  database_id: string;
  name: string;
  domain: string | null;
  price_e8s: string;
  url: string;
  routing_score: number;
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
  queryContext?: (
    env: RuntimeEnv,
    params: {
      databaseId: string;
      task: string;
      entities: string[];
      namespace: string;
      budgetTokens: number;
      includeEvidence: boolean;
      depth: number;
    }
  ) => Promise<QueryContext>;
  rerank?: typeof rerankWithJev;
  databaseUrl?: (env: RuntimeEnv, databaseId: string) => string;
};

const STOP = new Set(
  "a an the is are was were be been being to of in on for by with about as at from and or not this that these those it its what when where who why how which can could should would do does did please tell me explain hello hi hey thanks thank you good morning evening".split(" ")
);

export const MAX_HUB_NODE_CONTENT_CHARS = 8_000;
const MIN_LEXICAL_SCORE = 3;
const PREFERRED_BOOST = 1.5;

const metaCache = new WeakMap<DatabaseSummary, HubDatasetMetadata>();
type HubIndex = {
  metas: HubDatasetMetadata[];
  postings: Map<string, Array<{ idx: number; weight: number }>>;
  negatives: Map<string, number[]>;
};
const indexCache = new WeakMap<readonly DatabaseSummary[], HubIndex>();

export function parseHubMetadata(database: DatabaseSummary): HubDatasetMetadata {
  let cached = metaCache.get(database);
  if (!cached) {
    cached = parseHubDatasetMetadata(database.tagsJson, database.llmSummary);
    metaCache.set(database, cached);
  }
  return cached;
}

export function tokenizeMultilingual(text: string): string[] {
  const normalized = text.normalize("NFKC").toLowerCase();
  const tokens = new Set<string>();
  for (const m of normalized.matchAll(/[a-z0-9][a-z0-9._-]{1,}/gu)) {
    const t = m[0].replace(/^[._-]+|[._-]+$/gu, "");
    if (t.length >= 2 && !STOP.has(t)) tokens.add(t);
  }
  // Keep Han and Katakana runs separate so compound words like "インボイス制度" yield both terms.
  for (const re of [/\p{Script=Han}{2,}/gu, /[\p{Script=Katakana}ー]{2,}/gu]) {
    for (const m of normalized.matchAll(re)) {
      const term = m[0];
      tokens.add(term);
      for (let i = 0; i < term.length - 1 && term.length > 2; i++) tokens.add(term.slice(i, i + 2));
    }
  }
  return [...tokens].slice(0, 48);
}

function extractPositiveSummary(llmSummary: string | null): string | null {
  if (!llmSummary) return null;
  if (llmSummary.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(llmSummary) as Record<string, unknown>;
      return typeof parsed.summary === "string" ? parsed.summary.trim() || null : null;
    } catch {
      // Fall through to plain-text stripping.
    }
  }
  const stripped = llmSummary
    .replace(/(?:^|\n)\s*when not to use\s*:[^\n]*/gi, "")
    .replace(/(?:^|\n)\s*when to use\s*:[^\n]*/gi, "")
    .trim();
  return stripped || null;
}

function getHubIndex(databases: readonly DatabaseSummary[]): HubIndex {
  const cached = indexCache.get(databases);
  if (cached) return cached;

  const metas: HubDatasetMetadata[] = new Array(databases.length);
  const postings = new Map<string, Array<{ idx: number; weight: number }>>();
  const negatives = new Map<string, number[]>();

  for (let idx = 0; idx < databases.length; idx++) {
    const db = databases[idx]!;
    const meta = parseHubMetadata(db);
    metas[idx] = meta;

    const weights = new Map<string, number>();
    const addField = (text: string | null | undefined, weight: number) => {
      if (!text) return;
      for (const tok of tokenizeMultilingual(text)) {
        weights.set(tok, (weights.get(tok) ?? 0) + weight);
      }
    };
    addField(db.name, 4);
    addField([meta.domain ?? "", ...meta.jurisdictions, ...meta.plainTags].join(" "), 3);
    addField(meta.whenToUse, 3);
    addField(extractPositiveSummary(db.llmSummary), 2);
    addField(db.description, 1.5);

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
  indexCache.set(databases, built);
  return built;
}

export function selectHubCandidates(
  databases: readonly DatabaseSummary[],
  question: string,
  options: { domain?: string; preferredDatabaseIds?: string[]; maxCandidates?: number; minScore?: number } = {}
): ScoredHubCandidate[] {
  const tokens = tokenizeMultilingual(question);
  if (tokens.length === 0 || databases.length === 0) return [];

  const index = getHubIndex(databases);
  const scores = new Map<number, number>();
  const matched = new Map<number, string[]>();

  for (const tok of tokens) {
    const hits = index.postings.get(tok);
    if (hits) {
      for (const { idx, weight } of hits) {
        scores.set(idx, (scores.get(idx) ?? 0) + weight);
        let m = matched.get(idx);
        if (!m) matched.set(idx, (m = []));
        m.push(tok);
      }
    }
  }
  // Apply negative penalties in a second pass so scoring is strictly commutative over token order.
  for (const tok of tokens) {
    const negs = index.negatives.get(tok);
    if (negs) {
      for (const idx of negs) {
        if (scores.has(idx)) scores.set(idx, Math.max(0, scores.get(idx)! - 3));
      }
    }
  }

  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredSet = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const minScore = options.minScore ?? MIN_LEXICAL_SCORE;
  const results: ScoredHubCandidate[] = [];

  for (const [idx, rawScore] of scores) {
    const database = databases[idx]!;
    const metadata = index.metas[idx]!;
    if (domainFilter && metadata.domain !== domainFilter) continue;
    let score = rawScore;
    if (score > 0 && metadata.isHubDataset) score += 0.5;
    const preferred = preferredSet.has(database.databaseId);
    if (score > 0 && preferred) score += PREFERRED_BOOST;
    if (score >= minScore) {
      results.push({ database, metadata, score, matchedTokens: matched.get(idx) ?? [], preferred });
    }
  }

  return results
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.preferred) - Number(a.preferred) ||
        a.database.name.localeCompare(b.database.name) ||
        a.database.databaseId.localeCompare(b.database.databaseId)
    )
    .slice(0, options.maxCandidates ?? 5);
}

const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.trunc(v))) : fallback;

export async function routeAndQueryHub(
  env: RuntimeEnv,
  input: AskHubInput,
  deps: HubRouterDeps = {}
): Promise<AskHubOutput> {
  const question = input.question.replace(/\s+/gu, " ").trim();
  if (!question) {
    return { matched: false, reason: "empty_question", question: "", routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };
  }

  const [databases, marketListings] = await Promise.all([
    (deps.listDatabases ?? listDatabases)(env),
    (deps.listMarketListings ?? listMarketListings)(env).catch(() => [])
  ]);

  const publicOrigin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "");
  const accessibleIds = new Set(databases.map((d) => d.databaseId));
  // Deduplicate by databaseId, preferring the lowest-priced listing deterministically.
  const lockedByDbId = new Map<string, MarketListingSummary>();
  for (const listing of marketListings) {
    if (accessibleIds.has(listing.databaseId)) continue;
    const prior = lockedByDbId.get(listing.databaseId);
    if (!prior || BigInt(listing.priceE8s) < BigInt(prior.priceE8s) || (listing.priceE8s === prior.priceE8s && listing.listingId < prior.listingId)) {
      lockedByDbId.set(listing.databaseId, listing);
    }
  }
  const lockedListings = [...lockedByDbId.values()];
  const purchasable: HubPurchasableListing[] =
    lockedListings.length > 0
      ? selectHubCandidates(
          lockedListings.map((l) => ({ databaseId: l.databaseId, name: l.name, description: l.description, llmSummary: l.llmSummary, tagsJson: l.tagsJson, status: "active" })),
          question,
          { domain: input.domain, maxCandidates: 2 }
        ).map((c) => {
          const listing = lockedByDbId.get(c.database.databaseId)!;
          return {
            listing_id: listing.listingId,
            database_id: listing.databaseId,
            name: listing.name,
            domain: c.metadata.domain,
            price_e8s: listing.priceE8s,
            url: `${publicOrigin}/marketplace/${encodeURIComponent(listing.listingId)}`,
            routing_score: c.score
          };
        })
      : [];

  if (databases.length === 0 && purchasable.length === 0) {
    return { matched: false, reason: "no_visible_databases", question, routing_method: "none", selected_databases: [], results: [], purchasable_listings: [] };
  }

  const maxDatabases = clamp(input.max_databases, 2, 1, 3);
  const candidates = selectHubCandidates(databases, question, {
    domain: input.domain,
    preferredDatabaseIds: input.preferred_database_ids,
    maxCandidates: 5
  });
  if (candidates.length === 0) {
    return {
      matched: false,
      reason: purchasable.length > 0 ? "paid_dataset_available" : "no_relevant_dataset",
      question,
      routing_method: "lexical",
      selected_databases: [],
      results: [],
      purchasable_listings: purchasable
    };
  }

  let selected = candidates.slice(0, maxDatabases);
  let routingMethod: "lexical" | "jev_rerank" = "lexical";
  const canRerank =
    candidates.length > 1 &&
    (deps.rerank !== undefined || (env.MCP_SEARCH_RERANK_ENABLED === "true" && Boolean(env.TYPESAFE_API_KEY?.trim())));

  if (canRerank) {
    try {
      const byId = new Map(candidates.map((c) => [c.database.databaseId, c]));
      const reranked = await (deps.rerank ?? rerankWithJev)({
        intent: question,
        candidates: candidates.map((c) => ({
          path: c.database.databaseId,
          preview: [c.database.name, c.metadata.domain ? `domain:${c.metadata.domain}` : "", c.database.description, c.metadata.whenToUse ?? ""]
            .filter(Boolean)
            .join(" | ")
        })),
        apiKey: env.TYPESAFE_API_KEY ?? "injected-test-key",
        workflow: "mcp_search",
        selectionCount: maxDatabases,
        rerankEvenIfWithinLimit: true,
        timeoutMs: 1_000,
        maxRequestBytes: 32_768,
        maxResponseBytes: 32_768
      });
      const resolved = reranked.candidates.slice(0, maxDatabases).map((i) => byId.get(i.path)).filter((x): x is ScoredHubCandidate => !!x);
      if (resolved.length > 0) {
        selected = resolved;
        routingMethod = "jev_rerank";
      }
    } catch (error) {
      console.log(JSON.stringify({ event: "mcp_hub_route_fallback", reason: error instanceof JevError ? error.code : "jev_unavailable" }));
    }
  }

  const buildUrl = deps.databaseUrl ?? ((e, id) => `${(e.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "")}/db/${encodeURIComponent(id)}`);
  const totalBudget = clamp(input.budget_tokens, 4_000, 1_000, 16_000);
  const perDbBudget = Math.max(1, Math.floor(totalBudget / selected.length));
  const entities = tokenizeMultilingual(question).slice(0, 8);
  const fetchContext = deps.queryContext ?? queryContext;

  const summaries: HubRoutedDatasetSummary[] = selected.map((item) => ({
    database_id: item.database.databaseId,
    name: item.database.name,
    domain: item.metadata.domain,
    jurisdictions: item.metadata.jurisdictions,
    source: item.metadata.source,
    last_synced_at: item.metadata.lastSyncedAt,
    url: buildUrl(env, item.database.databaseId),
    routing_score: item.score,
    routing_method: routingMethod
  }));

  const settled = await Promise.allSettled(
    selected.map((item) =>
      fetchContext(env, {
        databaseId: item.database.databaseId,
        task: question,
        entities,
        namespace: "/Knowledge",
        budgetTokens: perDbBudget,
        includeEvidence: input.include_evidence ?? true,
        depth: clamp(input.depth, 1, 0, 2)
      })
    )
  );

  const results: HubRoutedResultItem[] = summaries.map((summary, i) => {
    const out = settled[i]!;
    if (out.status !== "fulfilled") {
      return { ...summary, context: null, error: out.reason instanceof Error ? out.reason.message : "context query failed" };
    }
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
        task: ctx.task,
        namespace: ctx.namespace,
        truncated: ctx.truncated || clipped,
        nodes,
        evidence: ctx.evidence.map((ev) => ({
          node_path: ev.nodePath,
          refs: ev.refs.map((r) => ({ source_path: r.sourcePath, link_text: r.linkText, raw_href: r.rawHref, source_updated_at: r.sourceUpdatedAt }))
        }))
      },
      error: null
    };
  });

  const anySuccess = results.some((r) => r.context !== null);
  return {
    matched: anySuccess,
    reason: anySuccess ? "matched" : "context_unavailable",
    question,
    routing_method: routingMethod,
    selected_databases: summaries,
    results,
    purchasable_listings: purchasable
  };
}
