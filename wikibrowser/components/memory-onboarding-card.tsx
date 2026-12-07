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
          <h2 id="memory-onboarding-heading" className="mt-1.5 text-lg font-semibold text-ink sm:text-xl">
            Start your first personal AI memory{freeGrantAvailable ? " — free" : ""}
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            {freeGrantAvailable
              ? "Your account includes a free starter memory — no wallet or token setup needed. Create it in one click, add 3 lines about yourself, and try asking it a question."
              : "Create a personal memory workspace to save articles, preferences, and AI chats in one inspectable place."}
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

      <ol className="mt-5 grid gap-3 sm:grid-cols-3">
        <li className="rounded-lg border border-line bg-white p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <UserRound aria-hidden size={14} className="text-accentText" />
            <span>1. Add a 3-line profile</span>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted">
            Save your role, current focus, and preferred writing style under <code className="rounded bg-paper px-1">/Memory/profile.md</code>.
          </p>
        </li>
        <li className="rounded-lg border border-line bg-white p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <BookOpen aria-hidden size={14} className="text-accentText" />
            <span>2. Drop a URL or quick note</span>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted">
            Use Quick Capture in the sidebar (or Chrome Clipper / iOS Share) and let Kinic file it into the right store automatically.
          </p>
        </li>
        <li className="rounded-lg border border-line bg-white p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <MessageSquareText aria-hidden size={14} className="text-accentText" />
            <span>3. Ask &amp; verify with citations</span>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted">
            Ask a question in the Query tab or connect Claude / ChatGPT via MCP — every answer links back to notes you can fix in one click.
          </p>
        </li>
      </ol>
    </section>
  );
}
