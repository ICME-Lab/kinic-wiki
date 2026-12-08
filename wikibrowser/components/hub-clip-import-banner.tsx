// Where: wikibrowser/components/hub-clip-import-banner.tsx
// What: Dashboard import banner that saves a clipped Knowledge Hub rule into the user's personal memory workspace.
// Why: Bridge zero-auth public legal/tax pack discovery directly into durable personal memory across login or first-time free DB creation.
"use client";

import { useState } from "react";
import { BookmarkCheck, LoaderCircle, X } from "lucide-react";
import type { DatabaseRow } from "@/app/home-ui";
import { hubClipDisplayTitle, type PendingHubClip } from "@/lib/public-hub";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const primaryButton = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-action px-4 text-xs font-semibold text-onAction transition-colors hover:bg-actionHover disabled:opacity-50 ${focusRing}`;

export function HubClipImportBanner({
  clip,
  principal,
  authReady,
  loading,
  writableDatabases,
  hasPendingDatabase,
  freeGrantAvailable,
  saving,
  onLogin,
  onSaveToDatabase,
  onQuickCreateAndSave,
  onDismiss
}: {
  clip: PendingHubClip;
  principal: string | null;
  authReady: boolean;
  loading: boolean;
  writableDatabases: DatabaseRow[];
  hasPendingDatabase: boolean;
  freeGrantAvailable: boolean;
  saving: boolean;
  onLogin: () => void;
  onSaveToDatabase: (databaseId: string) => void;
  onQuickCreateAndSave: () => void;
  onDismiss: () => void;
}) {
  const [selectedDatabaseId, setSelectedDatabaseId] = useState<string>("");
  const effectiveDatabaseId =
    writableDatabases.some((db) => db.databaseId === selectedDatabaseId)
      ? selectedDatabaseId
      : (writableDatabases[0]?.databaseId ?? "");
  const displayTitle = hubClipDisplayTitle(clip.nodePath);

  return (
    <section
      className="rounded-2xl border border-accentLine bg-white p-5 shadow-card sm:p-6"
      aria-labelledby="hub-clip-import-heading"
    >
      <div className="flex items-start gap-3.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accentSoft text-accentText" aria-hidden="true">
          <BookmarkCheck size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accentText">
            Save from {clip.databaseName}
          </p>
          <h2 id="hub-clip-import-heading" className="mt-1 text-base font-semibold tracking-[-0.015em] text-ink">
            {displayTitle}
          </h2>
          <p className="mt-2 line-clamp-2 border-l-2 border-accentLine pl-3 text-xs leading-5 text-muted">{clip.excerpt}</p>
        </div>
        <button
          aria-label="Dismiss saved clip"
          className={`-mr-1.5 -mt-1.5 inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-50 ${focusRing}`}
          disabled={saving}
          type="button"
          onClick={onDismiss}
        >
          <X aria-hidden size={15} />
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:pl-[3.125rem]">
        {!principal ? (
          <button
            className={primaryButton}
            disabled={!authReady}
            type="button"
            onClick={onLogin}
          >
            Sign in to save to My Memory
          </button>
        ) : loading ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted">
            <LoaderCircle aria-hidden className="animate-spin" size={13} />
            <span>Checking your memories...</span>
          </p>
        ) : writableDatabases.length > 0 ? (
          <>
            {writableDatabases.length > 1 ? (
              <label className="inline-flex items-center gap-2 text-xs text-muted">
                <span>Save into</span>
                <select
                  aria-label="Destination memory"
                  className={`min-h-10 rounded-lg border border-line bg-white px-2.5 py-2 text-xs font-medium text-ink ${focusRing}`}
                  disabled={saving}
                  value={effectiveDatabaseId}
                  onChange={(event) => setSelectedDatabaseId(event.target.value)}
                >
                  {writableDatabases.map((db) => (
                    <option key={db.databaseId} value={db.databaseId}>
                      {db.name || db.databaseId}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              className={primaryButton}
              disabled={saving || !effectiveDatabaseId}
              type="button"
              onClick={() => onSaveToDatabase(effectiveDatabaseId)}
            >
              {saving ? <LoaderCircle aria-hidden className="animate-spin" size={13} /> : null}
              <span>{saving ? "Saving rule..." : "Save to My Memory"}</span>
            </button>
          </>
        ) : freeGrantAvailable ? (
          <button
            className={primaryButton}
            disabled={saving}
            type="button"
            onClick={onQuickCreateAndSave}
          >
            {saving ? <LoaderCircle aria-hidden className="animate-spin" size={13} /> : null}
            <span>{saving ? "Creating My Memory & saving..." : "Create My Memory (Free) & Save"}</span>
          </button>
        ) : hasPendingDatabase ? (
          <p className="text-xs text-muted">
            Your memory database is pending activation. Fund it from Cycles below, then save this rule.
          </p>
        ) : (
          <p className="text-xs text-muted">Create a memory database below first, then save this clipped rule into it.</p>
        )}
      </div>
    </section>
  );
}
