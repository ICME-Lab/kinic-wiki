"use client";

import { AppLink as Link } from "@/components/app-link";
import { CheckCircle, Database, FileText, GitBranch, ShoppingCart, Tag, User } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "@/components/ui/toast";
import { useAppSession } from "@/app/app-session-provider";
import { connectedWalletPrincipal } from "@/app/app-session-provider";
import { balanceCanFund, KinicFundingSourceSelector, useFundingSourceChoice } from "@/app/kinic-funding-source-selector";
import { AdminNotice, AdminPanel } from "@/components/admin-ui";
import { ConnectToAiPanel } from "@/components/connect-to-ai-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { requiredKinicBalanceE8s } from "@/lib/cycles";
import { formatTokenAmountFromE8s } from "@/lib/kinic-amount";
import { purchaseMarketAccessWithFundingSource, type KinicFundingSource } from "@/lib/kinic-wallet";
import { hrefForPath } from "@/lib/paths";
import { marketSellerPath } from "@/lib/marketplace-routes";
import { marketGetListing, marketPreviewPurchase } from "@/lib/vfs-client";
import type { LinkEdge, MarketListing, MarketListingDetail, MarketListingVerifiedStats, MarketPreviewExcerpt } from "@/lib/types";
import { errorMessage } from "@/lib/wiki-helpers";

const GRAPH_LIMIT = 100;
type ListingDetailClientProps = {
  canisterId: string;
  listingId: string;
};

type ActionState = "idle" | "loading" | "success" | "error";
type DetailTab = "overview" | "contents" | "graph" | "details";
type PageGraphNode = {
  path: string;
  x: number;
  y: number;
};

export function ListingDetailClient({ canisterId, listingId }: ListingDetailClientProps) {
  const {
    authClient,
    connectWallet,
    walletPaymentReady,
    identityLedgerBalance,
    identityLedgerBalanceError,
    identityLedgerBalanceLoading,
    principal,
    refreshIdentityLedgerBalanceFor,
    refreshIdentityLedgerBalance,
    refreshWalletBalance,
    setWalletControlsLocked,
    wallet,
    walletBalance,
    walletBalanceError,
    walletBalanceLoading,
    walletBusyProvider,
    walletSessionReady
  } = useAppSession();
  const [detail, setDetail] = useState<MarketListingDetail | null>(null);
  const [state, setState] = useState<ActionState>("loading");
  const [purchaseState, setPurchaseState] = useState<ActionState>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const fundingChoice = useFundingSourceChoice(wallet !== null, walletSessionReady);
  const principalRef = useRef(principal);
  const walletRef = useRef(wallet);
  principalRef.current = principal;
  walletRef.current = wallet;

  const purchaseLifetime = useRef<{ attempt: "unstarted" | "busy" | "settled" } | null>(null);
  useLayoutEffect(() => {
    purchaseLifetime.current = {attempt: "unstarted"};
    setPurchaseState("idle");
    return () => { purchaseLifetime.current = null; };
  }, [authClient, principal, canisterId, listingId, fundingChoice.selected, wallet]);

  const listingView = detail?.listing ?? null;
  const listing = listingView?.listing ?? null;
  const metadata = listingView?.databaseMetadata ?? null;
  const tags = useMemo(() => parseJsonArray(metadata?.tagsJson ?? "[]"), [metadata]);
  const requiredBalanceE8s = listing ? requiredKinicBalanceE8s(BigInt(listing.priceE8s)) : 0n;
  const selectedBalance = fundingChoice.selected === "ii" ? identityLedgerBalance : walletBalance;
  const selectedBalanceError = fundingChoice.selected === "ii" ? identityLedgerBalanceError : walletBalanceError;
  const selectedBalanceLoading = fundingChoice.selected === "ii" ? identityLedgerBalanceLoading : walletBalanceLoading;
  const needsWalletConsent = fundingChoice.selected === "wallet" && wallet !== null && !walletPaymentReady;
  const selectedSourceAvailable = fundingChoice.selected === "ii" ? Boolean(authClient && principal) : Boolean(wallet);
  const selectedBalanceSufficient = listing !== null && balanceCanFund(selectedBalance, requiredBalanceE8s);

  const activeDetailRequest = useRef<symbol | null>(null);
  const load = useCallback(async () => {
    const request = Symbol();
    activeDetailRequest.current = request;
    setState("loading");
    setMessage(null);
    try {
      const nextListing = await marketGetListing(canisterId, listingId);
      if (activeDetailRequest.current !== request) return;
      setDetail(nextListing);
      setState("idle");
    } catch (cause) {
      if (activeDetailRequest.current !== request) return;
      setMessage(listingErrorMessage(cause));
      setState("error");
    }
  }, [canisterId, listingId]);

  const loadPurchasePreview = useCallback(async () => {
    const lifetime = purchaseLifetime.current;
    if (!authClient || !principal || !lifetime || lifetime.attempt !== "unstarted") return;
    try {
      const preview = await marketPreviewPurchase(canisterId, authClient.getIdentity(), listingId);
      if (purchaseLifetime.current === lifetime && lifetime.attempt === "unstarted")
        setPurchaseState(preview.alreadyEntitled ? "success" : "idle");
    } catch {
      // A purchase checks entitlement again using the selected identity.
    }
  }, [authClient, canisterId, listingId, principal]);

  async function purchase() {
    if (!authClient || !principal || !listing) {
      toast.error("Login with Internet Identity first");
      setPurchaseState("error");
      return;
    }
    const identityAtSubmit = authClient.getIdentity();
    const sourceAtSubmit: KinicFundingSource | null =
      fundingChoice.selected === "ii" ? { provider: "ii", identity: identityAtSubmit } : wallet;
    if (!sourceAtSubmit || !selectedBalanceSufficient || selectedBalanceLoading || selectedBalanceError) return;
    const listingAtSubmit = listing;
    const principalAtSubmit = principal;
    const lifetime = purchaseLifetime.current;
    if (!lifetime || lifetime.attempt === "busy" || listingAtSubmit.listingId !== listingId) return;
    const sourceIsCurrent = () => {
      if (purchaseLifetime.current !== lifetime
        || principalRef.current !== principalAtSubmit || authClient.getIdentity() !== identityAtSubmit) return false;
      if (sourceAtSubmit.provider === "ii") return principalRef.current === principalAtSubmit;
      const currentWallet = walletRef.current;
      return currentWallet !== null && currentWallet.provider === sourceAtSubmit.provider && connectedWalletPrincipal(currentWallet) === connectedWalletPrincipal(sourceAtSubmit);
    };
    lifetime.attempt = "busy";
    setPurchaseState("loading");
    try {
      const preview = await marketPreviewPurchase(canisterId, identityAtSubmit, listingAtSubmit.listingId);
      if (!sourceIsCurrent()) return;
      if (preview.alreadyEntitled) {
        toast.info("Access is already active.");
        setPurchaseState("success");
        return;
      }
      if (preview.priceE8s !== listingAtSubmit.priceE8s) {
        toast.error("Listing price changed. Reload the listing before purchasing.");
        setPurchaseState("error");
        await load();
        return;
      }
      let order: Awaited<ReturnType<typeof purchaseMarketAccessWithFundingSource>>;
      try {
        order = await purchaseMarketAccessWithFundingSource(
          { canisterId, listingId: listingAtSubmit.listingId, priceE8s: BigInt(listingAtSubmit.priceE8s), accessPrincipal: principalAtSubmit, isCurrent: sourceIsCurrent },
          sourceAtSubmit
        );
      } finally {
        if (sourceIsCurrent()) {
          try {
            if (sourceAtSubmit.provider === "ii") await refreshIdentityLedgerBalanceFor(sourceAtSubmit.identity, principalAtSubmit);
            else await refreshWalletBalance(sourceAtSubmit);
          } catch {
            // The purchase response remains authoritative if balance refresh fails.
          }
        }
      }
      if (!sourceIsCurrent()) return;
      toast.success(`Purchase complete. Ledger block ${order.ledgerBlockIndex}.`);
      setPurchaseState("success");
    } catch (cause) {
      if (!sourceIsCurrent()) return;
      const message = errorMessage(cause);
      if (message.includes("active entitlement already exists")) {
        toast.info("Access is already active.");
        setPurchaseState("success");
        return;
      }
      toast.error(message);
      setPurchaseState("error");
    } finally {
      lifetime.attempt = "settled";
    }
  }

  useLayoutEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      activeDetailRequest.current = null;
    };
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPurchasePreview();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPurchasePreview, fundingChoice.selected, wallet]);

  useEffect(() => {
    setWalletControlsLocked(purchaseState === "loading");
    return () => setWalletControlsLocked(false);
  }, [purchaseState, setWalletControlsLocked]);

  return (
    <div className="min-w-0 text-ink">
      <section className="grid gap-5">
        {listing && detail ? (
          <>
            <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-4">
                <div className="grid gap-3">
                  {detail.preview.previewStale ? <span className="w-fit rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold uppercase text-amber-950">Preview stale</span> : null}
                  <h1 className="break-words text-3xl font-semibold leading-tight text-ink">{metadata?.name}</h1>
                  <p className="max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted">{metadata?.description ?? ""}</p>
                  <Link className="inline-flex max-w-full items-center gap-2 break-all font-mono text-xs text-muted underline-offset-4 hover:text-accent hover:underline" href={marketSellerPath(listing.sellerPrincipal)}>
                    <User aria-hidden className="shrink-0" size={14} />
                    <span>Seller {listing.sellerPrincipal}</span>
                  </Link>
                </div>

                <TagList tags={tags} />

                {metadata?.llmSummary ? (
                  <div className="border-l-2 border-line pl-3">
                    <p className="whitespace-pre-wrap text-sm leading-6 text-ink">{metadata.llmSummary}</p>
                  </div>
                ) : null}
              </div>

              <aside className="grid content-start gap-4 rounded-lg border border-line bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase text-muted">Price</p>
                    <p className="mt-2 font-mono text-2xl font-semibold text-ink">{formatTokenAmountFromE8s(listing.priceE8s)}</p>
                  </div>
                  {purchaseState === "success" ? <CheckCircle aria-hidden className="mt-1 text-green-700" size={20} /> : null}
                </div>
                <KinicFundingSourceSelector
                  identityAccount={{
                    available: Boolean(authClient && principal),
                    balance: identityLedgerBalance,
                    balanceError: identityLedgerBalanceError,
                    balanceLoading: identityLedgerBalanceLoading,
                    label: "Internet Identity",
                    principal,
                    refreshDisabled: !principal || identityLedgerBalanceLoading || purchaseState === "loading",
                    onRefresh: () => void refreshIdentityLedgerBalance()
                  }}
                  onSelect={fundingChoice.select}
                  requiredBalanceE8s={requiredBalanceE8s}
                  selected={fundingChoice.selected}
                  selectionDisabled={purchaseState === "loading"}
                  walletAccount={{
                    available: Boolean(wallet),
                    balance: walletBalance,
                    balanceError: walletBalanceError,
                    balanceLoading: walletBalanceLoading,
                    label: wallet ? (wallet.provider === "oisy" ? "OISY" : "Plug") : "OISY / Plug",
                    principal: wallet ? connectedWalletPrincipal(wallet) : null,
                    refreshDisabled: !wallet || walletBalanceLoading || walletBusyProvider !== null || purchaseState === "loading",
                    onRefresh: () => {
                      if (wallet) void refreshWalletBalance(wallet);
                    }
                  }}
                />
                <div className="grid gap-3">
                  <button
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-action bg-action px-3 py-2 text-sm font-semibold text-onAction hover:bg-actionHover disabled:opacity-60"
                    disabled={
                      !principal || listing.listingId !== listingId ||
                      !selectedSourceAvailable ||
                      (!needsWalletConsent && (!selectedBalanceSufficient || selectedBalanceLoading || Boolean(selectedBalanceError))) ||
                      (fundingChoice.selected === "wallet" && walletBusyProvider !== null) ||
                      purchaseState === "loading" ||
                      purchaseState === "success"
                    }
                    type="button"
                    onClick={() => needsWalletConsent && wallet ? void connectWallet(wallet.provider) : void purchase()}
                  >
                    <ShoppingCart aria-hidden size={17} />
                    <span>{purchaseState === "success" ? "Purchased" : needsWalletConsent ? `Authorize ${wallet?.provider === "oisy" ? "OISY" : "Plug"} for purchase` : `Purchase with ${fundingChoice.selected === "ii" ? "Internet Identity" : wallet?.provider === "plug" ? "Plug" : "OISY"}`}</span>
                  </button>
                  {purchaseState === "success" ? (
                    <Link
                      className="inline-flex min-h-11 w-full items-center justify-center whitespace-nowrap rounded-lg border border-line px-3 py-2 text-sm font-semibold text-accent no-underline hover:border-accent"
                      href={hrefForPath(canisterId, listing.databaseId, "/Knowledge")}
                    >
                      Open database
                    </Link>
                  ) : null}
                  {!principal ? <span className="text-sm leading-5 text-muted">Login with Internet Identity to purchase</span> : null}
                  {selectedBalanceError ? <span className="text-sm leading-5 text-red-700">{selectedBalanceError}</span> : null}
                </div>
              </aside>
            </section>

            <section className="grid gap-3">
              <div className="flex gap-2 overflow-x-auto border-b border-line">
                <TabButton active={activeTab === "overview"} icon={<Database aria-hidden size={15} />} label="Overview" onClick={() => setActiveTab("overview")} />
                <TabButton active={activeTab === "contents"} icon={<FileText aria-hidden size={15} />} label="Contents" onClick={() => setActiveTab("contents")} />
                <TabButton active={activeTab === "graph"} icon={<GitBranch aria-hidden size={15} />} label="Graph" onClick={() => setActiveTab("graph")} />
                <TabButton active={activeTab === "details"} icon={<Tag aria-hidden size={15} />} label="Details" onClick={() => setActiveTab("details")} />
              </div>

              {activeTab === "overview" ? <OverviewPanel listing={listing} stats={detail.verifiedStats} /> : null}
              {activeTab === "contents" ? <ContentsPanel excerpts={detail.preview.excerpts} paths={detail.preview.topLevelPaths} /> : null}
              {activeTab === "graph" ? <RelationshipGraph links={detail.preview.graphLinks} /> : null}
              {activeTab === "details" ? <NodeSizeDetails excerpts={detail.preview.excerpts} /> : null}
            </section>

            <ConnectToAiPanel compact databaseId={listing.databaseId} datasetName={metadata?.name} />
          </>
        ) : null}

        {state === "loading" ? <ListingDetailSkeleton /> : null}
        {/* A missing listing used to print the raw canister error into a red banner. */}
        {state === "error" && !detail ? (
          <AdminPanel padding="none">
            <EmptyState
              description={message ?? "This listing is no longer available."}
              icon={<ShoppingCart aria-hidden size={20} />}
              title="Listing unavailable"
              action={
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-semibold text-onAction no-underline hover:bg-actionHover"
                  href="/marketplace"
                >
                  Back to Marketplace
                </Link>
              }
            />
          </AdminPanel>
        ) : null}
        {message && !(state === "error" && !detail) ? (
          <Notice tone={state === "error" || purchaseState === "error" ? "error" : "success"} text={message} />
        ) : null}
      </section>
    </div>
  );
}

function listingErrorMessage(cause: unknown): string {
  const raw = errorMessage(cause);
  if (/listing not found|not found/i.test(raw)) {
    return "This listing is no longer available. It may have been withdrawn by the seller.";
  }
  return raw;
}

function ListingDetailSkeleton() {
  return (
    <section aria-busy="true" aria-live="polite" className="grid gap-4">
      <span className="sr-only">Loading listing</span>
      <div className="grid gap-3">
        <Skeleton className="h-7 w-64 rounded-md" />
        <Skeleton className="h-4 w-full max-w-xl rounded-md" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-72 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </section>
  );
}

function TabButton({ active, icon, label, onClick }: { active: boolean; icon: ReactNode; label: string; onClick: () => void }) {  return (
    <button
      className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${
        active ? "border-action text-ink" : "border-transparent text-muted hover:text-ink"
      }`}
      type="button"
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function OverviewPanel({ listing, stats }: { listing: MarketListing; stats: MarketListingVerifiedStats }) {
  const facts = [
    ["Wiki nodes", stats.wikiNodes],
    ["Source nodes", stats.sourceNodes],
    ["Folders", stats.folderNodes],
    ["Link edges", stats.linkEdges],
    ["Logical size", formatBytes(stats.logicalSizeBytes)],
    ["Last updated", formatDate(stats.lastContentUpdatedAtMs)],
    ["Purchases", listing.purchaseCount],
    ["Seller principal", listing.sellerPrincipal],
    ["Seller payout principal", listing.payoutPrincipal]
  ];
  return (
    <div className="grid max-w-4xl gap-4">
      <h2 className="text-lg font-semibold text-ink">Overview</h2>
      <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {facts.map(([label, value]) => (
          <div className="rounded-lg border border-line bg-white px-3 py-3 shadow-sm" key={label}>
            <dt className="text-xs font-semibold uppercase text-muted">{label}</dt>
            <dd className="mt-1 break-all font-mono text-sm font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ContentsPanel({ excerpts, paths }: { excerpts: MarketPreviewExcerpt[]; paths: string[] }) {
  return (
    <div className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold text-ink">Contents</h2>
        <p className="mt-1 text-sm leading-6 text-muted">Preview excerpts and top-level paths exposed by the canister listing preview.</p>
      </div>
      {excerpts.length ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-paper">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="border-b border-line text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2 font-semibold">Path</th>
                <th className="px-3 py-2 font-semibold">Etag</th>
                <th className="px-3 py-2 font-semibold">Excerpt</th>
              </tr>
            </thead>
            <tbody>
              {excerpts.map((excerpt) => (
                <tr className="border-b border-line/70 last:border-b-0" key={`${excerpt.path}:${excerpt.etag}`}>
                  <td className="max-w-[260px] break-words px-3 py-3 font-mono text-xs text-ink">{excerpt.path}</td>
                  <td className="px-3 py-3 font-mono text-xs text-muted">{excerpt.etag}</td>
                  <td className="px-3 py-3 text-muted">{excerpt.excerpt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : paths.length ? (
        <AdminPanel className="grid gap-2" padding="sm">
          <h3 className="text-sm font-semibold">Top-level paths</h3>
          <ul className="grid gap-2 text-sm text-muted">
            {paths.map((path) => (
              <li className="break-words font-mono text-xs" key={path}>
                {path}
              </li>
            ))}
          </ul>
        </AdminPanel>
      ) : (
        <p className="text-sm text-muted">No public contents sample.</p>
      )}
    </div>
  );
}

function NodeSizeDetails({ excerpts }: { excerpts: MarketPreviewExcerpt[] }) {
  return (
    <div className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold text-ink">Details</h2>
        <p className="mt-1 text-sm leading-6 text-muted">Wiki node character counts from the canister listing preview.</p>
      </div>
      {excerpts.length ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-paper">
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead className="border-b border-line text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2 font-semibold">Path</th>
                <th className="px-3 py-2 text-right font-semibold">Chars</th>
                <th className="px-3 py-2 font-semibold">Excerpt</th>
              </tr>
            </thead>
            <tbody>
              {excerpts.map((excerpt) => (
                <tr className="border-b border-line/70 last:border-b-0" key={`${excerpt.path}:${excerpt.etag}`}>
                  <td className="max-w-[280px] break-words px-3 py-3 font-mono text-xs text-ink">{excerpt.path}</td>
                  <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-ink">{formatInteger(excerpt.contentChars)}</td>
                  <td className="px-3 py-3 text-muted">{excerpt.excerpt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted">No Wiki node size details.</p>
      )}
    </div>
  );
}

function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map((tag) => (
        <span className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-muted" key={tag}>
          <Tag aria-hidden size={12} />
          {tag}
        </span>
      ))}
    </div>
  );
}

function RelationshipGraph({ links }: { links: LinkEdge[] }) {
  const visibleLinks = useMemo(() => links.slice(0, GRAPH_LIMIT), [links]);
  const graph = useMemo(() => buildPageGraph(visibleLinks), [visibleLinks]);
  const truncated = links.length > GRAPH_LIMIT;

  return (
    <AdminPanel className="grid gap-2" padding="sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">Relationship graph</h2>
          <span className="rounded border border-line bg-paper px-2 py-1 font-mono text-xs text-muted">Database-wide page graph</span>
        </div>
        <span className="font-mono text-xs text-muted">
          {graph.nodes.length} pages / {visibleLinks.length} links
        </span>
      </div>
      {truncated ? <p className="text-sm text-muted">Showing first {GRAPH_LIMIT} links only.</p> : null}
      {graph.nodes.length ? (
        <svg className="h-80 w-full rounded border border-line bg-paper" viewBox="0 0 600 340">
          <title>Marketplace relationship graph</title>
          {visibleLinks.map((edge) => {
            const source = graph.byPath.get(edge.sourcePath);
            const target = graph.byPath.get(edge.targetPath);
            if (!source || !target) return null;
            return (
              <line
                key={`${edge.sourcePath}-${edge.targetPath}-${edge.rawHref}`}
                stroke="#b7b7b7"
                strokeWidth="1.2"
                x1={source.x}
                x2={target.x}
                y1={source.y}
                y2={target.y}
              />
            );
          })}
          {graph.nodes.map((node) => (
            <g key={node.path}>
              <circle cx={node.x} cy={node.y} fill="#111111" r="12" />
              <text className="fill-ink text-[11px]" x={node.x + 16} y={node.y + 4}>
                {shortPath(node.path)}
              </text>
            </g>
          ))}
        </svg>
      ) : null}
      {!graph.nodes.length ? (
        <p className="text-sm text-muted">No indexed links found in this database.</p>
      ) : null}
    </AdminPanel>
  );
}

function buildPageGraph(links: LinkEdge[]): { nodes: PageGraphNode[]; byPath: Map<string, PageGraphNode> } {
  const paths = [...new Set(links.flatMap((edge) => [edge.sourcePath, edge.targetPath]))].sort((left, right) => left.localeCompare(right));
  const centerX = 300;
  const centerY = 170;
  const radius = 115;
  const nodes = paths.map((path, index) => {
    const angle = paths.length <= 1 ? 0 : (Math.PI * 2 * index) / paths.length;
    return {
      path,
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius
    };
  });
  return { nodes, byPath: new Map(nodes.map((node) => [node.path, node])) };
}

function Notice({ tone, text }: { tone: "success" | "error"; text: string }) {
  return <AdminNotice tone={tone} message={text} />;
}

function parseJsonArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function formatBytes(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return value;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function formatDate(value: string | null): string {
  if (!value) return "-";
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString();
}

function formatInteger(value: string): string {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? new Intl.NumberFormat().format(numberValue) : value;
}

function shortPath(path: string): string {
  return path.split("/").filter(Boolean).slice(-1)[0] ?? path;
}
