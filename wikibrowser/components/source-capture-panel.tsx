// Where: wikibrowser/components/source-capture-panel.tsx
// What: Sidebar capture & memory activation panel: auto-sorting Quick Capture inbox, 3-line starter profile, Weekly Digest generator, and lightweight Curator cleanup.
// Why: Hide raw VFS folder routing behind an effortless drop-in workflow and give everyday users active outputs (digests) and safe, etag-guarded maintenance.
"use client";

import type { Identity } from "@icp-sdk/core/agent";
import type { FormEvent, KeyboardEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, FileText, LoaderCircle, Sparkles, UserRound, Wrench } from "lucide-react";
import { toast } from "@/components/ui/toast";
import {
  analyzeMemoryHealth,
  buildMemoryDigestMarkdown,
  classifyInboxCapture,
  mergeStarterProfileMarkdown,
  parentFolderChain,
  parseStarterProfileMarkdown,
  retargetInboxCapture,
  STARTER_PROFILE_PATH,
  storeLabelForKind,
  withUniquePathSuffix,
  type MemoryHealthReport,
  type NoteStoreKind,
  type StaleMemoryCandidate
} from "@/lib/memory-activation";
import { hrefForPath } from "@/lib/paths";
import { createSourceCaptureRequest } from "@/lib/source-capture";
import type { ChildNode } from "@/lib/types";
import { listChildren, mkdirNodeAuthenticated, moveNodeAuthenticated, readNode, writeNodeAuthenticated } from "@/lib/vfs-client";
import { isNotFoundError } from "@/lib/wiki-helpers";

type PanelSection = "capture" | "profile" | "tools";

const SECTION_ORDER: PanelSection[] = ["capture", "profile", "tools"];
const MAX_SCAN_FOLDERS = 24;
const MAX_SCAN_DEPTH = 3;

const NOTE_STORE_CHOICES: Array<{ kind: NoteStoreKind; label: string }> = [
  { kind: "memory", label: "Memory" },
  { kind: "knowledge", label: "Knowledge" },
  { kind: "skill", label: "Workflow" }
];

export function SourceCapturePanel({
  canisterId,
  databaseId,
  readIdentity,
  databaseCyclesError,
  onPathMutated
}: {
  canisterId: string;
  databaseId: string;
  readIdentity: Identity | null;
  databaseCyclesError: string | null;
  onPathMutated?: (paths: string[]) => void;
}) {
  const principalText = readIdentity?.getPrincipal().toText() ?? "";
  const scopeKey = `${canisterId}\n${databaseId}\n${principalText}`;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;

  const [section, setSection] = useState<PanelSection>("capture");
  const [inboxText, setInboxText] = useState("");
  const [overrideKind, setOverrideKind] = useState<NoteStoreKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastSavedPath, setLastSavedPath] = useState<string | null>(null);

  const [profileRole, setProfileRole] = useState("");
  const [profileFocus, setProfileFocus] = useState("");
  const [profileStyle, setProfileStyle] = useState("");
  const [profileEtag, setProfileEtag] = useState<string | null>(null);
  const [profileExistingContent, setProfileExistingContent] = useState<string | null>(null);
  const [profileExistingMetadataJson, setProfileExistingMetadataJson] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const loadedProfileKeyRef = useRef<string | null>(null);

  const [digestBusy, setDigestBusy] = useState(false);
  const [lastDigestPath, setLastDigestPath] = useState<string | null>(null);
  const [curatorBusy, setCuratorBusy] = useState(false);
  const [archivingPath, setArchivingPath] = useState<string | null>(null);
  const [healthReport, setHealthReport] = useState<MemoryHealthReport | null>(null);

  // Reset all workspace-scoped state whenever canister, database, or principal changes.
  useEffect(() => {
    loadedProfileKeyRef.current = null;
    setInboxText("");
    setOverrideKind(null);
    setBusy(false);
    setLastSavedPath(null);
    setProfileRole("");
    setProfileFocus("");
    setProfileStyle("");
    setProfileEtag(null);
    setProfileExistingContent(null);
    setProfileExistingMetadataJson(null);
    setProfileLoading(false);
    setProfileBusy(false);
    setDigestBusy(false);
    setLastDigestPath(null);
    setCuratorBusy(false);
    setArchivingPath(null);
    setHealthReport(null);
  }, [scopeKey]);

  useEffect(() => {
    if (section !== "profile" || !readIdentity) return;
    const targetScope = scopeKey;
    if (loadedProfileKeyRef.current === targetScope) return;
    let cancelled = false;
    setProfileLoading(true);
    void readNode(canisterId, databaseId, STARTER_PROFILE_PATH, readIdentity)
      .then((node) => {
        if (cancelled || scopeKeyRef.current !== targetScope) return;
        loadedProfileKeyRef.current = targetScope;
        if (!node) {
          setProfileRole("");
          setProfileFocus("");
          setProfileStyle("");
          setProfileEtag(null);
          setProfileExistingContent(null);
          setProfileExistingMetadataJson(null);
          return;
        }
        const parsed = parseStarterProfileMarkdown(node.content);
        setProfileRole(parsed.role);
        setProfileFocus(parsed.focus);
        setProfileStyle(parsed.style);
        setProfileEtag(node.etag);
        setProfileExistingContent(node.content);
        setProfileExistingMetadataJson(node.metadataJson || null);
      })
      .catch((cause) => {
        if (cancelled || scopeKeyRef.current !== targetScope) return;
        if (!isNotFoundError(cause)) {
          toast.error(cause instanceof Error ? cause.message : "Failed to load existing profile.");
        }
      })
      .finally(() => {
        if (!cancelled && scopeKeyRef.current === targetScope) {
          setProfileLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canisterId, databaseId, readIdentity, scopeKey, section]);

  const classified = useMemo(() => {
    const base = classifyInboxCapture(inboxText);
    if (!base) return null;
    if (base.kind === "source" || !overrideKind || overrideKind === base.kind) return base;
    return retargetInboxCapture(base, overrideKind, inboxText);
  }, [inboxText, overrideKind]);

  async function listTreeNodes(identity: Identity, rootPath: string): Promise<ChildNode[]> {
    const collected: ChildNode[] = [];
    const queue: Array<{ path: string; depth: number }> = [{ path: rootPath, depth: 0 }];
    let scannedFolders = 0;

    while (queue.length > 0 && scannedFolders < MAX_SCAN_FOLDERS) {
      const current = queue.shift()!;
      scannedFolders += 1;
      let children: ChildNode[];
      try {
        children = await listChildren(canisterId, databaseId, current.path, identity);
      } catch (cause) {
        if (isNotFoundError(cause)) {
          continue;
        }
        throw cause;
      }
      for (const child of children) {
        if (child.kind === "folder") {
          if (current.depth < MAX_SCAN_DEPTH && !child.path.startsWith("/Knowledge/archive")) {
            queue.push({ path: child.path, depth: current.depth + 1 });
          }
        } else {
          collected.push(child);
        }
      }
    }
    return collected;
  }

  async function ensureParentFolders(identity: Identity, filePath: string): Promise<void> {
    for (const folderPath of parentFolderChain(filePath)) {
      await mkdirNodeAuthenticated(canisterId, identity, {
        databaseId,
        path: folderPath
      });
    }
  }

  async function resolveUniqueFilePath(identity: Identity, preferredPath: string): Promise<string> {
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const candidate = withUniquePathSuffix(preferredPath, attempt);
      let existing = null;
      try {
        existing = await readNode(canisterId, databaseId, candidate, identity);
      } catch (cause) {
        if (!isNotFoundError(cause)) throw cause;
      }
      if (!existing) return candidate;
    }
    return withUniquePathSuffix(preferredPath, Date.now());
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextSection = SECTION_ORDER[(currentIndex + delta + SECTION_ORDER.length) % SECTION_ORDER.length]!;
    setSection(nextSection);
  }

  async function submitCapture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!readIdentity || !classified) return;
    if (databaseCyclesError) {
      toast.error(databaseCyclesError);
      return;
    }
    const targetScope = scopeKey;
    setBusy(true);
    try {
      if (classified.kind === "source") {
        const created = await createSourceCaptureRequest(canisterId, databaseId, readIdentity, classified.url);
        if (scopeKeyRef.current !== targetScope) return;
        if (created.triggered) {
          toast.success(`Queued and accepted ${created.requestPath}`);
        } else {
          toast.error(`Queued ${created.requestPath}. ${created.triggerError}`);
        }
        setLastSavedPath(created.requestPath);
        onPathMutated?.([created.requestPath]);
      } else {
        const uniquePath = await resolveUniqueFilePath(readIdentity, classified.targetPath);
        if (scopeKeyRef.current !== targetScope) return;
        await ensureParentFolders(readIdentity, uniquePath);
        if (scopeKeyRef.current !== targetScope) return;
        await writeNodeAuthenticated(canisterId, readIdentity, {
          databaseId,
          path: uniquePath,
          kind: "file",
          content: classified.markdown,
          metadataJson: JSON.stringify({ captured_via: "quick-inbox", store: classified.kind }),
          expectedEtag: null
        });
        if (scopeKeyRef.current !== targetScope) return;
        toast.success(`Saved to ${uniquePath}`);
        setLastSavedPath(uniquePath);
        onPathMutated?.([uniquePath]);
      }
      setInboxText("");
      setOverrideKind(null);
    } catch (cause) {
      if (scopeKeyRef.current !== targetScope) return;
      toast.error(cause instanceof Error ? cause.message : "Capture failed.");
    } finally {
      if (scopeKeyRef.current === targetScope) setBusy(false);
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!readIdentity) return;
    if (!profileRole.trim() && !profileFocus.trim() && !profileStyle.trim()) return;
    if (databaseCyclesError) {
      toast.error(databaseCyclesError);
      return;
    }
    const targetScope = scopeKey;
    setProfileBusy(true);
    try {
      const markdown = mergeStarterProfileMarkdown(profileExistingContent, {
        role: profileRole,
        focus: profileFocus,
        style: profileStyle
      });
      await ensureParentFolders(readIdentity, STARTER_PROFILE_PATH);
      if (scopeKeyRef.current !== targetScope) return;
      const result = await writeNodeAuthenticated(canisterId, readIdentity, {
        databaseId,
        path: STARTER_PROFILE_PATH,
        kind: "file",
        content: markdown,
        metadataJson: profileExistingMetadataJson ?? JSON.stringify({ kind: "memory", starter_profile: true }),
        expectedEtag: profileEtag
      });
      if (scopeKeyRef.current !== targetScope) return;
      setProfileEtag(result.node.etag);
      setProfileExistingContent(markdown);
      toast.success(`Saved your profile to ${STARTER_PROFILE_PATH}`);
      setLastSavedPath(STARTER_PROFILE_PATH);
      onPathMutated?.([STARTER_PROFILE_PATH]);
    } catch (cause) {
      if (scopeKeyRef.current !== targetScope) return;
      toast.error(cause instanceof Error ? cause.message : "Failed to save profile.");
    } finally {
      if (scopeKeyRef.current === targetScope) setProfileBusy(false);
    }
  }

  async function generateDigest() {
    if (!readIdentity) return;
    if (databaseCyclesError) {
      toast.error(databaseCyclesError);
      return;
    }
    const targetScope = scopeKey;
    setDigestBusy(true);
    try {
      const [memoryNodes, knowledgeNodes, sourceNodes] = await Promise.all([
        listTreeNodes(readIdentity, "/Memory"),
        listTreeNodes(readIdentity, "/Knowledge"),
        listTreeNodes(readIdentity, "/Sources")
      ]);
      if (scopeKeyRef.current !== targetScope) return;
      const { path, markdown } = buildMemoryDigestMarkdown({
        databaseName: databaseId,
        memoryNodes,
        knowledgeNodes,
        sourceNodes
      });
      await ensureParentFolders(readIdentity, path);
      if (scopeKeyRef.current !== targetScope) return;
      let existing = null;
      try {
        existing = await readNode(canisterId, databaseId, path, readIdentity);
      } catch (cause) {
        if (!isNotFoundError(cause)) throw cause;
      }
      if (scopeKeyRef.current !== targetScope) return;
      await writeNodeAuthenticated(canisterId, readIdentity, {
        databaseId,
        path,
        kind: "file",
        content: markdown,
        metadataJson: JSON.stringify({ kind: "digest" }),
        expectedEtag: existing?.etag ?? null
      });
      if (scopeKeyRef.current !== targetScope) return;
      setLastDigestPath(path);
      onPathMutated?.([path]);
      toast.success(`Generated weekly digest at ${path}`);
    } catch (cause) {
      if (scopeKeyRef.current !== targetScope) return;
      toast.error(cause instanceof Error ? cause.message : "Failed to generate digest.");
    } finally {
      if (scopeKeyRef.current === targetScope) setDigestBusy(false);
    }
  }

  async function runCuratorCheck() {
    if (!readIdentity) return;
    const targetScope = scopeKey;
    setCuratorBusy(true);
    try {
      const [memoryNodes, knowledgeNodes] = await Promise.all([
        listTreeNodes(readIdentity, "/Memory"),
        listTreeNodes(readIdentity, "/Knowledge")
      ]);
      if (scopeKeyRef.current !== targetScope) return;
      setHealthReport(analyzeMemoryHealth({ memoryNodes, knowledgeNodes }));
    } catch (cause) {
      if (scopeKeyRef.current !== targetScope) return;
      toast.error(cause instanceof Error ? cause.message : "Failed to scan memory health.");
    } finally {
      if (scopeKeyRef.current === targetScope) setCuratorBusy(false);
    }
  }

  async function archiveStaleNote(item: StaleMemoryCandidate) {
    if (!readIdentity) return;
    if (databaseCyclesError) {
      toast.error(databaseCyclesError);
      return;
    }
    if (!item.etag) {
      toast.error("Cannot archive without a verified version tag. Run Scan memory health again.");
      return;
    }
    const targetScope = scopeKey;
    setArchivingPath(item.path);
    try {
      const toPath = await resolveUniqueFilePath(readIdentity, item.archivePath);
      if (scopeKeyRef.current !== targetScope) return;
      await ensureParentFolders(readIdentity, toPath);
      if (scopeKeyRef.current !== targetScope) return;
      await moveNodeAuthenticated(canisterId, readIdentity, {
        databaseId,
        fromPath: item.path,
        toPath,
        expectedEtag: item.etag,
        expectedTargetEtag: null,
        overwrite: false
      });
      if (scopeKeyRef.current !== targetScope) return;
      toast.success(`Archived ${item.path} to ${toPath}`);
      onPathMutated?.([item.path, toPath]);
      setHealthReport((current) =>
        current
          ? {
              ...current,
              staleCandidates: current.staleCandidates.filter((candidate) => candidate.path !== item.path)
            }
          : null
      );
    } catch (cause) {
      if (scopeKeyRef.current !== targetScope) return;
      const message = cause instanceof Error ? cause.message : "Failed to archive note.";
      toast.error(/etag|conflict/i.test(message) ? "Note changed since the last scan. Run Scan memory health again." : message);
    } finally {
      if (scopeKeyRef.current === targetScope) setArchivingPath(null);
    }
  }

  if (!readIdentity) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3.5 text-sm">
        <div className="rounded-xl border border-accentLine bg-white p-4">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">Memory Inbox</p>
          <p className="mt-1.5 text-sm font-semibold text-ink">Sign in to grow this memory</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            Sign in with your passkey to use Inbox, Profile, and Maintenance tools in this workspace:
          </p>
          <ul className="mt-3 space-y-2 text-xs text-ink">
            <li className="flex items-start gap-2">
              <Sparkles aria-hidden size={13} className="mt-0.5 shrink-0 text-accentText" />
              <span><strong>Auto-sort Inbox</strong> — drop URLs, preferences, or checklists.</span>
            </li>
            <li className="flex items-start gap-2">
              <UserRound aria-hidden size={13} className="mt-0.5 shrink-0 text-accentText" />
              <span><strong>3-line Profile</strong> — teach every AI your role and style once.</span>
            </li>
            <li className="flex items-start gap-2">
              <Wrench aria-hidden size={13} className="mt-0.5 shrink-0 text-accentText" />
              <span><strong>Digest &amp; Curator</strong> — weekly summaries and stale-note cleanup.</span>
            </li>
          </ul>
        </div>
      </div>
    );
  }

  const submitDisabled = busy || !classified || Boolean(databaseCyclesError);
  const profileSubmitDisabled =
    profileLoading || profileBusy || (!profileRole.trim() && !profileFocus.trim() && !profileStyle.trim()) || Boolean(databaseCyclesError);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-sm">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-paper p-1" role="tablist" aria-label="Memory capture sections">
        <button
          id="memory-tab-capture"
          role="tab"
          aria-controls="memory-panel-capture"
          aria-selected={section === "capture"}
          className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold ${
            section === "capture" ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"
          }`}
          type="button"
          onClick={() => setSection("capture")}
          onKeyDown={(event) => handleTabKeyDown(event, 0)}
        >
          <Sparkles aria-hidden size={12} />
          <span>Inbox</span>
        </button>
        <button
          id="memory-tab-profile"
          role="tab"
          aria-controls="memory-panel-profile"
          aria-selected={section === "profile"}
          className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold ${
            section === "profile" ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"
          }`}
          type="button"
          onClick={() => setSection("profile")}
          onKeyDown={(event) => handleTabKeyDown(event, 1)}
        >
          <UserRound aria-hidden size={12} />
          <span>Profile</span>
        </button>
        <button
          id="memory-tab-tools"
          role="tab"
          aria-controls="memory-panel-tools"
          aria-selected={section === "tools"}
          className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold ${
            section === "tools" ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"
          }`}
          type="button"
          onClick={() => setSection("tools")}
          onKeyDown={(event) => handleTabKeyDown(event, 2)}
        >
          <Wrench aria-hidden size={12} />
          <span>Tools</span>
        </button>
      </div>

      {section === "capture" ? (
        <form id="memory-panel-capture" role="tabpanel" aria-labelledby="memory-tab-capture" className="grid gap-3" onSubmit={submitCapture}>
          <div>
            <label className="text-xs font-semibold uppercase tracking-[0.12em] text-muted" htmlFor="source-capture-url">
              Drop a URL, preference, note, or workflow
            </label>
            <textarea
              id="source-capture-url"
              className="mt-2 min-h-[104px] w-full resize-y rounded-lg border border-line bg-white px-3 py-2 text-sm leading-5 outline-none focus:border-accent"
              placeholder={"Paste https://... to capture a page,\nor write a quick note (e.g. 'I prefer concise bullet points' or a checklist)."}
              rows={4}
              value={inboxText}
              disabled={busy}
              onChange={(event) => {
                setInboxText(event.target.value);
                if (!event.target.value.trim()) setOverrideKind(null);
              }}
            />
          </div>

          {classified ? (
            <div className="rounded-lg border border-accentLine bg-accentSoft/30 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-semibold text-accentText">Auto-sort: {classified.storeLabel}</span>
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-ink">{classified.targetPath}</code>
              </div>
              <p className="mt-1.5 leading-5 text-muted">{classified.reason}</p>
              {classified.kind !== "source" ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted">File under:</span>
                  {NOTE_STORE_CHOICES.map((choice) => {
                    const active = classified.kind === choice.kind;
                    return (
                      <button
                        key={choice.kind}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          active
                            ? "border-accentLine bg-white text-accentText"
                            : "border-line bg-paper text-muted hover:border-accentLine hover:text-ink"
                        }`}
                        type="button"
                        onClick={() => setOverrideKind(choice.kind)}
                      >
                        {choice.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          <button
            className="rounded-xl border border-action bg-action px-3 py-2 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:opacity-60"
            disabled={submitDisabled}
            type="submit"
          >
            {busy
              ? "Saving..."
              : classified?.kind === "source"
                ? "Queue URL"
                : classified
                  ? `Save to ${storeLabelForKind(classified.kind)}`
                  : "Save to Memory"}
          </button>

          <p className="text-[11px] leading-4 text-muted">
            When queueing a web URL, an excerpt of the captured source and candidate Wiki paths and previews are processed by TypeSafe in the United States to rank relevant context.
          </p>
        </form>
      ) : null}

      {section === "profile" ? (
        <form id="memory-panel-profile" role="tabpanel" aria-labelledby="memory-tab-profile" className="grid gap-3" onSubmit={submitProfile}>
          <p className="text-xs leading-5 text-muted">
            Tell every AI who you are once. Saved to <code className="rounded bg-paper px-1">{STARTER_PROFILE_PATH}</code> so Claude, ChatGPT, and Ask AI can recall it automatically.
          </p>
          {profileLoading ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted">
              <LoaderCircle aria-hidden className="animate-spin" size={12} />
              <span>Loading existing profile...</span>
            </p>
          ) : null}
          <div>
            <label className="text-xs font-semibold text-ink" htmlFor="starter-profile-role">
              1. Your role &amp; background
            </label>
            <input
              id="starter-profile-role"
              className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-xs outline-none focus:border-accent"
              placeholder="e.g. Product manager working on B2B SaaS"
              value={profileRole}
              disabled={profileBusy}
              onChange={(event) => setProfileRole(event.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink" htmlFor="starter-profile-focus">
              2. What you are working on right now
            </label>
            <input
              id="starter-profile-focus"
              className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-xs outline-none focus:border-accent"
              placeholder="e.g. Q4 launch research and customer interviews"
              value={profileFocus}
              disabled={profileBusy}
              onChange={(event) => setProfileFocus(event.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink" htmlFor="starter-profile-style">
              3. Preferred tone &amp; rules
            </label>
            <input
              id="starter-profile-style"
              className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-xs outline-none focus:border-accent"
              placeholder="e.g. Concise bullets, plain language, cite sources"
              value={profileStyle}
              disabled={profileBusy}
              onChange={(event) => setProfileStyle(event.target.value)}
            />
          </div>
          <button
            className="rounded-xl border border-action bg-action px-3 py-2 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:opacity-60"
            disabled={profileSubmitDisabled}
            type="submit"
          >
            {profileBusy ? "Saving profile..." : "Save 3-line profile"}
          </button>
        </form>
      ) : null}

      {section === "tools" ? (
        <div id="memory-panel-tools" role="tabpanel" aria-labelledby="memory-tab-tools" className="grid gap-3">
          <div className="rounded-xl border border-line bg-white p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <FileText aria-hidden size={14} className="text-accentText" />
              <span>Weekly Memory Digest</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted">
              Roll up your latest preferences, notes, and saved sources into one linked summary page.
            </p>
            <button
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-3 py-2 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60"
              disabled={digestBusy || Boolean(databaseCyclesError)}
              type="button"
              onClick={() => void generateDigest()}
            >
              {digestBusy ? <LoaderCircle aria-hidden className="animate-spin" size={13} /> : null}
              <span>{digestBusy ? "Generating digest..." : "Generate Weekly Digest"}</span>
            </button>
            {lastDigestPath ? (
              <a
                className="mt-2 block truncate font-mono text-xs text-accent no-underline hover:underline"
                href={hrefForPath(canisterId, databaseId, lastDigestPath)}
              >
                Open {lastDigestPath} →
              </a>
            ) : null}
          </div>

          <div className="rounded-xl border border-line bg-white p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Archive aria-hidden size={14} className="text-accentText" />
              <span>Memory Cleanup (Curator)</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted">
              Find stale notes (30+ days untouched) and possible duplicates so your AI stays sharp.
            </p>
            <button
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-paper px-3 py-2 text-xs font-bold text-ink hover:border-accent hover:bg-accentSoft disabled:opacity-60"
              disabled={curatorBusy}
              type="button"
              onClick={() => void runCuratorCheck()}
            >
              {curatorBusy ? <LoaderCircle aria-hidden className="animate-spin" size={13} /> : null}
              <span>{curatorBusy ? "Scanning notes..." : "Scan memory health"}</span>
            </button>

            {healthReport ? (
              <div className="mt-3 space-y-2.5 border-t border-line pt-2.5 text-xs">
                <p className="text-muted">
                  Scanned <strong className="text-ink">{healthReport.totalNotes}</strong> active notes.
                </p>

                {!healthReport.hasProfile ? (
                  <div className="rounded-lg border border-accentLine bg-accentSoft/30 p-2">
                    <p className="font-semibold text-ink">No personal profile yet</p>
                    <button
                      className="mt-1 text-xs font-semibold text-accentText hover:underline"
                      type="button"
                      onClick={() => setSection("profile")}
                    >
                      Create 3-line profile →
                    </button>
                  </div>
                ) : null}

                {healthReport.staleCandidates.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-ink">Stale notes ({healthReport.staleCandidates.length})</p>
                    {healthReport.staleCandidates.slice(0, 6).map((item) => (
                      <div key={item.path} className="flex items-center justify-between gap-2 rounded border border-line bg-paper p-2">
                        <div className="min-w-0">
                          <a
                            className="block truncate font-mono text-[11px] text-accent no-underline hover:underline"
                            href={hrefForPath(canisterId, databaseId, item.path)}
                          >
                            {item.path}
                          </a>
                          <span className="text-[11px] text-muted">{item.daysOld} days old</span>
                        </div>
                        <button
                          className="shrink-0 rounded border border-line bg-white px-2 py-1 text-[11px] font-semibold text-ink hover:border-accent hover:text-accentText disabled:opacity-60"
                          disabled={archivingPath === item.path || Boolean(databaseCyclesError)}
                          type="button"
                          onClick={() => void archiveStaleNote(item)}
                        >
                          {archivingPath === item.path ? "Archiving..." : "Archive"}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-green-700">No stale notes found.</p>
                )}

                {healthReport.duplicateGroups.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-ink">Possible duplicates ({healthReport.duplicateGroups.length})</p>
                    {healthReport.duplicateGroups.map((group) => (
                      <div key={group.key} className="rounded border border-yellow-200 bg-yellow-50 p-2">
                        <p className="font-semibold text-yellow-950">{group.key}</p>
                        {group.paths.map((path) => (
                          <a
                            key={path}
                            className="mt-1 block truncate font-mono text-[11px] text-accent no-underline hover:underline"
                            href={hrefForPath(canisterId, databaseId, path)}
                          >
                            {path}
                          </a>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {lastSavedPath ? (
        <div className="rounded-lg border border-line bg-white p-2.5 text-xs">
          <p className="font-semibold text-ink">Ready in your memory</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <a className="font-mono text-accent no-underline hover:underline" href={hrefForPath(canisterId, databaseId, lastSavedPath)}>
              Open note
            </a>
            <a
              className="font-semibold text-accentText no-underline hover:underline"
              href={hrefForPath(canisterId, databaseId, lastSavedPath, undefined, "query")}
            >
              Ask AI about this →
            </a>
          </div>
        </div>
      ) : null}

      <div className="rounded-lg border border-line bg-white px-3 py-2 font-mono text-[11px] text-muted">{databaseId}</div>
      {databaseCyclesError ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">{databaseCyclesError}</div> : null}
    </div>
  );
}
