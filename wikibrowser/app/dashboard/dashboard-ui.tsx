"use client";

import { AppLink as Link } from "@/components/app-link";
import { BookOpen, Share2, Wallet } from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { useState } from "react";
import { useModalDialog } from "@/components/use-modal-dialog";
import { ANONYMOUS_PRINCIPAL, LLM_WRITER_LABEL, LLM_WRITER_PRINCIPAL, databaseRoleFromValue, isBusyGrant, isBusyRevoke, principalDisplayName, type BusyAction } from "./access-control";
import { ActionButton } from "./action-button";
import { DatabaseDangerZone } from "./database-danger-zone";
import { MemberTable } from "./member-table";
import { AdminNotice } from "@/components/admin-ui";
import { formatRawCycles } from "@/lib/cycles";
import { databaseCyclesView, databaseCyclesHref } from "@/lib/cycles-state";
import { formatTokenAmountFromE8s } from "@/lib/kinic-amount";
import type { CyclesBillingConfig, DatabaseCycleEntry, DatabaseCyclesPendingPurchase, DatabaseMember, DatabaseMetadata, DatabaseRole, DatabaseSummary, MarketCreateListingRequest, MarketEntitlement, MarketListing, MarketUpdateListingRequest } from "@/lib/types";
import { isRoutableDatabaseId, publicDatabasePath, xShareDatabaseHref } from "@/lib/share-links";

type PendingAclAction = {
  title: string;
  message: string;
  confirmLabel: string;
  principalText: string;
  role?: DatabaseRole;
  kind: "grant" | "revoke";
};

export type DashboardTab = "access" | "list" | "buyers" | "cycles-history" | "settings";

export function AuthControls(props: { authReady: boolean; loading: boolean; principal: string | null; onLogin: () => void; onLogout: () => void }) {
  if (!props.principal) {
    return (
      <ActionButton disabled={!props.authReady} dataTid="login-button" onClick={props.onLogin} variant="primary">
        Internet Identity
      </ActionButton>
    );
  }
  return (
    <ActionButton disabled={props.loading} loading={props.loading} loadingLabel="Logging out..." onClick={props.onLogout} variant="secondary">
      Logout
    </ActionButton>
  );
}

export function SummaryPanel({
  cyclesConfig,
  database,
  databaseId,
  publicReadable
}: {
  cyclesConfig: CyclesBillingConfig | null;
  database: DatabaseSummary | null;
  databaseId: string;
  publicReadable: boolean;
}) {
  const routable = isRoutableDatabaseId(databaseId);
  const active = database?.status === "active";
  const openHref = active && routable ? publicDatabasePath(databaseId) : null;
  const cycles = databaseCyclesView(database, cyclesConfig);
  const purchaseHref = database ? databaseCyclesHref(database) : null;
  const databaseName = database?.metadata.name ?? "";
  return (
    <section className="grid gap-3 rounded-lg border border-line bg-paper p-4 text-sm shadow-sm sm:grid-cols-2 lg:grid-cols-5">
      <Field label="Database" value={databaseName} />
      <Field label="Database ID" value={databaseId} />
      <Field label="Your Role" value={database?.role ?? "-"} />
      <Field label="Status" value={databaseStatusLabel(database?.status)} />
      <Field label="Logical size" value={database ? formatBytes(database.logicalSizeBytes) : "-"} />
      <Field label="Cycles" value={cycles.summary} />
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
        {purchaseHref ? <SummaryActionLink href={purchaseHref} icon={<Wallet aria-hidden size={14} />} label="Cycles" /> : null}
        {openHref ? <SummaryActionLink href={openHref} icon={<BookOpen aria-hidden size={14} />} label="Open" /> : null}
        {active && publicReadable && routable ? (
          <SummaryActionLink
            external
            ariaLabel={`Share ${databaseName} on X`}
            href={xShareDatabaseHref({ databaseId, databaseTitle: databaseName })}
            icon={<Share2 aria-hidden size={14} />}
            label="Share"
          />
        ) : null}
      </div>
    </section>
  );
}

export function PendingDatabasePanel() {
  return (
    <section className="rounded-lg border border-line bg-paper shadow-sm">
      <div className="grid gap-2 border-b border-line px-4 py-4">
        <h2 className="text-lg font-semibold text-ink">Reserved database</h2>
        <p className="text-sm leading-6 text-muted">This database is reserved until the first cycle purchase completes. VFS, skills, and member management are available after activation.</p>
      </div>
    </section>
  );
}

export function OwnerPanel(props: {
  busy: boolean;
  busyAction: BusyAction | null;
  members: DatabaseMember[];
  principal: string;
  onGrant: (principalText: string, role: DatabaseRole) => void;
  onRevoke: (principalText: string) => void;
}) {
  const [pendingAction, setPendingAction] = useState<PendingAclAction | null>(null);
  const publicMember = props.members.find((member) => member.principal === ANONYMOUS_PRINCIPAL);
  const publicEnabled = Boolean(publicMember);
  const publicBusy = isBusyGrant(props.busyAction, ANONYMOUS_PRINCIPAL, "reader") || isBusyRevoke(props.busyAction, ANONYMOUS_PRINCIPAL);
  const llmWriterMember = props.members.find((member) => member.principal === LLM_WRITER_PRINCIPAL);
  const llmWriterEnabled = llmWriterMember?.role === "writer";
  const llmWriterBusy = isBusyGrant(props.busyAction, LLM_WRITER_PRINCIPAL, "writer") || isBusyRevoke(props.busyAction, LLM_WRITER_PRINCIPAL);
  const llmWriterButtonLabel = llmWriterMember ? (llmWriterEnabled ? "Disable LLM writer" : "Set LLM writer") : "Enable LLM writer";
  function requestGrant(principalText: string, role: DatabaseRole) {
    if (principalText === ANONYMOUS_PRINCIPAL) {
      setPendingAction({
        title: "Enable public access",
        message: `Grant reader access to anonymous principal ${ANONYMOUS_PRINCIPAL}. Anyone can read this database through the public browser.`,
        confirmLabel: "Enable public",
        principalText,
        role: "reader",
        kind: "grant"
      });
      return;
    }
    if (principalText === LLM_WRITER_PRINCIPAL) {
      setPendingAction({
        title: llmWriterButtonLabel,
        message: `Grant writer access to ${LLM_WRITER_LABEL}. Worker writes can create and update wiki drafts, and stop when role or cycles state changes.`,
        confirmLabel: llmWriterButtonLabel,
        principalText,
        role: "writer",
        kind: "grant"
      });
      return;
    }
    if (role === "owner") {
      setPendingAction({
        title: "Grant owner access",
        message: `Grant owner access to ${principalText}. Owners can grant and revoke database access.`,
        confirmLabel: "Grant owner",
        principalText,
        role,
        kind: "grant"
      });
      return;
    }
    props.onGrant(principalText, role);
  }
  function requestRoleChange(member: DatabaseMember, role: DatabaseRole) {
    if (member.role === role) return;
    if (member.principal === ANONYMOUS_PRINCIPAL && role !== "reader") return;
    if (role === "owner") {
      setPendingAction({
        title: "Grant owner access",
        message: `Change ${principalDisplayName(member.principal)} from ${member.role} to owner. Owners can grant and revoke database access.`,
        confirmLabel: "Grant owner",
        principalText: member.principal,
        role,
        kind: "grant"
      });
      return;
    }
    if (member.role === "owner") {
      setPendingAction({
        title: "Change owner access",
        message: `Change ${principalDisplayName(member.principal)} from owner to ${role}. This principal will lose database management access.`,
        confirmLabel: "Change role",
        principalText: member.principal,
        role,
        kind: "grant"
      });
      return;
    }
    props.onGrant(member.principal, role);
  }
  function requestRevoke(member: DatabaseMember) {
    if (member.principal === ANONYMOUS_PRINCIPAL) {
      setPendingAction({
        title: "Disable public access",
        message: `Revoke anonymous reader access from ${ANONYMOUS_PRINCIPAL}. Public browser reads will stop working for this database.`,
        confirmLabel: "Disable public",
        principalText: member.principal,
        kind: "revoke"
      });
      return;
    }
    if (member.principal === LLM_WRITER_PRINCIPAL) {
      setPendingAction({
        title: "Disable LLM writer",
        message: `Revoke ${LLM_WRITER_LABEL} access. Worker writes will stop for this database.`,
        confirmLabel: "Disable LLM writer",
        principalText: member.principal,
        kind: "revoke"
      });
      return;
    }
    if (member.role === "owner") {
      setPendingAction({
        title: "Revoke owner access",
        message: `Revoke owner access from ${principalDisplayName(member.principal)}. This principal will lose database management access.`,
        confirmLabel: "Revoke owner",
        principalText: member.principal,
        kind: "revoke"
      });
      return;
    }
    props.onRevoke(member.principal);
  }
  function confirmPendingAction() {
    if (!pendingAction) return;
    if (pendingAction.kind === "grant" && pendingAction.role) {
      props.onGrant(pendingAction.principalText, pendingAction.role);
    } else {
      props.onRevoke(pendingAction.principalText);
    }
    setPendingAction(null);
  }
  return (
    <section className="rounded-lg border border-line bg-paper shadow-sm">
      <div className="grid gap-3 border-b border-line px-4 py-4">
        <h2 className="text-lg font-semibold text-ink">Members</h2>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <AclQuickAction enabled={publicEnabled} busy={props.busy} actionBusy={publicBusy} enabledLabel="Disable public" disabledLabel="Enable public" onDisable={() => publicMember && requestRevoke(publicMember)} onEnable={() => requestGrant(ANONYMOUS_PRINCIPAL, "reader")} />
          <AclQuickAction enabled={llmWriterEnabled} busy={props.busy} actionBusy={llmWriterBusy} enabledLabel="Disable LLM writer" disabledLabel={llmWriterButtonLabel} onDisable={() => llmWriterMember && requestRevoke(llmWriterMember)} onEnable={() => requestGrant(LLM_WRITER_PRINCIPAL, "writer")} />
        </div>
        <p className="rounded-lg border border-line bg-white px-3 py-2 text-xs leading-5 text-muted">
          source capture trigger sessions are valid for 30 minutes. Revoking writer access does not immediately invalidate an already issued session ticket before it expires.
        </p>
      </div>
      <GrantForm busy={props.busy} busyAction={props.busyAction} onGrant={requestGrant} />
      <MemberTable busy={props.busy} busyAction={props.busyAction} members={props.members} principal={props.principal} onRevoke={requestRevoke} onRoleChange={requestRoleChange} />
      {pendingAction ? <ConfirmAclDialog action={pendingAction} busy={props.busy} busyAction={props.busyAction} onCancel={() => setPendingAction(null)} onConfirm={confirmPendingAction} /> : null}
    </section>
  );
}

export function DashboardSettingsPanel(props: {
  activeEntitlementCount: string | null;
  busy: boolean;
  busyAction: BusyAction | null;
  canEditMetadata: boolean;
  cyclesBalance: string;
  databaseId: string;
  metadata: DatabaseMetadata;
  onDelete: () => Promise<string | null>;
  onEditMetadata: () => void;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {props.canEditMetadata ? (
        <section className="min-w-0 rounded-lg border border-line bg-paper shadow-sm">
          <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-ink">Database metadata</h2>
              {props.metadata.description ? <p className="mt-2 text-sm leading-6 text-muted">{props.metadata.description}</p> : null}
              <p className="mt-2 break-all font-mono text-xs text-muted">
                {props.metadata.name} / {props.databaseId}
              </p>
            </div>
            <ActionButton disabled={props.busy} loading={props.busyAction?.kind === "metadata"} loadingLabel="Saving..." onClick={props.onEditMetadata} size="compact" variant="secondary">
              Edit
            </ActionButton>
          </div>
        </section>
      ) : null}
      <DatabaseDangerZone
        activeEntitlementCount={props.activeEntitlementCount}
        cyclesBalance={props.cyclesBalance}
        busy={props.busy}
        busyAction={props.busyAction}
        databaseId={props.databaseId}
        databaseTitle={props.metadata.name}
        onDelete={props.onDelete}
      />
    </div>
  );
}

export function MarketListingsPanel(props: {
  busy: boolean;
  databaseId: string;
  databaseTitle: string;
  error: string | null;
  listings: MarketListing[];
  principal: string | null;
  onCreate: (request: MarketCreateListingRequest) => void;
  onPause: (listingId: string) => void;
  onPublish: (listingId: string) => void;
  onUpdate: (request: MarketUpdateListingRequest) => void;
}) {
  const [selectedListingId, setSelectedListingId] = useState("");
  const [payoutPrincipal, setPayoutPrincipal] = useState(props.principal ?? "");
  const [payoutPrincipalEdited, setPayoutPrincipalEdited] = useState(false);
  const [price, setPrice] = useState("1");
  const selected = props.listings.find((listing) => listing.listingId === selectedListingId) ?? null;
  const priceE8s = parseKinicInput(price);
  const payoutPrincipalInput = selected || payoutPrincipalEdited ? payoutPrincipal : props.principal ?? "";
  const submitDisabled = props.busy || !payoutPrincipalInput.trim() || !priceE8s;

  function selectListing(listing: MarketListing) {
    setSelectedListingId(listing.listingId);
    setPayoutPrincipal(listing.payoutPrincipal);
    setPayoutPrincipalEdited(false);
    setPrice(decimalFromE8s(listing.priceE8s));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled || !priceE8s) return;
    const base = {
      payoutPrincipal: payoutPrincipalInput.trim(),
      priceE8s
    };
    if (selected) {
        props.onUpdate({
          ...base,
          listingId: selected.listingId,
          expectedRevision: selected.revision
        });
    } else {
      props.onCreate({
        ...base,
        databaseId: props.databaseId
      });
    }
  }

  return (
    <section className="rounded-lg border border-line bg-paper shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4">
        <div>
          <h3 className="text-lg font-semibold text-ink">Marketplace</h3>
          <p className="mt-1 text-sm leading-6 text-muted">DB owner can sell paid reader access.</p>
        </div>
        <Link className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink no-underline hover:border-midLine hover:bg-paper" href="/marketplace">
          Marketplace
        </Link>
      </div>
      {props.error ? (
        <div className="px-4 pt-4">
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">{props.error}</p>
        </div>
      ) : null}
      {props.listings.length ? (
        <div className="grid gap-2 px-4 py-4">
          {props.listings.map((listing) => (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm" key={listing.listingId}>
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">{props.databaseTitle}</p>
                <p className="font-mono text-xs text-muted">
                  {listing.status} / {formatTokenAmountFromE8s(listing.priceE8s)} / {listing.purchaseCount} purchases
                </p>
                <p className="break-all font-mono text-xs text-muted">Payout {listing.payoutPrincipal}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton disabled={props.busy} onClick={() => selectListing(listing)} variant="secondary">
                  Edit
                </ActionButton>
                {listing.status === "Active" ? (
                  <ActionButton disabled={props.busy} onClick={() => props.onPause(listing.listingId)} variant="secondary">
                    Pause
                  </ActionButton>
                ) : (
                  <ActionButton disabled={props.busy} onClick={() => props.onPublish(listing.listingId)} variant="primary">
                    Publish
                  </ActionButton>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <form className={`${props.listings.length ? "border-t border-line" : ""} grid gap-3 px-4 py-4`} onSubmit={submit}>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="text-xs uppercase text-muted">Price KINIC</span>
            <input className="rounded-lg border border-line bg-white px-3 py-2 font-mono outline-none focus:border-accent" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-xs uppercase text-muted">Payout principal</span>
            <input
              className="rounded-lg border border-line bg-white px-3 py-2 font-mono text-xs outline-none focus:border-accent"
              value={payoutPrincipalInput}
              onChange={(event) => {
                setPayoutPrincipalEdited(true);
                setPayoutPrincipal(event.target.value);
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <ActionButton disabled={submitDisabled} loading={props.busy} loadingLabel="Saving..." type="submit" variant="primary">
            {selected ? "Edit listing" : "Sell"}
          </ActionButton>
          {selected ? (
            <ActionButton
              disabled={props.busy}
              onClick={() => {
                setSelectedListingId("");
                setPayoutPrincipal(props.principal ?? "");
                setPayoutPrincipalEdited(false);
                setPrice("1");
              }}
              variant="secondary"
            >
              New listing
            </ActionButton>
          ) : null}
        </div>
      </form>
    </section>
  );
}

export function BuyersPanel(props: {
  entitlements: MarketEntitlement[];
  error: string | null;
  loading: boolean;
  nextCursor: string | null;
  onLoadMore: () => void;
}) {
  return (
    <section className="rounded-lg border border-line bg-paper shadow-sm">
      <div className="grid gap-2 border-b border-line px-4 py-4">
        <h2 className="text-lg font-semibold text-ink">Buyers</h2>
        <p className="text-sm leading-6 text-muted">Readonly list of marketplace reader access purchased for this database.</p>
      </div>
      {props.error ? <div className="border-b border-line px-4 py-3 text-sm text-red-900">{props.error}</div> : null}
      {props.entitlements.length ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-white/70 text-xs uppercase tracking-[0.12em] text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Buyer</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Listing</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Purchased</th>
              </tr>
            </thead>
            <tbody>
              {props.entitlements.map((entitlement) => (
                <tr className="border-t border-line" key={`${entitlement.databaseId}:${entitlement.buyerPrincipal}:${entitlement.orderId}`}>
                  <td className="px-4 py-3 font-mono text-xs text-ink">{entitlement.buyerPrincipal}</td>
                  <td className="px-4 py-3 text-ink">{entitlement.status}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{entitlement.listingId}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{entitlement.orderId}</td>
                  <td className="px-4 py-3 text-muted">{formatTimestamp(entitlement.purchasedAtMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-4 py-6 text-sm text-muted">No marketplace buyers.</div>
      )}
      {props.nextCursor ? (
        <div className="border-t border-line px-4 py-3">
          <ActionButton disabled={props.loading} loading={props.loading} loadingLabel="Loading..." onClick={props.onLoadMore} variant="secondary">
            Load more
          </ActionButton>
        </div>
      ) : null}
    </section>
  );
}

export function DatabaseMetadataDialog(props: {
  busy: boolean;
  busyAction: BusyAction | null;
  metadata: DatabaseMetadata;
  onCancel: () => void;
  onSubmit: (metadata: DatabaseMetadata) => void;
}) {
  const { dialogRef, handleCancel } = useModalDialog(props.onCancel, props.busy);
  const [name, setName] = useState(props.metadata.name);
  const [description, setDescription] = useState(props.metadata.description);
  const [llmSummary, setLlmSummary] = useState(props.metadata.llmSummary ?? "");
  const [tagsJson, setTagsJson] = useState(props.metadata.tagsJson);
  const trimmed = name.trim();
  const metadataBusy = props.busyAction?.kind === "metadata";
  const submitDisabled = props.busy || trimmed === "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled) return;
    props.onSubmit({
      name: trimmed,
      description: description.trim(),
      llmSummary: llmSummary.trim() ? llmSummary.trim() : null,
      tagsJson: tagsJson.trim() || "[]"
    });
  }
  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label="Edit database metadata"
      className="fixed inset-0 z-50 m-0 hidden h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-ink/30 px-4 open:flex"
      onCancel={handleCancel}
    >
      <button aria-label="Close database metadata dialog" className="absolute inset-0" disabled={props.busy} tabIndex={-1} type="button" onClick={props.onCancel} />
      <form className="relative z-10 w-full max-w-xl rounded-lg border border-line bg-paper p-5 shadow-lg" onSubmit={submit}>
        <h3 className="text-lg font-semibold text-ink">Database metadata</h3>
        <label className="mt-4 grid gap-1 text-sm">
          <span className="text-xs uppercase tracking-[0.12em] text-muted">Name</span>
          <input
            data-modal-initial-focus
            className="rounded-lg border border-line bg-white px-3 py-2 text-ink outline-none focus:border-accent"
            maxLength={80}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="mt-4 grid gap-1 text-sm">
          <span className="text-xs uppercase tracking-[0.12em] text-muted">Description</span>
          <textarea className="min-h-24 rounded-lg border border-line bg-white px-3 py-2 text-ink outline-none focus:border-accent" value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="mt-4 grid gap-1 text-sm">
          <span className="text-xs uppercase tracking-[0.12em] text-muted">LLM summary</span>
          <textarea className="min-h-20 rounded-lg border border-line bg-white px-3 py-2 text-ink outline-none focus:border-accent" value={llmSummary} onChange={(event) => setLlmSummary(event.target.value)} />
        </label>
        <label className="mt-4 grid gap-1 text-sm">
          <span className="text-xs uppercase tracking-[0.12em] text-muted">Tags JSON</span>
          <input className="rounded-lg border border-line bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent" value={tagsJson} onChange={(event) => setTagsJson(event.target.value)} />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <ActionButton disabled={props.busy} onClick={props.onCancel} variant="secondary">
            Cancel
          </ActionButton>
          <ActionButton disabled={submitDisabled} loading={metadataBusy} loadingLabel="Saving..." type="submit" variant="primary">
            Save
          </ActionButton>
        </div>
      </form>
    </dialog>
  );
}

export function ReadonlyMembersPanel(props: { memberError: string | null; members: DatabaseMember[]; principal: string }) {
  return (
    <section className="rounded-lg border border-line bg-paper shadow-sm">
      <div className="grid gap-2 border-b border-line px-4 py-4">
        <h2 className="text-lg font-semibold text-ink">Members</h2>
        <p className="text-sm leading-6 text-muted">Public database access is read-only for this principal.</p>
      </div>
      {props.memberError ? <div className="border-b border-line px-4 py-3 text-sm text-red-900">{props.memberError}</div> : null}
      <MemberTable
        busy={false}
        busyAction={null}
        members={props.members}
        principal={props.principal}
        readOnly
        onRevoke={() => {}}
        onRoleChange={() => {}}
      />
    </section>
  );
}

export function StatusPanel({ tone, message }: { tone: "error" | "info"; message: string }) {
  return <AdminNotice tone={tone} message={message} />;
}

export function DashboardTabs({
  activeTab,
  canManageListings,
  canManageSettings,
  canViewCyclesHistory,
  onChange
}: {
  activeTab: DashboardTab;
  canManageListings: boolean;
  canManageSettings: boolean;
  canViewCyclesHistory: boolean;
  onChange: (tab: DashboardTab) => void;
}) {
  return (
    <nav aria-label="Database dashboard sections" className="flex flex-wrap gap-2 border-b border-line">
      <DashboardTabButton active={activeTab === "access"} label="Access" onClick={() => onChange("access")} />
      {canManageListings ? <DashboardTabButton active={activeTab === "list"} label="List" onClick={() => onChange("list")} /> : null}
      {canManageListings ? <DashboardTabButton active={activeTab === "buyers"} label="Buyers" onClick={() => onChange("buyers")} /> : null}
      {canViewCyclesHistory ? <DashboardTabButton active={activeTab === "cycles-history"} label="Cycles History" onClick={() => onChange("cycles-history")} /> : null}
      {canManageSettings ? <DashboardTabButton active={activeTab === "settings"} label="Settings" onClick={() => onChange("settings")} /> : null}
    </nav>
  );
}

export function CyclesHistoryPanel(props: {
  authenticated: boolean;
  entries: DatabaseCycleEntry[];
  entriesError: string | null;
  entriesLoading: boolean;
  hasPreviousPage: boolean;
  nextCursor: string | null;
  pageIndex: number;
  pageSize: number;
  pendingError: string | null;
  pendingLoading: boolean;
  pendingPurchases: DatabaseCyclesPendingPurchase[];
  onNextPage: () => void;
  onPreviousPage: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <section className="min-w-0 rounded-lg border border-line bg-paper shadow-sm">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ink">Pending purchases</h2>
            <p className="mt-1 text-sm leading-6 text-muted">Owner, billing authority, and payer can inspect purchase operations.</p>
          </div>
          <ActionButton disabled={props.entriesLoading || props.pendingLoading} loading={props.pendingLoading} loadingLabel="Refreshing..." onClick={props.onRefresh} size="compact" variant="secondary">
            Refresh
          </ActionButton>
        </div>
        {!props.authenticated ? <PanelNotice tone="info" message="Login to view pending purchases." /> : null}
        {props.pendingError ? <PanelNotice tone="error" message={props.pendingError} /> : null}
        {props.pendingLoading ? <PanelNotice tone="info" message="Loading pending purchases..." /> : null}
        {!props.pendingLoading && props.authenticated && !props.pendingError && props.pendingPurchases.length === 0 ? <PanelNotice tone="info" message="No pending purchases." /> : null}
        {props.pendingPurchases.length > 0 ? <PendingPurchasesTable purchases={props.pendingPurchases} /> : null}
      </section>

      <section className="min-w-0 rounded-lg border border-line bg-paper shadow-sm">
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-ink">Ledger entries</h2>
            <p className="mt-1 text-sm leading-6 text-muted">Entries are shown in entry ID order. Reader and writer caller values come from the canister redaction policy.</p>
          </div>
          <p className="shrink-0 font-mono text-xs text-muted">Page {props.pageIndex + 1} / {props.pageSize} per page</p>
        </div>
        {props.entriesError ? <PanelNotice tone="error" message={props.entriesError} /> : null}
        {props.entriesLoading && props.entries.length === 0 ? <PanelNotice tone="info" message="Loading ledger entries..." /> : null}
        {!props.entriesLoading && !props.entriesError && props.entries.length === 0 ? <PanelNotice tone="info" message="No ledger entries." /> : null}
        {props.entries.length > 0 ? <LedgerEntriesTable entries={props.entries} /> : null}
        {props.entries.length > 0 || props.hasPreviousPage || props.nextCursor ? (
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">{props.nextCursor ? "More ledger entries are available." : "End of ledger entries."}</p>
            <div className="flex flex-wrap gap-2">
              <ActionButton disabled={props.entriesLoading || !props.hasPreviousPage} loading={false} loadingLabel="Loading..." onClick={props.onPreviousPage} size="compact" variant="secondary">
                Previous page
              </ActionButton>
              <ActionButton disabled={props.entriesLoading || !props.nextCursor} loading={props.entriesLoading} loadingLabel="Loading..." onClick={props.onNextPage} size="compact" variant="secondary">
                Next page
              </ActionButton>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function DashboardTabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  const activeClass = active ? "border-accent bg-white text-accent shadow-sm" : "border-transparent bg-transparent text-muted hover:border-line hover:bg-white hover:text-ink";
  return (
    <button aria-selected={active} className={`-mb-px rounded-t-lg border px-4 py-2 text-sm font-medium ${activeClass}`} role="tab" type="button" onClick={onClick}>
      {label}
    </button>
  );
}

function PendingPurchasesTable({ purchases }: { purchases: DatabaseCyclesPendingPurchase[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[960px] w-full text-left text-sm">
        <thead className="bg-white text-xs uppercase tracking-[0.12em] text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">Operation</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Required action</th>
            <th className="px-4 py-3 font-medium">Cycles</th>
            <th className="px-4 py-3 font-medium">Payment</th>
            <th className="px-4 py-3 font-medium">Ledger block</th>
            <th className="px-4 py-3 font-medium">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {purchases.map((purchase) => (
            <tr key={purchase.operationId}>
              <td className="px-4 py-3 font-mono text-xs text-ink">{purchase.operationId}</td>
              <td className="px-4 py-3 text-ink">{purchase.status}</td>
              <td className="px-4 py-3">
                <RequiredActionBadge action={purchase.requiredAction} />
              </td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatCycleString(purchase.amountCycles)}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatTokenAmountFromE8s(purchase.paymentAmountE8s)}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{purchase.ledgerBlockIndex ?? "-"}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatTimestamp(purchase.createdAtMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LedgerEntriesTable({ entries }: { entries: DatabaseCycleEntry[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[1040px] w-full text-left text-sm">
        <thead className="bg-white text-xs uppercase tracking-[0.12em] text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">Entry</th>
            <th className="px-4 py-3 font-medium">Kind</th>
            <th className="px-4 py-3 font-medium">Amount</th>
            <th className="px-4 py-3 font-medium">Balance after</th>
            <th className="px-4 py-3 font-medium">Caller</th>
            <th className="px-4 py-3 font-medium">Method</th>
            <th className="px-4 py-3 font-medium">Ledger block</th>
            <th className="px-4 py-3 font-medium">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {entries.map((entry) => (
            <tr key={entry.entryId}>
              <td className="px-4 py-3 font-mono text-xs text-ink">{entry.entryId}</td>
              <td className="px-4 py-3 text-ink">{entry.kind}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatCycleString(entry.amountCycles)}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatCycleString(entry.balanceAfterCycles)}</td>
              <td className="max-w-[220px] truncate px-4 py-3 font-mono text-xs text-ink" title={entry.caller}>{entry.caller}</td>
              <td className="px-4 py-3 text-ink">{entry.method ?? "-"}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{entry.ledgerBlockIndex ?? "-"}</td>
              <td className="px-4 py-3 font-mono text-xs text-ink">{formatTimestamp(entry.createdAtMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RequiredActionBadge({ action }: { action: string }) {
  const warning = action === "billing_authority_review";
  const toneClass = warning ? "border-amber-200 bg-amber-50 text-amber-900" : "border-line bg-white text-ink";
  return <span className={`inline-flex rounded-lg border px-2 py-1 text-xs font-medium ${toneClass}`}>{action}</span>;
}

function PanelNotice({ message, tone }: { message: string; tone: "error" | "info" }) {
  const toneClass = tone === "error" ? "text-red-900" : "text-muted";
  return <div className={`border-b border-line px-4 py-3 text-sm ${toneClass}`}>{message}</div>;
}

function GrantForm({ busy, busyAction, onGrant }: { busy: boolean; busyAction: BusyAction | null; onGrant: (principalText: string, role: DatabaseRole) => void }) {
  const [principalText, setPrincipalText] = useState("");
  const [role, setRole] = useState<DatabaseRole>("reader");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = principalText.trim();
    if (!trimmed) return;
    onGrant(trimmed, role);
    setPrincipalText("");
  }
  const trimmedPrincipal = principalText.trim();
  const grantBusy = busyAction?.kind === "grant";
  return (
    <form className="grid gap-3 border-b border-line p-4" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto]">
        <input className="rounded-lg border border-line px-3 py-2 font-mono text-sm" value={principalText} onChange={(event) => setPrincipalText(event.target.value)} placeholder="principal" />
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={role} onChange={(event) => setRole(databaseRoleFromValue(event.target.value))}>
          <option value="reader">reader</option>
          <option value="writer">writer</option>
          <option value="owner">owner</option>
        </select>
        <ActionButton disabled={busy} loading={grantBusy} loadingLabel="Granting..." type="submit" variant="primary">
          Grant
        </ActionButton>
      </div>
      <p className="text-xs text-muted">{trimmedPrincipal ? `This will grant ${role} access to principal ${trimmedPrincipal}.` : `Enter a principal to grant ${role} access.`}</p>
    </form>
  );
}

function ConfirmAclDialog(props: { action: PendingAclAction; busy: boolean; busyAction: BusyAction | null; onCancel: () => void; onConfirm: () => void }) {
  const { dialogRef, handleCancel } = useModalDialog(props.onCancel, props.busy);
  const confirmBusy =
    props.action.kind === "grant" && props.action.role
      ? isBusyGrant(props.busyAction, props.action.principalText, props.action.role)
      : isBusyRevoke(props.busyAction, props.action.principalText);
  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label="Confirm access change"
      className="fixed inset-0 z-50 m-0 hidden h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-ink/30 px-4 open:flex"
      onCancel={handleCancel}
    >
      <button aria-label="Close access confirmation dialog" className="absolute inset-0" disabled={props.busy} tabIndex={-1} type="button" onClick={props.onCancel} />
      <div className="relative z-10 w-full max-w-md rounded-lg border border-line bg-paper p-5 shadow-lg">
        <h3 className="text-lg font-semibold text-ink">{props.action.title}</h3>
        <p className="mt-3 text-sm leading-6 text-muted">{props.action.message}</p>
        <p className="mt-3 break-all rounded-lg border border-line bg-white px-3 py-2 font-mono text-xs text-ink">{principalDisplayName(props.action.principalText)}</p>
        <div className="mt-5 flex justify-end gap-2">
          <ActionButton disabled={props.busy} onClick={props.onCancel} variant="secondary">
            Cancel
          </ActionButton>
          <ActionButton disabled={props.busy} loading={confirmBusy} loadingLabel="Applying..." onClick={props.onConfirm} variant="danger">
            {props.action.confirmLabel}
          </ActionButton>
        </div>
      </div>
    </dialog>
  );
}

function AclQuickAction(props: { enabled: boolean; busy: boolean; actionBusy: boolean; enabledLabel: string; disabledLabel: string; onDisable: () => void; onEnable: () => void }) {
  return (
    <ActionButton disabled={props.busy} loading={props.actionBusy} loadingLabel={props.enabled ? "Disabling..." : "Enabling..."} onClick={props.enabled ? props.onDisable : props.onEnable} variant={props.enabled ? "secondary" : "primary"}>
      {props.enabled ? props.enabledLabel : props.disabledLabel}
    </ActionButton>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="mt-1 truncate font-mono text-xs text-ink" title={value}>
        {value}
      </div>
    </div>
  );
}

function SummaryActionLink({ ariaLabel, external = false, href, icon, label }: { ariaLabel?: string; external?: boolean; href: string; icon: ReactNode; label: string }) {
  const className =
    "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm font-medium text-ink no-underline hover:border-midLine hover:bg-paper";
  if (external) {
    return (
      <a aria-label={ariaLabel} className={className} href={href} rel="noreferrer" target="_blank">
        {icon}
        <span>{label}</span>
      </a>
    );
  }
  return (
    <Link aria-label={ariaLabel} className={className} href={href}>
      {icon}
      <span>{label}</span>
    </Link>
  );
}

function databaseStatusLabel(status: DatabaseSummary["status"] | undefined): string {
  if (!status) return "-";
  const labels: Record<DatabaseSummary["status"], string> = {
    pending: "Pending",
    active: "Active",
    deleted: "Deleted"
  };
  return labels[status];
}

function parseKinicInput(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{0,8})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const e8s = `${whole}${fraction.padEnd(8, "0")}`.replace(/^0+(?=\d)/, "");
  return BigInt(e8s) > 0n ? e8s : null;
}

function decimalFromE8s(value: string): string {
  if (!/^\d+$/.test(value)) return "1";
  const padded = value.padStart(9, "0");
  const whole = padded.slice(0, -8).replace(/^0+(?=\d)/, "");
  const fraction = padded.slice(-8).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function formatBytes(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 1024) return Number.isFinite(bytes) ? `${bytes} B` : value;
  const units = ["KB", "MB", "GB"];
  let current = bytes;
  let unitIndex = -1;
  while (current >= 1024 && unitIndex < units.length - 1) {
    current /= 1024;
    unitIndex += 1;
  }
  return `${current.toFixed(current >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function formatCycleString(value: string): string {
  if (!/^-?[0-9]+$/.test(value)) return value;
  return `${formatRawCycles(BigInt(value))} cycles`;
}

function formatTimestamp(value: string): string {
  if (!/^-?[0-9]+$/.test(value)) return value;
  const time = Number(value);
  if (!Number.isFinite(time)) return value;
  return new Date(time).toISOString();
}
