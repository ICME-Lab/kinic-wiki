import { describe, expect, it } from "vitest";
import {
  analyzeMemoryHealth,
  buildMemoryDigestMarkdown,
  buildStarterProfileMarkdown,
  classifyInboxCapture,
  mergeStarterProfileMarkdown,
  parentFolderChain,
  parseNodeTimestampMs,
  parseStarterProfileMarkdown,
  retargetInboxCapture,
  withUniquePathSuffix
} from "@/lib/memory-activation";
import type { ChildNode, NodeEntryKind } from "@/lib/types";

function makeNode(path: string, updatedAt: string | null = null, kind: NodeEntryKind = "file"): ChildNode {
  const name = path.split("/").pop() ?? path;
  return {
    path,
    name,
    kind,
    updatedAt,
    etag: "etag-1",
    sizeBytes: "120",
    isVirtual: false,
    hasChildren: kind !== "file",
    isPublished: false
  };
}

describe("memory-activation", () => {
  const fixedDate = new Date("2026-12-07T09:00:00.000Z");

  it("routes HTTP URLs to /Sources capture", () => {
    const result = classifyInboxCapture("https://example.com/articles/ai-memory", fixedDate);
    expect(result?.kind).toBe("source");
    if (result?.kind === "source") {
      expect(result.url).toBe("https://example.com/articles/ai-memory");
      expect(result.targetPath).toBe("/Sources");
    }
  });

  it("routes personal preferences and context to /Memory", () => {
    const result = classifyInboxCapture("I prefer concise bullet points and always use Japanese for replies.", fixedDate);
    expect(result?.kind).toBe("memory");
    expect(result?.targetPath).toMatch(/^\/Memory\/.+\.md$/);
    expect(result?.markdown).toContain("kind: memory");
  });

  it("routes repeatable workflows and checklists to /Skills", () => {
    const result = classifyInboxCapture("Weekly review checklist\nStep 1: Review open decisions\nStep 2: Archive stale notes", fixedDate);
    expect(result?.kind).toBe("skill");
    expect(result?.targetPath).toBe("/Skills/weekly-review-checklist/SKILL.md");
    expect(result?.markdown).toContain('name: "weekly-review-checklist"');
  });

  it("routes general notes to /Knowledge and supports retargeting", () => {
    const raw = "Q4 launch architecture notes\nDecided to keep retrieval inspectable.";
    const result = classifyInboxCapture(raw, fixedDate);
    expect(result?.kind).toBe("knowledge");
    expect(result?.targetPath).toBe("/Knowledge/q4-launch-architecture-notes.md");

    if (result && result.kind !== "source") {
      const retargeted = retargetInboxCapture(result, "memory", raw, fixedDate);
      expect(retargeted.kind).toBe("memory");
      expect(retargeted.targetPath).toBe("/Memory/q4-launch-architecture-notes.md");
      expect(retargeted.markdown).toContain("kind: memory");
    }
  });

  it("builds a starter profile markdown document", () => {
    const md = buildStarterProfileMarkdown(
      {
        role: "Product designer working on AI tools",
        focus: "Launching portable personal memory",
        style: "Direct, structured, minimal jargon"
      },
      fixedDate
    );
    expect(md).toContain("# My AI Memory Profile");
    expect(md).toContain("Product designer working on AI tools");
    expect(md).toContain("Launching portable personal memory");
    expect(md).toContain("Direct, structured, minimal jargon");
  });

  it("builds a weekly memory digest linking recent notes", () => {
    const nowNs = String(BigInt(fixedDate.getTime()) * 1_000_000n);
    const { path, markdown } = buildMemoryDigestMarkdown({
      databaseName: "My Memory",
      memoryNodes: [makeNode("/Memory/profile.md", nowNs)],
      knowledgeNodes: [
        makeNode("/Knowledge/pricing-research.md", nowNs),
        makeNode("/Knowledge/digests/weekly-2026-11-30.md", nowNs)
      ],
      sourceNodes: [makeNode("/Sources/web/article.md", nowNs)],
      now: fixedDate
    });

    expect(path).toBe("/Knowledge/digests/weekly-2026-12-07.md");
    expect(markdown).toContain("[[/Memory/profile.md]]");
    expect(markdown).toContain("[[/Knowledge/pricing-research.md]]");
    expect(markdown).not.toContain("weekly-2026-11-30.md");
    expect(markdown).toContain("[[/Sources/web/article.md]]");
  });

  it("detects stale notes, duplicate groups, and missing profile", () => {
    const nowMs = fixedDate.getTime();
    const fortyFiveDaysAgoNs = String(BigInt(nowMs - 45 * 24 * 60 * 60 * 1000) * 1_000_000n);
    const twoDaysAgoNs = String(BigInt(nowMs - 2 * 24 * 60 * 60 * 1000) * 1_000_000n);

    expect(parseNodeTimestampMs(fortyFiveDaysAgoNs)).toBe(nowMs - 45 * 24 * 60 * 60 * 1000);

    const report = analyzeMemoryHealth({
      memoryNodes: [makeNode("/Memory/old-goal.md", fortyFiveDaysAgoNs)],
      knowledgeNodes: [
        makeNode("/Knowledge/trip-plan-2026-10-01.md", fortyFiveDaysAgoNs),
        makeNode("/Knowledge/trip-plan-draft.md", twoDaysAgoNs),
        makeNode("/Knowledge/archive/archived-note.md", fortyFiveDaysAgoNs)
      ],
      nowMs
    });

    expect(report.hasProfile).toBe(false);
    expect(report.totalNotes).toBe(3);
    expect(report.staleCandidates.map((item) => item.path)).toEqual(["/Memory/old-goal.md", "/Knowledge/trip-plan-2026-10-01.md"]);
    expect(report.staleCandidates[0]?.archivePath).toBe("/Knowledge/archive/memory-old-goal.md");
    expect(report.staleCandidates[1]?.archivePath).toBe("/Knowledge/archive/knowledge-trip-plan-2026-10-01.md");
    expect(report.duplicateGroups).toEqual([
      {
        key: "trip-plan",
        paths: ["/Knowledge/trip-plan-2026-10-01.md", "/Knowledge/trip-plan-draft.md"]
      }
    ]);
  });

  it("computes parent folders, unique path suffixes, and round-trips starter profile", () => {
    expect(parentFolderChain("/Memory/profile.md")).toEqual([]);
    expect(parentFolderChain("/Skills/weekly-review/SKILL.md")).toEqual(["/Skills/weekly-review"]);
    expect(parentFolderChain("/Knowledge/digests/weekly-2026-12-07.md")).toEqual(["/Knowledge/digests"]);
    expect(parentFolderChain("/Knowledge/archive/memory-old.md")).toEqual(["/Knowledge/archive"]);

    expect(withUniquePathSuffix("/Memory/note.md", 1)).toBe("/Memory/note.md");
    expect(withUniquePathSuffix("/Memory/note.md", 2)).toBe("/Memory/note-2.md");
    expect(withUniquePathSuffix("/Skills/review/SKILL.md", 3)).toBe("/Skills/review-3/SKILL.md");

    const md = buildStarterProfileMarkdown(
      { role: "Engineer", focus: "Kinic Wiki", style: "Concise Japanese" },
      fixedDate
    );
    expect(parseStarterProfileMarkdown(md)).toEqual({
      role: "Engineer",
      focus: "Kinic Wiki",
      style: "Concise Japanese"
    });

    const existingWithExtra = `${md}\n## Custom Rules\n\nKeep citations visible.\n`;
    const merged = mergeStarterProfileMarkdown(
      existingWithExtra,
      { role: "Staff Engineer", focus: "Kinic Wiki", style: "Concise Japanese" },
      fixedDate
    );
    expect(merged).toContain("Staff Engineer");
    expect(merged).toContain("## Custom Rules");
    expect(merged).toContain("Keep citations visible.");
  });

  it("includes source-kind nodes in digest and detects Japanese duplicate filenames", () => {
    const nowNs = String(BigInt(fixedDate.getTime()) * 1_000_000n);
    const { markdown } = buildMemoryDigestMarkdown({
      databaseName: "My Memory",
      memoryNodes: [],
      knowledgeNodes: [],
      sourceNodes: [makeNode("/Sources/web/clipped.md", nowNs, "source")],
      now: fixedDate
    });
    expect(markdown).toContain("[[/Sources/web/clipped.md]]");

    const report = analyzeMemoryHealth({
      memoryNodes: [makeNode("/Memory/議事録.md", nowNs)],
      knowledgeNodes: [makeNode("/Knowledge/議事録.md", nowNs)],
      nowMs: fixedDate.getTime()
    });
    expect(report.duplicateGroups).toEqual([
      {
        key: "議事録",
        paths: ["/Knowledge/議事録.md", "/Memory/議事録.md"]
      }
    ]);
  });
});
