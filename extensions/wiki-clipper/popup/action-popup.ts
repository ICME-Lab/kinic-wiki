// Where: extensions/vault-autofill/popup/popup.ts
// What: Interactive popup UI for Kinic Vault Chrome extension (auth, autofill, CRUD, generator, settings).
// Why: Run Internet Identity login directly from user click activation and keep secrets out of persistent storage.
import {
  matchesOrigin,
  normalizeDomain
} from "@kinic/vault-crypto/credential";
import { isWebOriginFillable } from "../src/vault/form-detector.ts";
import { RUNTIME_CONFIG } from "../src/vault/runtime-config.ts";
import { AUTOFILL_ORIGINS } from "../src/vault/autofill-registration.ts";
import {
  DEFAULT_EXTENSION_SETTINGS,
  type DecryptedItemView,
  type DecryptedLoginEntry,
  type ItemCategoryFilter,
  type VaultEngineState,
  type VaultExtensionSettings,
  type VaultLoginMatch,
  type VaultItemSummary
} from "../src/vault/types.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const chrome: any;
/* eslint-enable @typescript-eslint/no-explicit-any */

type PopupTab = "vault" | "settings";

type EditableLoginDraft = {
  url: string;
  username: string;
  password: string;
  revealed: boolean;
};

let state: VaultEngineState | null = null;
let settings: VaultExtensionSettings = { ...DEFAULT_EXTENSION_SETTINGS };
let activeTabUrl = "";
let activeTabTitle = "";
let currentFilter: ItemCategoryFilter = "all";
let searchQuery = "";
let detailItem: DecryptedItemView | null = null;
let detailLoginTarget: VaultLoginMatch | null = null;
let editingItem: DecryptedItemView | null = null;
let editorLogins: EditableLoginDraft[] = [];
let detailRevealedIndices = new Set<number>();
let detailSecretRevealed = false;
let toastTimer: number | null = null;
let deleteConfirmTimer: number | null = null;
let deleteConfirmArmed = false;
let listRequestSeq = 0;
let detailRequestSeq = 0;

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
};

const FRIENDLY_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Sign in to Kinic Vault first.",
  VAULT_LOCKED: "Unlock your Vault and try again.",
  ITEM_CHANGED: "This item was updated elsewhere. Refresh and try again.",
  CREDENTIAL_DOMAIN_MISMATCH: "This login belongs to a different site.",
  READ_ONLY_VAULT: "This Vault is read-only.",
  NO_ACTIVE_TAB: "No active browser tab found.",
  ORIGIN_NOT_FILLABLE: "Autofill is not available on this page."
};

function formatSwError(raw: unknown): string {
  const message = typeof raw === "string" ? raw.trim() : "";
  if (!message) return "Request failed.";
  if (FRIENDLY_ERROR_MESSAGES[message]) return FRIENDLY_ERROR_MESSAGES[message];
  for (const [code, friendly] of Object.entries(FRIENDLY_ERROR_MESSAGES)) {
    if (message.includes(code)) return friendly;
  }
  return message;
}

function formatItemKindLabel(kind: string, mime?: string): string {
  if (kind === "credential") return "Login";
  if (mime === "application/vnd.kinic.passphrase+json") return "Passphrase";
  if (kind === "secret" || kind === "env" || mime === "text/x-dotenv") return "Env / Secrets";
  if (kind === "note") return "Secure note";
  return "Item";
}

async function sendSw<T>(message: Record<string, unknown>): Promise<T> {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(formatSwError(response?.error));
  }
  return response.result as T;
}

function showToast(message: string): void {
  const toast = el("toast");
  toast.textContent = message;
  toast.hidden = false;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 2200);
}

async function copyText(text: string, label: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  showToast(`${label} copied`);
}

function setRootView(mode: "loading" | "signed-out" | "locked" | "unlocked"): void {
  el("view-loading").hidden = mode !== "loading";
  el("view-signed-out").hidden = mode !== "signed-out";
  el("view-locked").hidden = mode !== "locked";
  el("view-unlocked").hidden = mode !== "unlocked";
  const lockBtn = document.getElementById("btn-lock");
  if (lockBtn) lockBtn.hidden = mode !== "unlocked";
}

const SVG_COPY = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
const SVG_EYE = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>`;
const SVG_TRASH = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`;

function makeIconButton(
  svg: string,
  label: string,
  onClick: () => void,
  extraClass = ""
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = extraClass ? `icon-btn ${extraClass}` : "icon-btn";
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.title = label;
  btn.innerHTML = svg;
  btn.addEventListener("click", onClick);
  return btn;
}

function resetDeleteConfirmation(): void {
  deleteConfirmArmed = false;
  if (deleteConfirmTimer !== null) {
    window.clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = null;
  }
  const btn = document.getElementById("btn-detail-delete");
  if (btn) {
    btn.classList.remove("armed");
    btn.setAttribute("aria-label", "Delete");
    btn.title = "Delete";
  }
}

function setVaultSubScreen(screen: "list" | "detail" | "editor"): void {
  el("vault-list-screen").hidden = screen !== "list";
  el("vault-detail-screen").hidden = screen !== "detail";
  el("vault-editor-screen").hidden = screen !== "editor";
  if (screen !== "detail") {
    resetDeleteConfirmation();
  }
}

function clearSensitiveUiState(): void {
  detailRequestSeq++;
  listRequestSeq++;
  resetDeleteConfirmation();
  detailItem = null;
  detailLoginTarget = null;
  editingItem = null;
  editorLogins = [];
  detailRevealedIndices = new Set();

  const detailContent = document.getElementById("detail-content");
  if (detailContent) detailContent.innerHTML = "";
  const matchesList = document.getElementById("matches-list");
  if (matchesList) matchesList.innerHTML = "";
  const itemsList = document.getElementById("items-list");
  if (itemsList) itemsList.innerHTML = "";
  const loginsList = document.getElementById("ed-logins-list");
  if (loginsList) loginsList.innerHTML = "";

  for (const id of ["ed-title", "ed-urls", "ed-notes"]) {
    const input = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    if (input) input.value = "";
  }
  const favInput = document.getElementById("ed-favorite") as HTMLInputElement | null;
  if (favInput) favInput.checked = false;
  const editorError = document.getElementById("editor-error");
  if (editorError) {
    editorError.hidden = true;
    editorError.textContent = "";
  }

  setVaultSubScreen("list");
}

function switchMainTab(tab: PopupTab): void {
  if (tab !== "vault") {
    resetDeleteConfirmation();
  }
  el("panel-vault").hidden = tab !== "vault";
  el("panel-settings").hidden = tab !== "settings";
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".nav-btn[data-tab]")) {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  }
}

function renderVaultSelectors(): void {
  const vaults = state?.vaults ?? [];
  const selectedId =
    state?.activeVaultIdHex ||
    settings.selectedVaultIdHex ||
    vaults[0]?.idHex ||
    "";

  const populate = (select: HTMLSelectElement) => {
    select.innerHTML = "";
    for (const v of vaults) {
      const opt = document.createElement("option");
      opt.value = v.idHex;
      opt.textContent = v.isOwned ? v.name : `${v.name} (${v.role})`;
      opt.selected = v.idHex === selectedId;
      select.appendChild(opt);
    }
  };

  populate(el<HTMLSelectElement>("locked-vault-select"));
  populate(el<HTMLSelectElement>("settings-vault-select"));

  el("locked-vault-picker").hidden = vaults.length <= 1;
  el("btn-unlock").hidden = vaults.length === 0;
  el("btn-create-first-vault").hidden = vaults.length > 0;
}

// Website access is an optional permission; the autofill script runs only after it is granted.
let websiteAccess = false;
const AUTOFILL_PERMISSIONS = { origins: [...AUTOFILL_ORIGINS] };

async function refreshWebsiteAccess(): Promise<void> {
  try {
    websiteAccess = await chrome.permissions.contains({ origins: ["https://*/*"] });
  } catch {
    websiteAccess = false;
  }
}

function renderWebsiteAccess(): void {
  el("settings-autofill-status").textContent = websiteAccess ? "On" : "Off";
  el("settings-autofill-hint").hidden = websiteAccess;
  el("btn-settings-autofill").textContent = websiteAccess
    ? "Turn off website access"
    : "Allow website access";
  el<HTMLInputElement>("settings-inline").disabled = !websiteAccess;
  el<HTMLInputElement>("settings-save-banner").disabled = !websiteAccess;
}

function renderSettingsControls(): void {
  el<HTMLSelectElement>("settings-autolock").value = String(
    settings.autoLockMinutes
  );
  el<HTMLInputElement>("settings-inline").checked = settings.inlineTriggerEnabled;
  el<HTMLInputElement>("settings-save-banner").checked =
    settings.saveBannerEnabled;
  el("settings-principal").textContent = state?.principal ?? "—";
  renderWebsiteAccess();
  renderVaultSelectors();
}

function createItemCard(
  item: VaultItemSummary,
  suggestedLogin?: VaultLoginMatch
): HTMLElement {
  const card = document.createElement("div");
  card.className = suggestedLogin ? "item-card suggested" : "item-card";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = (item.title.trim()[0] || "K").toUpperCase();

  const meta = document.createElement("div");
  meta.className = "item-meta";

  const titleRow = document.createElement("div");
  titleRow.className = "item-title-row";
  const titleEl = document.createElement("span");
  titleEl.className = "item-title";
  titleEl.textContent = item.title;
  titleRow.appendChild(titleEl);

  if (item.favorite) {
    const star = document.createElement("span");
    star.textContent = "★";
    star.style.color = "#f59e0b";
    titleRow.appendChild(star);
  }

  const sub = document.createElement("div");
  sub.className = "item-sub";
  sub.textContent =
    item.username ||
    item.domains[0] ||
    formatItemKindLabel(item.kind, item.mime);

  meta.append(titleRow, sub);

  const actions = document.createElement("div");
  actions.className = "item-actions";

  if (item.kind === "credential") {
    if (suggestedLogin && isWebOriginFillable(activeTabUrl)) {
      const targetOrigin = new URL(activeTabUrl).origin;
      const fillBtn = document.createElement("button");
      fillBtn.className = "chip-btn primary";
      fillBtn.type = "button";
      fillBtn.textContent = "Fill";
      fillBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void handleFillItem(item.objectIdHex, targetOrigin, { login: suggestedLogin });
      });
      actions.appendChild(fillBtn);
    } else if (!suggestedLogin) {
      const pwBtn = document.createElement("button");
      pwBtn.className = "chip-btn";
      pwBtn.type = "button";
      pwBtn.textContent = "Pass";
      pwBtn.title = "Copy password";
      pwBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void handleQuickCopyPassword(item.objectIdHex);
      });
      actions.appendChild(pwBtn);
    }
  }

  card.append(avatar, meta, actions);
  card.addEventListener("click", () => {
    void openDetail(item.objectIdHex, suggestedLogin);
  });
  return card;
}

async function refreshItemList(): Promise<void> {
  const seq = ++listRequestSeq;
  const result = await sendSw<{
    matches: VaultLoginMatch[];
    items: VaultItemSummary[];
    domain: string | null;
  }>({
    type: "list-items",
    url: activeTabUrl,
    query: searchQuery,
    filter: currentFilter
  });
  if (seq !== listRequestSeq) return;

  const showMatches =
    !searchQuery.trim() &&
    (currentFilter === "all" || currentFilter === "logins") &&
    result.matches.length > 0 &&
    Boolean(result.domain);

  el("matches-section").hidden = !showMatches;
  const matchesList = el("matches-list");
  matchesList.innerHTML = "";
  if (showMatches && result.domain) {
    el("matches-domain").textContent = result.domain;
    for (const item of result.matches) {
      matchesList.appendChild(createItemCard(item, item));
    }
  }

  const suggestedIds = new Set(
    showMatches ? result.matches.map((match) => match.objectIdHex) : []
  );
  const remainingItems = showMatches
    ? result.items.filter((item) => !suggestedIds.has(item.objectIdHex))
    : result.items;

  const itemsList = el("items-list");
  itemsList.innerHTML = "";
  el("items-count").textContent = String(remainingItems.length);
  el("items-empty").hidden = remainingItems.length > 0 || showMatches;
  for (const item of remainingItems) {
    itemsList.appendChild(createItemCard(item));
  }
}

async function handleFillItem(
  objectIdHex: string,
  expectedOrigin: string,
  { allowCrossDomain = false, login }: { allowCrossDomain?: boolean; login?: VaultLoginMatch } = {}
): Promise<void> {
  try {
    await sendSw({
      type: "fill-active-tab",
      objectIdHex,
      expectedOrigin,
      confirmedOrigin: allowCrossDomain ? expectedOrigin : undefined,
      revision: login?.revision,
      loginIndex: login?.loginIndex
    });
    showToast("Login filled");
    window.setTimeout(() => window.close(), 650);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Autofill failed");
  }
}

async function handleQuickCopyPassword(objectIdHex: string): Promise<void> {
  try {
    const item = await sendSw<DecryptedItemView>({
      type: "read-item",
      objectIdHex
    });
    if (!item.password) {
      showToast("No password stored");
      return;
    }
    await copyText(item.password, "Password");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not read item");
  }
}

async function openDetail(
  objectIdHex: string,
  loginTarget?: VaultLoginMatch
): Promise<void> {
  const seq = ++detailRequestSeq;
  try {
    const loaded = await sendSw<DecryptedItemView>({
      type: "read-item",
      objectIdHex
    });
    if (seq !== detailRequestSeq || !state?.isUnlocked) return;
    detailItem = loaded;
    detailLoginTarget = loginTarget ?? null;
    detailRevealedIndices = new Set();
    detailSecretRevealed = false;
    renderDetail();
    setVaultSubScreen("detail");
  } catch (error) {
    if (seq !== detailRequestSeq) return;
    showToast(error instanceof Error ? error.message : "Failed to open item");
  }
}

function renderDetail(): void {
  resetDeleteConfirmation();
  const item = detailItem;
  if (!item) return;

  const canWrite = Boolean(state?.activeVaultCanWrite);
  el("btn-detail-edit").hidden = !canWrite || item.summary.kind !== "credential";
  el("btn-detail-delete").hidden = !canWrite;

  const container = el("detail-content");
  container.innerHTML = "";

  const headerCard = document.createElement("div");
  headerCard.className = "detail-card";

  const hdr = document.createElement("div");
  hdr.className = "detail-header";
  const av = document.createElement("div");
  av.className = "avatar";
  av.textContent = (item.label[0] || "K").toUpperCase();
  const titleWrap = document.createElement("div");
  const title = document.createElement("div");
  title.className = "detail-title";
  title.textContent = item.label || item.summary.title;
  const sub = document.createElement("div");
  sub.className = "item-sub";
  sub.textContent = item.urls[0] || item.summary.domains[0] || formatItemKindLabel(item.summary.kind, item.summary.mime);
  titleWrap.append(title, sub);
  hdr.append(av, titleWrap);
  headerCard.appendChild(hdr);

  if (item.summary.kind === "credential" && isWebOriginFillable(activeTabUrl)) {
    const activeDomain = normalizeDomain(activeTabUrl);
    const sameSite = matchesOrigin([item.url, ...item.urls], activeTabUrl);
    const targetOrigin = new URL(activeTabUrl).origin;
    const fillBtn = document.createElement("button");
    fillBtn.className = sameSite ? "btn primary full" : "btn secondary full";
    fillBtn.type = "button";
    let crossDomainArmed = false;
    fillBtn.textContent = sameSite
      ? "Fill on this page"
      : `Fill on different site (${activeDomain ?? "current tab"})…`;
    fillBtn.addEventListener("click", () => {
      if (!sameSite && !crossDomainArmed) {
        crossDomainArmed = true;
        fillBtn.className = "btn danger full";
        fillBtn.textContent = `Confirm: fill into ${activeDomain ?? "this site"}`;
        return;
      }
      void handleFillItem(item.summary.objectIdHex, targetOrigin, {
        allowCrossDomain: !sameSite,
        login: detailLoginTarget ?? undefined
      });
    });
    headerCard.appendChild(fillBtn);
  }
  container.appendChild(headerCard);

  const allLogins: DecryptedLoginEntry[] =
    item.summary.kind === "credential"
      ? [
          { username: item.username, password: item.password, URL: item.url },
          ...(item.additionalLogins ?? [])
        ]
      : [];

  if (detailLoginTarget && detailLoginTarget.loginIndex > 0 && allLogins.length <= detailLoginTarget.loginIndex) {
    allLogins.push({
      username: detailLoginTarget.username,
      password: "",
      URL: detailLoginTarget.url ?? ""
    });
  }

  for (const [index, login] of allLogins.entries()) {
    const loginCard = document.createElement("div");
    loginCard.className = "detail-login-card";

    const urlHeader = document.createElement("div");
    urlHeader.className = "detail-login-url";
    const trimmedUrl = (login.URL || "").trim();
    urlHeader.textContent = trimmedUrl || "No URL";
    urlHeader.title = urlHeader.textContent;
    loginCard.appendChild(urlHeader);

    const addLoginRow = (valueText: string, actions: HTMLElement[], mono = false) => {
      const row = document.createElement("div");
      row.className = "detail-field-row";
      const val = document.createElement("span");
      val.className = mono ? "detail-value mono" : "detail-value";
      val.textContent = valueText;
      row.appendChild(val);
      if (actions.length > 0) {
        const actWrap = document.createElement("div");
        actWrap.className = "item-actions";
        actWrap.append(...actions);
        row.appendChild(actWrap);
      }
      loginCard.appendChild(row);
    };

    if (login.username) {
      addLoginRow(login.username, [
        makeIconButton(SVG_COPY, "Copy username", () => void copyText(login.username, "Username"))
      ]);
    }
    if (login.password) {
      const revealed = detailRevealedIndices.has(index);
      const toggleBtn = makeIconButton(
        revealed ? SVG_EYE_OFF : SVG_EYE,
        revealed ? "Hide password" : "Show password",
        () => {
          if (revealed) detailRevealedIndices.delete(index);
          else detailRevealedIndices.add(index);
          renderDetail();
        }
      );
      const copyBtn = makeIconButton(SVG_COPY, "Copy password", () =>
        void copyText(login.password, "Password")
      );
      addLoginRow(
        revealed ? login.password : "•".repeat(Math.min(16, Math.max(8, login.password.length))),
        [toggleBtn, copyBtn],
        revealed
      );
    }
    container.appendChild(loginCard);
  }

  const fieldsCard = document.createElement("div");
  fieldsCard.className = "detail-card";
  let hasExtraFields = false;

  const addField = (
    labelText: string,
    valueText: string,
    actions: HTMLElement[] = [],
    mono = false
  ) => {
    hasExtraFields = true;
    const field = document.createElement("div");
    field.className = "detail-field";
    const lbl = document.createElement("span");
    lbl.className = "detail-field-label";
    lbl.textContent = labelText;
    const row = document.createElement("div");
    row.className = "detail-field-row";
    const val = document.createElement("span");
    val.className = mono ? "detail-value mono" : "detail-value";
    val.textContent = valueText;
    row.appendChild(val);
    if (actions.length > 0) {
      const actWrap = document.createElement("div");
      actWrap.className = "item-actions";
      actWrap.append(...actions);
      row.appendChild(actWrap);
    }
    field.append(lbl, row);
    fieldsCard.appendChild(field);
  };

  if (item.urls.length > 1) {
    addField("Websites", item.urls.join("\n"));
  }
  if (item.summary.mime === "application/vnd.kinic.passphrase+json") {
    const phrase = item.passphrase ?? "";
    if (phrase) {
      const toggleBtn = makeIconButton(
        detailSecretRevealed ? SVG_EYE_OFF : SVG_EYE,
        detailSecretRevealed ? "Hide passphrase" : "Show passphrase",
        () => {
          detailSecretRevealed = !detailSecretRevealed;
          renderDetail();
        }
      );
      const copyBtn = makeIconButton(SVG_COPY, "Copy passphrase", () =>
        void copyText(phrase, "Passphrase")
      );
      addField(
        "Passphrase",
        detailSecretRevealed ? phrase : "••••••••••••",
        [toggleBtn, copyBtn],
        true
      );
    }
    if (item.notes) {
      addField("Notes", item.notes);
    }
  } else if (item.summary.mime === "text/x-dotenv") {
    if (item.notes) {
      const toggleBtn = makeIconButton(
        detailSecretRevealed ? SVG_EYE_OFF : SVG_EYE,
        detailSecretRevealed ? "Hide secrets" : "Show secrets",
        () => {
          detailSecretRevealed = !detailSecretRevealed;
          renderDetail();
        }
      );
      const copyBtn = makeIconButton(SVG_COPY, "Copy .env", () =>
        void copyText(item.notes, ".env")
      );
      addField(
        "Env / Secrets",
        detailSecretRevealed ? item.notes : "••••••••••••",
        [toggleBtn, copyBtn],
        true
      );
    }
  } else if (item.notes) {
    addField("Notes", item.notes);
  }

  if (hasExtraFields) {
    container.appendChild(fieldsCard);
  }
}

function renderEditorLogins(): void {
  const list = el("ed-logins-list");
  list.innerHTML = "";
  const canRemove = editorLogins.length > 1;

  for (const [index, entry] of editorLogins.entries()) {
    const card = document.createElement("div");
    card.className = "ed-login-card";

    const head = document.createElement("div");
    head.className = "ed-login-head";
    const urlInput = document.createElement("input");
    urlInput.type = "text";
    urlInput.placeholder = "URL (https://example.com)";
    urlInput.setAttribute("aria-label", `Login ${index + 1} URL`);
    urlInput.value = entry.url;
    urlInput.addEventListener("input", () => {
      entry.url = urlInput.value;
    });
    head.appendChild(urlInput);
    if (canRemove) {
      head.appendChild(
        makeIconButton(
          SVG_TRASH,
          `Remove login ${index + 1}`,
          () => {
            editorLogins.splice(index, 1);
            renderEditorLogins();
          },
          "danger"
        )
      );
    }
    card.appendChild(head);

    const userInput = document.createElement("input");
    userInput.type = "text";
    userInput.placeholder = "Username / Email";
    userInput.setAttribute("aria-label", `Login ${index + 1} Username`);
    userInput.value = entry.username;
    userInput.addEventListener("input", () => {
      entry.username = userInput.value;
    });
    card.appendChild(userInput);

    const pwWrap = document.createElement("div");
    pwWrap.className = "input-with-action";
    const pwInput = document.createElement("input");
    pwInput.type = entry.revealed ? "text" : "password";
    pwInput.autocomplete = "new-password";
    pwInput.placeholder = "Password";
    pwInput.setAttribute("aria-label", `Login ${index + 1} Password`);
    pwInput.value = entry.password;
    pwInput.addEventListener("input", () => {
      entry.password = pwInput.value;
    });
    const toggleLabel = (revealed: boolean) =>
      `${revealed ? "Hide" : "Show"} password for login ${index + 1}`;
    const toggleBtn = makeIconButton(
      entry.revealed ? SVG_EYE_OFF : SVG_EYE,
      toggleLabel(entry.revealed),
      () => {
        entry.revealed = !entry.revealed;
        pwInput.type = entry.revealed ? "text" : "password";
        const label = toggleLabel(entry.revealed);
        toggleBtn.innerHTML = entry.revealed ? SVG_EYE_OFF : SVG_EYE;
        toggleBtn.setAttribute("aria-label", label);
        toggleBtn.title = label;
      }
    );
    pwWrap.append(pwInput, toggleBtn);
    card.appendChild(pwWrap);

    list.appendChild(card);
  }
}

function openEditor(existing: DecryptedItemView | null): void {
  editingItem = existing;
  el("editor-heading").textContent = existing ? "Edit Login" : "New Login";
  el("editor-error").hidden = true;

  const currentDomain = normalizeDomain(activeTabUrl);
  el<HTMLInputElement>("ed-title").value =
    existing?.label ?? (activeTabTitle && activeTabTitle.length <= 48 ? activeTabTitle : currentDomain ?? "");
  if (existing) {
    editorLogins = [
      {
        url: existing.url ?? "",
        username: existing.username ?? "",
        password: existing.password ?? "",
        revealed: false
      },
      ...(existing.additionalLogins ?? []).map((entry) => ({
        url: entry.URL ?? "",
        username: entry.username ?? "",
        password: entry.password ?? "",
        revealed: false
      }))
    ];
  } else {
    editorLogins = [
      {
        url: isWebOriginFillable(activeTabUrl) ? activeTabUrl : "",
        username: "",
        password: "",
        revealed: false
      }
    ];
  }
  renderEditorLogins();

  if (existing) {
    const loginUrls = new Set(
      [existing.url, ...(existing.additionalLogins ?? []).map((entry) => entry.URL)]
        .map((url) => (url ?? "").trim())
        .filter(Boolean)
    );
    const extraUrls = [...new Set(
      existing.urls
        .map((url) => url.trim())
        .filter((url) => url && !loginUrls.has(url))
    )];
    el<HTMLTextAreaElement>("ed-urls").value = extraUrls.join("\n");
  } else {
    el<HTMLTextAreaElement>("ed-urls").value = "";
  }
  el<HTMLTextAreaElement>("ed-notes").value = existing?.notes ?? "";
  el<HTMLInputElement>("ed-favorite").checked = Boolean(existing?.favorite);

  setVaultSubScreen("editor");
}

async function handleSaveEditor(): Promise<void> {
  const saveBtn = el<HTMLButtonElement>("btn-editor-save");
  const errorEl = el("editor-error");
  errorEl.hidden = true;
  saveBtn.disabled = true;

  try {
    const primary = editorLogins[0] ?? { url: "", username: "", password: "", revealed: false };
    const additionalLogins: DecryptedLoginEntry[] = editorLogins
      .slice(1)
      .map((entry) => ({
        username: entry.username,
        password: entry.password,
        URL: entry.url.trim()
      }))
      .filter((entry) => entry.username || entry.password || entry.URL);

    const textareaUrls = el<HTMLTextAreaElement>("ed-urls").value
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean);
    const primaryUrl = primary.url.trim();
    const urls = [...new Set([primaryUrl, ...additionalLogins.map((e) => e.URL), ...textareaUrls].filter(Boolean))];

    const saved = await sendSw<VaultItemSummary>({
      type: "save-credential",
      input: {
        objectIdHex: editingItem?.summary.objectIdHex,
        title: el<HTMLInputElement>("ed-title").value,
        username: primary.username,
        password: primary.password,
        url: primaryUrl,
        urls,
        additionalLogins,
        notes: el<HTMLTextAreaElement>("ed-notes").value,
        customFields: editingItem?.customFields ?? [],
        favorite: el<HTMLInputElement>("ed-favorite").checked,
        tags: editingItem?.tags ?? []
      }
    });
    showToast(editingItem ? "Login updated" : "Login saved");
    await refreshItemList();
    await openDetail(saved.objectIdHex);
  } catch (error) {
    errorEl.textContent =
      error instanceof Error ? error.message : "Could not save login.";
    errorEl.hidden = false;
  } finally {
    saveBtn.disabled = false;
  }
}

async function syncUiFromState(): Promise<void> {
  state = await sendSw<VaultEngineState>({ type: "get-state" });
  settings = await sendSw<VaultExtensionSettings>({ type: "load-settings" });

  const domain = normalizeDomain(activeTabUrl);
  const vaultVisible = !document.getElementById("workspace-vault")?.hidden;
  el("site-subtitle").textContent = domain ?? (vaultVisible ? "Encrypted logins" : "Wiki & Vault");

  if (!state.isAuthenticated) {
    clearSensitiveUiState();
    el("settings-principal").textContent = "—";
    setRootView("signed-out");
    return;
  }

  if (state.vaults.length === 0) {
    try {
      const vaults = await sendSw<VaultEngineState["vaults"]>({
        type: "list-vaults"
      });
      state = { ...state, vaults };
    } catch {
      // Surface unlock view cleanly even if vault listing is retried later.
    }
  }

  renderVaultSelectors();
  renderSettingsControls();

  if (!state.isUnlocked) {
    clearSensitiveUiState();
    setRootView("locked");
    return;
  }

  el("btn-new-login").hidden = !state.activeVaultCanWrite;
  setRootView("unlocked");
  setVaultSubScreen("list");
  await refreshItemList();
}

function wireEvents(): void {
  document.getElementById("btn-open-web")?.addEventListener("click", () => {
    void chrome.tabs.create({ url: RUNTIME_CONFIG.vaultWebOrigin });
  });
  document.getElementById("btn-settings-open-web")?.addEventListener("click", () => {
    void chrome.tabs.create({ url: RUNTIME_CONFIG.vaultWebOrigin });
  });
  document.getElementById("btn-settings-sync")?.addEventListener("click", () => {
    void (async () => {
      try {
        await sendSw({ type: "refresh-items" });
        await refreshItemList();
        showToast("Vault synced");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Sync failed");
      }
    })();
  });

  // Unified Wiki / Vault mode switcher
  const switchMode = (mode: "wiki" | "vault") => {
    const wikiBtn = document.getElementById("mode-wiki");
    const vaultBtn = document.getElementById("mode-vault");
    const wikiPane = document.getElementById("workspace-wiki");
    const vaultPane = document.getElementById("workspace-vault");
    if (wikiBtn) {
      wikiBtn.classList.toggle("active", mode === "wiki");
      wikiBtn.setAttribute("aria-selected", String(mode === "wiki"));
    }
    if (vaultBtn) {
      vaultBtn.classList.toggle("active", mode === "vault");
      vaultBtn.setAttribute("aria-selected", String(mode === "vault"));
    }
    if (wikiPane) wikiPane.hidden = mode !== "wiki";
    if (vaultPane) vaultPane.hidden = mode !== "vault";
    const domain = normalizeDomain(activeTabUrl);
    el("site-subtitle").textContent = domain ?? (mode === "vault" ? "Encrypted logins" : "Wiki & Vault");
  };
  document.getElementById("mode-wiki")?.addEventListener("click", () => switchMode("wiki"));
  document.getElementById("mode-vault")?.addEventListener("click", () => switchMode("vault"));

  document.getElementById("btn-wiki-capture")?.addEventListener("click", () => {
    void (async () => {
      const badge = document.getElementById("wiki-status-badge");
      const statusEl = document.getElementById("wiki-latest-status");
      if (badge) badge.textContent = "Capturing…";
      try {
        const res = await chrome.runtime.sendMessage({ type: "wiki-capture-current-tab" });
        if (res?.ok) {
          if (!res.accepted && res.result?.sourceExists && !res.result?.generationRequested) {
            if (badge) badge.textContent = "Saved";
            if (statusEl) statusEl.textContent = "This page is already saved.";
            showToast("Already saved");
          } else if (res.accepted) {
            if (badge) badge.textContent = "Queued";
            if (statusEl) {
              statusEl.textContent = res.result?.generationRequested
                ? "Saving page and queueing Wiki generation in the background…"
                : "Saving page to your Wiki in the background…";
            }
            showToast("Capture queued");
          } else {
            if (badge) badge.textContent = "Saved";
            if (statusEl) statusEl.textContent = "Page saved to your Wiki database.";
            showToast("Page saved");
          }
        } else if (res?.error === "config required") {
          if (badge) badge.textContent = "Setup";
          if (statusEl) statusEl.textContent = "Finish Wiki setup in Settings first.";
          showToast("Finish Wiki setup in Settings");
        } else {
          if (badge) badge.textContent = "Error";
          if (statusEl) statusEl.textContent = res?.error || "Capture failed.";
        }
      } catch (error) {
        if (badge) badge.textContent = "Error";
        if (statusEl) statusEl.textContent = error instanceof Error ? error.message : "Capture failed.";
      }
    })();
  });
  document.getElementById("btn-wiki-open")?.addEventListener("click", () => {
    void chrome.tabs.create({ url: "https://wiki.kinic.xyz/dashboard" });
  });
  document.getElementById("btn-wiki-settings")?.addEventListener("click", () => {
    if (typeof chrome.runtime?.openOptionsPage === "function") {
      chrome.runtime.openOptionsPage();
    } else {
      void chrome.tabs.create({ url: chrome.runtime.getURL("popup/popup.html") });
    }
  });

  el("btn-sign-in").addEventListener("click", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("auth/vault-login.html") });
    window.close();
  });

  const handleSignOut = async () => {
    clearSensitiveUiState();
    el("settings-principal").textContent = "—";
    await sendSw({ type: "auth-signed-out" });
    await syncUiFromState();
    showToast("Signed out");
  };
  el("btn-locked-sign-out").addEventListener("click", () => void handleSignOut());
  el("btn-settings-sign-out").addEventListener("click", () => void handleSignOut());

  el("btn-unlock").addEventListener("click", () => {
    const btn = el<HTMLButtonElement>("btn-unlock");
    const err = el("locked-error");
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = "Unlocking…";
    void (async () => {
      try {
        const selected = el<HTMLSelectElement>("locked-vault-select").value;
        await sendSw({
          type: "unlock-vault",
          vaultIdHex: selected || undefined
        });
        await syncUiFromState();
      } catch (error) {
        err.textContent =
          error instanceof Error ? error.message : "Could not unlock Vault.";
        err.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = "Unlock Vault";
      }
    })();
  });

  const handleCreateVault = async (trigger: HTMLButtonElement) => {
    trigger.disabled = true;
    try {
      await sendSw({ type: "create-vault" });
      await syncUiFromState();
      showToast("Vault created and unlocked");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not create Vault");
    } finally {
      trigger.disabled = false;
    }
  };
  el("btn-create-first-vault").addEventListener("click", (e) =>
    void handleCreateVault(e.currentTarget as HTMLButtonElement)
  );

  const handleLock = async () => {
    clearSensitiveUiState();
    await sendSw({ type: "lock-vault" });
    await syncUiFromState();
    showToast("Vault locked");
  };
  document.getElementById("btn-lock")?.addEventListener("click", () => void handleLock());
  el("btn-settings-lock").addEventListener("click", () => void handleLock());

  chrome.runtime?.onMessage?.addListener?.((message: Record<string, unknown> | undefined) => {
    if (message?.type !== "vault-locked") return;
    clearSensitiveUiState();
    if (state) {
      state = { ...state, isUnlocked: false };
    }
    setRootView("locked");
    showToast("Vault locked");
    void syncUiFromState().catch(() => {});
  });

  // Main bottom tabs
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".nav-btn[data-tab]")) {
    btn.addEventListener("click", () => {
      switchMainTab((btn.dataset.tab as PopupTab) || "vault");
    });
  }

  // Search & category filters
  el<HTMLInputElement>("search-input").addEventListener("input", (event) => {
    searchQuery = (event.currentTarget as HTMLInputElement).value;
    void refreshItemList();
  });
  for (const pill of document.querySelectorAll<HTMLButtonElement>(".pill")) {
    pill.addEventListener("click", () => {
      currentFilter = (pill.dataset.filter as ItemCategoryFilter) || "all";
      for (const other of document.querySelectorAll<HTMLButtonElement>(".pill")) {
        other.classList.toggle("active", other === pill);
      }
      void refreshItemList();
    });
  }

  // Detail & editor navigation
  el("btn-new-login").addEventListener("click", () => openEditor(null));
  el("btn-detail-back").addEventListener("click", () => {
    detailRequestSeq++;
    detailItem = null;
    detailLoginTarget = null;
    setVaultSubScreen("list");
  });
  el("btn-detail-edit").addEventListener("click", () => {
    if (detailItem) {
      openEditor(detailItem);
    }
  });
  el("btn-detail-delete").addEventListener("click", () => {
    if (!detailItem) return;
    if (!deleteConfirmArmed) {
      deleteConfirmArmed = true;
      const deleteBtn = el("btn-detail-delete");
      deleteBtn.classList.add("armed");
      deleteBtn.setAttribute("aria-label", "Confirm delete");
      deleteBtn.title = "Confirm delete";
      showToast("Click delete again to confirm");
      if (deleteConfirmTimer !== null) window.clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = window.setTimeout(() => resetDeleteConfirmation(), 4000);
      return;
    }
    resetDeleteConfirmation();
    const id = detailItem.summary.objectIdHex;
    void (async () => {
      try {
        await sendSw({ type: "delete-item", objectIdHex: id });
        detailRequestSeq++;
        detailItem = null;
        detailLoginTarget = null;
        await refreshItemList();
        setVaultSubScreen("list");
        showToast("Item deleted");
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Delete failed");
      }
    })();
  });

  el("btn-editor-cancel").addEventListener("click", () => {
    setVaultSubScreen(editingItem && detailItem ? "detail" : "list");
  });
  el("btn-editor-save").addEventListener("click", () => void handleSaveEditor());
  el("btn-ed-add-login").addEventListener("click", () => {
    editorLogins.push({ url: "", username: "", password: "", revealed: false });
    renderEditorLogins();
  });
  // Settings controls
  el<HTMLSelectElement>("settings-vault-select").addEventListener(
    "change",
    (event) => {
      const vaultIdHex = (event.currentTarget as HTMLSelectElement).value;
      void (async () => {
        try {
          await sendSw({ type: "unlock-vault", vaultIdHex });
          await syncUiFromState();
          switchMainTab("vault");
          showToast("Switched Vault");
        } catch (error) {
          showToast(error instanceof Error ? error.message : "Vault switch failed");
        }
      })();
    }
  );
  const saveCurrentSettings = async () => {
    const inlineEl = document.getElementById("settings-inline") as HTMLInputElement | null;
    const bannerEl = document.getElementById("settings-save-banner") as HTMLInputElement | null;
    settings = await sendSw<VaultExtensionSettings>({
      type: "save-settings",
      settings: {
        autoLockMinutes: Number(el<HTMLSelectElement>("settings-autolock").value),
        inlineTriggerEnabled: inlineEl ? inlineEl.checked : settings.inlineTriggerEnabled,
        saveBannerEnabled: bannerEl ? bannerEl.checked : settings.saveBannerEnabled
      }
    });
    showToast("Settings saved");
  };
  el("settings-autolock").addEventListener("change", () => void saveCurrentSettings());
  el("btn-settings-autofill").addEventListener("click", () => {
    // permissions.request must run directly in the click handler to keep the user gesture.
    const change = websiteAccess
      ? chrome.permissions.remove(AUTOFILL_PERMISSIONS)
      : chrome.permissions.request(AUTOFILL_PERMISSIONS);
    void change
      .then(async () => {
        // The service worker registers or removes the autofill script on permission changes.
        await refreshWebsiteAccess();
        renderWebsiteAccess();
        showToast(websiteAccess ? "Autofill on websites is on" : "Autofill on websites is off");
      })
      .catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : "Could not change website access");
      });
  });
  document.getElementById("settings-inline")?.addEventListener("change", () => void saveCurrentSettings());
  document.getElementById("settings-save-banner")?.addEventListener("change", () => void saveCurrentSettings());
}

async function bootstrap(): Promise<void> {
  wireEvents();
  await refreshWebsiteAccess();
  setRootView("loading");
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabUrl = tabs?.[0]?.url ?? "";
    activeTabTitle = tabs?.[0]?.title ?? "";
  } catch {
    activeTabUrl = "";
    activeTabTitle = "";
  }
  try {
    await syncUiFromState();
  } catch (error) {
    setRootView("signed-out");
    const err = el("signed-out-error");
    err.textContent =
      error instanceof Error ? error.message : "Could not initialize Kinic Vault.";
    err.hidden = false;
  }
}

void bootstrap();
