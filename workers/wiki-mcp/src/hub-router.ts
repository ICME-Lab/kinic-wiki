import { parseHubRoutingMetadata, type HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";
import { listDatabases, queryContext, type DatabaseSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export type { HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";

export type ScoredHubCandidate = { database: DatabaseSummary; metadata: HubDatasetMetadata; score: number };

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
  routing_method: "lexical";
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

export type AskHubResult = {
  matched: boolean;
  reason: "matched" | "context_unavailable" | "no_relevant_dataset" | "no_visible_databases" | "empty_question";
  question: string;
  routing_method: "lexical" | "none";
  selected_databases: HubRoutedDatasetSummary[];
  results: HubRoutedResultItem[];
};

export type HubRouterDeps = {
  listDatabases?: (env: RuntimeEnv) => Promise<DatabaseSummary[]>;
  queryContext?: (
    env: RuntimeEnv,
    params: { databaseId: string; task: string; entities: string[]; namespace: string; budgetTokens: number; includeEvidence: boolean; depth: number }
  ) => Promise<QueryContext>;
  databaseUrl?: (env: RuntimeEnv, databaseId: string) => string;
  now?: () => number;
};

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from", "how", "i", "in", "is",
  "it", "me", "my", "of", "on", "or", "please", "tell", "that", "the", "this", "to", "what", "when", "where",
  "which", "who", "why", "with", "you", "your", "について", "教えて", "ください", "方法", "とは", "ある", "いる", "する", "できる", "です", "ます"
]);

const MIN_RELEVANCE_SCORE = 3.5;
const MAX_HUB_NODE_CONTENT_CHARS = 8_000;
const PUBLIC_CATALOG_CACHE_TTL_MS = 30_000;
const CJK_TOKEN = /^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]{2,}$/u;

type CatalogCacheEntry = { databases: DatabaseSummary[]; expiresAt: number };
const publicCatalogCache = new Map<string, CatalogCacheEntry>();

export function clearHubCatalogCache(): void {
  publicCatalogCache.clear();
}

export function tokenizeMultilingual(text: string): string[] {
  const normalized = text.normalize("NFKC").toLowerCase();
  const raw = normalized.match(/[a-z0-9][a-z0-9._-]*|\p{Script=Han}{2,}|\p{Script=Katakana}{2,}|\p{Script=Hiragana}{2,}|\p{Script=Hangul}{2,}/gu) ?? [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    if (t.length < 2 || STOP_WORDS.has(t) || seen.has(t)) return;
    seen.add(t);
    tokens.push(t);
  };
  for (const part of raw) {
    push(part);
    if (part.includes("-") || part.includes("_") || part.includes(".")) {
      for (const sub of part.split(/[-_.]+/u)) push(sub);
    }
  }
  return tokens;
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  return value === undefined || !Number.isFinite(value) ? fallback : Math.min(max, Math.max(min, Math.trunc(value)));
}

function clipText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  let end = maxChars;
  if (end > 0 && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

function hasTokenMatch(token: string, target: Set<string>): boolean {
  if (target.has(token)) return true;
  if (!CJK_TOKEN.test(token)) return false;
  for (const candidate of target) {
    if (!CJK_TOKEN.test(candidate)) continue;
    if (token.includes(candidate) || candidate.includes(token)) return true;
  }
  return false;
}

function scoreDatabase(
  database: DatabaseSummary,
  metadata: HubDatasetMetadata,
  positiveSummary: string | null,
  tokens: string[],
  preferredIds: Set<string>
): number {
  const nameTokens = new Set(tokenizeMultilingual(database.name));
  const tagTokens = new Set(tokenizeMultilingual([metadata.domain ?? "", ...metadata.jurisdictions, ...metadata.plainTags].join(" ")));
  const bodyTokens = new Set(tokenizeMultilingual(`${database.description} ${positiveSummary ?? ""} ${metadata.whenToUse ?? ""}`));
  const negativeTokens = metadata.whenNotToUse ? new Set(tokenizeMultilingual(metadata.whenNotToUse)) : null;

  let score = 0;
  let positiveMatches = 0;
  for (const token of tokens) {
    let tokenScore = 0;
    if (hasTokenMatch(token, nameTokens)) tokenScore += 6;
    if (hasTokenMatch(token, tagTokens)) tokenScore += 5;
    if (hasTokenMatch(token, bodyTokens)) tokenScore += 2.5;
    if (tokenScore > 0) {
      score += tokenScore;
      positiveMatches += 1;
    }
  }
  if (negativeTokens) {
    for (const token of tokens) {
      if (hasTokenMatch(token, negativeTokens)) score -= 4;
    }
  }
  if (positiveMatches === 0 || score <= 0) return 0;
  if (metadata.isHubDataset) score += 1.5;
  if (preferredIds.has(database.databaseId)) score += 3;
  return Math.round(score * 100) / 100;
}

export function selectHubCandidates(
  databases: DatabaseSummary[],
  question: string,
  options: { domain?: string; preferredDatabaseIds?: string[]; maxCandidates?: number } = {}
): ScoredHubCandidate[] {
  const tokens = tokenizeMultilingual(question);
  if (!tokens.length) return [];

  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredIds = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const maxCandidates = clamp(options.maxCandidates, 5, 1, 10);

  const scored: ScoredHubCandidate[] = [];
  for (const database of databases) {
    if (database.status && database.status.toLowerCase() !== "active") continue;
    const { metadata, positiveSummary } = parseHubRoutingMetadata(database.tagsJson, database.llmSummary);
    if (domainFilter && metadata.domain?.toLowerCase() !== domainFilter) continue;
    const score = scoreDatabase(database, metadata, positiveSummary, tokens, preferredIds);
    if (score >= MIN_RELEVANCE_SCORE) scored.push({ database, metadata, score });
  }
  scored.sort((a, b) => b.score - a.score || a.database.databaseId.localeCompare(b.database.databaseId));
  return scored.slice(0, maxCandidates);
}

async function loadPublicCatalog(env: RuntimeEnv, deps: HubRouterDeps): Promise<DatabaseSummary[]> {
  const now = (deps.now ?? Date.now)();
  const key = `${env.KINIC_WIKI_IC_HOST ?? ""}\0${env.KINIC_WIKI_CANISTER_ID ?? ""}`;
  const cached = publicCatalogCache.get(key);
  if (cached && cached.expiresAt > now) return cached.databases;
  const databases = await (deps.listDatabases ?? listDatabases)(env);
  if (databases.length > 0) {
    publicCatalogCache.set(key, { databases, expiresAt: now + PUBLIC_CATALOG_CACHE_TTL_MS });
  }
  return databases;
}

export async function routeAndQueryHub(env: RuntimeEnv, input: AskHubInput, deps: HubRouterDeps = {}): Promise<AskHubResult> {
  const question = input.question.trim();
  if (!question) {
    return { matched: false, reason: "empty_question", question: "", routing_method: "none", selected_databases: [], results: [] };
  }

  const databases = await loadPublicCatalog(env, deps);
  if (!databases.length) {
    return { matched: false, reason: "no_visible_databases", question, routing_method: "none", selected_databases: [], results: [] };
  }

  const maxDatabases = clamp(input.max_databases, 2, 1, 3);
  const candidates = selectHubCandidates(databases, question, {
    domain: input.domain,
    preferredDatabaseIds: input.preferred_database_ids,
    maxCandidates: maxDatabases
  });
  if (!candidates.length) {
    return { matched: false, reason: "no_relevant_dataset", question, routing_method: "lexical", selected_databases: [], results: [] };
  }

  const publicOrigin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "");
  const buildUrl = deps.databaseUrl ?? ((_e, id) => `${publicOrigin}/db/${encodeURIComponent(id)}`);
  const perDbBudget = Math.floor(clamp(input.budget_tokens, 4_000, 1_000, 16_000) / candidates.length);
  const tokens = tokenizeMultilingual(question);
  const entities = tokens.slice(0, 8);
  const depth = clamp(input.depth, 1, 0, 2);
  const fetchContext = deps.queryContext ?? queryContext;

  const asciiTokens = tokens.filter((t) => /^[a-z0-9][a-z0-9._-]*$/iu.test(t)).slice(0, 8);
  const fallbackTask = asciiTokens.join(" ");
  const hasAsciiFallback = fallbackTask.length > 0 && fallbackTask.toLowerCase() !== question.toLowerCase();

  const summaries: HubRoutedDatasetSummary[] = candidates.map((item) => ({
    database_id: item.database.databaseId,
    name: item.database.name,
    domain: item.metadata.domain,
    jurisdictions: [...item.metadata.jurisdictions],
    source: item.metadata.source,
    last_synced_at: item.metadata.lastSyncedAt,
    url: buildUrl(env, item.database.databaseId),
    routing_score: item.score,
    routing_method: "lexical"
  }));

  const settled = await Promise.allSettled(
    candidates.map(async (item) => {
      const first = await fetchContext(env, {
        databaseId: item.database.databaseId,
        task: question,
        entities,
        namespace: "/Knowledge",
        budgetTokens: perDbBudget,
        includeEvidence: input.include_evidence ?? true,
        depth
      });
      const onlyIndexFallback =
        first.searchHits.length === 0 &&
        (first.nodes.length === 0 || first.nodes.every((n) => n.node.path === "/Knowledge/index.md"));
      if (!onlyIndexFallback || !hasAsciiFallback) return first;
      const retried = await fetchContext(env, {
        databaseId: item.database.databaseId,
        task: fallbackTask,
        entities: asciiTokens,
        namespace: "/Knowledge",
        budgetTokens: perDbBudget,
        includeEvidence: input.include_evidence ?? true,
        depth
      });
      return retried.nodes.length > 0 ? retried : first;
    })
  );

  const results: HubRoutedResultItem[] = summaries.map((summary, i) => {
    const out = settled[i]!;
    if (out.status !== "fulfilled") {
      return { ...summary, context: null, error: out.reason instanceof Error ? out.reason.message : "context query failed" };
    }
    const ctx = out.value;
    let clipped = false;
    let remainingChars = perDbBudget * 4;
    const nodes = ctx.nodes.map(({ node }) => {
      const content = clipText(node.content, Math.min(MAX_HUB_NODE_CONTENT_CHARS, remainingChars));
      remainingChars -= content.length;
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
          refs: ev.refs.map((r) => ({
            source_path: r.sourcePath,
            link_text: r.linkText,
            raw_href: r.rawHref,
            source_updated_at: r.sourceUpdatedAt
          }))
        }))
      },
      error: null
    };
  });

  const anyGrounded = results.some((r) => r.context !== null && r.context.nodes.length > 0);
  const allErrored = results.every((r) => r.context === null);
  return {
    matched: anyGrounded,
    reason: anyGrounded ? "matched" : allErrored ? "context_unavailable" : "no_relevant_dataset",
    question,
    routing_method: "lexical",
    selected_databases: summaries,
    results
  };
}
