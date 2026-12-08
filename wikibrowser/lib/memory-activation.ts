// Where: wikibrowser/lib/memory-activation.ts
// What: Pure helpers for everyday memory activation: inbox auto-classification, starter profile, weekly digest generation, and lightweight Curator health analysis.
// Why: Keep store routing (/Memory, /Knowledge, /Skills, /Sources), digest synthesis, and stale/duplicate cleanup deterministic and unit-tested.

import type { ChildNode } from "@/lib/types";

export const PRIVATE_MCP_ENDPOINT = "https://wiki-private-mcp.kinic.xyz/mcp";
export const STALE_MEMORY_THRESHOLD_DAYS = 30;
export const STARTER_PROFILE_PATH = "/Memory/profile.md";

export type InboxStoreKind = "source" | "memory" | "knowledge" | "skill";
export type NoteStoreKind = Exclude<InboxStoreKind, "source">;

export type ClassifiedInboxCapture =
  | {
      kind: "source";
      url: string;
      storeLabel: string;
      targetPath: string;
      title: string;
      markdown: string;
      reason: string;
    }
  | {
      kind: NoteStoreKind;
      storeLabel: string;
      targetPath: string;
      title: string;
      markdown: string;
      reason: string;
    };

export type StarterProfileInput = {
  role: string;
  focus: string;
  style: string;
};

export type StaleMemoryCandidate = {
  path: string;
  name: string;
  daysOld: number;
  etag: string | null;
  archivePath: string;
};

export type DuplicateMemoryGroup = {
  key: string;
  paths: string[];
};

export type MemoryHealthReport = {
  totalNotes: number;
  hasProfile: boolean;
  staleCandidates: StaleMemoryCandidate[];
  duplicateGroups: DuplicateMemoryGroup[];
};

const STORE_LABELS: Record<InboxStoreKind, string> = {
  source: "Saved Web Source",
  memory: "Preference & Context",
  knowledge: "Knowledge Note",
  skill: "Reusable Workflow"
};

const SKILL_SIGNALS = [
  /\b(step\s*1|steps?:|checklist|workflow|template|playbook|sop|always follow|how to)\b/i,
  /(手順|チェックリスト|テンプレート|ワークフロー|フォーマット|毎回|ルール)/u
];

const MEMORY_SIGNALS = [
  /\b(i prefer|my role|i work as|i am a|i'm a|my goal|remember that|always use|never use|my style|my tone|my background)\b/i,
  /(好み|好き|嫌い|私の仕事|役割|前提|覚えて|口調|文体|トーン|普段は)/u
];

export function storeLabelForKind(kind: InboxStoreKind): string {
  return STORE_LABELS[kind];
}

export function isHttpUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function slugifyMemoryTitle(raw: string, fallback = "note"): string {
  const normalized = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['"`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return normalized || fallback;
}

function isoDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function isoDateTimeCompact(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-");
}

const STORE_ROOTS = new Set(["/Memory", "/Knowledge", "/Skills", "/Sources", "/Sessions"]);

export function parentFolderChain(filePath: string): string[] {
  const segments = filePath.split("/").filter(Boolean);
  if (segments.length <= 2) return [];
  const folders: string[] = [];
  for (let index = 2; index < segments.length; index += 1) {
    const folderPath = `/${segments.slice(0, index).join("/")}`;
    if (!STORE_ROOTS.has(folderPath)) {
      folders.push(folderPath);
    }
  }
  return folders;
}

export function withUniquePathSuffix(filePath: string, attempt: number): string {
  if (attempt <= 1) return filePath;
  const skillMatch = filePath.match(/^(\/Skills\/[^/]+)(\/SKILL\.md)$/u);
  if (skillMatch) {
    return `${skillMatch[1]}-${attempt}${skillMatch[2]}`;
  }
  if (filePath.endsWith(".md")) {
    return `${filePath.slice(0, -3)}-${attempt}.md`;
  }
  return `${filePath}-${attempt}`;
}

function extractTitleFromText(trimmed: string, fallback: string): string {
  const firstLine = trimmed
    .split(/\r?\n/u)
    .map((line) => line.replace(/^#+\s*/u, "").trim())
    .find((line) => line.length > 0);
  if (!firstLine) return fallback;
  const cleaned = firstLine.replace(/[。．.!?]+$/u, "").trim();
  if (cleaned.length <= 64) return cleaned;
  return `${cleaned.slice(0, 61).trimEnd()}...`;
}

function yamlQuoted(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/gu, " ").trim());
}

export function targetPathForNoteKind(kind: NoteStoreKind, title: string, now: Date = new Date()): string {
  const fallbackSlug = `${kind}-${isoDateTimeCompact(now)}`;
  const slug = slugifyMemoryTitle(title, fallbackSlug);
  if (kind === "memory") return `/Memory/${slug}.md`;
  if (kind === "skill") return `/Skills/${slug}/SKILL.md`;
  return `/Knowledge/${slug}.md`;
}

export function formatNoteMarkdown(kind: NoteStoreKind, title: string, body: string, now: Date = new Date()): string {
  const trimmedBody = body.trim();
  const date = isoDate(now);
  if (kind === "skill") {
    return [
      "---",
      `name: ${yamlQuoted(slugifyMemoryTitle(title, "workflow"))}`,
      `description: ${yamlQuoted(title)}`,
      `updated: ${date}`,
      "---",
      "",
      `# ${title}`,
      "",
      trimmedBody,
      ""
    ].join("\n");
  }
  const typeTag = kind === "memory" ? "memory" : "knowledge";
  return [
    "---",
    `title: ${yamlQuoted(title)}`,
    `kind: ${typeTag}`,
    `captured_at: ${date}`,
    "---",
    "",
    `# ${title}`,
    "",
    trimmedBody,
    ""
  ].join("\n");
}

export function classifyInboxCapture(rawInput: string, now: Date = new Date()): ClassifiedInboxCapture | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const url = isHttpUrlInput(trimmed);
  if (url) {
    return {
      kind: "source",
      url,
      storeLabel: STORE_LABELS.source,
      targetPath: "/Sources",
      title: url,
      markdown: "",
      reason: "Detected a web URL. Kinic will capture the page under /Sources and generate a linked note."
    };
  }

  const title = extractTitleFromText(trimmed, `Captured note ${isoDate(now)}`);
  let kind: NoteStoreKind = "knowledge";
  let reason = "Saved as a durable Knowledge note you can search, link, and cite in any AI.";

  if (SKILL_SIGNALS.some((pattern) => pattern.test(trimmed))) {
    kind = "skill";
    reason = "Detected repeatable steps or formatting rules. Saved as a reusable workflow under /Skills.";
  } else if (MEMORY_SIGNALS.some((pattern) => pattern.test(trimmed))) {
    kind = "memory";
    reason = "Detected personal preference or active context. Saved under /Memory so AI recalls it automatically.";
  }

  return {
    kind,
    storeLabel: STORE_LABELS[kind],
    targetPath: targetPathForNoteKind(kind, title, now),
    title,
    markdown: formatNoteMarkdown(kind, title, trimmed, now),
    reason
  };
}

export function retargetInboxCapture(
  capture: Extract<ClassifiedInboxCapture, { kind: NoteStoreKind }>,
  nextKind: NoteStoreKind,
  rawBody: string,
  now: Date = new Date()
): Extract<ClassifiedInboxCapture, { kind: NoteStoreKind }> {
  const reason =
    nextKind === "memory"
      ? "Saving under /Memory as personal preference & active context."
      : nextKind === "skill"
        ? "Saving under /Skills as a reusable workflow."
        : "Saving under /Knowledge as a structured reference note.";
  return {
    kind: nextKind,
    storeLabel: STORE_LABELS[nextKind],
    targetPath: targetPathForNoteKind(nextKind, capture.title, now),
    title: capture.title,
    markdown: formatNoteMarkdown(nextKind, capture.title, rawBody, now),
    reason
  };
}

export function buildStarterProfileMarkdown(profile: StarterProfileInput, now: Date = new Date()): string {
  const role = profile.role.trim();
  const focus = profile.focus.trim();
  const style = profile.style.trim();
  const date = isoDate(now);
  const sections: string[] = [
    "---",
    'title: "My AI Memory Profile"',
    "kind: memory",
    `updated: ${date}`,
    "---",
    "",
    "# My AI Memory Profile",
    ""
  ];
  if (role) {
    sections.push("## Role & Background", "", role, "");
  }
  if (focus) {
    sections.push("## Current Focus", "", focus, "");
  }
  if (style) {
    sections.push("## Preferred Style & Rules", "", style, "");
  }
  return sections.join("\n");
}

export function parseStarterProfileMarkdown(markdown: string): StarterProfileInput {
  const extractSection = (heading: string): string => {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = markdown.match(new RegExp(`^##\\s+${escaped}\\s*\\r?\\n+([\\s\\S]*?)(?=^##\\s+|$)`, "mu"));
    return match?.[1]?.trim() ?? "";
  };
  return {
    role: extractSection("Role & Background"),
    focus: extractSection("Current Focus"),
    style: extractSection("Preferred Style & Rules")
  };
}

export function mergeStarterProfileMarkdown(
  existingMarkdown: string | null,
  profile: StarterProfileInput,
  now: Date = new Date()
): string {
  if (!existingMarkdown || !existingMarkdown.trim()) {
    return buildStarterProfileMarkdown(profile, now);
  }
  const managed: Array<{ heading: string; value: string }> = [
    { heading: "Role & Background", value: profile.role.trim() },
    { heading: "Current Focus", value: profile.focus.trim() },
    { heading: "Preferred Style & Rules", value: profile.style.trim() }
  ];
  let next = existingMarkdown;
  for (const { heading, value } of managed) {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const sectionPattern = new RegExp(`(^##\\s+${escaped}\\s*\\r?\\n+)([\\s\\S]*?)(?=^##\\s+|$)`, "mu");
    if (sectionPattern.test(next)) {
      next = next.replace(sectionPattern, (_full, header: string) =>
        value ? `${header}${value}\n\n` : ""
      );
    } else if (value) {
      const separator = next.endsWith("\n\n") ? "" : next.endsWith("\n") ? "\n" : "\n\n";
      next = `${next}${separator}## ${heading}\n\n${value}\n`;
    }
  }
  return `${next.replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export function parseNodeTimestampMs(updatedAt: string | null): number | null {
  if (!updatedAt || !/^\d+$/.test(updatedAt.trim())) return null;
  const raw = BigInt(updatedAt.trim());
  if (raw <= 0n) return null;
  // IC canister timestamps are nanoseconds (~1e18); JS timestamps are milliseconds (~1e12).
  if (raw > 10_000_000_000_000_000n) {
    return Number(raw / 1_000_000n);
  }
  if (raw > 10_000_000_000_000n) {
    return Number(raw / 1_000n);
  }
  if (raw < 10_000_000_000n) {
    return Number(raw * 1_000n);
  }
  return Number(raw);
}

export function buildMemoryDigestMarkdown({
  databaseName,
  memoryNodes,
  knowledgeNodes,
  sourceNodes,
  now = new Date()
}: {
  databaseName: string;
  memoryNodes: ChildNode[];
  knowledgeNodes: ChildNode[];
  sourceNodes: ChildNode[];
  now?: Date;
}): { path: string; markdown: string } {
  const date = isoDate(now);
  const path = `/Knowledge/digests/weekly-${date}.md`;

  const sortRecent = (nodes: ChildNode[], includeSourceKind = false) =>
    nodes
      .filter(
        (node) =>
          (node.kind === "file" || (includeSourceKind && node.kind === "source")) &&
          !node.path.startsWith("/Knowledge/digests/") &&
          !node.path.startsWith("/Knowledge/archive/")
      )
      .sort((left, right) => (parseNodeTimestampMs(right.updatedAt) ?? 0) - (parseNodeTimestampMs(left.updatedAt) ?? 0));

  const recentMemory = sortRecent(memoryNodes).slice(0, 8);
  const recentKnowledge = sortRecent(knowledgeNodes).slice(0, 12);
  const recentSources = sortRecent(sourceNodes, true).slice(0, 8);

  const formatList = (nodes: ChildNode[], emptyText: string) =>
    nodes.length === 0
      ? [`- ${emptyText}`]
      : nodes.map((node) => {
          const ts = parseNodeTimestampMs(node.updatedAt);
          const dateSuffix = ts ? ` _(updated ${new Date(ts).toISOString().slice(0, 10)})_` : "";
          return `- [[${node.path}]]${dateSuffix}`;
        });

  const markdown = [
    "---",
    `title: ${yamlQuoted(`Weekly Memory Digest (${date})`)}`,
    "kind: digest",
    `generated_at: ${date}`,
    "---",
    "",
    `# Weekly Memory Digest — ${date}`,
    "",
    `Summary snapshot for **${databaseName || "My Memory"}**.`,
    "",
    "## Active Context & Preferences (`/Memory`)",
    ...formatList(recentMemory, "No active memory notes yet. Add your profile or preferences to personalize every AI."),
    "",
    "## Recent Knowledge Notes (`/Knowledge`)",
    ...formatList(recentKnowledge, "No knowledge notes captured yet."),
    "",
    "## Recent Sources (`/Sources`)",
    ...formatList(recentSources, "No raw sources captured yet."),
    "",
    "## Suggested Next Questions",
    "- What decisions or open questions from these notes should I revisit this week?",
    "- Which outdated notes should be archived so my AI stays focused?",
    ""
  ].join("\n");

  return { path, markdown };
}

function normalizeDuplicateKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\.md$/u, "")
    .replace(/\b(20\d{2}[-_]?\d{2}[-_]?\d{2}|v\d+|copy|draft|final|new|old)\b/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/gu, "-");
}

export function analyzeMemoryHealth({
  memoryNodes,
  knowledgeNodes,
  nowMs = Date.now(),
  staleDays = STALE_MEMORY_THRESHOLD_DAYS
}: {
  memoryNodes: ChildNode[];
  knowledgeNodes: ChildNode[];
  nowMs?: number;
  staleDays?: number;
}): MemoryHealthReport {
  const activeFiles = [...memoryNodes, ...knowledgeNodes].filter(
    (node) => node.kind === "file" && !node.path.startsWith("/Knowledge/archive/")
  );

  const hasProfile = memoryNodes.some(
    (node) => node.kind === "file" && node.path.toLowerCase() === STARTER_PROFILE_PATH.toLowerCase()
  );

  const staleThresholdMs = staleDays * 24 * 60 * 60 * 1000;
  const staleCandidates: StaleMemoryCandidate[] = [];
  const byDuplicateKey = new Map<string, string[]>();

  for (const node of activeFiles) {
    const updatedMs = parseNodeTimestampMs(node.updatedAt);
    if (updatedMs !== null && nowMs - updatedMs >= staleThresholdMs) {
      const daysOld = Math.floor((nowMs - updatedMs) / (24 * 60 * 60 * 1000));
      const fileName = node.name || node.path.split("/").pop() || "note.md";
      const storePrefix = node.path.startsWith("/Memory/") ? "memory-" : "knowledge-";
      staleCandidates.push({
        path: node.path,
        name: fileName,
        daysOld,
        etag: node.etag,
        archivePath: `/Knowledge/archive/${storePrefix}${fileName}`
      });
    }

    const key = normalizeDuplicateKey(node.name);
    if (key.length >= 2) {
      const existing = byDuplicateKey.get(key) ?? [];
      existing.push(node.path);
      byDuplicateKey.set(key, existing);
    }
  }

  staleCandidates.sort((left, right) => right.daysOld - left.daysOld);

  const duplicateGroups: DuplicateMemoryGroup[] = [];
  for (const [key, paths] of byDuplicateKey.entries()) {
    if (paths.length >= 2) {
      duplicateGroups.push({ key, paths: paths.sort() });
    }
  }
  duplicateGroups.sort((left, right) => left.key.localeCompare(right.key));

  return {
    totalNotes: activeFiles.length,
    hasProfile,
    staleCandidates,
    duplicateGroups
  };
}
