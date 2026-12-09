import curatedHubDatabases from "../../../shared/curated-hub-databases.json" with { type: "json" };
import { listDatabases, queryContext, type DatabaseSummary, type QueryContext, type RuntimeEnv } from "./vfs.js";

export const CURATED_HUB_DATABASE_IDS: ReadonlySet<string> = new Set([
  ...curatedHubDatabases.global,
  ...curatedHubDatabases.japan
]);

export function filterCuratedHubDatabases(
  databases: DatabaseSummary[],
  allowedDatabaseIds: ReadonlySet<string> | null = CURATED_HUB_DATABASE_IDS
): DatabaseSummary[] {
  if (!allowedDatabaseIds) return databases;
  return databases.filter((db) => allowedDatabaseIds.has(db.databaseId));
}

export type ScoredHubCandidate = { database: DatabaseSummary; tags: string[]; score: number };

export type AskHubInput = {
  question: string;
  search_terms?: string[];
  preferred_database_ids?: string[];
  max_databases?: number;
  budget_tokens?: number;
  include_evidence?: boolean;
  depth?: number;
};

export type HubRoutedDatasetSummary = {
  database_id: string;
  name: string;
  tags: string[];
  url: string;
  routing_score: number;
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
  allowedDatabaseIds?: ReadonlySet<string> | null;
};

const STOP_WORDS = new Set([
  "a", "all", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do", "does", "for", "from",
  "had", "has", "have", "how", "i", "in", "into", "is", "it", "me", "my", "need", "of", "on", "or", "our",
  "please", "should", "tell", "that", "the", "their", "they", "this", "to", "use", "using", "want", "we",
  "what", "when", "where", "which", "who", "why", "with", "would", "you", "your",
  "について", "教えて", "ください", "方法", "とは", "ある", "いる", "する", "できる", "です", "ます"
]);

const CANONICAL_CONTEXT_BASENAMES = new Set([
  "index.md",
  "facts.md",
  "preferences.md",
  "plans.md",
  "open_questions.md",
  "overview.md",
  "schema.md",
  "events.md",
  "summary.md",
  "provenance.md"
]);

const MIN_RELEVANCE_SCORE = 3.5;
const MAX_HUB_NODE_CONTENT_CHARS = 8_000;
const PUBLIC_CATALOG_CACHE_TTL_MS = 30_000;
const CJK_TOKEN = /^(?:\p{Script=Han}{2,}|\p{Script=Katakana}[\p{Script=Katakana}\u30FC]+|\p{Script=Hiragana}{2,}|\p{Script=Hangul}{2,})$/u;
const HIRAGANA_ONLY = /^\p{Script=Hiragana}+$/u;
// Field bitmask: 1 = name (+6), 2 = tags (+5), 4 = body (+2.5)
const MASK_WEIGHT = [0, 6, 5, 11, 2.5, 8.5, 7.5, 13.5] as const;

export type HubCatalogIndex = {
  entries: Array<{ database: DatabaseSummary; tags: string[] }>;
  postings: Map<string, Int32Array>; // packed (entryIndex << 3) | fieldMask
  cjkTerms: Array<[string, Int32Array]>;
  cjkAllBigrams: Map<string, Int32Array>; // bigram -> cjkTerms indices containing bigram
  cjkPrefixBigrams: Map<string, Int32Array>; // term.slice(0,2) -> cjkTerms indices starting with bigram
  cjkTermSeen: Uint8Array;
  scores: Float64Array;
  tokenMasks: Uint8Array;
};

type CatalogCacheEntry = { index: HubCatalogIndex; expiresAt: number; epoch: number };
const publicCatalogCache = new Map<string, CatalogCacheEntry>();
let cacheEpoch = 0;

export function clearHubCatalogCache(): void {
  cacheEpoch += 1;
  publicCatalogCache.clear();
}

export function parseTags(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

const NON_ASCII_RE = /[^\x00-\x7f]/;
const TOKEN_RE = /[a-z0-9][a-z0-9._-]*|\p{Script=Han}{2,}|\p{Script=Katakana}[\p{Script=Katakana}\u30FC]+|\p{Script=Hiragana}{2,}|\p{Script=Hangul}{2,}/gu;

export function tokenizeMultilingual(text: string): string[] {
  const normalized = (NON_ASCII_RE.test(text) ? text.normalize("NFKC") : text).toLowerCase();
  const raw = normalized.match(TOKEN_RE) ?? [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    if (t.length < 2 || STOP_WORDS.has(t) || seen.has(t)) return;
    seen.add(t);
    tokens.push(t);
  };
  for (const part of raw) {
    push(part);
    if (part.charCodeAt(0) < 0x80 && (part.includes("-") || part.includes("_") || part.includes("."))) {
      for (const sub of part.split(/[-_.]+/)) push(sub);
    }
  }
  return tokens;
}

function isCjkToken(token: string): boolean {
  return token.charCodeAt(0) >= 0x3000 && CJK_TOKEN.test(token);
}

function toCompactMap(source: Map<string, number[]>): Map<string, Int32Array> {
  const compact = new Map<string, Int32Array>();
  for (const [k, v] of source) compact.set(k, Int32Array.from(v));
  return compact;
}

export function buildHubCatalogIndex(databases: DatabaseSummary[]): HubCatalogIndex {
  const entries: HubCatalogIndex["entries"] = [];
  const postings = new Map<string, number[]>();
  const cjkPostings = new Map<string, number[]>();

  for (const database of databases) {
    if (database.status && database.status.toLowerCase() !== "active") continue;
    const idx = entries.length;
    const tags = parseTags(database.tagsJson);
    entries.push({ database, tags });

    const fieldMasks = new Map<string, number>();
    const addField = (text: string, bit: number) => {
      for (const t of tokenizeMultilingual(text)) fieldMasks.set(t, (fieldMasks.get(t) ?? 0) | bit);
    };
    addField(database.name, 1);
    addField(tags.join(" "), 2);
    addField(`${database.description} ${database.llmSummary ?? ""}`, 4);

    for (const [token, mask] of fieldMasks) {
      const packed = (idx << 3) | mask;
      const target = isCjkToken(token) ? cjkPostings : postings;
      const list = target.get(token);
      if (list) list.push(packed);
      else target.set(token, [packed]);
    }
  }
  const cjkTerms: Array<[string, Int32Array]> = [];
  const allBigrams = new Map<string, number[]>();
  const prefixBigrams = new Map<string, number[]>();
  for (const [term, list] of cjkPostings) {
    const termIdx = cjkTerms.length;
    cjkTerms.push([term, Int32Array.from(list)]);
    const prefix = term.slice(0, 2);
    const pList = prefixBigrams.get(prefix);
    if (pList) pList.push(termIdx);
    else prefixBigrams.set(prefix, [termIdx]);
    const seenBg = new Set<string>();
    for (let i = 0; i <= term.length - 2; i++) {
      const bg = term.slice(i, i + 2);
      if (seenBg.has(bg)) continue;
      seenBg.add(bg);
      const aList = allBigrams.get(bg);
      if (aList) aList.push(termIdx);
      else allBigrams.set(bg, [termIdx]);
    }
  }
  return {
    entries,
    postings: toCompactMap(postings),
    cjkTerms,
    cjkAllBigrams: toCompactMap(allBigrams),
    cjkPrefixBigrams: toCompactMap(prefixBigrams),
    cjkTermSeen: new Uint8Array(cjkTerms.length),
    scores: new Float64Array(entries.length),
    tokenMasks: new Uint8Array(entries.length)
  };
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  return value === undefined || !Number.isFinite(value) ? fallback : Math.min(max, Math.max(min, Math.trunc(value)));
}

export function clipText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  let end = maxChars;
  if (end > 0 && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

export function catalogIdfWeight(docFreq: number, totalDocs: number): number {
  if (!Number.isFinite(docFreq) || !Number.isFinite(totalDocs) || totalDocs < 3 || docFreq <= 1) return 1;
  const clampedDf = Math.min(docFreq, totalDocs);
  const ratio = (clampedDf - 1) / (totalDocs - 1);
  return 0.2 + 0.8 * Math.sqrt(Math.max(0, 1 - ratio));
}

function normalizePhrase(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

function dedupeNormalizedTerms(terms: string[] | undefined, limit: number): string[] {
  if (!terms?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of terms) {
    const clean = normalizePhrase(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

function mergeQueryTokens(question: string, searchTerms?: string[]): string[] {
  const base = tokenizeMultilingual(question);
  if (!searchTerms?.length) return base;
  const seen = new Set(base);
  const merged = [...base];
  for (const term of searchTerms) {
    for (const tok of tokenizeMultilingual(term)) {
      if (seen.has(tok)) continue;
      seen.add(tok);
      merged.push(tok);
    }
  }
  return merged;
}

export function selectHubCandidatesFromIndex(
  index: HubCatalogIndex,
  question: string,
  options: { preferredDatabaseIds?: string[]; maxCandidates?: number; searchTerms?: string[] } = {}
): ScoredHubCandidate[] {
  const tokens = mergeQueryTokens(question, options.searchTerms);
  const totalDocs = index.entries.length;
  if (!tokens.length || !totalDocs) return [];

  const preferredIds = options.preferredDatabaseIds?.length
    ? new Set(options.preferredDatabaseIds.map((id) => id.trim()).filter(Boolean))
    : null;
  const maxCandidates = clamp(options.maxCandidates, 5, 1, 10);
  const { scores, tokenMasks, cjkTermSeen } = index;
  const touched: number[] = [];
  const tokenTouched: number[] = [];
  const seenCjkTerms: number[] = [];

  const visitCjkList = (token: string, termIds: Int32Array | undefined): void => {
    if (!termIds) return;
    for (let k = 0; k < termIds.length; k++) {
      const t: number = termIds[k]!;
      if (cjkTermSeen[t]) continue;
      cjkTermSeen[t] = 1;
      seenCjkTerms.push(t);
      const [term, list] = index.cjkTerms[t]!;
      if (!token.includes(term) && !term.includes(token)) continue;
      for (let i = 0; i < list.length; i++) {
        const packed: number = list[i]!;
        const idx = packed >>> 3;
        if (tokenMasks[idx] === 0) tokenTouched.push(idx);
        tokenMasks[idx] = tokenMasks[idx]! | (packed & 7);
      }
    }
  };

  for (const token of tokens) {
    if (isCjkToken(token)) {
      visitCjkList(token, index.cjkAllBigrams.get(token.slice(0, 2)));
      for (let i = 0; i <= token.length - 2; i++) {
        visitCjkList(token, index.cjkPrefixBigrams.get(token.slice(i, i + 2)));
      }
      for (let i = 0; i < seenCjkTerms.length; i++) cjkTermSeen[seenCjkTerms[i]!] = 0;
      seenCjkTerms.length = 0;
      if (tokenTouched.length === 0) continue;
      const idf = catalogIdfWeight(tokenTouched.length, totalDocs);
      for (let i = 0; i < tokenTouched.length; i++) {
        const idx = tokenTouched[i]!;
        if (scores[idx] === 0) touched.push(idx);
        scores[idx] = scores[idx]! + MASK_WEIGHT[tokenMasks[idx]!]! * idf;
        tokenMasks[idx] = 0;
      }
      tokenTouched.length = 0;
    } else {
      const postingsList = index.postings.get(token);
      if (!postingsList) continue;
      const idf = catalogIdfWeight(postingsList.length, totalDocs);
      for (let i = 0; i < postingsList.length; i++) {
        const packed: number = postingsList[i]!;
        const idx = packed >>> 3;
        if (scores[idx] === 0) touched.push(idx);
        scores[idx] = scores[idx]! + MASK_WEIGHT[packed & 7]! * idf;
      }
    }
  }

  const topIdx: number[] = [];
  const topScore: number[] = [];
  for (let i = 0; i < touched.length; i++) {
    const idx = touched[i]!;
    const rawScore = scores[idx]!;
    scores[idx] = 0;
    const entry = index.entries[idx]!;
    const total = Math.round((rawScore + (preferredIds?.has(entry.database.databaseId) ? 3 : 0)) * 100) / 100;
    if (total < MIN_RELEVANCE_SCORE) continue;
    const id = entry.database.databaseId;
    let pos = topIdx.length;
    while (pos > 0) {
      const prevScore = topScore[pos - 1]!;
      const prevId = index.entries[topIdx[pos - 1]!]!.database.databaseId;
      if (total < prevScore || (total === prevScore && id >= prevId)) break;
      pos -= 1;
    }
    if (pos < maxCandidates) {
      topIdx.splice(pos, 0, idx);
      topScore.splice(pos, 0, total);
      if (topIdx.length > maxCandidates) {
        topIdx.pop();
        topScore.pop();
      }
    }
  }
  return topIdx.map((idx, i) => {
    const entry = index.entries[idx]!;
    return { database: entry.database, tags: entry.tags, score: topScore[i]! };
  });
}

export function selectHubCandidates(
  databases: DatabaseSummary[],
  question: string,
  options: { preferredDatabaseIds?: string[]; maxCandidates?: number; searchTerms?: string[] } = {}
): ScoredHubCandidate[] {
  return selectHubCandidatesFromIndex(buildHubCatalogIndex(databases), question, options);
}

async function loadPublicCatalogIndex(env: RuntimeEnv, deps: HubRouterDeps): Promise<HubCatalogIndex> {
  const allowedIds = deps.allowedDatabaseIds !== undefined
    ? deps.allowedDatabaseIds
    : deps.listDatabases
      ? null
      : CURATED_HUB_DATABASE_IDS;
  const useCache = deps.allowedDatabaseIds === undefined || deps.allowedDatabaseIds === CURATED_HUB_DATABASE_IDS;
  const now = (deps.now ?? Date.now)();
  const scope = allowedIds ? "curated" : "all";
  const key = `${env.KINIC_WIKI_IC_HOST ?? ""}\0${env.KINIC_WIKI_CANISTER_ID ?? ""}\0${scope}`;
  if (useCache) {
    const cached = publicCatalogCache.get(key);
    if (cached && cached.expiresAt > now) return cached.index;
  }

  const startEpoch = cacheEpoch;
  const rawDatabases = await (deps.listDatabases ?? listDatabases)(env);
  const databases = filterCuratedHubDatabases(rawDatabases, allowedIds);
  const index = buildHubCatalogIndex(databases);
  if (useCache && databases.length > 0 && startEpoch === cacheEpoch) {
    const latest = publicCatalogCache.get(key);
    if (!latest || latest.expiresAt <= now) {
      publicCatalogCache.set(key, { index, expiresAt: now + PUBLIC_CATALOG_CACHE_TTL_MS, epoch: startEpoch });
    }
  }
  return index;
}

function extractFallbackKeywords(database: DatabaseSummary, tags: string[], queryTokens: string[]): string[] {
  const fieldWeights = new Map<string, number>();
  const addField = (text: string, weight: number, allowHiragana: boolean) => {
    for (const t of tokenizeMultilingual(text)) {
      if (!allowHiragana && HIRAGANA_ONLY.test(t)) continue;
      if (weight > (fieldWeights.get(t) ?? 0)) fieldWeights.set(t, weight);
    }
  };
  addField(database.name, 6, true);
  addField(tags.join(" "), 5, true);
  addField(`${database.description} ${database.llmSummary ?? ""}`, 2.5, false);

  const scored = new Map<string, number>();
  const bump = (term: string, weight: number) => {
    const score = weight + (term.length >= 3 ? 1.5 : 0);
    if (score > (scored.get(term) ?? 0)) scored.set(term, score);
  };
  for (const qTok of queryTokens) {
    const exact = fieldWeights.get(qTok);
    if (exact !== undefined) {
      bump(qTok, exact);
      continue;
    }
    if (!isCjkToken(qTok) || HIRAGANA_ONLY.test(qTok)) continue;
    for (const [dbTok, weight] of fieldWeights) {
      if (!isCjkToken(dbTok) || HIRAGANA_ONLY.test(dbTok)) continue;
      const candidate = qTok.includes(dbTok) ? dbTok : dbTok.includes(qTok) ? qTok : null;
      if (candidate) bump(candidate, weight);
    }
  }

  const ranked = [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .map(([term]) => term);

  const distinct: string[] = [];
  for (const term of ranked) {
    if (isCjkToken(term) && distinct.some((kept) => isCjkToken(kept) && (kept.includes(term) || term.includes(kept)))) continue;
    distinct.push(term);
  }
  return distinct;
}

function buildFallbackAttempts(
  question: string,
  database: DatabaseSummary,
  tags: string[],
  tokens: string[],
  asciiTokens: string[],
  searchTerms: string[]
): Array<{ task: string; entities: string[] }> {
  const attempts: Array<{ task: string; entities: string[] }> = [];
  const seen = new Set<string>([normalizePhrase(question).toLowerCase()]);
  const add = (words: string[]) => {
    const clean = dedupeNormalizedTerms(words, 8);
    if (!clean.length) return;
    const task = clean.join(" ");
    const key = normalizePhrase(task).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push({ task, entities: clean });
  };

  const matched = extractFallbackKeywords(database, tags, tokens);
  const matchedSet = new Set(matched);
  const cleanSearchTerms = dedupeNormalizedTerms(searchTerms, 2);
  if (asciiTokens.length >= 2 && asciiTokens.every((t) => matchedSet.has(t))) add(asciiTokens);
  if (cleanSearchTerms.length > 0) add(cleanSearchTerms);
  if (matched.length >= 2) add(matched.slice(0, 2));
  if (cleanSearchTerms.length > 1) add(cleanSearchTerms.slice(0, 1));
  if (matched.length >= 1) add(matched.slice(0, 1));
  if (asciiTokens.length > 0) add(asciiTokens);
  return attempts.slice(0, 2);
}

function isCanonicalNamespaceNode(namespace: string, path: string): boolean {
  const prefix = namespace.replace(/\/+$/u, "");
  const expectedPrefix = prefix ? `${prefix}/` : "/";
  if (!path.startsWith(expectedPrefix)) return false;
  const rest = path.slice(expectedPrefix.length);
  return !rest.includes("/") && CANONICAL_CONTEXT_BASENAMES.has(rest);
}

function countNonFolderNodes(ctx: QueryContext): number {
  return ctx.nodes.filter(({ node }) => node.kind !== "folder").length;
}

function countRetrievedContentNodes(ctx: QueryContext): number {
  return ctx.nodes.filter(
    ({ node }) => node.kind !== "folder" && node.content.trim().length > 0 && !isCanonicalNamespaceNode(ctx.namespace, node.path)
  ).length;
}

function needsSearchFallback(ctx: QueryContext): boolean {
  return countRetrievedContentNodes(ctx) === 0;
}

export async function routeAndQueryHub(env: RuntimeEnv, input: AskHubInput, deps: HubRouterDeps = {}): Promise<AskHubResult> {
  const question = input.question.trim();
  if (!question) {
    return { matched: false, reason: "empty_question", question: "", selected_databases: [], results: [] };
  }

  const index = await loadPublicCatalogIndex(env, deps);
  if (!index.entries.length) {
    return { matched: false, reason: "no_visible_databases", question, selected_databases: [], results: [] };
  }

  const searchTerms = dedupeNormalizedTerms(input.search_terms, 12);
  const maxDatabases = clamp(input.max_databases, 2, 1, 3);
  const candidates = selectHubCandidatesFromIndex(index, question, {
    preferredDatabaseIds: input.preferred_database_ids,
    maxCandidates: maxDatabases,
    searchTerms
  });
  if (!candidates.length) {
    return { matched: false, reason: "no_relevant_dataset", question, selected_databases: [], results: [] };
  }

  const publicOrigin = (env.KINIC_WIKI_PUBLIC_ORIGIN ?? "https://wiki.kinic.xyz").replace(/\/+$/u, "");
  const buildUrl = deps.databaseUrl ?? ((_e, id) => `${publicOrigin}/db/${encodeURIComponent(id)}`);
  const defaultTotalBudget = Math.min(16_000, 4_000 * candidates.length);
  const perDbBudget = Math.floor(clamp(input.budget_tokens, defaultTotalBudget, 1_000, 16_000) / candidates.length);
  const questionTokens = tokenizeMultilingual(question);
  const searchTermTokens = searchTerms.length ? tokenizeMultilingual(searchTerms.join(" ")) : [];
  const tokens = [...new Set([...questionTokens, ...searchTermTokens])];
  const entities = [...new Set([...searchTermTokens, ...questionTokens])].slice(0, 8);
  const depth = clamp(input.depth, 1, 0, 2);
  const fetchContext = deps.queryContext ?? queryContext;

  const asciiTokens = tokens.filter((t) => /^[a-z0-9][a-z0-9._-]*$/iu.test(t)).slice(0, 8);

  const summaries: HubRoutedDatasetSummary[] = candidates.map((item) => ({
    database_id: item.database.databaseId,
    name: item.database.name,
    tags: item.tags,
    url: buildUrl(env, item.database.databaseId),
    routing_score: item.score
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
      if (!needsSearchFallback(first)) return first;
      const fallbackAttempts = buildFallbackAttempts(question, item.database, item.tags, tokens, asciiTokens, searchTerms);
      let best = first;
      for (const attempt of fallbackAttempts) {
        try {
          const retried = await fetchContext(env, {
            databaseId: item.database.databaseId,
            task: attempt.task,
            entities: attempt.entities,
            namespace: "/Knowledge",
            budgetTokens: perDbBudget,
            includeEvidence: input.include_evidence ?? true,
            depth
          });
          if (!needsSearchFallback(retried)) return retried;
          if (countNonFolderNodes(retried) > countNonFolderNodes(best)) best = retried;
        } catch {
          // Optional fallback retry failed; keep best prior result and try remaining attempt
        }
      }
      return best;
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
    const nodes = ctx.nodes
      .filter(({ node }) => node.kind !== "folder")
      .map(({ node }) => {
        const content = clipText(node.content, Math.min(MAX_HUB_NODE_CONTENT_CHARS, remainingChars));
        remainingChars -= content.length;
        if (content.length !== node.content.length) clipped = true;
        return { path: node.path, kind: node.kind, content, etag: node.etag, updated_at: node.updatedAt };
      });
    const returnedPaths = new Set(nodes.map((n) => n.path));
    return {
      ...summary,
      context: {
        task: ctx.task,
        namespace: ctx.namespace,
        truncated: ctx.truncated || clipped,
        nodes,
        evidence: ctx.evidence
          .filter((ev) => returnedPaths.has(ev.nodePath))
          .map((ev) => ({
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
    selected_databases: summaries,
    results
  };
}
