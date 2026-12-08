// Where: wikibrowser/components/hub-clip-import-banner.tsx
// What: Dashboard import banner that saves a clipped Knowledge Hub rule into the user's personal memory workspace.
// Why: Bridge zero-auth public legal/tax pack discovery directly into durable personal memory across login or first-time free DB creation.
"use client";

import { useState } from "react";
import { BookmarkCheck, LoaderCircle, X } from "lucide-react";
import type { DatabaseRow } from "@/app/home-ui";
import type { PendingHubClip } from "@/lib/public-hub";

export function HubClipImportBanner({
  clip,
  principal,
  authReady,
  writableDatabases,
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
  writableDatabases: DatabaseRow[];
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

  return (
    <section
      className="rounded-xl border-2 border-accentLine bg-accentSoft/30 p-4 shadow-sm sm:p-5"
      aria-labelledby="hub-clip-import-heading"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">
            <BookmarkCheck aria-hidden size={14} />
            <span>Save from Knowledge Hub</span>
          </p>
          <h2 id="hub-clip-import-heading" className="mt-1 text-base font-semibold text-ink">
            {clip.databaseName} · <code className="text-xs font-semibold text-accentText">{clip.nodePath}</code>
          </h2>
          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted">{clip.excerpt}</p>
        </div>
        <button
          aria-label="Dismiss saved clip"
          className="rounded-lg border border-line bg-white p-1.5 text-muted hover:border-accent hover:text-ink"
          disabled={saving}
          type="button"
          onClick={onDismiss}
        >
          <X aria-hidden size={14} />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {!principal ? (
          <button
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-action bg-action px-4 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60"
            disabled={!authReady}
            type="button"
            onClick={onLogin}
          >
            Sign in to save to My Memory
          </button>
        ) : writableDatabases.length > 0 ? (
          <>
            {writableDatabases.length > 1 ? (
              <label className="inline-flex items-center gap-2 text-xs text-muted">
                <span>Save into</span>
                <select
                  aria-label="Destination memory"
                  className="rounded-lg border border-line bg-white px-2.5 py-2 text-xs font-semibold text-ink outline-none focus:border-accent"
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
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-4 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60"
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
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-4 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60"
            disabled={saving}
            type="button"
            onClick={onQuickCreateAndSave}
          >
            {saving ? <LoaderCircle aria-hidden className="animate-spin" size={13} /> : null}
            <span>{saving ? "Creating My Memory & saving..." : "Create My Memory (Free) & Save"}</span>
          </button>
        ) : (
          <p className="text-xs text-muted">Create a memory database below first, then save this clipped rule into it.</p>
        )}
      </div>
    </section>
  );
}
