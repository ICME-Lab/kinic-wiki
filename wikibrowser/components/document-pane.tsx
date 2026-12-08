"use client";

import { useWorkflowPresentation, ManagementGroup, WorkflowSummary } from "@/components/workflow-presentation";
import { workflowRoles } from "@/lib/workflow-presentation";
import { WikiNavigationLink } from "@/components/wiki-navigation";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import type { Identity } from "@icp-sdk/core/agent";
import { FileCode, FileText, Folder, Loader2, Route } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { hrefForPath, hrefForSearch } from "@/lib/paths";
import { PUBLIC_HUB_MCP_URL } from "@/lib/public-hub";
import { splitMarkdownPreviewSections } from "@/lib/markdown-sections";
import type { ChildNode, DatabaseRole, WikiNode } from "@/lib/types";
import { isDatabaseNotFoundErrorCode, isKnowledgeSourcePath, type LoadState, type PathLoadState, type ViewMode } from "@/lib/wiki-helpers";
import { folderOverviewPath, visibleChildren } from "@/lib/folder-index";
import { ErrorBox } from "@/components/panel";
import type { EditorSaveState } from "@/components/markdown-editor";
import { MarkdownEditDocument } from "@/components/markdown-edit-document";
import { MarkdownPreview } from "@/components/markdown-preview";

const LARGE_CONTENT_BYTES = 1024 * 1024;
const RAW_INITIAL_CHARS = 64 * 1024;
const RAW_LOAD_STEP_CHARS = 64 * 1024;

export type DocumentEditState = {
  dirty: boolean;
  saveState: EditorSaveState;
};

export function DocumentHeader({
  canisterId,
  databaseId,
  path,
  view,
  onViewChange,
  isDirectory,
  canEditDirectory,
  editState,
  rawContent,
  actions
}: {
  canisterId: string;
  databaseId: string;
  path: string;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  isDirectory: boolean;
  canEditDirectory: boolean;
  editState: DocumentEditState;
  rawContent: string | null;
  actions?: ReactNode;
}) {
  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error(`${label} copy failed`);
    }
  }
  const hasStatusBadges = view === "edit";
  return (
    <div className="chrome-material sticky top-0 z-10 border-b border-line px-2 py-2 sm:px-5">
      <div className="flex min-h-9 items-center gap-1 overflow-x-auto whitespace-nowrap sm:min-h-10 sm:gap-2 lg:justify-between lg:overflow-visible">
        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
          <div className="hidden min-w-[88px] max-w-[34vw] shrink-0 sm:block sm:max-w-[52vw] lg:max-w-full">
            <DocumentHeaderPath canisterId={canisterId} databaseId={databaseId} path={path} onCopyPath={() => void copyText("Path", path)} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {actions}
          <MobileCopyPathButton onCopyPath={() => void copyText("Path", path)} />
          <div className="flex shrink-0 rounded-lg bg-line/50 p-0.5 text-xs font-medium">
            <ViewButton active={view === "preview"} label="Preview" onClick={() => onViewChange("preview")} />
            <ViewButton active={view === "raw"} label="Raw" onClick={() => onViewChange("raw")} />
            {!isDirectory || canEditDirectory ? <ViewButton active={view === "edit"} label="Edit" onClick={() => onViewChange("edit")} /> : null}
          </div>
          {rawContent !== null ? (
            <div className="flex h-8 shrink-0 items-center text-xs">
              <button
                aria-label="Copy raw"
                className="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-paper hover:text-ink sm:size-8"
                title="Copy raw"
                type="button"
                onClick={() => void copyText("Raw", rawContent)}
              >
                <FileCode aria-hidden="true" size={15} />
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {hasStatusBadges ? (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1">
          {view === "edit" ? <HeaderBadge label="Editing" tone="blue" /> : null}
          {view === "edit" && editState.dirty ? <HeaderBadge label="Unsaved" tone="yellow" /> : null}
          {view === "edit" && editState.saveState === "saving" ? <HeaderBadge label="Saving" tone="blue" /> : null}
        </div>
      ) : null}
    </div>
  );
}

function MobileCopyPathButton({ onCopyPath }: { onCopyPath: () => void }) {
  return (
    <div className="flex h-8 shrink-0 items-center text-xs sm:hidden">
      <button
        aria-label="Copy path"
        className="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-paper hover:text-ink"
        title="Copy path"
        type="button"
        onClick={onCopyPath}
      >
        <Route aria-hidden="true" size={15} />
      </button>
    </div>
  );
}

function DocumentHeaderPath({
  canisterId,
  databaseId,
  path,
  onCopyPath
}: {
  canisterId: string;
  databaseId: string;
  path: string;
  onCopyPath: () => void;
}) {
  const display = useWorkflowPresentation([path]);
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0) {
    return (
      <div className="flex h-8 w-fit min-w-0 max-w-full items-center px-1 text-[13px] font-medium text-ink">
        <span>/</span>
        <CopyPathButton onCopyPath={onCopyPath} />
      </div>
    );
  }
  return (
    <nav className="flex h-8 w-fit min-w-0 max-w-full items-center gap-0.5 overflow-x-auto px-1 text-[13px]" aria-label="Current knowledge path">
      {segments.map((segment, index) => {
        const crumbPath = `/${segments.slice(0, index + 1).join("/")}`;
        const last = index === segments.length - 1;
        return (
          <Fragment key={crumbPath}>
            {index > 0 ? <span className="shrink-0 text-midLine">/</span> : null}
            {last ? (
              <span className="max-w-[24rem] truncate font-medium text-ink">{display.label(crumbPath, segment)}</span>
            ) : (
              <WikiNavigationLink
                className="max-w-[14rem] shrink-0 truncate rounded px-1 py-0.5 text-muted no-underline hover:bg-paper hover:text-ink"
                href={hrefForPath(canisterId, databaseId, crumbPath)}
              >
                {display.label(crumbPath, segment)}
              </WikiNavigationLink>
            )}
          </Fragment>
        );
      })}
      <CopyPathButton onCopyPath={onCopyPath} />
    </nav>
  );
}

function CopyPathButton({ onCopyPath }: { onCopyPath: () => void }) {
  return (
    <span className="ml-1 flex shrink-0 items-center border-l border-line pl-1">
      <button
        aria-label="Copy path"
        className="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-paper hover:text-ink sm:size-8"
        title="Copy path"
        type="button"
        onClick={onCopyPath}
      >
        <Route aria-hidden="true" size={15} />
      </button>
    </span>
  );
}

export function DocumentPane({
  databaseId,
  node,
  folderOverviewNode,
  childrenState,
  view,
  canisterId,
  authPrompt,
  authReady,
  onLogin,
  writeIdentity,
  currentDatabaseRole,
  databaseRoleError,
  databaseCyclesError,
  onNodeSaved,
  onFolderOverviewSaved,
  onEditStateChange
}: {
  node: PathLoadState<WikiNode>;
  folderOverviewNode: PathLoadState<WikiNode>;
  childrenState: PathLoadState<ChildNode[]>;
  view: ViewMode;
  canisterId: string;
  databaseId: string;
  authPrompt?: "private" | null;
  authReady?: boolean;
  onLogin?: () => void;
  writeIdentity?: Identity | null;
  currentDatabaseRole?: DatabaseRole | null;
  databaseRoleError?: string | null;
  databaseCyclesError?: string | null;
  onNodeSaved?: () => Promise<WikiNode>;
  onFolderOverviewSaved?: () => Promise<WikiNode>;
  onEditStateChange?: (state: DocumentEditState) => void;
}) {
  if (node.loading && childrenState.loading) return <PaneBody><LoadingBlock /></PaneBody>;
  if (authPrompt && onLogin) {
    return <PaneBody className="p-6"><AuthRequiredState authReady={Boolean(authReady)} mode={authPrompt} onLogin={onLogin} /></PaneBody>;
  }
  if (node.data?.kind === "folder") {
    return (
      <PaneBody>
        <FolderDocument
          folder={node.data}
          folderOverviewNode={folderOverviewNode}
          childrenState={childrenState}
          view={view}
          canisterId={canisterId}
          databaseId={databaseId}
          authReady={Boolean(authReady)}
          onLogin={onLogin}
          writeIdentity={writeIdentity ?? null}
          currentDatabaseRole={currentDatabaseRole ?? null}
          databaseRoleError={databaseRoleError ?? null}
          databaseCyclesError={databaseCyclesError ?? null}
          onFolderOverviewSaved={onFolderOverviewSaved}
          onEditStateChange={onEditStateChange}
        />
      </PaneBody>
    );
  }
  if (node.data) {
    return (
      <PaneBody>
        <NodeDocument
          node={node.data}
          view={view}
          canisterId={canisterId}
          databaseId={databaseId}
          authReady={Boolean(authReady)}
          onLogin={onLogin}
          writeIdentity={writeIdentity ?? null}
          currentDatabaseRole={currentDatabaseRole ?? null}
          databaseRoleError={databaseRoleError ?? null}
          databaseCyclesError={databaseCyclesError ?? null}
          onNodeSaved={onNodeSaved}
          onEditStateChange={onEditStateChange}
        />
      </PaneBody>
    );
  }
  if (childrenState.data) {
    return (
      <PaneBody>
        <DirectoryDocument childrenState={childrenState} canisterId={canisterId} databaseId={databaseId} parentPath={childrenState.path} />
      </PaneBody>
    );
  }
  if (isDatabaseNotFoundErrorCode(node.code) || isDatabaseNotFoundErrorCode(childrenState.code)) {
    return <PaneBody><DatabaseNotFoundState databaseId={databaseId} /></PaneBody>;
  }
  if (isVfsNotFound(node.error, childrenState.error)) {
    return <PaneBody><NotFoundState path={node.path} canisterId={canisterId} databaseId={databaseId} /></PaneBody>;
  }
  return (
    <PaneBody className="p-6">
      <ErrorBox
        message={node.error ?? childrenState.error ?? "Unable to load node"}
        hint={node.hint ?? childrenState.hint}
      />
    </PaneBody>
  );
}

function AuthRequiredState({ authReady, onLogin }: { authReady: boolean; mode: "private"; onLogin: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <section className="max-w-xl rounded-2xl border border-line bg-paper p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Private database</p>
        <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em] text-ink">Login required</h3>
        <p className="mt-3 text-sm leading-6 text-muted">This database is not public. Login with Internet Identity to read databases linked to your principal.</p>
        <button
          className="mt-5 rounded-2xl border border-action bg-action px-4 py-2 text-sm font-bold text-onAction hover:-translate-y-[3px] hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-60"
          disabled={!authReady}
          data-tid="login-button"
          type="button"
          onClick={onLogin}
        >
          Login with Internet Identity
        </button>
      </section>
    </div>
  );
}

function PaneBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`min-h-0 flex-1 ${className}`}>{children}</div>;
}

function DatabaseNotFoundState({ databaseId }: { databaseId: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <section className="max-w-xl rounded-2xl border border-line bg-paper p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Database not found</p>
        <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em] text-ink">Database not found</h3>
        <p className="mt-3 text-sm leading-6 text-muted">No readable wiki database exists for this database ID.</p>
        <p className="mt-3 break-all font-mono text-xs text-muted">{databaseId}</p>
        <div className="mt-5 flex flex-wrap gap-2 text-sm">
          <WikiNavigationLink className="rounded-2xl bg-action px-3 py-2 font-bold text-onAction no-underline hover:bg-actionHover" href="/dashboard">
            Open dashboard
          </WikiNavigationLink>
        </div>
      </section>
    </div>
  );
}

function NotFoundState({
  path,
  canisterId,
  databaseId
}: {
  path: string;
  canisterId: string;
  databaseId: string;
}) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <section className="max-w-xl rounded-2xl border border-line bg-paper p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Not found</p>
        <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em] text-ink">No knowledge node at this path</h3>
        <p className="mt-3 break-all font-mono text-xs text-muted">{path}</p>
        <div className="mt-5 flex flex-wrap gap-2 text-sm">
          <WikiNavigationLink
            className="rounded-2xl bg-action px-3 py-2 font-bold text-onAction no-underline hover:bg-actionHover"
            href={hrefForPath(canisterId, databaseId, "/Knowledge")}
          >
            Open /Knowledge
          </WikiNavigationLink>
          <WikiNavigationLink
            className="rounded-lg border border-line bg-white px-3 py-2 no-underline"
            href={hrefForPath(canisterId, databaseId, "/Sources")}
          >
            Open /Sources
          </WikiNavigationLink>
          <WikiNavigationLink className="rounded-lg border border-line bg-white px-3 py-2 no-underline" href={hrefForSearch(canisterId, databaseId, path.split("/").filter(Boolean).at(-1) ?? path, "path")}>
            Search this path
          </WikiNavigationLink>
        </div>
      </section>
    </div>
  );
}

function NodeDocument({
  node,
  view,
  canisterId,
  databaseId,
  authReady,
  onLogin,
  writeIdentity,
  currentDatabaseRole,
  databaseRoleError,
  databaseCyclesError,
  onNodeSaved,
  onEditStateChange
}: {
  node: WikiNode;
  view: ViewMode;
  canisterId: string;
  databaseId: string;
  authReady: boolean;
  onLogin?: () => void;
  writeIdentity: Identity | null;
  currentDatabaseRole: DatabaseRole | null;
  databaseRoleError: string | null;
  databaseCyclesError: string | null;
  onNodeSaved?: () => Promise<WikiNode>;
  onEditStateChange?: (state: DocumentEditState) => void;
}) {
  const display = useWorkflowPresentation([node.path]);
  const contentBytes = new TextEncoder().encode(node.content).length;
  const isLargeContent = contentBytes > LARGE_CONTENT_BYTES;
  if (view === "edit") {
    return (
      <EditDocument
        canisterId={canisterId}
        databaseId={databaseId}
        node={node}
        isLargeContent={isLargeContent}
        contentBytes={contentBytes}
        authReady={authReady}
        onLogin={onLogin}
        writeIdentity={writeIdentity}
        currentDatabaseRole={currentDatabaseRole}
        databaseRoleError={databaseRoleError}
        databaseCyclesError={databaseCyclesError}
        onNodeSaved={onNodeSaved}
        onEditStateChange={onEditStateChange}
      />
    );
  }
  return (
    <article className="h-full overflow-auto px-6 py-6 md:px-10">
      {display.management(node.path) && view === "preview" ? <section className="space-y-3"><h3>Management metadata</h3><p className="break-all font-mono text-xs">{node.path}</p><pre className="overflow-auto whitespace-pre-wrap break-words">{prettyJson(node.content)}</pre></section> : view === "raw" ? (
        <RawContent key={`${node.path}-${node.etag}`} content={node.content} isLargeContent={isLargeContent} contentBytes={contentBytes} />
      ) : isLargeContent ? (
        <LargeMarkdownPreview key={`${node.path}:${node.etag}`} content={node.content} contentBytes={contentBytes} canisterId={canisterId} databaseId={databaseId} nodePath={node.path} />
      ) : (
        <div className="markdown-body mx-auto max-w-3xl">
          <MarkdownPreview canisterId={canisterId} databaseId={databaseId} nodePath={node.path} content={node.content} />
          {!writeIdentity ? (
            <aside className="mt-10 rounded-xl border border-line bg-paper p-5 not-prose">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-accentText">Connect via Free MCP</p>
              <p className="mt-2 text-sm leading-6 text-muted">
                Query this public Knowledge Hub directly from Claude Code, Cursor, or Codex with zero auth at{" "}
                <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-ink">{PUBLIC_HUB_MCP_URL}</code>.
              </p>
              <p className="mt-3 text-sm">
                <a className="font-semibold text-accentText underline underline-offset-4" href="/#knowledge-hub">
                  1-click MCP setup &amp; live demo →
                </a>
              </p>
            </aside>
          ) : null}
        </div>
      )}
    </article>
  );
}

function EditDocument({
  canisterId,
  databaseId,
  node,
  isLargeContent,
  contentBytes,
  authReady,
  onLogin,
  writeIdentity,
  currentDatabaseRole,
  databaseRoleError,
  databaseCyclesError,
  onNodeSaved,
  onEditStateChange
}: {
  canisterId: string;
  databaseId: string;
  node: WikiNode;
  isLargeContent: boolean;
  contentBytes: number;
  authReady: boolean;
  onLogin?: () => void;
  writeIdentity: Identity | null;
  currentDatabaseRole: DatabaseRole | null;
  databaseRoleError: string | null;
  databaseCyclesError: string | null;
  onNodeSaved?: () => Promise<WikiNode>;
  onEditStateChange?: (state: DocumentEditState) => void;
}) {
  const editable = node.kind === "file" && node.path.endsWith(".md") && !isKnowledgeSourcePath(node.path);
  if (!editable) {
    return <EditorUnavailable title="Read-only node" message="Only existing Markdown file nodes outside source evidence can be edited in the browser." />;
  }
  if (!writeIdentity) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <section className="max-w-xl rounded-2xl border border-line bg-paper p-6 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Edit access</p>
          <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em] text-ink">Login required</h3>
          <p className="mt-3 text-sm leading-6 text-muted">Login with Internet Identity to save Markdown changes.</p>
          {onLogin ? (
            <button
              className="mt-5 rounded-2xl border border-action bg-action px-4 py-2 text-sm font-bold text-onAction hover:-translate-y-[3px] hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-60"
              disabled={!authReady}
              type="button"
              onClick={onLogin}
            >
              Login with Internet Identity
            </button>
          ) : null}
        </section>
      </div>
    );
  }
  if (databaseRoleError) {
    return <EditorUnavailable title="Database role unavailable" message={databaseRoleError} />;
  }
  if (!currentDatabaseRole) {
    return <EditorUnavailable title="Database role unavailable" message="Reload database membership before editing this Markdown node." />;
  }
  if (currentDatabaseRole !== "writer" && currentDatabaseRole !== "owner") {
    return <EditorUnavailable title="Writer or owner access required" message="This principal can read the database but cannot save Markdown changes." />;
  }
  if (databaseCyclesError) {
    return <EditorUnavailable title="Database cycles required" message={databaseCyclesError} />;
  }
  if (!onNodeSaved) {
    return <EditorUnavailable title="Save unavailable" message="The browser cannot refresh this node after saving." />;
  }
  return (
    <MarkdownEditDocument
      canisterId={canisterId}
      databaseId={databaseId}
      node={node}
      isLargeContent={isLargeContent}
      contentBytes={contentBytes}
      writeIdentity={writeIdentity}
      onNodeSaved={onNodeSaved}
      onEditStateChange={onEditStateChange}
    />
  );
}

function LargeMarkdownPreview({
  content,
  contentBytes,
  canisterId,
  databaseId,
  nodePath
}: {
  content: string;
  contentBytes: number;
  canisterId: string;
  databaseId: string;
  nodePath: string;
}) {
  const sections = splitMarkdownPreviewSections(content);
  const [visibleSections, setVisibleSections] = useState(1);
  if (sections.length < 2) {
    return <LargeContentState contentBytes={contentBytes} canisterId={canisterId} databaseId={databaseId} nodePath={nodePath} reason="No section headings found." />;
  }
  const cappedVisibleSections = Math.min(visibleSections, sections.length);
  const showingFullPreview = cappedVisibleSections >= sections.length;
  const previewContent = sections.slice(0, cappedVisibleSections).join("\n");
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-900">
        <p>
          Large file: showing {cappedVisibleSections.toLocaleString()} of {sections.length.toLocaleString()} sections. Size: {contentBytes.toLocaleString()} bytes.
        </p>
        {showingFullPreview ? <p className="mt-2 font-medium">Showing full preview.</p> : null}
      </div>
      <div className="markdown-body mx-auto max-w-3xl">
        <MarkdownPreview canisterId={canisterId} databaseId={databaseId} nodePath={nodePath} content={previewContent} />
      </div>
      {!showingFullPreview ? (
        <button
          className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink hover:border-accent"
          type="button"
          onClick={() => setVisibleSections((current) => Math.min(current + 1, sections.length))}
        >
          Load next section
        </button>
      ) : null}
    </div>
  );
}

function RawContent({
  content,
  isLargeContent,
  contentBytes
}: {
  content: string;
  isLargeContent: boolean;
  contentBytes: number;
}) {
  const [visibleChars, setVisibleChars] = useState(isLargeContent ? RAW_INITIAL_CHARS : content.length);
  const cappedVisibleChars = Math.min(visibleChars, content.length);
  const visibleContent = isLargeContent ? content.slice(0, cappedVisibleChars) : content;
  const showingFullFile = cappedVisibleChars >= content.length;
  return (
    <div className="space-y-3">
      {isLargeContent ? (
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-3 text-sm text-yellow-900">
          <p>
            Large file: showing {cappedVisibleChars.toLocaleString()} of {content.length.toLocaleString()} characters. Size: {contentBytes.toLocaleString()} bytes.
          </p>
          {showingFullFile ? <p className="mt-2 font-medium">Showing full file.</p> : null}
        </div>
      ) : null}
      <pre className="whitespace-pre-wrap rounded-xl border border-line bg-paper p-5 font-mono text-sm leading-6 text-ink">
        {visibleContent}
      </pre>
      {isLargeContent && !showingFullFile ? (
        <button
          className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink hover:border-accent"
          type="button"
          onClick={() => setVisibleChars((current) => Math.min(current + RAW_LOAD_STEP_CHARS, content.length))}
        >
          Load more
        </button>
      ) : null}
    </div>
  );
}

function LargeContentState({
  contentBytes,
  canisterId,
  databaseId,
  nodePath,
  reason
}: {
  contentBytes: number;
  canisterId: string;
  databaseId: string;
  nodePath: string;
  reason?: string;
}) {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-line bg-paper p-6 text-sm">
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Large file</p>
      <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em]">Preview disabled</h3>
      <p className="mt-3 text-muted">
        This node is {contentBytes.toLocaleString()} bytes. Markdown preview is disabled to keep the browser responsive.
      </p>
      {reason ? <p className="mt-3 text-muted">{reason}</p> : null}
      <WikiNavigationLink
        className="mt-5 inline-flex rounded-2xl bg-action px-3 py-2 font-bold text-onAction no-underline hover:bg-actionHover"
        href={hrefForPath(canisterId, databaseId, nodePath, "raw")}
      >
        Open raw view
      </WikiNavigationLink>
    </div>
  );
}

function FolderDocument({
  folder,
  folderOverviewNode,
  childrenState,
  view,
  canisterId,
  databaseId,
  authReady,
  onLogin,
  writeIdentity,
  currentDatabaseRole,
  databaseRoleError,
  databaseCyclesError,
  onFolderOverviewSaved,
  onEditStateChange
}: {
  folder: WikiNode;
  folderOverviewNode: PathLoadState<WikiNode>;
  childrenState: LoadState<ChildNode[]>;
  view: ViewMode;
  canisterId: string;
  databaseId: string;
  authReady: boolean;
  onLogin?: () => void;
  writeIdentity: Identity | null;
  currentDatabaseRole: DatabaseRole | null;
  databaseRoleError: string | null;
  databaseCyclesError: string | null;
  onFolderOverviewSaved?: () => Promise<WikiNode>;
  onEditStateChange?: (state: DocumentEditState) => void;
}) {
  const overviewNode = folderOverviewNode.data ?? emptyFolderOverviewNode(folder.path);
  const contentBytes = new TextEncoder().encode(overviewNode.content).length;
  const isLargeContent = contentBytes > LARGE_CONTENT_BYTES;
  if (view === "edit") {
    if (folderOverviewNode.loading) return <p className="p-4 text-sm text-muted">Loading description...</p>;
    if (folderOverviewNode.error) return <ErrorBox message={folderOverviewNode.error} hint={folderOverviewNode.hint} />;
    return (
      <EditDocument
        canisterId={canisterId}
        databaseId={databaseId}
        node={overviewNode}
        isLargeContent={isLargeContent}
        contentBytes={contentBytes}
        authReady={authReady}
        onLogin={onLogin}
        writeIdentity={writeIdentity}
        currentDatabaseRole={currentDatabaseRole}
        databaseRoleError={databaseRoleError}
        databaseCyclesError={databaseCyclesError}
        onNodeSaved={onFolderOverviewSaved}
        onEditStateChange={onEditStateChange}
      />
    );
  }
  return (
    <div className="h-full overflow-auto p-3 sm:p-6">
      <div className="space-y-6">
        <FolderOverviewSection
          folderOverviewNode={folderOverviewNode}
          view={view}
          isLargeContent={isLargeContent}
          contentBytes={contentBytes}
          canisterId={canisterId}
          databaseId={databaseId}
        />
        <DirectoryChildrenCard childrenState={childrenState} canisterId={canisterId} databaseId={databaseId} parentPath={folder.path} />
      </div>
    </div>
  );
}

function FolderOverviewSection({
  folderOverviewNode,
  view,
  isLargeContent,
  contentBytes,
  canisterId,
  databaseId
}: {
  folderOverviewNode: PathLoadState<WikiNode>;
  view: "preview" | "raw";
  isLargeContent: boolean;
  contentBytes: number;
  canisterId: string;
  databaseId: string;
}) {
  if (folderOverviewNode.loading) {
    return <p className="text-sm text-muted">Loading description...</p>;
  }
  if (folderOverviewNode.error) {
    return <ErrorBox message={folderOverviewNode.error} hint={folderOverviewNode.hint} />;
  }
  if (!folderOverviewNode.data?.content.trim()) {
    return null;
  }
  const overviewNode = folderOverviewNode.data;
  return (
    <details className="min-w-0 overflow-hidden rounded-xl border border-line bg-paper p-3 sm:p-4">
      <summary className="cursor-pointer text-sm font-medium text-muted">About this folder</summary>
      <div className="mt-4">
        {view === "raw" ? (
          <RawContent content={overviewNode.content} isLargeContent={isLargeContent} contentBytes={contentBytes} />
        ) : isLargeContent ? (
          <LargeMarkdownPreview key={`${overviewNode.path}:${overviewNode.etag}`} content={overviewNode.content} contentBytes={contentBytes} canisterId={canisterId} databaseId={databaseId} nodePath={overviewNode.path} />
        ) : (
          <div className="markdown-body mx-auto max-w-3xl">
            <MarkdownPreview canisterId={canisterId} databaseId={databaseId} nodePath={overviewNode.path} content={overviewNode.content} />
          </div>
        )}
      </div>
    </details>
  );
}

function DirectoryDocument({
  childrenState,
  canisterId,
  databaseId,
  parentPath
}: {
  childrenState: LoadState<ChildNode[]>;
  canisterId: string;
  databaseId: string;
  parentPath: string;
}) {
  return (
    <div className="h-full overflow-auto p-3 sm:p-6">
      <DirectoryChildrenCard childrenState={childrenState} canisterId={canisterId} databaseId={databaseId} parentPath={parentPath} />
    </div>
  );
}

function DirectoryChildrenCard({
  childrenState,
  canisterId,
  databaseId,
  parentPath
}: {
  childrenState: LoadState<ChildNode[]>;
  canisterId: string;
  databaseId: string;
  parentPath: string;
}) {
  const children = childrenState.data ? visibleChildren(childrenState.data, parentPath) : null;
  const display = useWorkflowPresentation([parentPath, ...(children?.map(c => c.path) ?? [])]);
  const workflow = display.workflow(parentPath);
  const roleName = (path: string, name: string) => { const role = workflow && Object.entries(workflow.artifacts).find(([, a]) => a.path === path)?.[0]; return role ? workflowRoles[role] ?? role : display.label(path, name); };
  return (
    <div className="rounded-2xl border border-line bg-paper p-4 sm:p-5">
      <WorkflowSummary path={parentPath} canisterId={canisterId} databaseId={databaseId} existingPaths={children?.map(c => c.path)} />
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Directory</p>
      <h3 className="mt-2 text-2xl font-semibold tracking-[-0.018em]">Children</h3>
      <div className="mt-5 grid gap-2">
        {childrenState.loading ? <p className="text-sm text-muted">Loading children...</p> : null}
        {!childrenState.loading && children?.length === 0 ? (
          parentPath === "/Knowledge" || parentPath === "/Memory" ? (
            <EmptyMemoryStarterCard canisterId={canisterId} databaseId={databaseId} parentPath={parentPath} />
          ) : (
            <p className="text-sm text-muted">No notes in this folder yet.</p>
          )
        ) : null}
        {children?.filter(child => !display.management(child.path)).map((child) => (
          <WikiNavigationLink
            key={child.path}
            href={hrefForPath(canisterId, databaseId, child.path)}
            className="flex items-center justify-between rounded-xl border border-line bg-white px-4 py-3 text-sm no-underline hover:border-accent"
          >
            <span className="flex min-w-0 items-center gap-2">
              {child.kind === "directory" || child.kind === "folder" ? <Folder size={16} /> : <FileText size={16} />}
              <span className="truncate">{roleName(child.path, child.name)}</span>
            </span>
            <span className="font-mono text-xs text-muted">{child.kind}</span>
          </WikiNavigationLink>
        ))}
        {children?.some(child => display.management(child.path)) ? <ManagementGroup>{children.filter(child => display.management(child.path)).map(child => <WikiNavigationLink key={child.path} className="block break-all" href={hrefForPath(canisterId, databaseId, child.path)}>{child.name}</WikiNavigationLink>)}</ManagementGroup> : null}
      </div>
    </div>
  );
}

function EmptyMemoryStarterCard({
  canisterId,
  databaseId,
  parentPath
}: {
  canisterId: string;
  databaseId: string;
  parentPath: string;
}) {
  return (
    <div className="rounded-xl border border-accentLine bg-white p-4 sm:p-5">
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accentText">Get started</p>
      <h4 className="mt-1.5 text-lg font-semibold text-ink">Your memory is ready — add your first note</h4>
      <p className="mt-1 text-sm leading-6 text-muted">
        Start with anything you want your AI to remember. Everything stays readable and editable right here.
      </p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
        <WikiNavigationLink
          href={hrefForPath(canisterId, databaseId, parentPath, undefined, "source-capture")}
          className="rounded-xl border border-line bg-paper p-3.5 no-underline transition-colors hover:border-accentLine hover:bg-accentSoft/30"
        >
          <span className="block text-xs font-semibold text-accentText">Step 1 · Inbox</span>
          <span className="mt-1 block text-sm font-semibold text-ink">Drop a URL or quick note</span>
          <span className="mt-1 block text-xs leading-5 text-muted">Auto-sorted into Memory, Knowledge, or Workflows.</span>
        </WikiNavigationLink>
        <WikiNavigationLink
          href={hrefForPath(canisterId, databaseId, "/Memory", undefined, "source-capture")}
          className="rounded-xl border border-line bg-paper p-3.5 no-underline transition-colors hover:border-accentLine hover:bg-accentSoft/30"
        >
          <span className="block text-xs font-semibold text-accentText">Step 2 · Profile</span>
          <span className="mt-1 block text-sm font-semibold text-ink">Write a 3-line profile</span>
          <span className="mt-1 block text-xs leading-5 text-muted">Save your role, focus, and style once for every AI.</span>
        </WikiNavigationLink>
        <WikiNavigationLink
          href={hrefForPath(canisterId, databaseId, parentPath, undefined, "query")}
          className="rounded-xl border border-line bg-paper p-3.5 no-underline transition-colors hover:border-accentLine hover:bg-accentSoft/30"
        >
          <span className="block text-xs font-semibold text-accentText">Step 3 · Ask</span>
          <span className="mt-1 block text-sm font-semibold text-ink">Ask with citations</span>
          <span className="mt-1 block text-xs leading-5 text-muted">Get answers linked back to notes you can fix in 1 click.</span>
        </WikiNavigationLink>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
        <span>Want Claude or ChatGPT to read this memory automatically?</span>
        <a className="font-semibold text-accentText no-underline hover:underline" href="/dashboard#connect-ai">
          Connect your AI →
        </a>
      </div>
    </div>
  );
}

function emptyFolderOverviewNode(folderPath: string): WikiNode {
  const path = folderOverviewPath(folderPath);
  return {
    path,
    kind: "file",
    content: "",
    createdAt: "",
    updatedAt: "",
    etag: "",
    metadataJson: "{}"
  };
}

function HeaderBadge({ label, tone }: { label: string; tone: "blue" | "green" | "yellow" }) {
  const className =
    tone === "green"
      ? "bg-emerald-100 text-emerald-900"
      : tone === "yellow"
        ? "bg-yellow-100 text-yellow-900"
        : "bg-accentSoft text-accentText";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>{label}</span>;
}

function ViewButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`rounded-md px-2.5 py-1 transition-colors sm:px-3 ${active ? "bg-white text-ink shadow-card" : "text-muted hover:text-ink"}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function EditorUnavailable({ title, message, actionHref, actionLabel }: { title: string; message: string; actionHref?: string; actionLabel?: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <section className="max-w-xl rounded-2xl border border-line bg-paper p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">Edit unavailable</p>
        <h3 className="mt-3 text-2xl font-semibold tracking-[-0.018em] text-ink">{title}</h3>
        <p className="mt-3 text-sm leading-6 text-muted">{message}</p>
        {actionHref && actionLabel ? (
          <WikiNavigationLink className="mt-5 inline-flex rounded-2xl border border-action bg-action px-4 py-2 text-sm font-bold text-onAction no-underline hover:-translate-y-[3px] hover:border-actionHover hover:bg-actionHover" href={actionHref}>
            {actionLabel}
          </WikiNavigationLink>
        ) : null}
      </section>
    </div>
  );
}

function LoadingBlock() {
  return (
    <div className="flex h-full items-center justify-center text-muted">
      <Loader2 size={20} className="mr-2 animate-spin" />
      Loading knowledge node
    </div>
  );
}

function isVfsNotFound(nodeError: string | null, childrenError: string | null): boolean {
  return Boolean(nodeError?.includes("node not found:") && childrenError?.includes("path not found:"));
}

function prettyJson(content: string) { try { return JSON.stringify(JSON.parse(content), null, 2); } catch { return content; } }
