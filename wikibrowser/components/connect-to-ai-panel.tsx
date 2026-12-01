"use client";

// Where: wikibrowser/components/connect-to-ai-panel.tsx
// What: 1-click MCP connection panel for connecting Claude Code, Cursor, Claude Desktop, or Codex to Kinic Knowledge Hub.
// Why: Removes manual config friction so users connect one /hub/mcp endpoint and let auto-routing pick datasets.

import { Check, Copy, Plug } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildMcpConnectSnippets,
  PUBLIC_HUB_MCP_URL,
  type McpClientKind
} from "@/lib/hub-metadata";

type ConnectToAiPanelProps = {
  hubUrl?: string;
  databaseId?: string;
  datasetName?: string;
  compact?: boolean;
};

export function ConnectToAiPanel({
  hubUrl = PUBLIC_HUB_MCP_URL,
  databaseId,
  datasetName,
  compact = false
}: ConnectToAiPanelProps) {
  const snippets = useMemo(
    () => buildMcpConnectSnippets({ hubUrl, databaseId, datasetName }),
    [hubUrl, databaseId, datasetName]
  );
  const [activeClient, setActiveClient] = useState<McpClientKind>("claude-code");
  const [copied, setCopied] = useState(false);

  const selected = snippets.find((item) => item.id === activeClient) ?? snippets[0]!;

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(selected.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      aria-label="Connect to AI via MCP"
      className={`rounded-2xl border border-line bg-white ${compact ? "p-4" : "p-5 sm:p-6"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accentText">
            <Plug aria-hidden size={14} />
            One MCP · Auto-Routing
          </p>
          <h2 className="mt-1.5 text-lg font-semibold text-ink">
            {datasetName ? `Connect your AI to ${datasetName} & the Hub` : "Connect one MCP endpoint to your AI"}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Paste this once. When you ask a question, <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-ink">ask_hub</code> automatically selects the most relevant dataset(s) and cites primary sources.
          </p>
        </div>
        <button
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-action bg-action px-3.5 text-xs font-semibold text-onAction hover:bg-actionHover"
          onClick={() => void copySnippet()}
          type="button"
        >
          {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
          {copied ? "Copied" : "Copy setup"}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="AI client">
        {snippets.map((snippet) => {
          const isSelected = snippet.id === selected.id;
          return (
            <button
              aria-selected={isSelected}
              className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition ${
                isSelected
                  ? "border-accent bg-accentSoft text-ink"
                  : "border-line bg-paper text-muted hover:border-midLine hover:text-ink"
              }`}
              key={snippet.id}
              onClick={() => {
                setActiveClient(snippet.id);
                setCopied(false);
              }}
              role="tab"
              type="button"
            >
              {snippet.label}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-xs text-muted">{selected.description}</p>
      <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-paper p-3 font-mono text-xs leading-6 text-ink">
        <code>{selected.code}</code>
      </pre>
      {databaseId ? (
        <p className="mt-2 text-xs text-muted">
          Tip: To prioritize this dataset specifically, mention <code className="rounded bg-paper px-1 py-0.5 font-mono text-ink">{databaseId}</code> or ask about its domain directly.
        </p>
      ) : null}
    </section>
  );
}
