"use client";

import { Check, Copy, Plug } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildMcpConnectSnippets, PUBLIC_HUB_MCP_URL, type McpClientKind } from "@/lib/hub-metadata";

type Props = { hubUrl?: string; databaseId?: string; datasetName?: string; compact?: boolean };

export function ConnectToAiPanel({ hubUrl = PUBLIC_HUB_MCP_URL, databaseId, datasetName, compact = false }: Props) {
  const snippets = useMemo(() => buildMcpConnectSnippets({ hubUrl, databaseId, datasetName }), [hubUrl, databaseId, datasetName]);
  const [active, setActive] = useState<McpClientKind>("claude-code");
  const [feedback, setFeedback] = useState<{ code: string; status: "copied" | "failed" } | null>(null);
  const copyRequest = useRef(0);
  const selected = snippets.find((s) => s.id === active) ?? snippets[0]!;
  const copyStatus = feedback?.code === selected.code ? feedback.status : "idle";

  useEffect(() => {
    if (feedback?.status !== "copied") return;
    const timeout = window.setTimeout(() => setFeedback(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy() {
    const request = ++copyRequest.current;
    setFeedback(null);
    let status: "copied" | "failed" = "copied";
    try {
      await navigator.clipboard.writeText(selected.code);
    } catch {
      status = "failed";
    }
    if (copyRequest.current === request) setFeedback({ code: selected.code, status });
  }

  return (
    <section aria-label="Connect to AI via MCP" className={`rounded-2xl border border-line bg-white ${compact ? "p-4" : "p-5 sm:p-6"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accentText">
            <Plug aria-hidden size={14} /> One MCP · Auto-Routing
          </p>
          <h2 className="mt-1.5 text-lg font-semibold text-ink">
            {datasetName ? `Connect your AI to ${datasetName} & the Hub` : "Connect one MCP endpoint to your AI"}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Paste once. <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-ink">ask_hub</code> automatically selects relevant datasets and cites primary sources.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-action bg-action px-3.5 text-xs font-semibold text-onAction hover:bg-actionHover" onClick={() => void copy()} type="button">
            {copyStatus === "copied" ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
            {copyStatus === "copied" ? "Copied" : "Copy setup"}
          </button>
          <span aria-live="polite" className="text-[11px] text-muted">
            {copyStatus === "failed" ? "Copy failed — select and copy manually." : ""}
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="AI client">
        {snippets.map((s) => (
          <button
            aria-selected={s.id === selected.id}
            className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${s.id === selected.id ? "border-accent bg-accentSoft text-ink" : "border-line bg-paper text-muted hover:text-ink"}`}
            key={s.id}
            onClick={() => { copyRequest.current++; setActive(s.id); setFeedback(null); }}
            role="tab"
            type="button"
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">{selected.description}</p>
      <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-paper p-3 font-mono text-xs leading-6 text-ink"><code>{selected.code}</code></pre>
    </section>
  );
}
