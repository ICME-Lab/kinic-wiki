"use client";

import { AppLink as Link } from "@/components/app-link";
import { ConnectToAiPanel } from "@/components/connect-to-ai-panel";
import { TryHubSandbox } from "@/components/try-hub-sandbox";
import { Calendar, Compass, Database, ExternalLink, FlaskConical, Pin, Search, Sparkles, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatDomainLabel, parseHubDatasetMetadata, type HubDatasetMetadata } from "@/lib/hub-metadata";
import { formatTokenAmountFromE8s } from "@/lib/kinic-amount";
import { marketListingPath } from "@/lib/marketplace-routes";
import type { DatabaseSummary, MarketListingView } from "@/lib/types";
import { listDatabasesPublic, marketListListings } from "@/lib/vfs-client";
import { errorMessage } from "@/lib/wiki-helpers";

type PricingFilter = "all" | "free" | "paid";

export type ExploreDatasetItem = {
  databaseId: string;
  name: string;
  description: string;
  metadata: HubDatasetMetadata;
  isPublicFree: boolean;
  listingId: string | null;
  priceE8s: string | null;
};

export function mergeExploreDatasets(publicDatabases: DatabaseSummary[], listings: MarketListingView[]): ExploreDatasetItem[] {
  const byId = new Map<string, ExploreDatasetItem>();
  for (const db of publicDatabases) {
    byId.set(db.databaseId, {
      databaseId: db.databaseId,
      name: db.metadata.name || db.name,
      description: db.metadata.description,
      metadata: parseHubDatasetMetadata(db.metadata.tagsJson, db.metadata.llmSummary),
      isPublicFree: true,
      listingId: null,
      priceE8s: null
    });
  }
  for (const { listing, databaseMetadata: m } of listings) {
    const existing = byId.get(listing.databaseId);
    if (existing) {
      existing.listingId = listing.listingId;
      existing.priceE8s = listing.priceE8s;
    } else {
      byId.set(listing.databaseId, {
        databaseId: listing.databaseId,
        name: m.name,
        description: m.description,
        metadata: parseHubDatasetMetadata(m.tagsJson, m.llmSummary),
        isPublicFree: false,
        listingId: listing.listingId,
        priceE8s: listing.priceE8s
      });
    }
  }
  return [...byId.values()].sort(
    (a, b) =>
      Number(b.metadata.isHubDataset) - Number(a.metadata.isHubDataset) ||
      (b.metadata.lastSyncedAt ?? "").localeCompare(a.metadata.lastSyncedAt ?? "") ||
      a.name.localeCompare(b.name)
  );
}

const pill = (active: boolean) =>
  `rounded-lg border px-3 text-xs font-semibold ${active ? "border-accent bg-accentSoft text-ink" : "border-line bg-paper text-muted hover:text-ink"}`;

const PIN_STORAGE_KEY = "kinic_hub_pinned_dbs";
function readPinned(): string[] {
  try {
    const raw = window.localStorage.getItem(PIN_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function ExploreClient({ canisterId }: { canisterId: string }) {
  const [items, setItems] = useState<ExploreDatasetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pricing, setPricing] = useState<PricingFilter>("all");
  const [domain, setDomain] = useState("all");
  const [sandboxId, setSandboxId] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => (typeof window !== "undefined" ? readPinned() : []));

  function togglePin(databaseId: string) {
    setPinnedIds((prev) => {
      const next = prev.includes(databaseId) ? prev.filter((id) => id !== databaseId) : [...prev, databaseId];
      try {
        window.localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota/privacy mode errors.
      }
      return next;
    });
  }

  useEffect(() => {
    if (!canisterId) {
      setError("VITE_KINIC_WIKI_CANISTER_ID is not configured");
      setLoading(false);
      return;
    }
    setLoading(true);
    void Promise.allSettled([listDatabasesPublic(canisterId), marketListListings(canisterId, null, 24)]).then(([pub, mkt]) => {
      if (pub.status === "rejected" && mkt.status === "rejected") {
        setError(errorMessage(pub.reason));
        setItems([]);
      } else {
        setError(null);
        setItems(mergeExploreDatasets(pub.status === "fulfilled" ? pub.value : [], mkt.status === "fulfilled" ? mkt.value.listings : []));
      }
      setLoading(false);
    });
  }, [canisterId]);

  const domains = useMemo(() => [...new Set(items.map((i) => i.metadata.domain).filter((d): d is string => !!d))].sort(), [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pinnedSet = new Set(pinnedIds);
    return items
      .filter((item) => {
        if ((pricing === "free" && !item.isPublicFree) || (pricing === "paid" && !item.listingId)) return false;
        if (domain !== "all" && item.metadata.domain !== domain) return false;
        if (!q) return true;
        return [item.name, item.description, item.metadata.domain ?? "", item.metadata.source ?? "", item.metadata.whenToUse ?? "", ...item.metadata.plainTags, ...item.metadata.jurisdictions]
          .join("\n")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => Number(pinnedSet.has(b.databaseId)) - Number(pinnedSet.has(a.databaseId)));
  }, [domain, items, pinnedIds, pricing, query]);

  const sandbox = useMemo(() => items.find((i) => i.databaseId === sandboxId) ?? null, [items, sandboxId]);

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white px-4 py-4 sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className="flex items-center gap-3 rounded-lg text-sm font-semibold text-ink no-underline" href="/">
            <img className="h-9 w-9 rounded-lg" src="/kinic-mark.png" alt="" width={36} height={36} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Link className="inline-flex min-h-10 items-center rounded-lg bg-accentSoft px-3 text-sm font-semibold text-ink no-underline" href="/explore">Explore Hub</Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:text-accentText" href="/marketplace">Marketplace</Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:text-accentText" href="/docs">Docs</Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:bg-actionHover" href="/dashboard">Open Dashboard</Link>
          </div>
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <section className="flex flex-col gap-2">
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText"><Compass aria-hidden size={14} /> AI Knowledge Hub</p>
          <h1 className="text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-4xl">Discover datasets your AI can query immediately.</h1>
          <p className="max-w-3xl text-sm leading-6 text-muted sm:text-base">Browse public and Marketplace knowledge bases with verified <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink">/Sources</code> and <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink">/Skills</code>.</p>
        </section>

        <ConnectToAiPanel />

        {sandbox ? <TryHubSandbox canisterId={canisterId} databaseId={sandbox.databaseId} datasetName={sandbox.name} domain={sandbox.metadata.domain} key={sandbox.databaseId} onClose={() => setSandboxId(null)} /> : null}

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input aria-label="Search datasets" className="min-h-11 w-full rounded-xl border border-line bg-paper pl-10 pr-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none" onChange={(e) => setQuery(e.target.value)} placeholder="Search by domain, topic, jurisdiction, or source..." type="search" value={query} />
            </label>
            <fieldset className="flex flex-wrap gap-1.5 border-0 p-0" aria-label="Pricing filter">
              {([["all", "All"], ["free", "Free (Public)"], ["paid", "Paid (Marketplace)"]] as const).map(([id, label]) => (
                <button aria-pressed={pricing === id} className={`min-h-10 ${pill(pricing === id)}`} key={id} onClick={() => setPricing(id)} type="button">{label}</button>
              ))}
            </fieldset>
          </div>
          {domains.length > 0 ? (
            <fieldset className="flex flex-wrap gap-1.5 border-0 p-0" aria-label="Domain filter">
              <button aria-pressed={domain === "all"} className={`rounded-full py-1 ${pill(domain === "all")}`} onClick={() => setDomain("all")} type="button">All domains</button>
              {domains.map((d) => (
                <button aria-pressed={domain === d} className={`rounded-full py-1 ${pill(domain === d)}`} key={d} onClick={() => setDomain(d)} type="button">{formatDomainLabel(d)}</button>
              ))}
            </fieldset>
          ) : null}
        </section>

        {error ? <p className="rounded-xl border border-dangerLine bg-dangerSoft px-4 py-3 text-sm text-dangerText">{error}</p> : null}
        {loading ? <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading datasets">{[0, 1, 2].map((i) => <div className="min-h-56 animate-pulse rounded-2xl border border-line bg-white p-5" key={i} />)}</section> : null}
        {!loading && !error && filtered.length === 0 ? (
          <section className="rounded-2xl border border-line bg-white p-8 text-center">
            <Database aria-hidden className="mx-auto text-muted" size={24} />
            <h2 className="mt-3 text-base font-semibold text-ink">No matching datasets found</h2>
          </section>
        ) : null}

        {!loading && filtered.length > 0 ? (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Knowledge Hub datasets">
            {filtered.map((item) => (
              <article className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-white p-5 hover:border-accent" key={item.databaseId}>
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-accentLine bg-accentSoft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink"><Sparkles aria-hidden size={11} /> {formatDomainLabel(item.metadata.domain)}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        aria-label={pinnedIds.includes(item.databaseId) ? `Unpin ${item.name}` : `Pin ${item.name}`}
                        aria-pressed={pinnedIds.includes(item.databaseId)}
                        className={`inline-flex size-7 items-center justify-center rounded-full border ${pinnedIds.includes(item.databaseId) ? "border-accent bg-accentSoft text-ink" : "border-line bg-paper text-muted hover:text-ink"}`}
                        onClick={() => togglePin(item.databaseId)}
                        title="Pin dataset to top"
                        type="button"
                      >
                        <Pin aria-hidden size={12} />
                      </button>
                      <span className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                        {item.listingId && item.priceE8s ? <><Store aria-hidden size={11} /> {formatTokenAmountFromE8s(item.priceE8s)}</> : "Free · Public"}
                      </span>
                    </div>
                  </div>
                  <h2 className="text-base font-semibold text-ink">{item.name}</h2>
                  <p className="line-clamp-3 text-sm leading-6 text-muted">{item.description || "Structured Kinic Wiki knowledge database."}</p>
                </div>
                <div className="flex flex-col gap-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                    <span className="truncate">{item.metadata.source ?? `db:${item.databaseId}`}</span>
                    {item.metadata.lastSyncedAt ? <span className="inline-flex items-center gap-1"><Calendar aria-hidden size={11} /> {item.metadata.lastSyncedAt}</span> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {item.isPublicFree ? (
                      <>
                        <button className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-3 text-xs font-semibold text-onAction hover:bg-actionHover" onClick={() => setSandboxId(item.databaseId)} type="button">
                          <FlaskConical aria-hidden size={13} /> Try in browser
                        </button>
                        <Link className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-line bg-paper px-3 text-xs font-semibold text-ink no-underline hover:border-accent" href={`/db/${encodeURIComponent(item.databaseId)}`}>
                          Open Wiki <ExternalLink aria-hidden size={12} />
                        </Link>
                      </>
                    ) : null}
                    {item.listingId ? <Link className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-line bg-paper px-3 text-xs font-semibold text-ink no-underline hover:border-accent" href={marketListingPath(item.listingId)}>View Listing</Link> : null}
                  </div>
                </div>
              </article>
            ))}
          </section>
        ) : null}
      </div>
    </main>
  );
}
