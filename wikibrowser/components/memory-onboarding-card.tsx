// Where: wikibrowser/components/memory-onboarding-card.tsx
// What: First-5-minute onboarding card on the dashboard for users who do not yet have a personal memory database.
// Why: Remove empty-box friction by offering one-click creation of a free "My Memory" workspace and a clear 3-step activation checklist.
"use client";

import { ArrowRight, BookOpen, MessageSquareText, Sparkles, UserRound } from "lucide-react";

export function MemoryOnboardingCard({
  creating,
  disabled,
  freeGrantAvailable,
  onQuickCreateFreeMemory,
  onOpenCustomCreate
}: {
  creating: boolean;
  disabled: boolean;
  freeGrantAvailable: boolean;
  onQuickCreateFreeMemory: () => void;
  onOpenCustomCreate: () => void;
}) {
  return (
    <section
      className="rounded-xl border border-accentLine bg-accentSoft/30 p-5 shadow-sm"
      aria-labelledby="memory-onboarding-heading"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">
            <Sparkles aria-hidden size={13} />
            <span>First 5 minutes</span>
          </p>
          <h2 id="memory-onboarding-heading" className="mt-1 text-lg font-semibold text-ink">
            Create your personal AI memory{freeGrantAvailable ? " (free)" : ""}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {freeGrantAvailable
              ? "Free starter memory included — no wallet or token needed."
              : "Keep your notes, profile, and saved rules in one place."}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {freeGrantAvailable ? (
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-action bg-action px-4 py-2.5 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:opacity-60"
              disabled={disabled || creating}
              type="button"
              onClick={onQuickCreateFreeMemory}
            >
              <span>{creating ? "Creating My Memory..." : "Create My Memory (Free)"}</span>
              <ArrowRight aria-hidden size={15} />
            </button>
          ) : null}
          <button
            className="inline-flex items-center justify-center rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm font-semibold text-ink hover:border-accent hover:bg-paper disabled:cursor-not-allowed disabled:opacity-60"
            disabled={disabled || creating}
            type="button"
            onClick={onOpenCustomCreate}
          >
            {freeGrantAvailable ? "Choose custom name" : "Create memory"}
          </button>
        </div>
      </div>

      <ol className="mt-4 grid gap-2.5 sm:grid-cols-3">
        <li className="rounded-lg border border-line bg-white p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <UserRound aria-hidden size={14} className="text-accentText" />
            <span>1. 3-line profile</span>
          </div>
          <p className="mt-1 text-xs text-muted">Save your role and style once.</p>
        </li>
        <li className="rounded-lg border border-line bg-white p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <BookOpen aria-hidden size={14} className="text-accentText" />
            <span>2. Drop a note or URL</span>
          </div>
          <p className="mt-1 text-xs text-muted">Auto-sorted into clean Markdown.</p>
        </li>
        <li className="rounded-lg border border-line bg-white p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <MessageSquareText aria-hidden size={14} className="text-accentText" />
            <span>3. Ask with citations</span>
          </div>
          <p className="mt-1 text-xs text-muted">Verify and fix notes in 1 click.</p>
        </li>
      </ol>
    </section>
  );
}
