// Where: wikibrowser/components/public-hub-showcase.tsx
// What: Flagship zero-auth Public Knowledge Hub showcase: cross-pack live scenario check (up to 3 DBs), grounded AI prompt copy, Save to My Memory handoff, categorized pack directory, and tabbed AI/MCP setup.
// Why: Present the hub as a calm, AI-native command surface (search first, chips second, inline results) and make Kinic Wiki's verified law, tax, and compliance packs immediately usable by everyday founders and professionals without login, while keeping 1-click developer MCP onboarding intact.

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUpRight, BookmarkPlus, Check, Copy, ExternalLink, Link2, LoaderCircle, Plug, Scale, Search, Sparkles } from "lucide-react";
import { AppLink as Link } from "@/components/app-link";
import { useAppNavigate } from "@/lib/app-router";
import {
  buildAiChatLaunchUrls,
  buildCursorMcpInstallUrl,
  buildGroundedPromptForAi,
  buildHubShareUrl,
  CLAUDE_MCP_ADD_COMMAND,
  CODEX_MCP_ADD_COMMAND,
  FEATURED_HUB_PACKS,
  formatHubSnippetPlainText,
  HUB_DEMO_PRESETS,
  HUB_PACK_GROUPS,
  parseAskHubToolResult,
  PUBLIC_HUB_MCP_URL,
  readHubShareQuery,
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
const CONNECT_TAB_ORDER: ConnectTab[] = ["apps", "cursor", "cli"];

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const CURSOR_INSTALL_URL = buildCursorMcpInstallUrl();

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
        throw new Error("Hub temporarily unavailable. Please try again.");
      }
      const raw = await response.text();
      if (requestSeqRef.current !== seq) return;
      const groups = parseAskHubToolResult(raw, seq, 2);
      if (requestSeqRef.current !== seq) return;
      setDemoResult({
        question: trimmed,
        groups,
        elapsedMs: Math.round(performance.now() - startedAt)
      });
      if (typeof window !== "undefined") {
        try {
          const shareUrl = new URL(buildHubShareUrl(trimmed, window.location.origin));
          window.history.replaceState(null, "", `${shareUrl.pathname}${shareUrl.search}${shareUrl.hash}`);
        } catch {
          // Ignore history API restrictions.
        }
      }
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

  const initialQueryRanRef = useRef(false);
  useEffect(() => {
    if (initialQueryRanRef.current || typeof window === "undefined") return;
    initialQueryRanRef.current = true;
    const sharedQuery = readHubShareQuery(window.location.search);
    if (sharedQuery) {
      setActivePresetId(null);
      setQuestion(sharedQuery);
      void runDemo(sharedQuery);
    }
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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
    <section className="scroll-mt-16 bg-paper px-4 py-20 sm:px-6 sm:py-28" id="knowledge-hub">
      <div className="mx-auto max-w-[1180px]">
        <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accentText">
          <Scale aria-hidden size={13} />
          <span>Law &amp; Tax Knowledge Hub · Free, No Login</span>
        </p>
        <h2 className="mt-3 max-w-[760px] text-3xl font-semibold leading-[1.1] tracking-[-0.035em] text-ink sm:text-[2.5rem]">
          Check official rules across 19 verified packs.
        </h2>

        {/* Command surface: search first, scenarios second, results inline */}
        <div className="mt-10 rounded-3xl bg-white shadow-pop ring-1 ring-line">
          <form className="p-2 sm:p-2.5" onSubmit={handleSubmit}>
            <div className="flex items-center gap-2 rounded-2xl bg-paper pl-4 pr-1.5 ring-1 ring-transparent transition-shadow focus-within:bg-white focus-within:ring-2 focus-within:ring-accent/40">
              <Search aria-hidden className="shrink-0 text-muted" size={18} />
              <label className="sr-only" htmlFor="hub-demo-question">
                Ask the verified Knowledge Hub
              </label>
              <input
                className="min-h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
                id="hub-demo-question"
                onChange={(event) => {
                  setActivePresetId(null);
                  setQuestion(event.target.value);
                }}
                placeholder="Ask about EU CRA, US Form 5472, App Store 3.1.1, or Japan tax..."
                type="text"
                value={question}
              />
              <button
                className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 min-w-11 rounded-xl bg-action px-3.5 text-sm font-semibold text-onAction transition-colors hover:bg-actionHover disabled:opacity-50 sm:px-5 ${focusRing}`}
                disabled={loading || !question.trim()}
                type="submit"
              >
                {loading ? <LoaderCircle aria-hidden className="animate-spin" size={15} /> : <Sparkles aria-hidden size={15} />}
                <span className="sr-only sm:not-sr-only">{loading ? "Checking..." : "Check rules"}</span>
              </button>
            </div>
          </form>

          <div className="flex flex-wrap gap-2 px-3 pb-4 pt-1.5 sm:px-4">
            {HUB_DEMO_PRESETS.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  aria-pressed={selected}
                  className={`inline-flex min-h-9 max-w-full items-center gap-2 rounded-full px-3.5 text-left text-xs font-medium ring-1 transition-colors ${
                    selected
                      ? "bg-accentSoft text-ink ring-accentLine"
                      : "bg-white text-muted ring-line hover:bg-paper hover:text-ink"
                  } ${focusRing}`}
                  onClick={() => {
                    setActivePresetId(preset.id);
                    setQuestion(preset.question);
                    void runDemo(preset.question);
                  }}
                  type="button"
                >
                  <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-accentText">
                    {preset.badge}
                  </span>
                  <span className="min-w-0 truncate">{preset.label}</span>
                </button>
              );
            })}
          </div>

          <div aria-live="polite">
            {error ? (
              <p className="mx-3 mb-4 rounded-xl bg-dangerSoft px-4 py-3 text-xs text-dangerText sm:mx-4" role="alert">
                {error}
              </p>
            ) : null}

            {demoResult ? (
              <div className="border-t border-line px-3 py-5 sm:px-5">
                {(() => {
                  const chatUrls = buildAiChatLaunchUrls(demoResult.question, demoResult.groups);
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-muted">
                        <strong className="font-semibold text-ink">{demoResult.groups.length} {demoResult.groups.length === 1 ? "pack" : "packs"}</strong> matched in{" "}
                        <span className="font-mono text-ink">{demoResult.elapsedMs}ms</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full bg-action px-3.5 text-xs font-semibold text-onAction transition-colors hover:bg-actionHover ${focusRing}`}
                          onClick={() => void copyText("grounded-prompt", buildGroundedPromptForAi(demoResult.question, demoResult.groups))}
                          type="button"
                        >
                          {copiedKey === "grounded-prompt" ? <Check aria-hidden size={13} /> : <Copy aria-hidden size={13} />}
                          <span>{copiedKey === "grounded-prompt" ? "Copied prompt" : "Copy prompt"}</span>
                        </button>
                        <a
                          className={`inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper ${focusRing}`}
                          href={chatUrls.chatgpt}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <span>ChatGPT</span>
                          <ArrowUpRight aria-hidden size={12} />
                        </a>
                        <a
                          className={`inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper ${focusRing}`}
                          href={chatUrls.claude}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <span>Claude</span>
                          <ArrowUpRight aria-hidden size={12} />
                        </a>
                        <button
                          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium text-muted ring-1 ring-line transition-colors hover:bg-paper hover:text-ink ${focusRing}`}
                          onClick={() =>
                            void copyText(
                              "share-link",
                              buildHubShareUrl(
                                demoResult.question,
                                typeof window !== "undefined" ? window.location.origin : undefined
                              )
                            )
                          }
                          type="button"
                        >
                          {copiedKey === "share-link" ? <Check aria-hidden size={12} /> : <Link2 aria-hidden size={12} />}
                          <span>{copiedKey === "share-link" ? "Link copied" : "Share"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <div
                  className={`mt-4 grid gap-3 ${
                    demoResult.groups.length === 1
                      ? "grid-cols-1"
                      : demoResult.groups.length === 2
                        ? "lg:grid-cols-2"
                        : "lg:grid-cols-3"
                  }`}
                >
                  {demoResult.groups.map((group) => (
                    <div key={group.databaseId} className="flex min-w-0 flex-col rounded-2xl bg-paper p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold tracking-[-0.01em] text-ink">{group.databaseName}</span>
                        <Link
                          className={`shrink-0 rounded-md text-xs font-medium text-accentText no-underline hover:underline ${focusRing}`}
                          href={databaseRouteBase(group.databaseId)}
                        >
                          Open →
                        </Link>
                      </div>
                      <ul className="mt-2 flex-1 divide-y divide-line">
                        {group.nodes.map((node) => (
                          <li key={node.path} className="py-3 last:pb-0">
                            <Link
                              className={`block truncate rounded-sm font-mono text-[11px] font-semibold text-accentText underline-offset-4 hover:underline ${focusRing}`}
                              href={node.href}
                            >
                              {node.path}
                            </Link>
                            <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-muted">
                              {formatHubSnippetPlainText(node.content)}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <Link
                                className={`inline-flex min-h-9 items-center gap-1 rounded-md text-xs font-medium text-muted no-underline hover:text-ink ${focusRing}`}
                                href={node.href}
                              >
                                <span>Source</span>
                                <ExternalLink aria-hidden size={11} />
                              </Link>
                              <button
                                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-accentText ring-1 ring-accentLine transition-colors hover:bg-accentSoft ${focusRing}`}
                                onClick={() => handleSaveToMyMemory(group, node)}
                                type="button"
                              >
                                <BookmarkPlus aria-hidden size={13} />
                                <span>Save to My Memory</span>
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-b-3xl border-t border-line px-4 py-3 text-[11px] text-muted sm:px-5">
            <span>Primary-source reference only — not legal or tax advice.</span>
            <span className="font-mono">Up to 3 packs per query</span>
          </div>
        </div>

        {/* Categorized pack directory */}
        <div className="mt-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <h3 className="text-lg font-semibold tracking-[-0.02em] text-ink">
              Featured packs <span className="font-normal text-muted">({FEATURED_HUB_PACKS.length} of 19)</span>
            </h3>
            <fieldset className="flex flex-wrap gap-1 self-start rounded-2xl border-0 bg-white p-1 ring-1 ring-line sm:self-auto sm:rounded-full" aria-label="Filter packs by category">
              {HUB_PACK_GROUPS.map((group) => {
                const selected = activeGroup === group;
                return (
                  <button
                    key={group}
                    aria-pressed={selected}
                    className={`min-h-8 rounded-full px-3 text-xs font-medium transition-colors ${
                      selected ? "bg-action text-onAction" : "text-muted hover:bg-paper hover:text-ink"
                    } ${focusRing}`}
                    onClick={() => setActiveGroup(group)}
                    type="button"
                  >
                    {group}
                  </button>
                );
              })}
            </fieldset>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visiblePacks.map((pack) => (
              <Link
                className={`group flex min-w-0 flex-col rounded-2xl bg-white p-5 no-underline ring-1 ring-line/70 transition duration-base ease-spring hover:-translate-y-0.5 hover:shadow-card hover:ring-line ${focusRing}`}
                href={databaseRouteBase(pack.databaseId)}
                key={pack.databaseId}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accentText">
                    {pack.category}
                  </span>
                  <ArrowUpRight aria-hidden className="text-muted opacity-40 transition-opacity group-hover:text-accentText group-hover:opacity-100" size={15} />
                </div>
                <p className="mt-3 text-[15px] font-semibold tracking-[-0.015em] text-ink">{pack.title}</p>
                <p className="mt-1 line-clamp-1 text-xs text-muted">{pack.summary}</p>
              </Link>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-5 text-xs">
            <Link className={`rounded-md font-semibold text-ink no-underline hover:text-accentText ${focusRing}`} href="/dashboard#public-databases">
              All 19 packs →
            </Link>
            <a className={`rounded-md font-mono text-muted no-underline hover:text-accentText ${focusRing}`} href="/llms.txt">
              /llms.txt
            </a>
          </div>
        </div>

        {/* Connect all 19 packs to your AI */}
        <div className="mt-16 rounded-3xl bg-white ring-1 ring-line">
          <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
            <h3 className="inline-flex items-center gap-2.5 text-base font-semibold tracking-[-0.015em] text-ink">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accentSoft text-accentText" aria-hidden="true">
                <Plug size={15} />
              </span>
              <span>Connect all 19 packs to your AI (free)</span>
            </h3>
            <div className="flex flex-wrap gap-1 self-start rounded-2xl bg-paper p-1 sm:self-auto sm:rounded-full" role="tablist" aria-label="Public Hub connection methods">
              {(
                [
                  { id: "apps", label: "Claude / ChatGPT" },
                  { id: "cursor", label: "Cursor (1-click)" },
                  { id: "cli", label: "Claude Code / Codex" }
                ] as const
              ).map((item, tabIndex) => {
                const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  event.preventDefault();
                  const delta = event.key === "ArrowRight" ? 1 : -1;
                  setConnectTab(CONNECT_TAB_ORDER[(tabIndex + delta + CONNECT_TAB_ORDER.length) % CONNECT_TAB_ORDER.length]!);
                };
                const selected = connectTab === item.id;
                return (
                  <button
                    key={item.id}
                    id={`hub-connect-tab-${item.id}`}
                    role="tab"
                    aria-controls={`hub-connect-panel-${item.id}`}
                    aria-selected={selected}
                    className={`min-h-8 rounded-full px-3.5 text-xs font-medium transition-colors ${
                      selected ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"
                    } ${focusRing}`}
                    onClick={() => setConnectTab(item.id)}
                    onKeyDown={handleKeyDown}
                    type="button"
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="border-t border-line p-5 sm:p-6"
            id={`hub-connect-panel-${connectTab}`}
            role="tabpanel"
            aria-labelledby={`hub-connect-tab-${connectTab}`}
          >
            {connectTab === "apps" ? (
              <div className="space-y-3">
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
                <p className="text-sm text-muted">
                  Install <code className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">kinic-hub</code> directly in Cursor with one click.
                </p>
                <a
                  className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-action px-5 text-xs font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`}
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
    <div className="min-w-0">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</span>
      <div className="mt-2 flex items-center gap-2 rounded-xl bg-paper py-1.5 pl-4 pr-1.5">
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-1.5 font-mono text-xs text-ink">{value}</code>
        <button
          className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-ink shadow-sm ring-1 ring-line transition-colors hover:text-accentText ${focusRing}`}
          onClick={onCopy}
          type="button"
        >
          {copied ? <Check aria-hidden size={12} /> : <Copy aria-hidden size={12} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}
