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

const GUIDANCE_LINE = /^[^\S\r\n]*when (not )?to use[^\S\r\n]*:(.*)$/gim;

function parseSummary(text: string) {
  const fields = new Map<string, string>();
  if (text.trimStart().startsWith("{")) {
    try {
      for (const [key, value] of Object.entries(JSON.parse(text))) {
        if (typeof value === "string" && value.trim()) fields.set(key, value.trim());
      }
      return fields;
    } catch {
      // A malformed object is still usable as plain text.
    }
  }
  const summary = text.replace(GUIDANCE_LINE, (_, negative, value: string) => {
    const key = negative ? "when_not_to_use" : "when_to_use";
    if (value.trim() && !fields.has(key)) fields.set(key, value.trim());
    return "";
  }).trim();
  if (summary) fields.set("summary", summary);
  return fields;
}

export function parseTagsJson(tagsJson: string): string[] {
  try {
    const decoded: unknown = JSON.parse(tagsJson);
    return Array.isArray(decoded)
      ? decoded.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function parseHubDatasetMetadata(tagsJson: string, llmSummary?: string | null): HubDatasetMetadata {
  return parseHubRoutingMetadata(tagsJson, llmSummary).metadata;
}

export function parseHubRoutingMetadata(tagsJson: string, llmSummary?: string | null) {
  const tags = parseTagsJson(tagsJson);
  let isHubDataset = false;
  let domain: string | null = null;
  const jurisdictions = new Set<string>();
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
      if (code) jurisdictions.add(code);
    } else if (lower.startsWith("source:") && tag.length > 7) source = tag.slice(7).trim();
    else if (lower.startsWith("synced:") && tag.length > 7) lastSyncedAt = tag.slice(7).trim();
    else if (lower.startsWith("cadence:") && tag.length > 8) cadence = tag.slice(8).trim().toLowerCase();
    else plainTags.push(tag);
  }

  const summary = llmSummary ? parseSummary(llmSummary) : null;
  const metadata: HubDatasetMetadata = {
    isHubDataset, tags, plainTags, cadence,
    domain: domain ?? summary?.get("domain")?.toLowerCase() ?? null,
    jurisdictions: [...jurisdictions],
    source: source ?? summary?.get("source") ?? null,
    lastSyncedAt: lastSyncedAt ?? summary?.get("last_synced_at") ?? null,
    whenToUse: summary?.get("when_to_use") ?? null,
    whenNotToUse: summary?.get("when_not_to_use") ?? null
  };
  return { metadata, positiveSummary: summary?.get("summary") ?? null };
}

function comparablePrice(value: string): string | null {
  const price = value.trim();
  return /^\d+$/u.test(price) ? price.replace(/^0+(?=\d)/u, "") : null;
}

export function compareHubListings(
  a: { priceE8s: string; listingId: string },
  b: { priceE8s: string; listingId: string }
): number {
  const x = comparablePrice(a.priceE8s), y = comparablePrice(b.priceE8s);
  if (x !== y) {
    if (x === null) return 1;
    if (y === null) return -1;
    return x.length - y.length || (x < y ? -1 : 1);
  }
  return a.listingId < b.listingId ? -1 : a.listingId > b.listingId ? 1 : 0;
}
