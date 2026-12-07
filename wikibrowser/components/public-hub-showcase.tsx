// Where: wikibrowser/components/public-hub-showcase.tsx
// What: Zero-auth Public Knowledge Hub MCP onboarding, 1-click client links, live ask_hub demo, and featured dataset links.
// Why: Let developers experience primary-source grounded MCP retrieval in seconds without signing in first.

import { useRef, useState, type FormEvent } from "react";
import { AppLink as Link } from "@/components/app-link";
import {
  buildCursorMcpInstallUrl,
  CLAUDE_MCP_ADD_COMMAND,
  CODEX_MCP_ADD_COMMAND,
  FEATURED_HUB_PACKS,
  HUB_DEMO_PRESETS,
  parseMcpJsonRpcResponse,
  PUBLIC_HUB_MCP_URL,
  safePublicHubNodeHref
} from "@/lib/public-hub";
import { databaseRouteBase } from "@/lib/share-links";

type DemoNode = {
  path: string;
  href: string;
  content: string;
};

type DemoResult = {
  databaseId: string;
  databaseName: string;
  nodes: DemoNode[];
  elapsedMs: number;
};

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const CURSOR_INSTALL_URL = buildCursorMcpInstallUrl();

function summarizeNodeExcerpt(content: string): string {
  const cleaned = content
    .replace(/^---[\s\S]*?---\s*/u, "")
    .replace(/^#+\s+/gmu, "")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned.length > 260 ? `${cleaned.slice(0, 257)}...` : cleaned;
}

export function PublicHubShowcase() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [question, setQuestion] = useState<string>(HUB_DEMO_PRESETS[0]!.question);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setCopiedKey(null);
    }
  }

  async function runDemo(queryText: string) {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    setQuestion(trimmed);
    setLoading(true);
    setError(null);
    const startedAt = performance.now();
    try {
      const response = await fetch(PUBLIC_HUB_MCP_URL, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: seq,
          method: "tools/call",
          params: {
            name: "ask_hub",
            arguments: {
              question: trimmed,
              max_databases: 1,
              include_evidence: true
            }
          }
        })
      });
      if (!response.ok) {
        throw new Error("The Public Knowledge Hub is temporarily unavailable. Please try again in a moment.");
      }
      const raw = await response.text();
      if (requestSeqRef.current !== seq) return;
      const parsed = parseMcpJsonRpcResponse(raw, seq);
      if (parsed.error?.message) {
        throw new Error(parsed.error.message);
      }
      const payloadText = parsed.result?.content?.[0]?.text;
      if (!payloadText) {
        throw new Error("Empty response from ask_hub");
      }
      const payload = JSON.parse(payloadText) as {
        results?: Array<{
          database_id?: string;
          name?: string;
          context?: { nodes?: Array<{ path?: string; kind?: string; content?: string }> } | null;
        }>;
      };
      const first = payload.results?.[0];
      if (!first?.database_id) {
        throw new Error("No matching public dataset found for that query.");
      }
      const nodes: DemoNode[] = [];
      for (const node of first.context?.nodes ?? []) {
        if (node.kind === "folder" || !node.path || node.path === "/Knowledge/index.md" || !node.content) continue;
        const href = safePublicHubNodeHref(first.database_id, node.path);
        if (!href) continue;
        nodes.push({
          path: node.path,
          href,
          content: summarizeNodeExcerpt(node.content)
        });
        if (nodes.length >= 3) break;
      }
      if (requestSeqRef.current !== seq) return;
      setDemoResult({
        databaseId: first.database_id,
        databaseName: first.name || first.database_id,
        nodes,
        elapsedMs: Math.round(performance.now() - startedAt)
      });
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setDemoResult(null);
      setError(err instanceof Error ? err.message : "Failed to query Knowledge Hub");
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runDemo(question);
  }

  return (
    <section className="border-b border-line bg-paper px-4 py-16 sm:px-6 sm:py-20" id="knowledge-hub">
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-[740px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">
              Free Public Knowledge Hub · Zero Auth MCP
            </p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
              Connect 19 verified law &amp; dev packs to your AI agent in 10 seconds.
            </h2>
          </div>
          <p className="max-w-[420px] text-sm leading-6 text-muted">
            No signup, no wallet, no API key required for public packs. Every answer links back to primary official sources under{" "}
            <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-ink">/Sources</code>.
          </p>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
          <div className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-ink">1-click MCP setup</h3>
              <a
                className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-action bg-action px-3.5 text-xs font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`}
                href={CURSOR_INSTALL_URL}
              >
                Add to Cursor
              </a>
            </div>

            <div className="space-y-3">
              <CopySnippet
                copied={copiedKey === "claude"}
                label="Claude Code"
                onCopy={() => void copyText("claude", CLAUDE_MCP_ADD_COMMAND)}
                value={CLAUDE_MCP_ADD_COMMAND}
              />
              <CopySnippet
                copied={copiedKey === "codex"}
                label="Codex CLI"
                onCopy={() => void copyText("codex", CODEX_MCP_ADD_COMMAND)}
                value={CODEX_MCP_ADD_COMMAND}
              />
              <CopySnippet
                copied={copiedKey === "url"}
                label="Streamable HTTP Endpoint"
                onCopy={() => void copyText("url", PUBLIC_HUB_MCP_URL)}
                value={PUBLIC_HUB_MCP_URL}
              />
            </div>

            <p className="mt-auto pt-2 text-xs leading-5 text-muted">
              Machine-readable catalog for agents:{" "}
              <a className={`font-mono font-semibold text-accentText underline underline-offset-4 ${focusRing}`} href="/llms.txt">
                /llms.txt
              </a>
            </p>
          </div>

          <div className="flex flex-col rounded-2xl border border-line bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-ink">Try live ask_hub (no login)</h3>
              <span className="rounded-full border border-accentLine bg-accentSoft px-2.5 py-0.5 font-mono text-[10px] font-semibold text-accentText">
                LIVE MAINNET
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {HUB_DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  className={`rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent hover:bg-accentSoft disabled:opacity-60 ${focusRing}`}
                  disabled={loading}
                  onClick={() => void runDemo(preset.question)}
                  type="button"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="hub-demo-question">
                Ask the public Knowledge Hub
              </label>
              <input
                className={`min-h-11 flex-1 rounded-xl border border-line bg-paper px-3.5 text-sm text-ink placeholder:text-muted ${focusRing}`}
                id="hub-demo-question"
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask about EU CRA, US Form 5472, Stripe, Workers, ICP, or Japan tax..."
                type="text"
                value={question}
              />
              <button
                className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-action bg-action px-4 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60 ${focusRing}`}
                disabled={loading}
                type="submit"
              >
                {loading ? "Querying..." : "Ask Hub"}
              </button>
            </form>

            {error ? (
              <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700" role="alert">
                {error}
              </p>
            ) : null}

            {demoResult ? (
              <div className="mt-4 space-y-3 rounded-xl border border-line bg-paper p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Link
                    className={`font-semibold text-accentText underline underline-offset-4 ${focusRing}`}
                    href={databaseRouteBase(demoResult.databaseId)}
                  >
                    {demoResult.databaseName}
                  </Link>
                  <span className="font-mono text-[11px] text-muted">{demoResult.elapsedMs} ms</span>
                </div>
                {demoResult.nodes.length > 0 ? (
                  <ul className="space-y-2.5">
                    {demoResult.nodes.map((node) => (
                      <li key={node.path} className="rounded-lg border border-line bg-white p-3">
                        <a
                          className={`font-mono text-xs font-semibold text-ink underline-offset-4 hover:text-accentText hover:underline ${focusRing}`}
                          href={node.href}
                        >
                          {node.path}
                        </a>
                        <p className="mt-1 text-xs leading-5 text-muted">{node.content}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted">Matched dataset opened. Follow the link above to browse all topics.</p>
                )}
              </div>
            ) : (
              <p className="mt-4 text-xs leading-5 text-muted">
                Click any preset above or enter your own English/Japanese question to query the live IC Mainnet Knowledge Hub directly.
              </p>
            )}
          </div>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURED_HUB_PACKS.map((pack) => (
            <Link
              key={pack.databaseId}
              className={`group flex flex-col rounded-xl border border-line bg-white p-4 no-underline hover:border-accentLine hover:shadow-card ${focusRing}`}
              href={databaseRouteBase(pack.databaseId)}
            >
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accentText">
                {pack.category}
              </span>
              <span className="mt-1.5 text-sm font-semibold text-ink group-hover:text-accentText">{pack.title}</span>
              <span className="mt-1 text-xs leading-5 text-muted">{pack.summary}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function CopySnippet({
  copied,
  label,
  onCopy,
  value
}: {
  copied: boolean;
  label: string;
  onCopy: () => void;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</span>
        <button
          className={`rounded-md border border-line bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-ink hover:border-accent hover:text-accentText ${focusRing}`}
          onClick={onCopy}
          type="button"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <code className="mt-1.5 block overflow-x-auto whitespace-nowrap font-mono text-xs text-ink">{value}</code>
    </div>
  );
}
