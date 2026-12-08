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

const CLIENT_GUIDES: Record<
  AiClientTab,
  {
    label: string;
    steps: string[];
    tip: string;
  }
> = {
  claude: {
    label: "Claude",
    steps: [
      "Open Claude Settings → Connectors (or Integrations) and choose Add custom connector.",
      `Paste ${PRIVATE_MCP_ENDPOINT} as the Remote MCP Server URL.`,
      "Sign in with your passkey / Internet Identity once, then ask Claude to recall or update your memory."
    ],
    tip: 'Try asking: "Check my Kinic memory for my preferences and recent notes."'
  },
  chatgpt: {
    label: "ChatGPT",
    steps: [
      "Open ChatGPT Settings → Apps & Connectors (Developer mode / MCP) and click Add connector.",
      `Enter ${PRIVATE_MCP_ENDPOINT} as the MCP server URL.`,
      "Authorize with Internet Identity, then reference your saved notes and context in any chat."
    ],
    tip: 'Try asking: "Search my Kinic memory for notes I saved this week and summarize them."'
  },
  agents: {
    label: "Codex / Claude Code",
    steps: [
      `Add ${PRIVATE_MCP_ENDPOINT} as a remote MCP server, or install kinic-vfs-cli for scripted workflows.`,
      "Link your memory database once so every coding session recalls past decisions and reusable skills.",
      "Capture new lessons automatically under /Memory and /Skills."
    ],
    tip: "See Docs → CLI & MCP for copy-paste config snippets."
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
      className="rounded-xl border border-accentLine bg-white p-4 shadow-sm sm:p-5"
      aria-labelledby="connect-ai-heading"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">
            <Sparkles aria-hidden size={13} />
            <span>Use your memory everywhere</span>
          </p>
          <h2 id="connect-ai-heading" className="mt-1 text-base font-semibold text-ink sm:text-lg">
            Connect your memory to Claude, ChatGPT, or your phone
          </h2>
          {!collapsed ? (
            <p className="mt-1 text-xs leading-5 text-muted sm:text-sm">
              Your memory is most useful when your everyday AI reads it automatically. Copy your private MCP URL once to connect.
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink no-underline hover:border-accent hover:bg-accentSoft"
            href={CLIPPER_STORE_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            <span>Chrome Clipper</span>
            <ExternalLink aria-hidden size={12} />
          </a>
          <a
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink no-underline hover:border-accent hover:bg-accentSoft"
            href={APP_STORE_URL}
            rel="noopener noreferrer"
            target="_blank"
          >
            <span>iOS App</span>
            <ExternalLink aria-hidden size={12} />
          </a>
          <button
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-muted hover:border-accent hover:text-ink"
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
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-line bg-paper p-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                Private Remote MCP URL (OAuth)
              </span>
              <code className="mt-0.5 block truncate text-xs font-semibold text-ink sm:text-sm">{PRIVATE_MCP_ENDPOINT}</code>
            </div>
            <button
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-3 py-1.5 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover"
              type="button"
              onClick={() => void copyEndpoint()}
            >
              {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
              <span>{copied ? "Copied URL" : "Copy MCP URL"}</span>
            </button>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="AI client setup instructions">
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
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? "border-accentLine bg-accentSoft text-accentText"
                        : "border-line bg-white text-muted hover:border-accentLine hover:text-ink"
                    }`}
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
              <ol className="mt-3 grid gap-2 text-xs leading-5 text-ink sm:grid-cols-3">
                {guide.steps.map((step, index) => (
                  <li key={step} className="rounded-lg border border-line bg-paper/70 p-3">
                    <span className="font-mono text-[10px] font-semibold text-accentText">STEP 0{index + 1}</span>
                    <p className="mt-1 text-muted">{step}</p>
                  </li>
                ))}
              </ol>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>{guide.tip}</span>
                <a className="font-semibold text-accentText no-underline hover:underline" href="/docs">
                  Full connection docs →
                </a>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
