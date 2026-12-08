// Where: wikibrowser/components/public-hub-showcase.tsx
// What: Flagship zero-auth Public Knowledge Hub showcase: cross-pack live scenario check (up to 3 DBs), grounded AI prompt copy, Save to My Memory handoff, categorized pack directory, and tabbed AI/MCP setup.
// Why: Make Kinic Wiki's verified law, tax, and compliance packs immediately usable by everyday founders and professionals without login, while keeping 1-click developer MCP onboarding intact.

import { useRef, useState, type FormEvent } from "react";
import { BookmarkPlus, Check, Copy, ExternalLink, Scale, Sparkles } from "lucide-react";
import { AppLink as Link } from "@/components/app-link";
import { useAppNavigate } from "@/lib/app-router";
import {
  buildCursorMcpInstallUrl,
  buildGroundedPromptForAi,
  CLAUDE_MCP_ADD_COMMAND,
  CODEX_MCP_ADD_COMMAND,
  FEATURED_HUB_PACKS,
  HUB_DEMO_PRESETS,
  HUB_PACK_GROUPS,
  parseMcpJsonRpcResponse,
  PUBLIC_HUB_MCP_URL,
  safePublicHubNodeHref,
  savePendingHubClip,
  type HubPackGroup,
  type HubPromptResultGroup
} from "@/lib/public-hub";
import { databaseRouteBase } from "@/lib/share-links";

type DemoResponse = {
  question: string;
  groups: HubPromptResultGroup[];
  elapsedMs: number;
};

type ConnectTab = "apps" | "cursor" | "cli";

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
  const router = useAppNavigate();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [question, setQuestion] = useState<string>(HUB_DEMO_PRESETS[0]!.question);
  const [activePresetId, setActivePresetId] = useState<string | null>(HUB_DEMO_PRESETS[0]!.id);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResponse | null>(null);
  const [activeGroup, setActiveGroup] = useState<"All" | HubPackGroup>("All");
  const [connectTab, setConnectTab] = useState<ConnectTab>("apps");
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
      // Ignore clipboard failures in restricted contexts.
    }
  }

  async function runDemo(queryText: string) {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = (requestSeqRef.current += 1);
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
              max_databases: 3,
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
        throw new Error("No verified source notes returned for that question.");
      }
      const payload = JSON.parse(payloadText) as {
        results?: Array<{
          database_id?: string;
          name?: string;
          context?: { nodes?: Array<{ path?: string; kind?: string; content?: string }> } | null;
        }>;
      };
      const groups: HubPromptResultGroup[] = [];
      for (const entry of payload.results ?? []) {
        if (!entry?.database_id) continue;
        const nodes: HubPromptResultGroup["nodes"] = [];
        for (const node of entry.context?.nodes ?? []) {
          if (node.kind === "folder" || !node.path || node.path === "/Knowledge/index.md" || !node.content) continue;
          const href = safePublicHubNodeHref(entry.database_id, node.path);
          if (!href) continue;
          nodes.push({
            path: node.path,
            href,
            content: summarizeNodeExcerpt(node.content)
          });
          if (nodes.length >= 2) break;
        }
        if (nodes.length > 0) {
          groups.push({
            databaseId: entry.database_id,
            databaseName: entry.name || entry.database_id,
            nodes
          });
        }
      }
      if (groups.length === 0) {
        throw new Error("No matching verified notes found. Try one of the scenarios above or rephrase your question.");
      }
      if (requestSeqRef.current !== seq) return;
      setDemoResult({
        question: trimmed,
        groups,
        elapsedMs: Math.round(performance.now() - startedAt)
      });
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setDemoResult(null);
      setError(err instanceof Error ? err.message : "Failed to query Knowledge Hub.");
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

  function handleSaveToMyMemory(group: HubPromptResultGroup, node: HubPromptResultGroup["nodes"][number]) {
    savePendingHubClip({
      databaseId: group.databaseId,
      databaseName: group.databaseName,
      nodePath: node.path,
      href: node.href,
      excerpt: node.content,
      question: demoResult?.question ?? question,
      clippedAt: new Date().toISOString()
    });
    router.push("/dashboard?clip=hub");
  }

  const visiblePacks =
    activeGroup === "All" ? FEATURED_HUB_PACKS : FEATURED_HUB_PACKS.filter((pack) => pack.group === activeGroup);

  return (
    <section className="border-b border-line bg-paper px-4 py-16 sm:px-6 sm:py-20" id="knowledge-hub">
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-[760px]">
            <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">
              <Scale aria-hidden size={14} />
              <span>Verified Law, Tax &amp; Compliance Packs · Free, No Login</span>
            </p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
              Check real-world legal, tax &amp; platform rules — with primary sources attached.
            </h2>
          </div>
          <p className="max-w-[420px] text-sm leading-6 text-muted">
            Ordinary AI guesses on laws and store policies. Search 19 curated official packs across Japan tax, EU law, US startups, Stripe, and App Store review — then copy into Claude/ChatGPT or save to your own memory.
          </p>
        </div>

        {/* Main interactive cross-pack check */}
        <div className="mt-8 rounded-2xl border border-accentLine bg-white p-5 shadow-card sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-ink sm:text-lg">Try a real-world scenario (searches up to 3 packs at once)</h3>
              <p className="mt-0.5 text-xs text-muted">
                No legal jargon required — pick your situation below or type your own question in Japanese or English.
              </p>
            </div>
            <span className="rounded-full border border-accentLine bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText">
              Instant · Zero login
            </span>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {HUB_DEMO_PRESETS.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                    selected
                      ? "border-accentLine bg-accentSoft/40 text-ink"
                      : "border-line bg-paper text-ink hover:border-accentLine hover:bg-white"
                  } ${focusRing}`}
                  onClick={() => {
                    setActivePresetId(preset.id);
                    setQuestion(preset.question);
                    void runDemo(preset.question);
                  }}
                  type="button"
                >
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-accentText">
                    {preset.badge}
                  </span>
                  <span className="mt-1 text-xs font-semibold leading-5 text-ink">{preset.label}</span>
                </button>
              );
            })}
          </div>

          <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="hub-demo-question">
              Ask the verified Knowledge Hub
            </label>
            <input
              className={`min-h-11 flex-1 rounded-xl border border-line bg-paper px-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:bg-white ${focusRing}`}
              id="hub-demo-question"
              onChange={(event) => {
                setActivePresetId(null);
                setQuestion(event.target.value);
              }}
              placeholder="e.g. 日本のインボイス2割特例 / EU CRA deadlines / App Store 3.1.1 IAP..."
              type="text"
              value={question}
            />
            <button
              className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-action bg-action px-5 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:opacity-60 ${focusRing}`}
              disabled={loading || !question.trim()}
              type="submit"
            >
              <Sparkles aria-hidden size={15} />
              <span>{loading ? "Checking packs..." : "Check official rules"}</span>
            </button>
          </form>

          {error ? (
            <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900" role="alert">
              {error}
            </p>
          ) : null}

          {demoResult ? (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3">
                <div className="text-xs text-muted">
                  Found verified primary-source notes across{" "}
                  <strong className="text-ink">{demoResult.groups.length} official {demoResult.groups.length === 1 ? "pack" : "packs"}</strong>{" "}
                  in <span className="font-mono text-ink">{demoResult.elapsedMs}ms</span>
                </div>
                <button
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-action bg-action px-3 py-1.5 text-xs font-bold text-onAction hover:border-actionHover hover:bg-actionHover ${focusRing}`}
                  onClick={() => void copyText("grounded-prompt", buildGroundedPromptForAi(demoResult.question, demoResult.groups))}
                  type="button"
                >
                  {copiedKey === "grounded-prompt" ? <Check aria-hidden size={13} /> : <Copy aria-hidden size={13} />}
                  <span>{copiedKey === "grounded-prompt" ? "Copied prompt with sources" : "Copy with sources for Claude / ChatGPT"}</span>
                </button>
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                {demoResult.groups.map((group) => (
                  <div key={group.databaseId} className="flex flex-col rounded-xl border border-line bg-paper p-4">
                    <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
                      <span className="text-sm font-semibold text-ink">{group.databaseName}</span>
                      <Link
                        className={`shrink-0 text-xs font-semibold text-accentText no-underline hover:underline ${focusRing}`}
                        href={databaseRouteBase(group.databaseId)}
                      >
                        Browse pack →
                      </Link>
                    </div>
                    <ul className="mt-3 flex-1 space-y-2.5">
                      {group.nodes.map((node) => (
                        <li key={node.path} className="rounded-lg border border-line bg-white p-3">
                          <Link
                            className={`block truncate font-mono text-xs font-semibold text-accentText underline underline-offset-4 ${focusRing}`}
                            href={node.href}
                          >
                            {node.path}
                          </Link>
                          <p className="mt-1.5 text-xs leading-5 text-muted">{node.content}</p>
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                            <Link
                              className={`inline-flex items-center gap-1 text-xs font-semibold text-muted no-underline hover:text-ink ${focusRing}`}
                              href={node.href}
                            >
                              <span>Read full note</span>
                              <ExternalLink aria-hidden size={11} />
                            </Link>
                            <button
                              className={`inline-flex items-center gap-1 rounded-md border border-accentLine bg-accentSoft/40 px-2 py-1 text-xs font-semibold text-accentText hover:bg-accentSoft ${focusRing}`}
                              onClick={() => handleSaveToMyMemory(group, node)}
                              type="button"
                            >
                              <BookmarkPlus aria-hidden size={12} />
                              <span>Save to My Memory</span>
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <p className="text-xs leading-5 text-muted">
                Primary-source reference only — not legal or tax advice. Always verify critical filings or compliance decisions with qualified counsel or official agencies.
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-line bg-paper px-4 py-4 text-xs leading-5 text-muted">
              Pick any scenario above or click <strong className="text-ink">Check official rules</strong> to retrieve live primary-source notes across multiple verified packs, copy them into Claude/ChatGPT, or save any rule to your personal memory.
            </div>
          )}
        </div>

        {/* Categorized pack directory */}
        <div className="mt-10">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-semibold text-ink">Explore verified Knowledge Hub packs</h3>
              <p className="mt-0.5 text-xs text-muted">Showing 9 featured packs out of 19 live public datasets.</p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter packs by category">
              {HUB_PACK_GROUPS.map((group) => {
                const selected = activeGroup === group;
                return (
                  <button
                    key={group}
                    role="tab"
                    aria-selected={selected}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                      selected
                        ? "border-accentLine bg-white text-accentText"
                        : "border-line bg-paper text-muted hover:border-accentLine hover:text-ink"
                    } ${focusRing}`}
                    onClick={() => setActiveGroup(group)}
                    type="button"
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visiblePacks.map((pack) => (
              <Link
                className={`group flex flex-col rounded-xl border border-line bg-white p-4 no-underline transition-colors hover:border-accentLine ${focusRing}`}
                href={databaseRouteBase(pack.databaseId)}
                key={pack.databaseId}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-accentText">
                    {pack.category}
                  </span>
                  <span className="text-xs font-semibold text-muted group-hover:text-accentText">Open →</span>
                </div>
                <p className="mt-2 text-sm font-semibold text-ink">{pack.title}</p>
                <p className="mt-1.5 text-xs leading-5 text-muted">{pack.summary}</p>
              </Link>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Looking for the full list of all 19 public datasets?</span>
            <div className="flex flex-wrap gap-4">
              <Link className={`font-semibold text-accentText no-underline hover:underline ${focusRing}`} href="/dashboard#public-databases">
                Browse all public packs →
              </Link>
              <a className={`font-mono font-semibold text-muted no-underline hover:text-accentText hover:underline ${focusRing}`} href="/llms.txt">
                /llms.txt catalog
              </a>
            </div>
          </div>
        </div>

        {/* Connect all 19 packs to your AI */}
        <div className="mt-10 rounded-2xl border border-line bg-white p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-semibold text-ink">Connect all 19 public packs to your AI — free, no login</h3>
              <p className="mt-0.5 text-xs text-muted">
                Add one URL to Claude, ChatGPT, Cursor, or your coding agent so it checks primary sources automatically.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Public Hub connection methods">
              {(
                [
                  { id: "apps", label: "Claude / ChatGPT" },
                  { id: "cursor", label: "Cursor (1-click)" },
                  { id: "cli", label: "Claude Code / Codex" }
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={connectTab === item.id}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    connectTab === item.id
                      ? "border-accentLine bg-accentSoft text-accentText"
                      : "border-line bg-paper text-muted hover:border-accentLine hover:text-ink"
                  } ${focusRing}`}
                  onClick={() => setConnectTab(item.id)}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            {connectTab === "apps" ? (
              <div className="space-y-2.5">
                <CopySnippet
                  copied={copiedKey === "url"}
                  label="Public Knowledge Hub URL (no sign-in required)"
                  onCopy={() => void copyText("url", PUBLIC_HUB_MCP_URL)}
                  value={PUBLIC_HUB_MCP_URL}
                />
                <p className="text-xs text-muted">
                  Paste this URL into Claude Settings → Connectors or ChatGPT Settings → Apps &amp; Connectors. No API key or account needed.
                </p>
              </div>
            ) : null}

            {connectTab === "cursor" ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-5 text-muted">
                  Install <code className="rounded bg-paper px-1.5 py-0.5 font-semibold text-ink">kinic-hub</code> directly in Cursor with one click.
                </p>
                <a
                  className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-action bg-action px-4 text-xs font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`}
                  href={CURSOR_INSTALL_URL}
                >
                  Add to Cursor
                </a>
              </div>
            ) : null}

            {connectTab === "cli" ? (
              <div className="grid gap-3 md:grid-cols-2">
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
              </div>
            ) : null}
          </div>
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
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</span>
        <button
          className={`inline-flex min-h-7 items-center gap-1 rounded-md border border-line bg-white px-2.5 text-xs font-semibold text-ink hover:border-accent hover:text-accentText ${focusRing}`}
          onClick={onCopy}
          type="button"
        >
          {copied ? <Check aria-hidden size={12} /> : <Copy aria-hidden size={12} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <code className="mt-1.5 block overflow-x-auto whitespace-nowrap font-mono text-xs text-ink">{value}</code>
    </div>
  );
}
