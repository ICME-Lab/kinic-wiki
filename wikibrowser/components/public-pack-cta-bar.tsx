// Where: wikibrowser/components/public-pack-cta-bar.tsx
// What: Subtle single-row conversion strip shown when browsing a public read-only Knowledge Pack in WikiBrowser.
// Why: Let organic search and shared-link visitors connect the free zero-auth MCP or clip the current note into their own AI memory in one click without cluttering private workspaces.

import { useState } from "react";
import { BookmarkPlus, Check, Copy, Plug } from "lucide-react";
import { useAppNavigate } from "@/lib/app-router";
import { hrefForPath } from "@/lib/paths";
import {
  FEATURED_HUB_PACKS,
  PUBLIC_HUB_MCP_URL,
  savePendingHubClip
} from "@/lib/public-hub";

import type { NodeKind } from "@/lib/types";

export type PublicPackCtaBarProps = {
  canisterId: string;
  databaseId: string;
  databaseName: string;
  nodePath: string;
  nodeKind: NodeKind | null;
  nodeContent: string | null;
};

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

export function PublicPackCtaBar({
  canisterId,
  databaseId,
  databaseName,
  nodePath,
  nodeKind,
  nodeContent
}: PublicPackCtaBarProps) {
  const router = useAppNavigate();
  const [copied, setCopied] = useState(false);

  const featured = FEATURED_HUB_PACKS.find((pack) => pack.databaseId === databaseId);
  const packLabel = featured?.title ?? databaseName;
  const canClipCurrentFile =
    nodeKind === "file" &&
    nodePath.startsWith("/Knowledge/") &&
    Boolean(nodeContent?.trim());

  async function handleCopyMcp() {
    try {
      await navigator.clipboard.writeText(PUBLIC_HUB_MCP_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  }

  function handleSaveToMemory() {
    if (canClipCurrentFile && nodeContent) {
      const excerpt = nodeContent.replace(/\s+/gu, " ").trim().slice(0, 600);
      savePendingHubClip({
        databaseId,
        databaseName: packLabel,
        nodePath,
        href: hrefForPath(canisterId, databaseId, nodePath),
        excerpt,
        question: `Saved from ${packLabel} (${nodePath})`,
        clippedAt: new Date().toISOString()
      });
    }
    router.push("/dashboard");
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper px-4 py-2 text-xs"
      data-tid="public-pack-cta-bar"
    >
      <div className="flex min-w-0 items-center gap-2 text-muted">
        <Plug aria-hidden className="shrink-0 text-accentText" size={13} />
        <span className="truncate font-medium text-ink">{packLabel}</span>
        <span className="hidden text-muted sm:inline">· Free read-only MCP pack</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium text-ink ring-1 ring-line transition-colors hover:bg-canvas ${focusRing}`}
          onClick={() => void handleCopyMcp()}
          type="button"
        >
          {copied ? <Check aria-hidden size={12} /> : <Copy aria-hidden size={12} />}
          <span>{copied ? "MCP URL copied" : "Copy MCP URL"}</span>
        </button>
        <button
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full bg-action px-3 text-xs font-semibold text-onAction transition-colors hover:bg-actionHover ${focusRing}`}
          onClick={handleSaveToMemory}
          type="button"
        >
          <BookmarkPlus aria-hidden size={12} />
          <span>{canClipCurrentFile ? "Save to My Memory" : "Create Free Memory"}</span>
        </button>
      </div>
    </div>
  );
}
