import type { Metadata } from "@kinic/vault-crypto/documents";

export const ENV_MIME = "text/x-dotenv";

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

export function parseEnvText(text: string): EnvEntry[] {
  const entries: EnvEntry[] = [];
  const lines = text.replace(/\r\n?/gu, "\n").split("\n");
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = withoutExport.slice(0, eqIndex).trim();
    if (!key || !VALID_ENV_KEY_RE.test(key)) continue;
    const rawValue = withoutExport.slice(eqIndex + 1).trim();
    let value = rawValue;
    if (rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')) {
      value = unescapeDoubleQuoted(rawValue.slice(1, -1));
    } else if (rawValue.length >= 2 && rawValue.startsWith("'") && rawValue.endsWith("'")) {
      value = rawValue.slice(1, -1);
    }
    entries.push({ key, value });
  }
  return entries;
}

export function mergeEnvEntries(existing: readonly EnvEntry[], incoming: readonly EnvEntry[]): EnvEntry[] {
  const result = existing.filter((entry) => !isBlankEnvEntry(entry)).map((entry) => ({
    key: entry.key.trim(),
    value: entry.value,
  }));
  const indexByKey = new Map<string, number>();
  result.forEach((entry, idx) => indexByKey.set(entry.key, idx));
  for (const item of incoming) {
    const key = item.key.trim();
    if (!key) continue;
    const prevIdx = indexByKey.get(key);
    if (prevIdx !== undefined) {
      result[prevIdx] = { key, value: item.value };
    } else {
      indexByKey.set(key, result.length);
      result.push({ key, value: item.value });
    }
  }
  return result.length > 0 ? result : [{ ...emptyEnvEntry }];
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
