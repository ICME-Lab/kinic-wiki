"use client";

import type { Identity } from "@icp-sdk/core/agent";
import type { AuthClient } from "@icp-sdk/auth/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useAppNavigate, useAppSearchParams } from "@/lib/app-router";
import { toast } from "@/components/ui/toast";
import { connectedWalletPrincipal, useAppSession } from "../app-session-provider";
import { CreateDatabaseDialog } from "../create-database-dialog";
import { balanceCanFund, KinicFundingSourceSelector, useFundingSourceChoice } from "../kinic-funding-source-selector";
import { DatabaseBody, StatusPanel } from "../home-ui";
import { AdminContent } from "@/components/admin-shell";
import { ConnectAiCard } from "@/components/connect-ai-card";
import { HubClipImportBanner } from "@/components/hub-clip-import-banner";
import { MemoryOnboardingCard } from "@/components/memory-onboarding-card";
import { formatRawCycles, KINIC_LEDGER_FEE_E8S } from "@/lib/cycles";
import { parseKinicAmountE8sInput } from "@/lib/cycles-url";
import { KinicAfterApproveError, purchaseCyclesWithFundingSource, type KinicFundingSource } from "@/lib/kinic-wallet";
import { formatTokenAmountFromE8s } from "@/lib/kinic-amount";
import { parentFolderChain, withUniquePathSuffix } from "@/lib/memory-activation";
import { hrefForPath } from "@/lib/paths";
import {
  buildHubClipMarkdown,
  clearPendingHubClip,
  hubClipDisplayTitle,
  hubClipTargetPath,
  readPendingHubClip,
  type PendingHubClip
} from "@/lib/public-hub";
import type { CyclesBillingConfig, DatabaseSummary, InitialFreeDatabaseGrantStatus } from "@/lib/types";
import {
  createDatabaseAuthenticated,
  getCyclesBillingConfig,
  getInitialFreeDatabaseGrantStatus,
  listDatabasesAuthenticated,
  listDatabasesPublic,
  marketListEntitlements,
  mkdirNodeAuthenticated,
  readNode,
  writeNodeAuthenticated
} from "@/lib/vfs-client";
import { isNotFoundError } from "@/lib/wiki-helpers";
import type { DatabaseRow } from "../home-ui";

type LoadState = "idle" | "loading" | "ready" | "error";
type FundingProvider = "oisy" | "plug" | "ii";

const CREATE_DATABASE_REQUIRED_KINIC = "1";
const CREATE_DATABASE_REQUIRED_KINIC_LABEL = `${CREATE_DATABASE_REQUIRED_KINIC} KINIC`;

export function DashboardHomeClient() {
  const canisterId = import.meta.env.VITE_KINIC_WIKI_CANISTER_ID ?? "";
  const router = useAppNavigate();
  const searchParams = useAppSearchParams();
  const refreshSeqRef = useRef(0);
  const fundingToastKeyRef = useRef<string | null>(null);
  const {
    authClient,
    authError,
    authReady,
    identityLedgerBalance,
    identityLedgerBalanceError,
    identityLedgerBalanceLoading,
    login,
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
  const principalRef = useRef(principal);
  principalRef.current = principal;
  const [databases, setDatabases] = useState<DatabaseRow[]>([]);
  const [purchasedDatabaseIds, setPurchasedDatabaseIds] = useState<Set<string>>(() => new Set());
  const [cyclesConfig, setCyclesBillingConfig] = useState<CyclesBillingConfig | null>(null);
  const [freeGrantStatus, setFreeGrantStatus] = useState<InitialFreeDatabaseGrantStatus | null>(null);
  const [freeGrantError, setFreeGrantError] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [walletMessage, setWalletMessage] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newDatabaseName, setNewDatabaseName] = useState("");
  const [creating, setCreating] = useState(false);
  const [pendingHubClip, setPendingHubClip] = useState<PendingHubClip | null>(null);
  const [savingHubClip, setSavingHubClip] = useState(false);

  useEffect(() => {
    setPendingHubClip(readPendingHubClip());
  }, []);
  const fundingChoice = useFundingSourceChoice(wallet !== null, walletSessionReady);
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  const refreshDatabases = useCallback(
    async (client: AuthClient | null) => {
      const refreshSeq = (refreshSeqRef.current += 1);
      const isCurrentRefresh = () => refreshSeq === refreshSeqRef.current;
      if (!canisterId) {
        setError("VITE_KINIC_WIKI_CANISTER_ID is not configured.");
        setLoadState("error");
        return;
      }
      setLoadState("loading");
      setError(null);
      setPublicError(null);
      setWarning(null);
      setFreeGrantError(null);
      try {
        const identity = client?.getIdentity() ?? null;
        const [cyclesResult, freeGrantResult, publicResult, memberResult, entitlementResult] = await Promise.allSettled([
          getCyclesBillingConfig(canisterId),
          identity ? getInitialFreeDatabaseGrantStatus(canisterId, identity) : Promise.resolve<InitialFreeDatabaseGrantStatus | null>(null),
          listDatabasesPublic(canisterId),
          identity ? listDatabasesAuthenticated(canisterId, identity) : Promise.resolve<DatabaseSummary[]>([]),
          identity ? listPurchasedDatabaseIds(canisterId, identity) : Promise.resolve(new Set<string>())
        ]);
        if (!isCurrentRefresh()) return;
        setFreeGrantStatus(freeGrantResult.status === "fulfilled" ? freeGrantResult.value : null);
        if (freeGrantResult.status === "rejected") {
          setFreeGrantError(`Initial free database grant status unavailable: ${errorMessage(freeGrantResult.reason)}`);
          setCreateDialogOpen(false);
        } else {
          setFreeGrantError(null);
        }
        if (publicResult.status === "rejected" && memberResult.status === "rejected") {
          throw new Error(`${errorMessage(publicResult.reason)}; ${errorMessage(memberResult.reason)}`);
        }
        const publicDatabases = publicResult.status === "fulfilled" ? publicResult.value : [];
        const memberDatabases = memberResult.status === "fulfilled" ? memberResult.value : [];
        const nextDatabases = mergeDatabaseRows(memberDatabases, publicDatabases);
        const nextPurchasedDatabaseIds = entitlementResult.status === "fulfilled" ? entitlementResult.value : new Set<string>();
        setDatabases(nextDatabases);
        setPurchasedDatabaseIds(nextPurchasedDatabaseIds);
        setCyclesBillingConfig(cyclesResult.status === "fulfilled" ? cyclesResult.value : null);
        setPublicError(publicResult.status === "rejected" ? `Public database list unavailable: ${errorMessage(publicResult.reason)}` : null);
        setWarning(listWarning(memberResult, entitlementResult));
        setLoadState("ready");
      } catch (cause) {
        if (!isCurrentRefresh()) return;
        setError(errorMessage(cause));
        setLoadState("error");
      }
    },
    [canisterId]
  );

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const databaseRefreshClient = principal && authClient ? authClient : null;
      void refreshDatabases(databaseRefreshClient);
    });
    return () => {
      cancelled = true;
    };
  }, [authClient, authReady, principal, refreshDatabases]);

  useEffect(() => {
    setWalletControlsLocked(creating);
    return () => setWalletControlsLocked(false);
  }, [creating, setWalletControlsLocked]);

  useEffect(() => {
    if (principal) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setCyclesBillingConfig(null);
      setPurchasedDatabaseIds(new Set());
      setFreeGrantStatus(null);
      setFreeGrantError(null);
      setCreateDialogOpen(false);
      setNewDatabaseName("");
      setWalletMessage(null);
    });
    return () => {
      cancelled = true;
    };
  }, [principal]);

  const requiredFundingBalanceE8s = createDatabaseFundingRequiredBalanceE8s();
  const walletPaymentAvailable = balanceCanFund(walletBalance, requiredFundingBalanceE8s);
  const identityPaymentAvailable = balanceCanFund(identityLedgerBalance, requiredFundingBalanceE8s);
  const freeGrantAvailable = freeGrantStatus?.available === true;
  const fundingRequiredForCreate = freeGrantStatus?.available === false;
  const selectedFundingAvailable = fundingChoice.selected === "wallet" ? walletPaymentAvailable : identityPaymentAvailable;
  const selectedFundingLoading = fundingChoice.selected === "wallet" ? walletBalanceLoading : identityLedgerBalanceLoading;
  const selectedFundingBusy = fundingChoice.selected === "wallet" && walletBusyProvider !== null;

  async function createDatabase() {
    if (!authClient || !canisterId || !principal) return;
    const principalAtSubmit = principal;
    const identityAtSubmit = authClient.getIdentity();
    const submissionIsCurrent = () => principalRef.current === principalAtSubmit;
    const databaseNameInput = newDatabaseName.trim();
    const validationError = databaseNameError(databaseNameInput);
    if (validationError) {
      setError(validationError);
      setLoadState("error");
      return;
    }
    if (!freeGrantStatus || freeGrantError) return;
    const fundingModeAtSubmit = freeGrantStatus.available ? "free-grant" : "paid";
    let fundingAtSubmit:
      | { mode: "free-grant" }
      | { mode: "paid"; source: KinicFundingSource };
    if (fundingModeAtSubmit === "free-grant") {
      fundingAtSubmit = { mode: fundingModeAtSubmit };
    } else {
      if (fundingChoice.selected === "wallet") {
        if (walletBusyProvider !== null || !wallet || !walletPaymentAvailable) return;
        fundingAtSubmit = { mode: fundingModeAtSubmit, source: wallet };
      } else {
        if (!identityPaymentAvailable || identityLedgerBalanceLoading) return;
        fundingAtSubmit = { mode: fundingModeAtSubmit, source: { provider: "ii", identity: identityAtSubmit } };
      }
    }
    const fundingSourceIsCurrent = () => {
      if (fundingAtSubmit.mode === "free-grant") return submissionIsCurrent();
      if (fundingAtSubmit.source.provider === "ii") return submissionIsCurrent();
      const currentWallet = walletRef.current;
      return currentWallet !== null && currentWallet.provider === fundingAtSubmit.source.provider && connectedWalletPrincipal(currentWallet) === connectedWalletPrincipal(fundingAtSubmit.source);
    };
    setCreating(true);
    setError(null);
    setWalletMessage(null);
    let createdDatabaseId: string | null = null;
    try {
      const result = await createDatabaseAuthenticated(canisterId, identityAtSubmit, databaseNameInput);
      createdDatabaseId = result.database_id;
      if (!submissionIsCurrent()) return;
      setCreateDialogOpen(false);
      setNewDatabaseName("");
      const createdActive = result.initial_free_grant_applied || result.status === "active";
      if (createdActive) {
        setWalletMessage(
          result.initial_free_grant_applied
            ? "Database created with the initial free grant."
            : "Database created active."
        );
        await refreshDatabases(authClient);
        if (!submissionIsCurrent()) return;
        router.push(hrefForPath(canisterId, result.database_id, "/Knowledge"));
        return;
      }
      if (fundingAtSubmit.mode === "free-grant") {
        setWalletMessage("Database created pending. Fund it from Cycles before opening /Knowledge.");
        await refreshDatabases(authClient);
        return;
      }
      const paymentAmountE8s = createDatabasePurchaseAmountE8s();
      setWalletMessage(`Database created pending. Requesting ${fundingProviderLabel(fundingAtSubmit.source.provider)} approval for ${formatTokenAmountFromE8s(paymentAmountE8s)}.`);
      let purchaseResult: Awaited<ReturnType<typeof purchaseCyclesWithFundingSource>> | null = null;
      let purchaseError: unknown = null;
      try {
        purchaseResult = await purchaseCyclesWithFundingSource({ canisterId, databaseId: result.database_id, paymentAmountE8s }, fundingAtSubmit.source);
      } catch (cause) {
        purchaseError = cause;
      }
      try {
        if (fundingAtSubmit.source.provider === "ii") await refreshIdentityLedgerBalanceFor(fundingAtSubmit.source.identity, principalAtSubmit);
        else await refreshWalletBalance(fundingAtSubmit.source);
      } catch {
        // Preserve the original purchase error when a balance refresh also fails.
      }
      if (purchaseError !== null) throw purchaseError;
      if (!purchaseResult || !submissionIsCurrent() || !fundingSourceIsCurrent()) return;
      setWalletMessage(
        `${fundingProviderLabel(fundingAtSubmit.source.provider)} purchased cycles ${purchaseResult.purchasedCycles}; paid ${formatTokenAmountFromE8s(purchaseResult.paymentAmountE8s)}; database activation can complete.`
      );
      await refreshDatabases(authClient);
      if (!submissionIsCurrent() || !fundingSourceIsCurrent()) return;
      router.push(hrefForPath(canisterId, result.database_id, "/Knowledge"));
    } catch (cause) {
      if (!submissionIsCurrent() || !fundingSourceIsCurrent()) return;
      if (createdDatabaseId) {
        await refreshDatabases(authClient);
        if (!submissionIsCurrent()) return;
        setError(createDatabasePurchaseFailureMessage(createdDatabaseId, cause));
        setWalletMessage(null);
      } else {
        const message = errorMessage(cause);
        setError(message);
        setLoadState("error");
      }
    } finally {
      setCreating(false);
    }
  }

  const myDatabases = databases.filter((database) => database.member && !purchasedDatabaseIds.has(database.databaseId));
  const purchasedDatabases = databases.filter((database) => database.member && purchasedDatabaseIds.has(database.databaseId));
  const publicDatabases = databases.filter((database) => !database.member && database.publicReadable);
  const trimmedDatabaseName = newDatabaseName.trim();
  const databaseNameValidationError = databaseNameError(trimmedDatabaseName);
  const createUnavailable =
    !principal ||
    loadState === "loading" ||
    freeGrantStatus === null ||
    freeGrantError !== null ||
    (fundingRequiredForCreate && selectedFundingBusy);
  const createDisabled =
    creating ||
    createUnavailable ||
    (fundingRequiredForCreate && selectedFundingLoading) ||
    (fundingRequiredForCreate && !selectedFundingAvailable) ||
    databaseNameValidationError !== null;
  const createButtonLabel = databaseCreateButtonLabel({
    creating,
    iiConnected: Boolean(principal),
    loading: loadState === "loading"
  });
  const fundingSuccessMessage = dashboardFundingSuccessMessage(searchParams);
  const fundingToastKey = searchParams.toString();
  useEffect(() => {
    if (!fundingSuccessMessage || fundingToastKeyRef.current === fundingToastKey) return;
    fundingToastKeyRef.current = fundingToastKey;
    toast.success(fundingSuccessMessage);
    router.replace("/dashboard");
  }, [fundingSuccessMessage, fundingToastKey, router]);
  const createDatabaseAction = (
    <button
      className="inline-flex items-center justify-center gap-2 rounded-lg border border-action bg-action px-3 py-2 text-sm font-bold text-onAction hover:border-actionHover hover:bg-actionHover disabled:cursor-not-allowed disabled:opacity-60"
      // Signed out, the label promises a connection, so the button must perform it instead of sitting disabled.
      disabled={principal ? creating || createUnavailable : !authReady}
      type="button"
      onClick={() => {
        if (!principal) {
          void login();
          return;
        }
        fundingChoice.reset();
        setCreateDialogOpen(true);
      }}
    >
      <Plus aria-hidden size={15} />
      <span>{createButtonLabel}</span>
    </button>
  );

  async function quickCreateFreeMemory() {
    if (!authClient || !canisterId || !principal || creating || !freeGrantAvailable) return;
    const identity = authClient.getIdentity();
    const principalAtSubmit = principal;
    setCreating(true);
    setError(null);
    setWalletMessage(null);
    try {
      const result = await createDatabaseAuthenticated(canisterId, identity, "My Memory");
      if (principalRef.current !== principalAtSubmit) return;
      if (result.initial_free_grant_applied || result.status === "active") {
        toast.success("Your free My Memory workspace is ready.");
        await refreshDatabases(authClient);
        if (principalRef.current !== principalAtSubmit) return;
        router.push(hrefForPath(canisterId, result.database_id, "/Knowledge", undefined, "source-capture"));
        return;
      }
      setWalletMessage("Database created pending. Fund it from Cycles before opening /Knowledge.");
      await refreshDatabases(authClient);
    } catch (cause) {
      if (principalRef.current !== principalAtSubmit) return;
      setError(errorMessage(cause));
      setLoadState("error");
    } finally {
      setCreating(false);
    }
  }

  const writableMyDatabases = myDatabases.filter(
    (database) => (database.role === "owner" || database.role === "writer") && database.status === "active"
  );
  const hasPendingMyDatabase = myDatabases.some(
    (database) => (database.role === "owner" || database.role === "writer") && database.status === "pending"
  );

  async function persistPendingHubClip(identity: Identity, targetDatabaseId: string, clip: PendingHubClip): Promise<string> {
    const preferredPath = hubClipTargetPath(clip.nodePath, clip.databaseId);
    let targetPath: string | null = null;
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const candidate = withUniquePathSuffix(preferredPath, attempt);
      let existing = null;
      try {
        existing = await readNode(canisterId, targetDatabaseId, candidate, identity);
      } catch (cause) {
        if (!isNotFoundError(cause)) throw cause;
      }
      if (!existing) {
        targetPath = candidate;
        break;
      }
    }
    if (!targetPath) {
      throw new Error("Too many duplicate clips. Clean up /Knowledge/hub-clips first.");
    }
    for (const folder of parentFolderChain(targetPath)) {
      await mkdirNodeAuthenticated(canisterId, identity, { databaseId: targetDatabaseId, path: folder });
    }
    await writeNodeAuthenticated(canisterId, identity, {
      databaseId: targetDatabaseId,
      path: targetPath,
      kind: "file",
      content: buildHubClipMarkdown(clip),
      metadataJson: JSON.stringify({
        kind: "knowledge",
        hub_clip: true,
        source_database_id: clip.databaseId,
        source_path: clip.nodePath
      }),
      expectedEtag: null
    });
    return targetPath;
  }

  async function saveClipToDatabase(targetDatabaseId: string) {
    if (!authClient || !canisterId || !principal || !pendingHubClip || savingHubClip) return;
    const identity = authClient.getIdentity();
    const principalAtSubmit = principal;
    const clipToSave = pendingHubClip;
    setSavingHubClip(true);
    setError(null);
    try {
      const savedPath = await persistPendingHubClip(identity, targetDatabaseId, clipToSave);
      if (principalRef.current !== principalAtSubmit) return;
      clearPendingHubClip();
      setPendingHubClip(null);
      toast.success(`Saved "${hubClipDisplayTitle(clipToSave.nodePath)}" to your memory.`);
      router.push(hrefForPath(canisterId, targetDatabaseId, savedPath));
    } catch (cause) {
      if (principalRef.current !== principalAtSubmit) return;
      setError(errorMessage(cause));
    } finally {
      if (principalRef.current === principalAtSubmit) setSavingHubClip(false);
    }
  }

  async function quickCreateAndSaveClip() {
    if (!authClient || !canisterId || !principal || !pendingHubClip || creating || savingHubClip || !freeGrantAvailable) return;
    const identity = authClient.getIdentity();
    const principalAtSubmit = principal;
    const clipToSave = pendingHubClip;
    let createdDatabaseId: string | null = null;
    setSavingHubClip(true);
    setCreating(true);
    setError(null);
    setWalletMessage(null);
    try {
      const result = await createDatabaseAuthenticated(canisterId, identity, "My Memory");
      createdDatabaseId = result.database_id;
      if (principalRef.current !== principalAtSubmit) return;
      if (result.initial_free_grant_applied || result.status === "active") {
        const savedPath = await persistPendingHubClip(identity, result.database_id, clipToSave);
        if (principalRef.current !== principalAtSubmit) return;
        clearPendingHubClip();
        setPendingHubClip(null);
        toast.success(`Created My Memory and saved "${hubClipDisplayTitle(clipToSave.nodePath)}".`);
        await refreshDatabases(authClient);
        if (principalRef.current !== principalAtSubmit) return;
        router.push(hrefForPath(canisterId, result.database_id, savedPath));
        return;
      }
      setWalletMessage("Database created pending. Fund it from Cycles before opening /Knowledge.");
      await refreshDatabases(authClient);
    } catch (cause) {
      if (principalRef.current !== principalAtSubmit) return;
      if (createdDatabaseId) {
        await refreshDatabases(authClient);
        if (principalRef.current !== principalAtSubmit) return;
        setError(`My Memory was created, but saving failed: ${errorMessage(cause)}. Click "Save to My Memory" to retry.`);
      } else {
        setError(errorMessage(cause));
      }
    } finally {
      if (principalRef.current === principalAtSubmit) {
        setSavingHubClip(false);
        setCreating(false);
      }
    }
  }

  return (
    <AdminContent>
        {pendingHubClip ? (
          <HubClipImportBanner
            authReady={authReady}
            clip={pendingHubClip}
            freeGrantAvailable={freeGrantAvailable}
            hasPendingDatabase={hasPendingMyDatabase}
            loading={loadState === "loading"}
            principal={principal}
            saving={savingHubClip}
            writableDatabases={writableMyDatabases}
            onDismiss={() => {
              clearPendingHubClip();
              setPendingHubClip(null);
            }}
            onLogin={() => void login()}
            onQuickCreateAndSave={() => void quickCreateAndSaveClip()}
            onSaveToDatabase={(databaseId) => void saveClipToDatabase(databaseId)}
          />
        ) : null}
        {authError ? <StatusPanel tone="error" message={authError} /> : null}
        {error ? <StatusPanel tone="error" message={error} /> : null}
        {fundingChoice.selected === "wallet" && walletBalanceError ? <StatusPanel tone="error" message={walletBalanceError} /> : null}
        {fundingChoice.selected === "ii" && identityLedgerBalanceError ? <StatusPanel tone="error" message={identityLedgerBalanceError} /> : null}
        {warning ? <StatusPanel tone="info" message={warning} /> : null}
        {freeGrantError ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <StatusPanel tone="error" message={freeGrantError} />
            </div>
            <button
              className="self-start rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:border-accent disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
              disabled={!authClient || loadState === "loading"}
              type="button"
              onClick={() => {
                if (!authClient) return;
                void refreshDatabases(authClient);
              }}
            >
              Retry free grant check
            </button>
          </div>
        ) : null}
        {walletMessage ? <StatusPanel tone="info" message={walletMessage} /> : null}
        <CreateDatabaseDialog
          createDisabled={createDisabled}
          createLabel={freeGrantAvailable ? "Create" : `Create with ${fundingProviderLabel(fundingChoice.selected === "ii" ? "ii" : wallet?.provider ?? "oisy")}`}
          creating={creating}
          databaseName={newDatabaseName}
          fundingRequired={fundingRequiredForCreate}
          fundingSourceContent={
            <KinicFundingSourceSelector
              identityAccount={{
                available: Boolean(principal),
                balance: identityLedgerBalance,
                balanceError: identityLedgerBalanceError,
                balanceLoading: identityLedgerBalanceLoading,
                label: "Internet Identity",
                principal,
                refreshDisabled: !principal || identityLedgerBalanceLoading || creating,
                onRefresh: () => void refreshIdentityLedgerBalance()
              }}
              onSelect={fundingChoice.select}
              requiredBalanceE8s={requiredFundingBalanceE8s}
              requiredBalanceLabel={CREATE_DATABASE_REQUIRED_KINIC_LABEL}
              selected={fundingChoice.selected}
              selectionDisabled={creating}
              walletAccount={{
                available: Boolean(wallet),
                balance: walletBalance,
                balanceError: walletBalanceError,
                balanceLoading: walletBalanceLoading,
                label: wallet ? fundingProviderLabel(wallet.provider) : "OISY / Plug",
                principal: wallet ? connectedWalletPrincipal(wallet) : null,
                refreshDisabled: !wallet || walletBusyProvider !== null || walletBalanceLoading || creating,
                onRefresh: () => {
                  if (wallet) void refreshWalletBalance(wallet);
                }
              }}
            />
          }
          open={createDialogOpen}
          requiredBalanceLabel={freeGrantAvailable ? formatFreeGrantCycles(freeGrantStatus?.grantCycles ?? "0") : CREATE_DATABASE_REQUIRED_KINIC_LABEL}
          validationError={databaseNameValidationError}
          onCancel={() => {
            if (creating) return;
            setCreateDialogOpen(false);
            setNewDatabaseName("");
          }}
          onChange={setNewDatabaseName}
          onSubmit={() => void createDatabase()}
        />

        {principal ? (
          <div className="grid min-w-0 grid-cols-1 gap-5">
            {loadState === "ready" && myDatabases.length === 0 && !pendingHubClip ? (
              <MemoryOnboardingCard
                creating={creating}
                disabled={createUnavailable}
                freeGrantAvailable={freeGrantAvailable}
                onOpenCustomCreate={() => {
                  fundingChoice.reset();
                  setCreateDialogOpen(true);
                }}
                onQuickCreateFreeMemory={() => void quickCreateFreeMemory()}
              />
            ) : null}
            <ConnectAiCard defaultCollapsed={myDatabases.length > 0} key={myDatabases.length > 0 ? "has-memories" : "no-memories"} />
            <DatabaseBody
              createDatabaseAction={createDatabaseAction}
              cyclesConfig={cyclesConfig}
              loading={loadState === "loading"}
              myDatabases={myDatabases}
              principal={principal}
              publicDatabases={publicDatabases}
              publicError={publicError}
              purchasedDatabases={purchasedDatabases}
            />
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-5">
            <ConnectAiCard />
            <section className="min-w-0 overflow-hidden rounded-lg border border-line bg-paper shadow-sm">
              <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-ink">Public databases</h2>
                  <p className="mt-1 text-xs leading-5 text-muted">Browse public knowledge without signing in, or sign in with your passkey / Internet Identity to create your free personal memory.</p>
                </div>
                <div className="shrink-0">{createDatabaseAction}</div>
              </div>
              <DatabaseBody createDatabaseAction={createDatabaseAction} cyclesConfig={cyclesConfig} loading={loadState === "loading"} myDatabases={myDatabases} principal={principal} publicDatabases={publicDatabases} publicError={publicError} purchasedDatabases={purchasedDatabases} />
            </section>
          </div>
        )}
    </AdminContent>
  );
}


function mergeDatabaseRows(memberDatabases: DatabaseSummary[], publicDatabases: DatabaseSummary[]): DatabaseRow[] {
  const publicIds = new Set(publicDatabases.map((database) => database.databaseId));
  const rows = new Map<string, DatabaseRow>();
  for (const database of publicDatabases) {
    rows.set(database.databaseId, { ...database, member: false, publicReadable: true });
  }
  for (const database of memberDatabases) {
    rows.set(database.databaseId, { ...database, member: true, publicReadable: publicIds.has(database.databaseId) });
  }
  return [...rows.values()].sort((left, right) => left.databaseId.localeCompare(right.databaseId));
}

async function listPurchasedDatabaseIds(canisterId: string, identity: Identity): Promise<Set<string>> {
  const ids = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await marketListEntitlements(canisterId, identity, cursor, 100);
    for (const entitlement of page.entitlements) ids.add(entitlement.databaseId);
    cursor = page.nextCursor;
  } while (cursor);
  return ids;
}

function listWarning(memberResult: PromiseSettledResult<DatabaseSummary[]>, entitlementResult: PromiseSettledResult<Set<string>>): string | null {
  const messages: string[] = [];
  if (memberResult.status === "rejected") messages.push(`Member database list unavailable: ${errorMessage(memberResult.reason)}`);
  if (entitlementResult.status === "rejected") messages.push(`Purchased database list unavailable: ${errorMessage(entitlementResult.reason)}`);
  return messages.length > 0 ? messages.join(" ") : null;
}

function createDatabasePurchaseAmountE8s(): bigint {
  return createDatabaseFundingRequiredBalanceE8s() - KINIC_LEDGER_FEE_E8S * 2n;
}

function createDatabaseFundingRequiredBalanceE8s(): bigint {
  const parsed = parseKinicAmountE8sInput(CREATE_DATABASE_REQUIRED_KINIC);
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

function fundingProviderLabel(provider: FundingProvider): string {
  if (provider === "oisy") return "OISY";
  if (provider === "plug") return "Plug";
  return "Internet Identity";
}

function createDatabasePurchaseFailureMessage(databaseId: string, cause: unknown): string {
  if (cause instanceof KinicAfterApproveError) {
    return `Database ${databaseId} was created pending, but KINIC approval did not activate it because purchase_database_cycles failed: ${cause.causeMessage}. Approval may remain usable until expiry; retry cycles purchase for the same database from Cycles.`;
  }
  return `Database ${databaseId} was created pending, but initial cycles purchase did not complete: ${errorMessage(cause)}. Retry cycles purchase for the same database from Cycles.`;
}

function formatFreeGrantCycles(value: string): string {
  if (!/^\d+$/.test(value)) return "0 cycles";
  return `${formatRawCycles(BigInt(value))} cycles`;
}

function databaseCreateButtonLabel({
  creating,
  iiConnected,
  loading
}: {
  creating: boolean;
  iiConnected: boolean;
  loading: boolean;
}): string {
  if (creating) return "Creating...";
  if (!iiConnected) return "Connect Internet Identity";
  if (loading) return "Loading databases...";
  return "Create database";
}

function dashboardFundingSuccessMessage(params: { get(name: string): string | null }): string | null {
  if (params.get("funding") !== "success") return null;
  const databaseId = params.get("database_id") ?? "";
  const provider = params.get("provider") ?? "";
  const kinic = params.get("kinic") ?? "";
  const cycles = params.get("cycles") ?? "";
  if (!/^[a-zA-Z0-9_-]+$/.test(databaseId)) return null;
  if (!isFundingProvider(provider)) return null;
  if (!/^(?:<0\.001|[0-9]+\.[0-9]{3}) KINIC$/.test(kinic)) return null;
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(cycles)) return null;
  const verb = provider === "ii" ? "funded" : "purchased";
  return `${fundingProviderLabel(provider)} ${verb} ${cycles} cycles for ${databaseId}; paid ${kinic}.`;
}

function isFundingProvider(provider: string): provider is FundingProvider {
  return provider === "oisy" || provider === "plug" || provider === "ii";
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Unexpected error";
}

function databaseNameError(databaseName: string): string | null {
  if (databaseName.length === 0) return "Database name is required.";
  if ([...databaseName].length > 80) return "Database name must be 1..80 characters.";
  const containsControlCharacter = [...databaseName].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
  return containsControlCharacter ? "Database name may not contain control characters." : null;
}
