// Where: wikibrowser/components/memory-onboarding-card.tsx
// What: First-5-minute onboarding card on the dashboard for users who do not yet have a personal memory database.
// Why: Remove empty-box friction by offering one-click creation of a free "My Memory" workspace and a clear 3-step activation checklist.
"use client";

import { ArrowRight, BookOpen, MessageSquareText, Sparkles, UserRound } from "lucide-react";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

const ONBOARDING_STEPS = [
  { icon: UserRound, title: "1. 3-line profile", text: "Save your role and style once." },
  { icon: BookOpen, title: "2. Drop a note or URL", text: "Auto-sorted into clean Markdown." },
  { icon: MessageSquareText, title: "3. Ask with citations", text: "Verify and fix notes in 1 click." }
] as const;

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
      className="relative isolate overflow-hidden rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-7"
      aria-labelledby="memory-onboarding-heading"
    >
      <div
        className="pointer-events-none absolute -right-20 -top-28 -z-10 h-72 w-96 rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.1),transparent)]"
        aria-hidden="true"
      />
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accentText">
            <Sparkles aria-hidden size={12} />
            <span>First 5 minutes</span>
          </p>
          <h2 id="memory-onboarding-heading" className="mt-2 text-xl font-semibold tracking-[-0.025em] text-ink sm:text-2xl">
            Create your personal AI memory{freeGrantAvailable ? " (free)" : ""}
          </h2>
          <p className="mt-1.5 text-sm text-muted">
            {freeGrantAvailable
              ? "Free starter memory included — no wallet or token needed."
              : "Keep your notes, profile, and saved rules in one place."}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {freeGrantAvailable ? (
            <button
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-action px-4 text-sm font-semibold text-onAction transition-colors hover:bg-actionHover disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
              disabled={disabled || creating}
              type="button"
              onClick={onQuickCreateFreeMemory}
            >
              <span>{creating ? "Creating My Memory..." : "Create My Memory (Free)"}</span>
              <ArrowRight aria-hidden size={15} />
            </button>
          ) : null}
          <button
            className={`inline-flex min-h-10 items-center justify-center rounded-lg px-3.5 text-sm font-medium text-ink ring-1 ring-line transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
            disabled={disabled || creating}
            type="button"
            onClick={onOpenCustomCreate}
          >
            {freeGrantAvailable ? "Choose custom name" : "Create memory"}
          </button>
        </div>
      </div>

      <ol className="mt-7 grid gap-5 border-t border-line pt-5 sm:grid-cols-3 sm:gap-6">
        {ONBOARDING_STEPS.map(({ icon: Icon, title, text }) => (
          <li className="flex gap-3" key={title}>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-paper text-accentText" aria-hidden="true">
              <Icon size={15} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">{title}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
