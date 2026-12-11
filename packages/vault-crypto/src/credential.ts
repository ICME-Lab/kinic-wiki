import type { Metadata } from "./documents-v3.ts";

export type CredentialCustomField = {
  label: string;
  value: string;
  hidden?: boolean;
};

export type CredentialAdditionalLogin = {
  username: string;
  password: string;
  URL: string;
};

export type CredentialRecord = {
  label: string;
  username: string;
  password: string;
  URL: string;
  urls: string[];
  additionalLogins?: CredentialAdditionalLogin[];
  totp: string;
  notes: string;
  customFields: CredentialCustomField[];
  favorite: boolean;
  tags: string[];
};

export function credentialLogins(record: CredentialRecord) {
  return [
    { username: record.username, password: record.password, URL: record.URL, urls: [record.URL, ...record.urls], totp: record.totp },
    ...(record.additionalLogins ?? []).map(login => ({ ...login, urls: [login.URL], totp: "" })),
  ];
}

export const MAX_CREDENTIAL_DOMAINS = 32;
const MAX_TAGS = 32;
const MAX_TAG_LENGTH = 64;
const MAX_USERNAME_META_LENGTH = 256;

const BLOCKED_SCHEMES = new Set([
  "javascript",
  "data",
  "vbscript",
  "blob",
  "file",
  "about",
  "mailto",
  "tel",
]);

function dedupeStrings(values: readonly string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
    if (out.length >= maxItems) break;
  }
  return out;
}

// Fast-path for already-normalized lowercase ASCII multi-label hostnames
// (non-IPv4, non-punycode). Matches WHATWG URL `https://${raw}` identically.
function isFastNormalizedHost(raw: string): boolean {
  const len = raw.length;
  if (len < 3 || len > 255) return false;
  let hasDot = false;
  let labelLen = 0;
  let lastLabelStart = 0;
  for (let i = 0; i < len; i++) {
    const c = raw.charCodeAt(i);
    if (c === 46) { // '.'
      if (labelLen === 0) return false;
      hasDot = true;
      labelLen = 0;
      lastLabelStart = i + 1;
      continue;
    }
    const isLowerAlpha = c >= 97 && c <= 122;
    const isDigit = c >= 48 && c <= 57;
    if (!isLowerAlpha && !isDigit && c !== 45) return false;
    // Reject punycode labels ("xn--...") so IDNA runs on the slow path.
    if (
      labelLen === 3 &&
      c === 45 &&
      raw.charCodeAt(i - 3) === 120 &&
      raw.charCodeAt(i - 2) === 110 &&
      raw.charCodeAt(i - 1) === 45
    ) {
      return false;
    }
    labelLen++;
  }
  if (!hasDot || labelLen === 0) return false;
  // WHATWG "ends in a number" check: reject final labels that are all-digits
  // or 0x[0-9a-f]* (including bare "0x"), routing them through URL().
  let allDigits = true;
  for (let i = lastLabelStart; i < len; i++) {
    const c = raw.charCodeAt(i);
    if (c < 48 || c > 57) {
      allDigits = false;
      break;
    }
  }
  if (allDigits) return false;
  if (labelLen >= 2 && raw.charCodeAt(lastLabelStart) === 48 && raw.charCodeAt(lastLabelStart + 1) === 120) {
    let restHex = true;
    for (let i = lastLabelStart + 2; i < len; i++) {
      const c = raw.charCodeAt(i);
      if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) {
        restHex = false;
        break;
      }
    }
    if (restHex) return false;
  }
  return true;
}

export function normalizeDomain(raw: string): string | null {
  if (isFastNormalizedHost(raw)) {
    return raw;
  }

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (BLOCKED_SCHEMES.has(scheme)) return null;
    if (scheme !== "http" && scheme !== "https" && scheme !== "android") {
      // Allow custom app URI schemes only if they contain //host
      if (!trimmed.includes("://")) return null;
    }
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    // Reject strings containing whitespace when no scheme is present.
    if (/\s/.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    let host = parsed.hostname.toLowerCase();
    if (host.endsWith(".")) host = host.slice(0, -1);
    if (
      !host ||
      host.length > 255 ||
      host.startsWith(".") ||
      host.endsWith(".") ||
      host.includes("..")
    ) {
      return null;
    }
    if (host.startsWith("[") && host.endsWith("]")) {
      return host;
    }
    // Require a dot, localhost, or IPv4-like host so random words do not index as domains.
    if (
      host !== "localhost" &&
      !host.includes(".") &&
      !/^\d+$/.test(host)
    ) {
      return null;
    }
    // Guarantee idempotency across non-special schemes (e.g. android://jp.1):
    // a normalized host must round-trip cleanly as an https:// host.
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      if (new URL(`https://${host}`).hostname.toLowerCase() !== host) {
        return null;
      }
    }
    return host;
  } catch {
    return null;
  }
}

export function extractDomains(urls: readonly string[]): string[] {
  const seen = new Set<string>();
  const domains: string[] = [];
  for (const url of urls) {
    const domain = normalizeDomain(url);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    domains.push(domain);
    if (domains.length >= MAX_CREDENTIAL_DOMAINS) break;
  }
  return domains;
}

const NON_MATCHABLE_PARENT_DOMAINS = new Set([
  // Common multi-label public suffixes
  "co.jp",
  "ne.jp",
  "or.jp",
  "ac.jp",
  "go.jp",
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "com.br",
  "com.cn",
  "com.hk",
  "com.sg",
  "com.tw",
  "co.kr",
  "co.in",
  "co.nz",
  "co.za",
  // Shared multi-tenant hosting & IC canister domains
  "github.io",
  "gitlab.io",
  "pages.dev",
  "workers.dev",
  "vercel.app",
  "netlify.app",
  "herokuapp.com",
  "appspot.com",
  "web.app",
  "firebaseapp.com",
  "cloudfront.net",
  "amazonaws.com",
  "s3.amazonaws.com",
  "azurewebsites.net",
  "icp0.io",
  "ic0.app",
  "raw.icp0.io",
]);

function isIpOrLocalhost(host: string): boolean {
  if (host === "localhost") return true;
  if (host.startsWith("[") && host.endsWith("]")) return true;
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

function canMatchAsParentDomain(domain: string): boolean {
  if (!domain.includes(".") || isIpOrLocalhost(domain)) return false;
  return !NON_MATCHABLE_PARENT_DOMAINS.has(domain);
}

export function normalizeOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function matchesOrigin(
  savedUrls: readonly string[] | undefined,
  targetUrl: string,
): boolean {
  const targetOrigin = normalizeOrigin(targetUrl);
  if (!targetOrigin || !savedUrls?.length) return false;
  let targetParsed: URL;
  try {
    targetParsed = new URL(targetUrl);
  } catch {
    return false;
  }
  const targetHost = normalizeDomain(targetParsed.hostname);
  const targetHasNonDefaultPort = targetParsed.port !== "";

  for (let i = 0; i < savedUrls.length; i++) {
    const raw = savedUrls[i]!;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    // If an explicit scheme is present, require exact HTTP(S) origin match (reject app-specific URIs).
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
      const savedOrigin = normalizeOrigin(trimmed);
      if (savedOrigin && savedOrigin === targetOrigin) return true;
      continue;
    }
    // Host-only entries (no scheme/port) only match exact host on default port.
    if (!targetHasNonDefaultPort && targetHost) {
      const savedHost = normalizeDomain(trimmed);
      if (savedHost && savedHost === targetHost) return true;
    }
  }
  return false;
}

export function matchesDomain(
  domains: readonly string[] | undefined,
  queryHost: string,
  options?: { allowSubdomains?: boolean },
): boolean {
  const target = normalizeDomain(queryHost);
  if (!target || !domains?.length) return false;
  const allowSubdomains = options?.allowSubdomains === true;
  for (let i = 0; i < domains.length; i++) {
    const domain = normalizeDomain(domains[i]!);
    if (!domain) continue;
    if (domain === target) return true;
    if (allowSubdomains) {
      const diff = target.length - domain.length;
      if (
        diff > 1 &&
        target.charCodeAt(diff - 1) === 46 &&
        target.endsWith(domain) &&
        canMatchAsParentDomain(domain)
      ) {
        return true;
      }
    }
  }
  return false;
}

export type DomainIndex<T> = {
  match(queryHost: string): T[];
};

/**
 * Inverted domain index supporting exact and allowed parent-domain suffix matching
 * in O(labels + matches) instead of O(N * D) linear scan over all credentials.
 */
export function createDomainIndex<T>(
  items: readonly T[],
  getDomains: (item: T) => readonly string[] | undefined,
  options?: { allowSubdomains?: boolean },
): DomainIndex<T> {
  const allowSubdomains = options?.allowSubdomains === true;
  const exactMap = new Map<string, number[]>();
  const parentMap = new Map<string, number[]>();

  for (let idx = 0; idx < items.length; idx++) {
    const domains = getDomains(items[idx]!);
    if (!domains?.length) continue;
    const seen = new Set<string>();
    for (let j = 0; j < domains.length; j++) {
      const domain = normalizeDomain(domains[j]!);
      if (!domain || seen.has(domain)) continue;
      seen.add(domain);
      let bucket = exactMap.get(domain);
      if (!bucket) {
        bucket = [];
        exactMap.set(domain, bucket);
      }
      bucket.push(idx);
      if (allowSubdomains && canMatchAsParentDomain(domain)) {
        let pBucket = parentMap.get(domain);
        if (!pBucket) {
          pBucket = [];
          parentMap.set(domain, pBucket);
        }
        pBucket.push(idx);
      }
    }
  }

  return {
    match(queryHost: string): T[] {
      const target = normalizeDomain(queryHost);
      if (!target) return [];
      const matchedIndices = new Set(exactMap.get(target));
      let matchedParent = false;

      // Walk parent suffixes of target: "a.b.example.com" -> "b.example.com" -> "example.com"
      let dot = target.indexOf(".");
      while (dot !== -1 && dot + 1 < target.length) {
        const suffix = target.slice(dot + 1);
        const bucket = parentMap.get(suffix);
        if (bucket) {
          matchedParent = true;
          for (const id of bucket) matchedIndices.add(id);
        }
        dot = target.indexOf(".", dot + 1);
      }

      const indices = Array.from(matchedIndices);
      if (matchedParent) indices.sort((a, b) => a - b);
      return indices.map(index => items[index]!);
    },
  };
}

export function truncateMetadataText(text: string, limit: number): string {
  // Unicode matching preserves pairs and removes any lone surrogate at the boundary.
  return text.slice(0, limit).replace(/[\uD800-\uDFFF]/gu, "");
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const trimmed = truncateMetadataText(raw.trim(), MAX_TAG_LENGTH);
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export function parseTagsInput(raw: string): string[] {
  return normalizeTags(raw.split(","));
}

export function parseCredential(text: string): CredentialRecord {
  const empty: CredentialRecord = {
    label: "",
    username: "",
    password: "",
    URL: "",
    urls: [],
    totp: "",
    notes: "",
    customFields: [],
    favorite: false,
    tags: [],
  };
  const trimmed = text.trim();
  if (!trimmed) return empty;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...empty, notes: text };
    }
    const obj = parsed as Record<string, unknown>;
    const primaryUrl =
      typeof obj.URL === "string"
        ? obj.URL
        : typeof obj.url === "string"
          ? obj.url
          : "";
    const extraUrls = Array.isArray(obj.urls)
      ? obj.urls.filter((entry): entry is string => typeof entry === "string")
      : [];
    const urls = dedupeStrings(
      [primaryUrl, ...extraUrls].filter((entry) => entry.trim().length > 0),
      MAX_CREDENTIAL_DOMAINS,
    );
    const customFields: CredentialCustomField[] = Array.isArray(
      obj.customFields,
    )
      ? obj.customFields
          .filter(
            (field): field is Record<string, unknown> =>
              !!field && typeof field === "object" && !Array.isArray(field),
          )
          .map((field) => ({
            label: typeof field.label === "string" ? field.label : "",
            value: typeof field.value === "string" ? field.value : "",
            ...(typeof field.hidden === "boolean"
              ? { hidden: field.hidden }
              : {}),
          }))
          .filter((field) => field.label.length > 0 || field.value.length > 0)
      : [];
    const tags = Array.isArray(obj.tags)
      ? normalizeTags(
          obj.tags.filter((tag): tag is string => typeof tag === "string"),
        )
      : [];
    const additionalLogins: CredentialAdditionalLogin[] = Array.isArray(
      obj.additionalLogins,
    )
      ? obj.additionalLogins
          .filter(
            (entry): entry is Record<string, unknown> =>
              !!entry && typeof entry === "object" && !Array.isArray(entry),
          )
          .map((entry) => ({
            username: typeof entry.username === "string" ? entry.username : "",
            password: typeof entry.password === "string" ? entry.password : "",
            URL:
              typeof entry.URL === "string"
                ? entry.URL
                : typeof entry.url === "string"
                  ? entry.url
                  : "",
          }))
      : [];
    return {
      label: typeof obj.label === "string" ? obj.label : "",
      username: typeof obj.username === "string" ? obj.username : "",
      password: typeof obj.password === "string" ? obj.password : "",
      URL: primaryUrl || urls[0] || "",
      urls,
      ...(additionalLogins.length > 0 ? { additionalLogins } : {}),
      totp: typeof obj.totp === "string" ? obj.totp : "",
      notes: typeof obj.notes === "string" ? obj.notes : "",
      customFields,
      favorite: obj.favorite === true,
      tags,
    };
  } catch {
    return { ...empty, notes: text };
  }
}

export function serializeCredential(
  input: Partial<CredentialRecord> & {
    label?: string;
    username?: string;
    password?: string;
    URL?: string;
    notes?: string;
  },
): string {
  const rawUrls = [
    ...(typeof input.URL === "string" ? [input.URL] : []),
    ...(input.urls ?? []),
  ];
  const urls = dedupeStrings(rawUrls, MAX_CREDENTIAL_DOMAINS);
  const primaryUrl = typeof input.URL === "string" && input.URL.trim()
    ? input.URL.trim()
    : urls[0] ?? "";
  const totp = typeof input.totp === "string" ? input.totp.trim() : "";
  const tags = normalizeTags(input.tags ?? []);
  const customFields = (input.customFields ?? []).filter(
    (field) => field.label.trim().length > 0 || field.value.length > 0,
  );

  const payload: Record<string, unknown> = {
    label: input.label ?? "",
    username: input.username ?? "",
    password: input.password ?? "",
    URL: primaryUrl,
    notes: input.notes ?? "",
  };
  if (urls.length > 1 || (urls.length === 1 && urls[0] !== primaryUrl)) {
    payload.urls = urls;
  }
  if (input.additionalLogins && input.additionalLogins.length > 0) {
    payload.additionalLogins = input.additionalLogins.map((entry) => ({
      username: entry.username ?? "",
      password: entry.password ?? "",
      URL: entry.URL ?? "",
    }));
  }
  if (totp) payload.totp = totp;
  if (customFields.length > 0) payload.customFields = customFields;
  if (input.favorite) payload.favorite = true;
  if (tags.length > 0) payload.tags = tags;

  return JSON.stringify(payload);
}

export function buildCredentialMetadata(
  title: string,
  record: Partial<CredentialRecord>,
): Metadata {
  const urls = [
    ...(typeof record.URL === "string" ? [record.URL] : []),
    ...(record.urls ?? []),
    ...(record.additionalLogins ?? []).map((entry) => entry.URL),
  ];
  const domains = extractDomains(urls);
  const username = truncateMetadataText((record.username ?? "").trim(), MAX_USERNAME_META_LENGTH);
  const hasTotp = Boolean(record.totp && record.totp.trim().length > 0);
  const tags = normalizeTags(record.tags ?? []);

  const metadata: Metadata = {
    kind: "credential",
    title: truncateMetadataText(title, 512),
  };
  if (username) metadata.username = username;
  if (domains.length > 0) metadata.domains = domains;
  if (hasTotp) metadata.hasTotp = true;
  if (record.favorite) metadata.favorite = true;
  if (tags.length > 0) metadata.tags = tags;
  return metadata;
}

export function matchesMetadataQuery(
  metadata: Metadata,
  rawQuery: string,
): boolean {
  const query = rawQuery.trim().toLocaleLowerCase();
  if (!query) return true;
  if (metadata.title.toLocaleLowerCase().includes(query)) return true;
  if (metadata.username?.toLocaleLowerCase().includes(query)) return true;
  if (
    metadata.domains?.some((domain) =>
      domain.toLocaleLowerCase().includes(query),
    )
  ) {
    return true;
  }
  if (
    metadata.tags?.some((tag) => tag.toLocaleLowerCase().includes(query))
  ) {
    return true;
  }
  return false;
}
