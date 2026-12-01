// Where: packages/vfs-client-core/hub-metadata.ts
// What: Shared parser for Knowledge Hub structured tags and routing guidance.
// Why: Single source of truth used by both workers/wiki-mcp and wikibrowser.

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

const WHEN_TO_USE_RE = /(?:^|\n)\s*when to use\s*:\s*([^\n]+)/i;
const WHEN_NOT_TO_USE_RE = /(?:^|\n)\s*when not to use\s*:\s*([^\n]+)/i;

export function parseTagsJson(tagsJson: string): string[] {
  try {
    const decoded: unknown = JSON.parse(tagsJson);
    return Array.isArray(decoded)
      ? decoded.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim())
      : [];
  } catch {
    return [];
  }
}

export function parseHubDatasetMetadata(tagsJson: string, llmSummary?: string | null): HubDatasetMetadata {
  const tags = parseTagsJson(tagsJson);
  let isHubDataset = false;
  let domain: string | null = null;
  const jurisdictions: string[] = [];
  const plainTags: string[] = [];
  let source: string | null = null;
  let lastSyncedAt: string | null = null;
  let cadence: string | null = null;

  for (const tag of tags) {
    const lower = tag.toLowerCase();
    if (lower === "hub:dataset") isHubDataset = true;
    else if (lower.startsWith("domain:") && tag.length > 7) domain = tag.slice(7).trim().toLowerCase();
    else if (lower.startsWith("jurisdiction:") && tag.length > 13) {
      const code = tag.slice(13).trim().toLowerCase();
      if (code && !jurisdictions.includes(code)) jurisdictions.push(code);
    }
    else if (lower.startsWith("source:") && tag.length > 7) source = tag.slice(7).trim();
    else if (lower.startsWith("synced:") && tag.length > 7) lastSyncedAt = tag.slice(7).trim();
    else if (lower.startsWith("cadence:") && tag.length > 8) cadence = tag.slice(8).trim().toLowerCase();
    else plainTags.push(tag);
  }

  let whenToUse = llmSummary?.match(WHEN_TO_USE_RE)?.[1]?.trim() || null;
  let whenNotToUse = llmSummary?.match(WHEN_NOT_TO_USE_RE)?.[1]?.trim() || null;

  if (!whenToUse && !whenNotToUse && llmSummary?.trim().startsWith("{")) {
    try {
      const p = JSON.parse(llmSummary) as Record<string, unknown>;
      if (typeof p.when_to_use === "string") whenToUse = p.when_to_use.trim() || null;
      if (typeof p.when_not_to_use === "string") whenNotToUse = p.when_not_to_use.trim() || null;
      if (!domain && typeof p.domain === "string") domain = p.domain.trim().toLowerCase() || null;
      if (!source && typeof p.source === "string") source = p.source.trim() || null;
      if (!lastSyncedAt && typeof p.last_synced_at === "string") lastSyncedAt = p.last_synced_at.trim() || null;
    } catch {
      // Plain text summary.
    }
  }

  return { isHubDataset, domain, jurisdictions, tags, plainTags, source, lastSyncedAt, cadence, whenToUse, whenNotToUse };
}
