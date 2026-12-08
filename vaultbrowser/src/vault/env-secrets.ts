import type { Metadata } from "@kinic/vault-crypto/documents";

export const ENV_MIME = "text/x-dotenv";
export const MAX_ENV_BYTES = 256 * 1024;

export type EnvEntry = {
  key: string;
  value: string;
};

export const emptyEnvEntry: EnvEntry = { key: "", value: "" };

export function isEnvMetadata(metadata?: Metadata): boolean {
  return metadata?.kind === "note" && metadata?.mime === ENV_MIME;
}

export function isBlankEnvEntry(entry: EnvEntry): boolean {
  return !entry.key.trim() && !entry.value;
}

const VALID_ENV_KEY_RE = /^[^\s=\r\n]+$/;
const utf8 = new TextEncoder();

export function envByteLength(entries: readonly EnvEntry[]): number {
  return utf8.encode(serializeEnvEntries(entries)).length;
}

export function envEntriesProblem(entries: readonly EnvEntry[]): string | undefined {
  const filled = entries.filter((entry) => !isBlankEnvEntry(entry));
  if (filled.length === 0) {
    return "Add at least one environment variable.";
  }
  const seen = new Set<string>();
  for (const entry of filled) {
    const key = entry.key.trim();
    if (!key) {
      return "Each variable needs a key.";
    }
    if (!VALID_ENV_KEY_RE.test(key)) {
      return `Invalid variable key: ${key}`;
    }
    if (seen.has(key)) {
      return `Duplicate variable key: ${key}`;
    }
    seen.add(key);
  }
  if (envByteLength(filled) > MAX_ENV_BYTES) {
    return "Secrets are limited to 256 KiB.";
  }
  return undefined;
}

function unescapeDoubleQuoted(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1]!;
      if (next === "n") {
        out += "\n";
        i += 1;
        continue;
      }
      if (next === "r") {
        out += "\r";
        i += 1;
        continue;
      }
      if (next === "t") {
        out += "\t";
        i += 1;
        continue;
      }
      if (next === '"' || next === "\\") {
        out += next;
        i += 1;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseEnvValue(raw: string): string {
  const trimmedStart = raw.trimStart();
  if (!trimmedStart) return "";
  const quote = trimmedStart[0];
  if (quote === '"') {
    let escaped = false;
    for (let i = 1; i < trimmedStart.length; i += 1) {
      const ch = trimmedStart[i]!;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        const rest = trimmedStart.slice(i + 1).trim();
        if (rest === "" || rest.startsWith("#")) {
          return unescapeDoubleQuoted(trimmedStart.slice(1, i));
        }
        break;
      }
    }
  } else if (quote === "'") {
    const closeIdx = trimmedStart.indexOf("'", 1);
    if (closeIdx !== -1) {
      const rest = trimmedStart.slice(closeIdx + 1).trim();
      if (rest === "" || rest.startsWith("#")) {
        return trimmedStart.slice(1, closeIdx);
      }
    }
  }
  const commentMatch = /\s+#/u.exec(trimmedStart);
  const withoutComment = commentMatch
    ? trimmedStart.slice(0, commentMatch.index)
    : trimmedStart;
  return withoutComment.trim();
}

export function parseEnvText(text: string): EnvEntry[] {
  const entries: EnvEntry[] = [];
  const lines = text.replace(/\r\n?/gu, "\n").split("\n");
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = trimmed.replace(/^export\s+/u, "");
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = withoutExport.slice(0, eqIndex).trim();
    if (!key || !VALID_ENV_KEY_RE.test(key)) continue;
    const value = parseEnvValue(withoutExport.slice(eqIndex + 1));
    entries.push({ key, value });
  }
  return entries;
}

export type MergeEnvResult = {
  entries: EnvEntry[];
  added: number;
  updated: number;
};

export function mergeEnvEntriesWithStats(
  existing: readonly EnvEntry[],
  incoming: readonly EnvEntry[],
): MergeEnvResult {
  const result = existing
    .filter((entry) => !isBlankEnvEntry(entry))
    .map((entry) => ({
      key: entry.key.trim(),
      value: entry.value,
    }));
  const indexByKey = new Map<string, number>();
  result.forEach((entry, idx) => indexByKey.set(entry.key, idx));
  const updatedKeys = new Set<string>();
  const addedKeys = new Set<string>();
  for (const item of incoming) {
    const key = item.key.trim();
    if (!key) continue;
    const prevIdx = indexByKey.get(key);
    if (prevIdx !== undefined) {
      result[prevIdx] = { key, value: item.value };
      if (!addedKeys.has(key)) updatedKeys.add(key);
    } else {
      indexByKey.set(key, result.length);
      result.push({ key, value: item.value });
      addedKeys.add(key);
    }
  }
  return {
    entries: result.length > 0 ? result : [{ ...emptyEnvEntry }],
    added: addedKeys.size,
    updated: updatedKeys.size,
  };
}

export function mergeEnvEntries(existing: readonly EnvEntry[], incoming: readonly EnvEntry[]): EnvEntry[] {
  return mergeEnvEntriesWithStats(existing, incoming).entries;
}

function formatEnvValue(value: string): string {
  if (value === "") return "";
  const needsQuotes = /[\s#"'`\\=\r\n\t]/u.test(value);
  if (!needsQuotes) return value;
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t");
  return `"${escaped}"`;
}

export function serializeEnvEntries(entries: readonly EnvEntry[]): string {
  return entries
    .filter((entry) => !isBlankEnvEntry(entry))
    .map((entry) => `${entry.key.trim()}=${formatEnvValue(entry.value)}`)
    .join("\n");
}
