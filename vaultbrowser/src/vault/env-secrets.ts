import type { Metadata } from "@kinic/vault-crypto/documents";

export const ENV_MIME = "text/x-dotenv";
export const MAX_ENV_BYTES = 256 * 1024;
export const MAX_ENV_ENTRIES = 500;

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

// Reject whitespace, '=', line breaks, leading '#' (parses as a comment), and ASCII control chars (incl. NUL).
// eslint-disable-next-line no-control-regex
const VALID_ENV_KEY_RE = /^(?!#)[^\s=\r\n\u0000-\u001f\u007f]+$/;
// Reject NUL and ASCII control characters except tab (\t), LF (\n), and CR (\r).
// eslint-disable-next-line no-control-regex
const DISALLOWED_VALUE_CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const utf8 = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return utf8.encode(text).length;
}

export function envByteLength(entries: readonly EnvEntry[]): number {
  return utf8ByteLength(serializeEnvEntries(entries));
}

export function envEntriesProblem(entries: readonly EnvEntry[]): string | undefined {
  for (const entry of entries) {
    if (DISALLOWED_VALUE_CTRL_RE.test(entry.key)) {
      return "Variable keys cannot contain NUL or control characters.";
    }
    if (DISALLOWED_VALUE_CTRL_RE.test(entry.value)) {
      return "Variable values cannot contain NUL or control characters.";
    }
  }
  const filled = entries.filter((entry) => !isBlankEnvEntry(entry));
  if (filled.length === 0) {
    return "Add at least one environment variable.";
  }
  if (filled.length > MAX_ENV_ENTRIES) {
    return `Secrets are limited to ${MAX_ENV_ENTRIES} variables.`;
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

export type ParseEnvResult = {
  entries: EnvEntry[];
  error?: string;
};

function skipHorizontalSpaces(source: string, index: number): number {
  let i = index;
  while (i < source.length && (source[i] === " " || source[i] === "\t")) {
    i += 1;
  }
  return i;
}

function skipToNextLine(source: string, index: number): number {
  const nl = source.indexOf("\n", index);
  return nl === -1 ? source.length : nl + 1;
}

// Single-pass O(N) scan for whitespace followed by '#' (avoids regex backtracking on long whitespace runs).
function findInlineCommentStart(raw: string): number {
  let prevWasSpace = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "#" && prevWasSpace) {
      return i;
    }
    prevWasSpace = ch === " " || ch === "\t";
  }
  return -1;
}

export function parseEnvTextStrict(
  text: string,
  options: { rejectInvalidLines?: boolean } = {},
): ParseEnvResult {
  const source = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  if (DISALLOWED_VALUE_CTRL_RE.test(source)) {
    return {
      entries: [],
      error: "Input contains NUL or unsupported control characters.",
    };
  }
  const entries: EnvEntry[] = [];
  let i = 0;

  while (i < source.length) {
    i = skipHorizontalSpaces(source, i);
    if (i >= source.length) break;
    if (source[i] === "\n") {
      i += 1;
      continue;
    }
    if (source[i] === "#") {
      i = skipToNextLine(source, i);
      continue;
    }

    // Optional `export` prefix followed by horizontal whitespace.
    if (source.startsWith("export", i)) {
      const afterExport = i + 6;
      if (
        afterExport < source.length &&
        (source[afterExport] === " " || source[afterExport] === "\t")
      ) {
        i = skipHorizontalSpaces(source, afterExport);
      }
    }

    const lineEnd = source.indexOf("\n", i);
    const segmentEnd = lineEnd === -1 ? source.length : lineEnd;
    let eqIndex = -1;
    for (let p = i; p < segmentEnd; p += 1) {
      if (source[p] === "=") {
        eqIndex = p;
        break;
      }
    }
    if (eqIndex === -1) {
      if (options.rejectInvalidLines) {
        return {
          entries: [],
          error: "Stored .env contains a line without '='.",
        };
      }
      i = segmentEnd + 1;
      continue;
    }

    const key = source.slice(i, eqIndex).trim();
    if (!key || !VALID_ENV_KEY_RE.test(key)) {
      if (options.rejectInvalidLines) {
        return {
          entries: [],
          error: "Stored .env contains an invalid variable key.",
        };
      }
      i = segmentEnd + 1;
      continue;
    }

    if (entries.length >= MAX_ENV_ENTRIES) {
      return {
        entries: [],
        error: `Too many environment variables (limit: ${MAX_ENV_ENTRIES}).`,
      };
    }

    i = skipHorizontalSpaces(source, eqIndex + 1);
    if (i >= source.length || source[i] === "\n") {
      entries.push({ key, value: "" });
      if (i < source.length) i += 1;
      continue;
    }

    const quote = source[i];
    if (quote === '"') {
      i += 1;
      let value = "";
      let closed = false;
      while (i < source.length) {
        const ch = source[i]!;
        if (ch === "\\" && i + 1 < source.length) {
          const next = source[i + 1]!;
          if (next === "n") {
            value += "\n";
            i += 2;
            continue;
          }
          if (next === "r") {
            value += "\r";
            i += 2;
            continue;
          }
          if (next === "t") {
            value += "\t";
            i += 2;
            continue;
          }
          if (next === '"' || next === "\\") {
            value += next;
            i += 2;
            continue;
          }
        }
        if (ch === '"') {
          i += 1;
          closed = true;
          break;
        }
        value += ch;
        i += 1;
      }
      if (!closed) {
        return {
          entries: [],
          error: `Unterminated double-quoted value for ${key}.`,
        };
      }
      const trailingStart = skipHorizontalSpaces(source, i);
      const nextNl = source.indexOf("\n", trailingStart);
      const trailingEnd = nextNl === -1 ? source.length : nextNl;
      const trailing = source.slice(trailingStart, trailingEnd).trim();
      if (trailing !== "" && !trailing.startsWith("#")) {
        return {
          entries: [],
          error: `Unexpected characters after closing quote for ${key}.`,
        };
      }
      entries.push({ key, value });
      i = nextNl === -1 ? source.length : nextNl + 1;
      continue;
    }

    if (quote === "'") {
      i += 1;
      const closeIdx = source.indexOf("'", i);
      if (closeIdx === -1) {
        return {
          entries: [],
          error: `Unterminated single-quoted value for ${key}.`,
        };
      }
      const value = source.slice(i, closeIdx);
      const trailingStart = skipHorizontalSpaces(source, closeIdx + 1);
      const nextNl = source.indexOf("\n", trailingStart);
      const trailingEnd = nextNl === -1 ? source.length : nextNl;
      const trailing = source.slice(trailingStart, trailingEnd).trim();
      if (trailing !== "" && !trailing.startsWith("#")) {
        return {
          entries: [],
          error: `Unexpected characters after closing quote for ${key}.`,
        };
      }
      entries.push({ key, value });
      i = nextNl === -1 ? source.length : nextNl + 1;
      continue;
    }

    const rawUnquoted = source.slice(i, segmentEnd);
    const commentStart = findInlineCommentStart(rawUnquoted);
    const withoutComment = commentStart !== -1 ? rawUnquoted.slice(0, commentStart) : rawUnquoted;
    entries.push({ key, value: withoutComment.trim() });
    i = segmentEnd + 1;
  }

  return { entries };
}

export function parseEnvText(text: string): EnvEntry[] {
  return parseEnvTextStrict(text).entries;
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
