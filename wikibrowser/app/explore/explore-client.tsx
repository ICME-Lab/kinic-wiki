"use client";

// Where: wikibrowser/app/explore/explore-client.tsx
// What: Unified AI Knowledge Hub explorer combining free public databases and paid Marketplace listings.
// Why: Gives visitors a no-login discovery surface with domain filters, live sandbox testing, and 1-click /hub/mcp connection.

import { AppLink as Link } from "@/components/app-link";
import { ConnectToAiPanel } from "@/components/connect-to-ai-panel";
import { TryHubSandbox } from "@/components/try-hub-sandbox";
import { Calendar, Compass, Database, ExternalLink, FlaskConical, Search, Sparkles, Store } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatDomainLabel,
  parseHubDatasetMetadata,
  type HubDatasetMetadata
} from "@/lib/hub-metadata";
import { formatTokenAmountFromE8s } from "@/lib/kinic-amount";
import { marketListingPath } from "@/lib/marketplace-routes";
import type { DatabaseSummary, MarketListingView } from "@/lib/types";
import { listDatabasesPublic, marketListListings } from "@/lib/vfs-client";
import { errorMessage } from "@/lib/wiki-helpers";

type ExploreClientProps = {
  canisterId: string;
};

type PricingFilter = "all" | "free" | "paid";

export type ExploreDatasetItem = {
  databaseId: string;
  name: string;
  description: string;
  llmSummary: string | null;
  tagsJson: string;
  metadata: HubDatasetMetadata;
  isPublicFree: boolean;
  listingId: string | null;
  priceE8s: string | null;
  purchaseCount: string | null;
};

export function mergeExploreDatasets(
  publicDatabases: DatabaseSummary[],
  listings: MarketListingView[]
): ExploreDatasetItem[] {
  const byId = new Map<string, ExploreDatasetItem>();

  for (const db of publicDatabases) {
    const dbMeta = db.metadata;
    byId.set(db.databaseId, {
      databaseId: db.databaseId,
      name: dbMeta.name || db.name,
      description: dbMeta.description,
      llmSummary: dbMeta.llmSummary,
      tagsJson: dbMeta.tagsJson,
      metadata: parseHubDatasetMetadata(dbMeta.tagsJson, dbMeta.llmSummary),
      isPublicFree: true,
      listingId: null,
      priceE8s: null,
      purchaseCount: null
    });
  }

  for (const view of listings) {
    const existing = byId.get(view.listing.databaseId);
    const meta = view.databaseMetadata;
    if (existing) {
      existing.listingId = view.listing.listingId;
      existing.priceE8s = view.listing.priceE8s;
      existing.purchaseCount = view.listing.purchaseCount;
    } else {
      byId.set(view.listing.databaseId, {
        databaseId: view.listing.databaseId,
        name: meta.name,
        description: meta.description,
        llmSummary: meta.llmSummary,
        tagsJson: meta.tagsJson,
        metadata: parseHubDatasetMetadata(meta.tagsJson, meta.llmSummary),
        isPublicFree: false,
        listingId: view.listing.listingId,
        priceE8s: view.listing.priceE8s,
        purchaseCount: view.listing.purchaseCount
      });
    }
  }

  return [...byId.values()].sort((left, right) => {
    const hubDiff = Number(right.metadata.isHubDataset) - Number(left.metadata.isHubDataset);
    if (hubDiff !== 0) return hubDiff;
    const syncDiff = (right.metadata.lastSyncedAt ?? "").localeCompare(left.metadata.lastSyncedAt ?? "");
    if (syncDiff !== 0) return syncDiff;
    return left.name.localeCompare(right.name);
  });
}

export function ExploreClient({ canisterId }: ExploreClientProps) {
  const [items, setItems] = useState<ExploreDatasetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pricing, setPricing] = useState<PricingFilter>("all");
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [activeSandboxId, setActiveSandboxId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canisterId) {
      setError("VITE_KINIC_WIKI_CANISTER_ID is not configured");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [publicResult, marketResult] = await Promise.allSettled([
      listDatabasesPublic(canisterId),
      marketListListings(canisterId, null, 24)
    ]);

    const publicDatabases = publicResult.status === "fulfilled" ? publicResult.value : [];
    const listings = marketResult.status === "fulfilled" ? marketResult.value.listings : [];

    if (publicResult.status === "rejected" && marketResult.status === "rejected") {
      setError(errorMessage(publicResult.reason));
      setItems([]);
    } else {
      setItems(mergeExploreDatasets(publicDatabases, listings));
    }
    setLoading(false);
  }, [canisterId]);

  useEffect(() => {
    void load();
  }, [load]);

  const availableDomains = useMemo(() => {
    const domains = new Set<string>();
    for (const item of items) {
      if (item.metadata.domain) domains.add(item.metadata.domain);
    }
    return [...domains].sort();
  }, [items]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (pricing === "free" && !item.isPublicFree) return false;
      if (pricing === "paid" && !item.listingId) return false;
      if (domainFilter !== "all" && item.metadata.domain !== domainFilter) return false;
      if (!needle) return true;
      const haystack = [
        item.name,
        item.description,
        item.metadata.domain ?? "",
        item.metadata.source ?? "",
        item.metadata.whenToUse ?? "",
        ...item.metadata.plainTags,
        ...item.metadata.jurisdictions
      ]
        .join("\n")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [domainFilter, items, pricing, query]);

  const activeSandbox = useMemo(
    () => items.find((item) => item.databaseId === activeSandboxId) ?? null,
    [activeSandboxId, items]
  );

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white px-4 py-4 sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className="flex items-center gap-3 rounded-lg text-sm font-semibold text-ink no-underline" href="/">
            <img className="h-9 w-9 rounded-lg" src="/kinic-mark.png" alt="" width={36} height={36} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Link className="inline-flex min-h-10 items-center rounded-lg bg-accentSoft px-3 text-sm font-semibold text-ink no-underline" href="/explore">
              Explore Hub
            </Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText" href="/marketplace">
              Marketplace
            </Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText" href="/docs">
              Docs
            </Link>
            <Link className="inline-flex min-h-10 items-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:bg-actionHover" href="/dashboard">
              Open Dashboard
            </Link>
          </div>
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <section className="flex flex-col gap-3">
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">
            <Compass aria-hidden size={14} />
            AI Knowledge Hub
          </p>
          <h1 className="text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-4xl">
            Discover datasets your AI can query immediately.
          </h1>
          <p className="max-w-3xl text-sm leading-6 text-muted sm:text-base">
            Browse public and Marketplace knowledge bases with verified <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink">/Sources</code> and agent <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink">/Skills</code>. Test any public dataset right in your browser or connect one auto-routing MCP endpoint.
          </p>
        </section>

        <ConnectToAiPanel />

        {activeSandbox ? (
          <TryHubSandbox
            canisterId={canisterId}
            databaseId={activeSandbox.databaseId}
            datasetName={activeSandbox.name}
            domain={activeSandbox.metadata.domain}
            onClose={() => setActiveSandboxId(null)}
          />
        ) : null}

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input
                aria-label="Search datasets"
                className="min-h-11 w-full rounded-xl border border-line bg-paper pl-10 pr-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by domain, topic, jurisdiction, or source (e.g. GDPR, MCP, 確定申告)..."
                type="search"
                value={query}
              />
            </label>
            <fieldset className="flex flex-wrap gap-1.5 border-0 p-0" aria-label="Pricing filter">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "free", label: "Free (Public)" },
                  { id: "paid", label: "Paid (Marketplace)" }
                ] as const
              ).map((option) => (
                <button
                  aria-pressed={pricing === option.id}
                  className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${
                    pricing === option.id
                      ? "border-accent bg-accentSoft text-ink"
                      : "border-line bg-paper text-muted hover:border-midLine hover:text-ink"
                  }`}
                  key={option.id}
                  onClick={() => setPricing(option.id)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </fieldset>
          </div>

          {availableDomains.length > 0 ? (
            <fieldset className="flex flex-wrap items-center gap-1.5 border-0 p-0" aria-label="Domain filter">
              <button
                aria-pressed={domainFilter === "all"}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  domainFilter === "all"
                    ? "border-accent bg-accentSoft text-ink"
                    : "border-line bg-paper text-muted hover:text-ink"
                }`}
                onClick={() => setDomainFilter("all")}
                type="button"
              >
                All domains
              </button>
              {availableDomains.map((domain) => (
                <button
                  aria-pressed={domainFilter === domain}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    domainFilter === domain
                      ? "border-accent bg-accentSoft text-ink"
                      : "border-line bg-paper text-muted hover:text-ink"
                  }`}
                  key={domain}
                  onClick={() => setDomainFilter(domain)}
                  type="button"
                >
                  {formatDomainLabel(domain)}
                </button>
              ))}
            </fieldset>
          ) : null}
        </section>

        {error ? (
          <p className="rounded-xl border border-dangerLine bg-dangerSoft px-4 py-3 text-sm text-dangerText">
            {error}
          </p>
        ) : null}

        {loading ? (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading datasets">
            {[0, 1, 2].map((index) => (
              <div className="min-h-56 animate-pulse rounded-2xl border border-line bg-white p-5" key={index} />
            ))}
          </section>
        ) : null}

        {!loading && !error && filtered.length === 0 ? (
          <section className="rounded-2xl border border-line bg-white p-8 text-center">
            <Database aria-hidden className="mx-auto text-muted" size={24} />
            <h2 className="mt-3 text-base font-semibold text-ink">No matching datasets found</h2>
            <p className="mt-1 text-sm text-muted">
              Try clearing your filters or publish a dataset from the Dashboard.
            </p>
          </section>
        ) : null}

        {!loading && filtered.length > 0 ? (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Knowledge Hub datasets">
            {filtered.map((item) => (
              <article
                className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-white p-5 transition hover:border-accent"
                key={item.databaseId}
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-accentLine bg-accentSoft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                      <Sparkles aria-hidden size={11} />
                      {formatDomainLabel(item.metadata.domain)}
                    </span>
                    {item.listingId && item.priceE8s ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                        <Store aria-hidden size={11} />
                        {formatTokenAmountFromE8s(item.priceE8s)}
                      </span>
                    ) : (
                      <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted">
                        Free · Public
                      </span>
                    )}
                  </div>

                  <h2 className="text-base font-semibold text-ink">{item.name}</h2>
                  <p className="line-clamp-3 text-sm leading-6 text-muted">
                    {item.description || "Structured Kinic Wiki knowledge database."}
                  </p>

                  {item.metadata.plainTags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {item.metadata.plainTags.slice(0, 4).map((tag) => (
                        <span className="rounded-md bg-paper px-2 py-0.5 text-[11px] font-medium text-muted" key={tag}>
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col gap-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span className="truncate font-mono">
                      {item.metadata.source ?? `db:${item.databaseId}`}
                    </span>
                    {item.metadata.lastSyncedAt ? (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Calendar aria-hidden size={11} />
                        {item.metadata.lastSyncedAt}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {item.isPublicFree ? (
                      <button
                        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-action bg-action px-3 text-xs font-semibold text-onAction hover:bg-actionHover"
                        onClick={() => setActiveSandboxId(item.databaseId)}
                        type="button"
                      >
                        <FlaskConical aria-hidden size={13} />
                        Try in browser
                      </button>
                    ) : null}

                    {item.isPublicFree ? (
                      <Link
                        className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-line bg-paper px-3 text-xs font-semibold text-ink no-underline hover:border-accent"
                        href={`/db/${encodeURIComponent(item.databaseId)}`}
                      >
                        Open Wiki
                        <ExternalLink aria-hidden size={12} />
                      </Link>
                    ) : null}

                    {item.listingId ? (
                      <Link
                        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-paper px-3 text-xs font-semibold text-ink no-underline hover:border-accent"
                        href={marketListingPath(item.listingId)}
                      >
                        View Listing
                      </Link>
                    ) : null}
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
