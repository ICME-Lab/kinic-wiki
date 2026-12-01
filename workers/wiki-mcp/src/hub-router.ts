// Where: workers/wiki-mcp/src/hub-router.ts
// What: Auto-routing engine for Kinic Wiki Knowledge Hub (/hub/mcp and ask_hub).
// Why: Users should connect one MCP endpoint and let the Hub pick relevant datasets automatically with noise guards and provenance.

import { JevError, rerankWithJev } from "@kinic/jev-reranker";
import { listDatabases, queryContext, type DatabaseSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export type HubDatasetMetadata = {
  isHubDataset: boolean;
  domain: string | null;
  jurisdictions: string[];
  tags: string[];
  plainTags: string[];
  source: string | null;
  lastSyncedAt: string | null;
  cadence: string | null;
  whenToUse: string | null;
  whenNotToUse: string | null;
};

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
    nodes: Array<{
      path: string;
      kind: string;
      content: string;
      etag: string;
      updated_at: string;
    }>;
    evidence: Array<{
      node_path: string;
      refs: Array<{
        source_path: string;
        link_text: string;
        raw_href: string;
        source_updated_at: string | null;
      }>;
    }>;
  } | null;
  error: string | null;
};

export type AskHubOutput = {
  matched: boolean;
  reason: "matched" | "no_relevant_dataset" | "no_visible_databases" | "empty_question";
  question: string;
  routing_method: "lexical" | "jev_rerank" | "none";
  selected_databases: HubRoutedDatasetSummary[];
  results: HubRoutedResultItem[];
};

export type HubRouterDeps = {
  listDatabases?: (env: RuntimeEnv) => Promise<DatabaseSummary[]>;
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

const ASCII_STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "to", "of", "in", "on", "for", "by", "with", "about", "as", "at", "from",
  "and", "or", "not", "this", "that", "these", "those", "it", "its",
  "what", "when", "where", "who", "why", "how", "which", "can", "could",
  "should", "would", "do", "does", "did", "please", "tell", "me", "explain",
  "hello", "hi", "hey", "thanks", "thank", "you", "good", "morning", "evening"
]);

const DEFAULT_MAX_DATABASES = 2;
const MAX_ALLOWED_DATABASES = 3;
const MAX_CANDIDATES_FOR_RERANK = 5;
const DEFAULT_HUB_BUDGET_TOKENS = 4_000;
const MAX_HUB_BUDGET_TOKENS = 16_000;
const MAX_HUB_NODE_CONTENT_CHARS = 8_000;
const MIN_LEXICAL_SCORE = 3;
const PREFERRED_BOOST = 1.5;
const DEFAULT_PUBLIC_ORIGIN = "https://wiki.kinic.xyz";

export function parseTagsJson(tagsJson: string): string[] {
  try {
    const decoded: unknown = JSON.parse(tagsJson);
    if (Array.isArray(decoded)) {
      return decoded
        .filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
        .map((tag) => tag.trim());
    }
  } catch {
    return [];
  }
  return [];
}

function extractLabeledLine(text: string | null | undefined, label: string): string | null {
  if (!text) return null;
  const regex = new RegExp(`(?:^|\\n)\\s*${label}\\s*:\\s*([^\\n]+)`, "i");
  const match = text.match(regex);
  return match?.[1]?.trim() || null;
}

export function parseHubMetadata(database: DatabaseSummary): HubDatasetMetadata {
  const tags = parseTagsJson(database.tagsJson);
  let isHubDataset = false;
  let domain: string | null = null;
  const jurisdictions: string[] = [];
  const plainTags: string[] = [];
  let source: string | null = null;
  let lastSyncedAt: string | null = null;
  let cadence: string | null = null;

  for (const tag of tags) {
    const lower = tag.toLowerCase();
    if (lower === "hub:dataset") {
      isHubDataset = true;
    } else if (lower.startsWith("domain:") && tag.length > 7) {
      domain = tag.slice(7).trim().toLowerCase();
    } else if (lower.startsWith("jurisdiction:") && tag.length > 13) {
      jurisdictions.push(tag.slice(13).trim().toLowerCase());
    } else if (lower.startsWith("source:") && tag.length > 7) {
      source = tag.slice(7).trim();
    } else if (lower.startsWith("synced:") && tag.length > 7) {
      lastSyncedAt = tag.slice(7).trim();
    } else if (lower.startsWith("cadence:") && tag.length > 8) {
      cadence = tag.slice(8).trim().toLowerCase();
    } else {
      plainTags.push(tag);
    }
  }

  let whenToUse = extractLabeledLine(database.llmSummary, "when to use");
  let whenNotToUse = extractLabeledLine(database.llmSummary, "when not to use");

  if (!whenToUse && !whenNotToUse && database.llmSummary?.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(database.llmSummary) as Record<string, unknown>;
      if (typeof parsed.when_to_use === "string") whenToUse = parsed.when_to_use.trim();
      if (typeof parsed.when_not_to_use === "string") whenNotToUse = parsed.when_not_to_use.trim();
      if (!domain && typeof parsed.domain === "string") domain = parsed.domain.trim().toLowerCase();
      if (!source && typeof parsed.source === "string") source = parsed.source.trim();
      if (!lastSyncedAt && typeof parsed.last_synced_at === "string") lastSyncedAt = parsed.last_synced_at.trim();
    } catch {
      // Plain text summary; ignore JSON parse error.
    }
  }

  return {
    isHubDataset,
    domain,
    jurisdictions,
    tags,
    plainTags,
    source,
    lastSyncedAt,
    cadence,
    whenToUse,
    whenNotToUse
  };
}

/**
 * Extracts normalized tokens supporting both ASCII words and CJK (Japanese/Chinese/Korean) bigrams.
 */
export function tokenizeMultilingual(text: string): string[] {
  const normalized = text.normalize("NFKC").toLowerCase();
  const tokens = new Set<string>();

  for (const match of normalized.matchAll(/[a-z0-9][a-z0-9._-]{1,}/gu)) {
    const token = match[0].replace(/^[._-]+|[._-]+$/gu, "");
    if (token.length >= 2 && !ASCII_STOP_WORDS.has(token)) {
      tokens.add(token);
    }
  }

  // Extract Han (kanji) and Katakana (with prolonged sound mark) sequences separately
  // so compound phrases like "インボイス制度" yield both "インボイス" and "制度".
  for (const pattern of [/\p{Script=Han}{2,}/gu, /[\p{Script=Katakana}ー]{2,}/gu]) {
    for (const match of normalized.matchAll(pattern)) {
      const term = match[0];
      tokens.add(term);
      if (term.length > 2) {
        for (let i = 0; i < term.length - 1; i++) {
          tokens.add(term.slice(i, i + 2));
        }
      }
    }
  }

  return [...tokens].slice(0, 48);
}

export function scoreHubDatabase(
  database: DatabaseSummary,
  queryTokens: string[],
  options: { preferred?: boolean } = {}
): ScoredHubCandidate {
  const metadata = parseHubMetadata(database);
  if (queryTokens.length === 0) {
    return { database, metadata, score: 0, matchedTokens: [], preferred: Boolean(options.preferred) };
  }

  const fields: Array<{ text: string; weight: number }> = [
    { text: database.name, weight: 4 },
    { text: [metadata.domain ?? "", ...metadata.jurisdictions, ...metadata.plainTags].join(" "), weight: 3 },
    { text: metadata.whenToUse ?? "", weight: 3 },
    { text: database.llmSummary ?? "", weight: 2 },
    { text: database.description, weight: 1.5 }
  ].map((field) => ({ ...field, text: field.text.normalize("NFKC").toLowerCase() }));

  const negativeText = (metadata.whenNotToUse ?? "").normalize("NFKC").toLowerCase();

  let score = 0;
  let negativeHits = 0;
  const matchedTokens: string[] = [];

  for (const token of queryTokens) {
    let tokenScore = 0;
    for (const field of fields) {
      if (field.text && field.text.includes(token)) {
        tokenScore += field.weight;
      }
    }
    if (tokenScore > 0) {
      score += tokenScore;
      matchedTokens.push(token);
    }
    if (negativeText && negativeText.includes(token)) {
      negativeHits++;
    }
  }

  if (negativeHits > 0) {
    score = Math.max(0, score - negativeHits * 3);
  }

  if (score > 0 && metadata.isHubDataset) {
    score += 0.5;
  }

  const preferred = Boolean(options.preferred);
  if (score > 0 && preferred) {
    score += PREFERRED_BOOST;
  }

  return { database, metadata, score, matchedTokens, preferred };
}

export function selectHubCandidates(
  databases: DatabaseSummary[],
  question: string,
  options: {
    domain?: string;
    preferredDatabaseIds?: string[];
    maxCandidates?: number;
    minScore?: number;
  } = {}
): ScoredHubCandidate[] {
  const tokens = tokenizeMultilingual(question);
  if (tokens.length === 0) {
    return [];
  }

  const domainFilter = options.domain?.trim().toLowerCase() || null;
  const preferredSet = new Set((options.preferredDatabaseIds ?? []).map((id) => id.trim()).filter(Boolean));
  const minScore = options.minScore ?? MIN_LEXICAL_SCORE;
  const maxCandidates = options.maxCandidates ?? MAX_CANDIDATES_FOR_RERANK;

  return databases
    .map((database) => scoreHubDatabase(database, tokens, { preferred: preferredSet.has(database.databaseId) }))
    .filter((candidate) => {
      if (domainFilter && candidate.metadata.domain !== domainFilter) {
        return false;
      }
      return candidate.score >= minScore;
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        Number(right.preferred) - Number(left.preferred) ||
        left.database.name.localeCompare(right.database.name) ||
        left.database.databaseId.localeCompare(right.database.databaseId)
    )
    .slice(0, maxCandidates);
}

function defaultDatabaseUrl(env: RuntimeEnv, databaseId: string): string {
  const origin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/u, "");
  return `${origin}/db/${encodeURIComponent(databaseId)}`;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export async function routeAndQueryHub(
  env: RuntimeEnv,
  input: AskHubInput,
  deps: HubRouterDeps = {}
): Promise<AskHubOutput> {
  const question = input.question.replace(/\s+/gu, " ").trim();
  if (!question) {
    return {
      matched: false,
      reason: "empty_question",
      question: "",
      routing_method: "none",
      selected_databases: [],
      results: []
    };
  }

  const fetchDatabases = deps.listDatabases ?? listDatabases;
  const fetchContext = deps.queryContext ?? queryContext;
  const rerank = deps.rerank ?? rerankWithJev;
  const buildUrl = deps.databaseUrl ?? defaultDatabaseUrl;

  const databases = await fetchDatabases(env);
  if (databases.length === 0) {
    return {
      matched: false,
      reason: "no_visible_databases",
      question,
      routing_method: "none",
      selected_databases: [],
      results: []
    };
  }

  const maxDatabases = clampInt(input.max_databases, DEFAULT_MAX_DATABASES, 1, MAX_ALLOWED_DATABASES);
  const candidates = selectHubCandidates(databases, question, {
    domain: input.domain,
    preferredDatabaseIds: input.preferred_database_ids,
    maxCandidates: MAX_CANDIDATES_FOR_RERANK
  });

  if (candidates.length === 0) {
    return {
      matched: false,
      reason: "no_relevant_dataset",
      question,
      routing_method: "lexical",
      selected_databases: [],
      results: []
    };
  }

  let selected = candidates.slice(0, maxDatabases);
  let routingMethod: "lexical" | "jev_rerank" = "lexical";

  const canRerank =
    candidates.length > 1 &&
    (deps.rerank !== undefined || (env.MCP_SEARCH_RERANK_ENABLED === "true" && Boolean(env.TYPESAFE_API_KEY?.trim())));

  if (canRerank) {
    try {
      const candidateById = new Map(candidates.map((candidate) => [candidate.database.databaseId, candidate]));
      const reranked = await rerank({
        intent: question,
        candidates: candidates.map((candidate) => ({
          path: candidate.database.databaseId,
          preview: [
            candidate.database.name,
            candidate.metadata.domain ? `domain:${candidate.metadata.domain}` : "",
            candidate.database.description,
            candidate.metadata.whenToUse ? `When to use: ${candidate.metadata.whenToUse}` : "",
            candidate.metadata.whenNotToUse ? `When not to use: ${candidate.metadata.whenNotToUse}` : ""
          ]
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
      const resolved = reranked.candidates
        .slice(0, maxDatabases)
        .map((item) => candidateById.get(item.path))
        .filter((item): item is ScoredHubCandidate => item !== undefined);
      if (resolved.length > 0) {
        selected = resolved;
        routingMethod = "jev_rerank";
      }
    } catch (error) {
      const code = error instanceof JevError ? error.code : "jev_unavailable";
      console.log(JSON.stringify({ event: "mcp_hub_route_fallback", reason: code }));
    }
  }

  const perDbBudget = Math.max(
    1_000,
    Math.floor(clampInt(input.budget_tokens, DEFAULT_HUB_BUDGET_TOKENS, 1_000, MAX_HUB_BUDGET_TOKENS) / selected.length)
  );
  const includeEvidence = input.include_evidence ?? true;
  const depth = clampInt(input.depth, 1, 0, 2);
  const entities = tokenizeMultilingual(question).slice(0, 8);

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
        includeEvidence,
        depth
      })
    )
  );

  const results: HubRoutedResultItem[] = summaries.map((summary, index) => {
    const outcome = settled[index]!;
    if (outcome.status === "fulfilled") {
      const ctx = outcome.value;
      let anyClipped = false;
      const nodes = ctx.nodes.map((entry) => {
        const raw = entry.node.content;
        const content = raw.length > MAX_HUB_NODE_CONTENT_CHARS ? raw.slice(0, MAX_HUB_NODE_CONTENT_CHARS) : raw;
        if (content.length !== raw.length) anyClipped = true;
        return {
          path: entry.node.path,
          kind: entry.node.kind,
          content,
          etag: entry.node.etag,
          updated_at: entry.node.updatedAt
        };
      });
      return {
        ...summary,
        context: {
          task: ctx.task,
          namespace: ctx.namespace,
          truncated: ctx.truncated || anyClipped,
          nodes,
          evidence: ctx.evidence.map((ev) => ({
            node_path: ev.nodePath,
            refs: ev.refs.map((ref) => ({
              source_path: ref.sourcePath,
              link_text: ref.linkText,
              raw_href: ref.rawHref,
              source_updated_at: ref.sourceUpdatedAt
            }))
          }))
        },
        error: null
      };
    }
    return {
      ...summary,
      context: null,
      error: outcome.reason instanceof Error ? outcome.reason.message : "context query failed"
    };
  });

  return {
    matched: true,
    reason: "matched",
    question,
    routing_method: routingMethod,
    selected_databases: summaries,
    results
  };
}
