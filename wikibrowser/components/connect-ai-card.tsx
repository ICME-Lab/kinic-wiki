// Where: wikibrowser/components/connect-ai-card.tsx
// What: Dashboard card for connecting personal Kinic Wiki memory to Claude, ChatGPT, and other MCP clients.
// Why: Make everyday AI reuse (Remote MCP) discoverable in one click instead of burying it in CLI docs.
"use client";

import { useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, Sparkles } from "lucide-react";
import { PRIVATE_MCP_ENDPOINT } from "@/lib/memory-activation";

type AiClientTab = "claude" | "chatgpt" | "agents";
const CLIENT_TAB_ORDER: AiClientTab[] = ["claude", "chatgpt", "agents"];

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const ghostLink = `inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted no-underline transition-colors hover:bg-paper hover:text-ink ${focusRing}`;

const CLIENT_GUIDES: Record<
  AiClientTab,
  {
    label: string;
    steps: string[];
  }
> = {
  claude: {
    label: "Claude",
    steps: [
      "Open Claude Settings → Connectors.",
      "Add custom connector and paste the URL above.",
      "Sign in once — ask Claude to check your memory."
    ]
  },
  chatgpt: {
    label: "ChatGPT",
    steps: [
      "Open ChatGPT Settings → Apps & Connectors.",
      "Add connector and paste the URL above.",
      "Sign in once — reference your notes in any chat."
    ]
  },
  agents: {
    label: "Codex / Claude Code",
    steps: [
      "Add the URL above as a remote MCP server.",
      "Or install kinic-vfs-cli for terminal workflows.",
      "Recall decisions and skills automatically."
    ]
  }
};

export function ConnectAiCard({ defaultCollapsed = false }: { defaultCollapsed?: boolean }) {
  const [activeTab, setActiveTab] = useState<AiClientTab>("claude");
  const [copied, setCopied] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(PRIVATE_MCP_ENDPOINT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const guide = CLIENT_GUIDES[activeTab];

  return (
    <section
      id="connect-ai"
      className="min-w-0 rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6"
      aria-labelledby="connect-ai-heading"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="connect-ai-heading" className="inline-flex min-w-0 items-center gap-2.5 text-base font-semibold tracking-[-0.015em] text-ink">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accentSoft text-accentText" aria-hidden="true">
            <Sparkles size={15} />
          </span>
          <span>Connect to Claude or ChatGPT</span>
        </h2>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <a className={ghostLink} href={CLIPPER_STORE_URL} rel="noopener noreferrer" target="_blank">
            <span>Chrome Clipper</span>
            <ExternalLink aria-hidden size={12} />
          </a>
          <a className={ghostLink} href={APP_STORE_URL} rel="noopener noreferrer" target="_blank">
            <span>iOS App</span>
            <ExternalLink aria-hidden size={12} />
          </a>
          <span className="mx-1 hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
          <button
            className={ghostLink}
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((current) => !current)}
          >
            <span>{collapsed ? "Show setup" : "Hide setup"}</span>
            {collapsed ? <ChevronDown aria-hidden size={13} /> : <ChevronUp aria-hidden size={13} />}
          </button>
        </div>
      </div>

      {!collapsed ? (
        <>
          <div className="mt-5 flex flex-col gap-3 rounded-xl bg-paper p-3 pl-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Private Remote MCP URL (OAuth)
              </span>
              <code className="mt-1 block truncate font-mono text-xs font-semibold text-ink sm:text-sm">{PRIVATE_MCP_ENDPOINT}</code>
            </div>
            <button
              className={`inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-action px-3.5 text-xs font-semibold text-onAction transition-colors hover:bg-actionHover ${focusRing}`}
              type="button"
              onClick={() => void copyEndpoint()}
            >
              {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
              <span>{copied ? "Copied URL" : "Copy MCP URL"}</span>
            </button>
          </div>

          <div className="mt-5">
            <div className="inline-flex flex-wrap gap-1 rounded-xl bg-paper p-1" role="tablist" aria-label="AI client setup instructions">
              {CLIENT_TAB_ORDER.map((tabKey, tabIndex) => {
                const selected = activeTab === tabKey;
                const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  event.preventDefault();
                  const delta = event.key === "ArrowRight" ? 1 : -1;
                  setActiveTab(CLIENT_TAB_ORDER[(tabIndex + delta + CLIENT_TAB_ORDER.length) % CLIENT_TAB_ORDER.length]!);
                };
                return (
                  <button
                    key={tabKey}
                    id={`connect-ai-tab-${tabKey}`}
                    role="tab"
                    aria-controls={`connect-ai-panel-${tabKey}`}
                    aria-selected={selected}
                    className={`min-h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
                      selected ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"
                    } ${focusRing}`}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    onKeyDown={handleKeyDown}
                  >
                    {CLIENT_GUIDES[tabKey].label}
                  </button>
                );
              })}
            </div>

            <div
              id={`connect-ai-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`connect-ai-tab-${activeTab}`}
            >
              <ol className="mt-4 grid gap-4 sm:grid-cols-3 sm:gap-6">
                {guide.steps.map((step, index) => (
                  <li key={step} className="flex gap-3">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accentSoft font-mono text-[11px] font-semibold text-accentText" aria-hidden="true">
                      {index + 1}
                    </span>
                    <p className="pt-0.5 text-xs leading-5 text-muted">{step}</p>
                  </li>
                ))}
              </ol>

              <div className="mt-4 flex justify-end text-xs">
                <a className={`rounded-md font-medium text-muted no-underline hover:text-accentText ${focusRing}`} href="/docs">
                  Docs →
                </a>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
