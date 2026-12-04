export type FrontmatterField = {
  key: string;
  value: string;
};

export type MarkdownFrontmatter = {
  fields: FrontmatterField[];
  body: string;
};

// Intentionally accepts both LF and CRLF delimiters for browser preview/editor rendering
// while returning `body` as an exact suffix of `content` so editor offset math stays intact.
export function splitMarkdownFrontmatter(content: string): MarkdownFrontmatter | null {
  const open = content.match(/^---\r?\n/);
  if (!open) return null;
  const rest = content.slice(open[0].length);
  const match = rest.match(/\r?\n---(?:\r?\n|$)/);
  const end = match?.index ?? -1;
  if (end < 0) return null;
  const frontmatter = rest.slice(0, end);
  const bodyStart = end + match![0].length;
  const body = rest.slice(bodyStart).replace(/^(?:\r?\n)+/, "");
  return {
    fields: flattenFrontmatter(frontmatter),
    body
  };
}

function flattenFrontmatter(frontmatter: string): FrontmatterField[] {
  const fields: FrontmatterField[] = [];
  let parent: string | null = null;
  for (const line of frontmatter.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.startsWith("  ") && parent) {
      const nested = line.trim().match(/^([^:]+):(.*)$/);
      if (nested) {
        fields.push({
          key: `${parent}.${nested[1].trim()}`,
          value: cleanValue(nested[2])
        });
      }
      continue;
    }
    const match = line.match(/^([^:]+):(.*)$/);
    if (!match) continue;
    parent = match[1].trim();
    const value = cleanValue(match[2]);
    if (value) {
      fields.push({ key: parent, value });
    }
  }
  return fields;
}

function cleanValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return typeof parsed === "string" ? parsed : "";
    } catch {
      return "";
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}
