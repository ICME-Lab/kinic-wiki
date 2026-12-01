"use client";

import { AppLink as Link } from "@/components/app-link";
import { BookOpen, Loader2, Search, X } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { defaultSampleQueriesForDataset } from "@/lib/hub-metadata";
import { hrefForPath } from "@/lib/paths";
import type { QueryContext } from "@/lib/types";
import { queryContext } from "@/lib/vfs-client";
import { errorMessage } from "@/lib/wiki-helpers";

type Props = { canisterId: string; databaseId: string; datasetName: string; domain: string | null; onClose?: () => void };

export function TryHubSandbox({ canisterId, databaseId, datasetName, domain, onClose }: Props) {
  const samples = useMemo(() => defaultSampleQueriesForDataset(domain, datasetName), [domain, datasetName]);
  const [question, setQuestion] = useState(samples[0] ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QueryContext | null>(null);
  const requestSeqRef = useRef(0);

  async function run(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    if (!canisterId) return setError("VITE_KINIC_WIKI_CANISTER_ID is not configured");
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const next = await queryContext(canisterId, databaseId, trimmed, 3000, undefined, "/Knowledge", true);
      if (requestSeqRef.current === seq) setResult(next);
    } catch (cause) {
      if (requestSeqRef.current === seq) {
        setError(errorMessage(cause));
        setResult(null);
      }
    } finally {
      if (requestSeqRef.current === seq) setLoading(false);
    }
  }

  return (
    <section aria-label={`Try ${datasetName} in browser`} className="rounded-2xl border border-accentLine bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-accentText">Live Sandbox · No login required</p>
          <h3 className="mt-1 text-base font-semibold text-ink">Try querying: {datasetName}</h3>
        </div>
        {onClose ? (
          <button aria-label="Close sandbox" className="inline-flex size-8 items-center justify-center rounded-lg border border-line text-muted hover:text-ink" onClick={onClose} type="button">
            <X aria-hidden size={16} />
          </button>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {samples.map((s) => (
          <button className="rounded-full border border-line bg-paper px-3 py-1 text-xs font-medium text-ink hover:border-accent hover:bg-accentSoft" key={s} onClick={() => { setQuestion(s); void run(s); }} type="button">
            {s}
          </button>
        ))}
      </div>

      <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e: FormEvent) => { e.preventDefault(); void run(question); }}>
        <input aria-label="Ask this dataset" className="min-h-11 flex-1 rounded-xl border border-line bg-paper px-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none" onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question to preview retrieved nodes..." type="text" value={question} />
        <button className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-action bg-action px-4 text-sm font-semibold text-onAction hover:bg-actionHover disabled:opacity-60" disabled={loading} type="submit">
          {loading ? <Loader2 aria-hidden className="animate-spin" size={16} /> : <Search aria-hidden size={16} />}
          {loading ? "Searching..." : "Test Query"}
        </button>
      </form>

      {error ? <p className="mt-3 rounded-lg border border-dangerLine bg-dangerSoft px-3 py-2 text-xs text-dangerText">{error}</p> : null}

      {result ? (
        <div className="mt-4 grid gap-3">
          {result.nodes.length === 0 ? (
            <p className="rounded-xl border border-line bg-paper px-3.5 py-3 text-sm text-muted">No matching knowledge nodes were returned for this query.</p>
          ) : (
            result.nodes.slice(0, 3).map(({ node }) => {
              const refs = result.evidence.filter((ev) => ev.nodePath === node.path).flatMap((ev) => ev.refs);
              return (
                <article className="rounded-xl border border-line bg-paper p-3.5" key={node.path}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-accentText no-underline hover:underline" href={hrefForPath(canisterId, databaseId, node.path)}>
                      <BookOpen aria-hidden size={13} /> {node.path}
                    </Link>
                    <span className="font-mono text-[11px] text-muted">{node.kind}</span>
                  </div>
                  <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-xs leading-5 text-ink">{node.content}</p>
                  {refs.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted">Sources:</span>
                      {refs.slice(0, 3).map((ref) => (
                        <Link className="rounded-md border border-line bg-white px-2 py-0.5 font-mono text-[11px] text-accentText no-underline hover:border-accent" href={hrefForPath(canisterId, databaseId, ref.sourcePath)} key={`${ref.sourcePath}:${ref.rawHref}`}>
                          {ref.linkText || ref.sourcePath}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            })
          )}
        </div>
      ) : null}
    </section>
  );
}
