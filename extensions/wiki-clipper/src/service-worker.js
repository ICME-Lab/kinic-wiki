import { normalizeKnowledgeTargetRoot } from "@kinic/source-contracts";
// Where: extensions/wiki-clipper/src/service-worker.js
// What: MV3 background workflow for canister persistence.
// Why: Content scripts fetch AI conversation data while the worker owns canister writes.
import { buildEvidenceSource } from "./evidence-source.js";
import { isAllowedRecallPath, isRecallSender, normalizeRecallQuery } from "./recall.js";
import {
  DEFAULT_CANISTER_ID,
  DEFAULT_IC_HOST,
  SOURCE_CAPTURE_STATUS_KEY,
  normalizedHttpUrl
} from "./source-capture-request.js";
import { buildWebEvidenceSource, collectWebPageSnapshot, webSourcePathForUrl } from "./web-source.js";

const DEFAULT_CONFIG = {
  canisterId: DEFAULT_CANISTER_ID,
  databaseId: "",
  host: DEFAULT_IC_HOST,
  showSaveControls: true,
  webTargetRoot: "/Knowledge/web",
  conversationTargetRoot: "/Knowledge/conversations"
};
const PROVIDERS = {
  chatgpt: {
    label: "ChatGPT",
    origins: new Set(["https://chatgpt.com", "https://chat.openai.com"]),
    pathPattern: /^\/c\/[^/]+\/?$/,
    pathHint: "/c/<id>"
  },
  claude: {
    label: "Claude",
    origins: new Set(["https://claude.ai"]),
    pathPattern: /^\/chat\/[^/]+\/?$/,
    pathHint: "/chat/<id>"
  },
  gemini: {
    label: "Gemini",
    origins: new Set(["https://gemini.google.com"]),
    pathPattern: /^\/(?:u\/\d+\/)?app\/[^/]+\/?$/,
    pathHint: "/app/<id>"
  }
};
const ALLOWED_MESSAGE_ROLES = new Set(["user", "assistant", "system"]);
const MAX_MESSAGE_COUNT = 500;
const MAX_MESSAGE_CONTENT_CHARS = 200_000;
const MAX_EVIDENCE_SOURCE_CHARS = 1_500_000;
const SETTINGS_OPEN_THROTTLE_MS = 2_000;
const SETTINGS_MENU_ID = "kinic-wiki-clipper-settings";
const CREATE_WIKI_MENU_ID = "kinic-wiki-clipper-create-wiki";
const SAVE_EVIDENCE_MENU_ID = "kinic-wiki-clipper-save-evidence";
const SOURCE_CAPTURE_IN_FLIGHT_KEY = "kinic-source-capture-in-flight-v1";
const SOURCE_CAPTURE_IN_FLIGHT_TTL_MS = 2 * 60 * 1000;
const RECALL_TIMEOUT_MS = 4_000;
let offscreenBridge = defaultOffscreenBridge;
let lastSettingsOpenedAt = 0;
const activeSourceCaptures = new Map();
const activeBadgeRefreshes = new Map();
let nextBadgeRefreshGeneration = 0;
let configSaveQueue = Promise.resolve();

const VAULT_PASSTHROUGH_TYPES = new Set([
  "get-inline-matches", "fill-inline-item", "login-submitted", "check-pending-save-banner",
  "save-banner-confirm", "save-banner-dismiss", "get-state", "list-vaults", "create-vault",
  "unlock-vault", "refresh-items", "lock-vault", "auth-signed-in", "auth-signed-out",
  "list-items", "read-item", "save-credential", "delete-item", "fill-active-tab",
  "fill-generated-password", "load-settings", "save-settings"
]);

if (globalThis.chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target === "offscreen" || message?.target === "vault-offscreen") return false;
    if (typeof message?.type === "string" && VAULT_PASSTHROUGH_TYPES.has(message.type)) return false;
    if (message?.type === "wiki-capture-current-tab") {
      chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (!tab) return sendResponse({ ok: false, error: "No active tab." });
        return handleActionClick(tab).then((outcome) => sendResponse(outcome));
      }).catch((error) => {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
      });
      return true;
    }
    handleMessage(message, sender).then(sendResponse, (error) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
    });
    return true;
  });
}

if (globalThis.chrome?.action?.onClicked) {
  chrome.action.onClicked.addListener((tab) => {
    handleActionClick(tab).catch((error) => {
      writeLatestSourceCaptureStatus(errorStatus(error instanceof Error ? error.message : String(error)));
      setActionBadge("ERR", "#b42318");
    });
  });
}

if (globalThis.chrome?.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    createSettingsContextMenu().catch((error) => {
      console.warn("failed to create settings context menu", error);
    });
    refreshCurrentTabBadge().catch((error) => {
      console.warn("failed to refresh active tab badge", error);
    });
  });
}

if (globalThis.chrome?.tabs?.onActivated) {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    refreshTabBadgeById(activeInfo?.tabId).catch((error) => {
      console.warn("failed to refresh activated tab badge", error);
    });
  });
}

if (globalThis.chrome?.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!changeInfo?.url) return;
    refreshTabBadge(Number.isInteger(tab?.id) ? tab : { ...tab, id: tabId, url: changeInfo.url }).catch((error) => {
      console.warn("failed to refresh updated tab badge", error);
    });
  });
}

if (globalThis.chrome?.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    handleContextMenuClick(info, tab).catch((error) => {
      writeLatestSourceCaptureStatus(errorStatus(error instanceof Error ? error.message : String(error), tab?.url || ""));
      setActionBadge("ERR", "#b42318");
    });
  });
}

export async function handleMessage(message, sender) {
  if (message?.type === "save-source") {
    return { ok: true, result: await saveSource(message.capture, message.config, sender) };
  }
  if (message?.type === "recall-search") {
    return { ok: true, result: await recallSearch(message, sender) };
  }
  if (message?.type === "recall-fetch") {
    return { ok: true, result: await recallFetch(message, sender) };
  }
  if (message?.type === "load-config") {
    return { ok: true, config: await loadConfig() };
  }
  if (message?.type === "save-config") {
    const save = configSaveQueue.then(() => saveConfig(message.config));
    configSaveQueue = save.catch(() => {});
    await save;
    await invalidateAndClearTabBadges();
    return { ok: true };
  }
  if (message?.type === "list-generation-folders") {
    const response = await offscreenBridge({
      target: "offscreen", type: "list-generation-folders",
      config: withFixedRuntimeConfig(await loadConfig())
    });
    if (!response?.ok) throw new Error(response?.error || "Folder lookup failed.");
    return { ok: true, result: response.result };
  }
  if (message?.type === "auth-status") {
    return { ok: true, result: await authStatus() };
  }
  if (message?.type === "list-writable-databases") {
    return { ok: true, result: await listWritableDatabases() };
  }
  if (message?.type === "auth-session-changed") {
    try {
      return { ok: true, reset: await resetExistingOffscreenAuthState() };
    } finally {
      await invalidateAndClearTabBadges();
    }
  }
  if (message?.type === "source-capture-task-result") {
    return { ok: true, result: await handleSourceCaptureTaskResult(message, sender) };
  }
  if (message?.type === "open-settings") {
    await openSettingsOnce();
    return { ok: true };
  }
  if (message?.type === "latest-source-capture-status") {
    return { ok: true, value: await readLatestSourceCaptureStatus() };
  }
  if (message?.type === "export-state-get") {
    return { ok: true, value: await readSessionValue(message.key) };
  }
  if (message?.type === "export-state-set") {
    await writeSessionValue(message.key, message.value);
    return { ok: true };
  }
  if (message?.type === "export-state-remove") {
    await removeSessionValue(message.key);
    return { ok: true };
  }
  return { ok: false, error: `unknown message type: ${describeMessageType(message)}` };
}

export async function handleActionClick(tab, deps = defaultActionDeps(), options = {}) {
  const queueGeneration = options.queueGeneration !== false;
  let inFlightKey = null;
  let taskId = null;
  let reservedInFlight = false;
  let releaseInFinally = true;
  const tabId = tab?.id;
  let url = "";
  invalidateTabBadgeRefresh(tabId);
  try {
    url = normalizedHttpUrl(tab?.url);
    await deps.setBadge("...", "#444444", tabId);
    const config = await deps.loadConfig();
    if (!config.databaseId) {
      await deps.writeStatus(setupRequiredStatus(url));
      await deps.setBadge("SET", "#5f6368", tabId);
      await deps.openSettings();
      return { ok: false, error: "config required" };
    }
    inFlightKey = sourceCaptureInFlightKey(config.databaseId, url);
    taskId = newSourceCaptureTaskId();
    reservedInFlight = await deps.reserveSourceCapture(inFlightKey, taskId);
    if (!reservedInFlight) {
      const status = busyStatus(url);
      await deps.writeStatus(status);
      await deps.setBadge("BUSY", "#5f6368", tabId);
      return { ok: false, error: status.message };
    }
    const evidenceSource = await deps.captureTabSource(tab, url);
    const sourcePath = evidenceSource.path;
    const existingSource = await deps.findWebSource(config, sourcePath, url);
    const sourceAlreadyExists = existingSource.exists;
    if (sourceAlreadyExists && !queueGeneration) {
      const status = existingSourceStatus({ url, title: tab?.title || "", sourcePath: existingSource.path || sourcePath, etag: existingSource.etag });
      await deps.writeStatus(status);
      if (await deps.tabMatchesUrl(tabId, url)) {
        await deps.setBadge("IN", "#137333", tabId);
      }
      return {
        ok: true,
        result: {
          url,
          title: tab?.title || "",
          sourcePath: status.sourcePath,
          sourceEtag: existingSource.etag,
          sourceExists: true,
          generationQueued: false,
          generationSkipped: true
        }
      };
    }
    await deps.ensureOffscreen();
    const taskResponse = await deps.sendOffscreen({
      target: "offscreen",
      type: "run-source-capture-task",
      taskId,
      inFlightKey,
      tabId,
      url,
      title: tab?.title || "",
      evidenceSource,
      config,
      queueGeneration,
      targetRoot: normalizeKnowledgeTargetRoot(config.webTargetRoot ?? DEFAULT_CONFIG.webTargetRoot),
      sourceAlreadyExists
    });
    if (!taskResponse?.ok || taskResponse.result?.accepted !== true) {
      const error = taskResponse?.error || "source capture task was not accepted";
      await deps.writeStatus(errorStatus(error, url));
      await deps.setBadge("ERR", "#b42318", tabId);
      if (shouldOpenSettingsForError(error)) {
        await deps.openSettings();
      }
      return { ok: false, error };
    }
    releaseInFinally = false;
    const accepted = {
      url,
      title: tab?.title || "",
      sourcePath,
      sourceExists: sourceAlreadyExists,
      generationRequested: queueGeneration,
      generationSkipped: !queueGeneration
    };
    const status = acceptedSourceCaptureStatus(accepted);
    await deps.writeStatus(status);
    if (accepted.generationSkipped) {
      if (await deps.tabMatchesUrl(tabId, url)) {
        await deps.setBadge("SRC", "#5f6368", tabId);
      }
      return { ok: true, accepted: true, taskId, result: accepted };
    }
    if (await deps.tabMatchesUrl(tabId, url)) {
      await deps.setBadge("IN", "#137333", tabId);
    }
    return { ok: true, accepted: true, taskId, result: accepted };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await deps.writeStatus(errorStatus(message, tab?.url || ""));
    if (!url || (await deps.tabMatchesUrl(tabId, url))) {
      await deps.setBadge("ERR", "#b42318", tabId);
    }
    if (shouldOpenSettingsForError(message)) {
      await deps.openSettings();
    }
    return { ok: false, error: message };
  } finally {
    if (releaseInFinally && reservedInFlight && inFlightKey) {
      await deps.releaseSourceCapture(inFlightKey, taskId);
    }
  }
}

async function handleSourceCaptureTaskResult(message, sender, deps = defaultTaskResultDeps()) {
  if (!isTrustedOffscreenSender(sender)) {
    return { accepted: false, ignored: true, reason: "untrusted sender" };
  }
  const inFlightKey = typeof message.inFlightKey === "string" ? message.inFlightKey : "";
  const taskId = typeof message.taskId === "string" ? message.taskId : "";
  if (!inFlightKey || !taskId || !(await deps.isActiveSourceCapture(inFlightKey, taskId))) {
    return { accepted: false, ignored: true, reason: "stale task result" };
  }
  const tabId = Number.isInteger(message.tabId) ? message.tabId : undefined;
  try {
    if (message.ok) {
      await deps.writeStatus(sourceCaptureStatus(message.result || {}));
      if (await sourceCaptureTaskBadgeIsCurrent(message, tabId, deps)) {
        await deps.setBadge(message.result?.generationQueued === true ? "IN" : "SRC", message.result?.generationQueued === true ? "#137333" : "#5f6368", tabId);
      }
      return { accepted: true, status: "ok" };
    }
    const error = typeof message.error === "string" && message.error ? message.error : "source capture task failed";
    const url = typeof message.url === "string" ? message.url : "";
    await deps.writeStatus(errorStatus(error, url));
    if (await sourceCaptureTaskBadgeIsCurrent(message, tabId, deps)) {
      await deps.setBadge("ERR", "#b42318", tabId);
    }
    if (shouldOpenSettingsForError(error)) {
      await deps.openSettings();
    }
    return { accepted: true, status: "error" };
  } finally {
    await deps.releaseSourceCapture(inFlightKey, taskId);
  }
}

async function sourceCaptureTaskBadgeIsCurrent(message, tabId, deps) {
  if (!Number.isInteger(tabId) || typeof message.databaseId !== "string" || !message.databaseId) return false;
  const url = message.ok ? message.result?.url : message.url;
  if (typeof url !== "string" || !url) return false;
  try {
    const [config, tabMatches] = await Promise.all([deps.loadConfig(), deps.tabMatchesUrl(tabId, url)]);
    return tabMatches && config.databaseId === message.databaseId;
  } catch {
    return false;
  }
}

async function saveSource(capture, overrideConfig, sender) {
  validateSaveSource(capture, sender);
  const config = withFixedRuntimeConfig({ ...(await loadConfig()), ...(overrideConfig || {}) });
  if (!config.canisterId) {
    throw new Error("canister id is required");
  }
  if (!config.databaseId) {
    throw new Error("database id is required");
  }
  const raw = buildEvidenceSource(capture);
  let result;
  try {
    result = await offscreenBridge({
      target: "offscreen",
      type: "save-evidence-source",
      evidenceSource: raw,
      config
    });
  } catch (error) {
    if (error instanceof Error && shouldOpenSettingsForError(error.message)) {
      await openSettingsOnce();
    }
    throw error;
  }
  if (!result?.ok) {
    const message = result?.error || "evidence source save failed";
    if (shouldOpenSettingsForError(message)) {
      await openSettingsOnce();
    }
    throw new Error(message);
  }
  let triggerResponse;
  try {
    triggerResponse = await offscreenBridge({
      target: "offscreen",
      type: "trigger-source-generation",
      targetRoot: normalizeKnowledgeTargetRoot(config.conversationTargetRoot ?? DEFAULT_CONFIG.conversationTargetRoot),
      sourcePath: result.result.path,
      sourceEtag: result.result.etag,
      sessionNonce: result.result.sourceRunSessionNonce,
      config
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "UNAUTHENTICATED") {
      await openSettingsOnce();
    }
    triggerResponse = { ok: false, error: message };
  }
  const generationQueued = Boolean(triggerResponse?.ok && triggerResponse.result?.triggered !== false);
  return {
    path: result.result.path,
    sourceId: result.result.sourceId,
    created: result.result.created,
    etag: result.result.etag,
    generationQueued,
    generationError: generationQueued
      ? null
      : triggerResponse?.ok
        ? triggerResponse.result?.triggerError || "generation queue failed"
        : triggerResponse?.error || "generation queue failed"
  };
}

async function recallSearch(message, sender) {
  if (!isOwnExtensionSender(sender) || !isRecallSender(sender)) throw new Error("recall sender is not an allowed ChatGPT page");
  const config = withFixedRuntimeConfig(await loadConfig());
  if (!config.databaseId) return [];
  const query = normalizeRecallQuery(message?.query);
  if (!query) return [];
  const conversationUrl = typeof message?.conversationUrl === "string" ? message.conversationUrl : "";
  const response = await withTimeout(
    offscreenBridge({
      target: "offscreen",
      type: "recall-search",
      query,
      conversationUrl,
      config
    }),
    RECALL_TIMEOUT_MS
  );
  if (!response?.ok) throw new Error(response?.error || "recall search failed");
  return response.result || [];
}

async function recallFetch(message, sender) {
  if (!isOwnExtensionSender(sender) || !isRecallSender(sender)) throw new Error("recall sender is not an allowed ChatGPT page");
  const config = withFixedRuntimeConfig(await loadConfig());
  if (!config.databaseId) return null;
  const path = typeof message?.path === "string" ? message.path : "";
  if (!isAllowedRecallPath(path)) throw new Error("recall path is invalid");
  const response = await withTimeout(
    offscreenBridge({
      target: "offscreen",
      type: "recall-fetch",
      path,
      charOffset: Number.isInteger(message?.charOffset) ? message.charOffset : null,
      config
    }),
    RECALL_TIMEOUT_MS
  );
  if (!response?.ok) throw new Error(response?.error || "recall fetch failed");
  return response.result || null;
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("recall request timed out")), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isOwnExtensionSender(sender) {
  const extensionId = globalThis.chrome?.runtime?.id;
  return typeof extensionId === "string" && extensionId.length > 0 && sender?.id === extensionId;
}

export function setOffscreenBridgeForTest(bridge) {
  offscreenBridge = bridge || defaultOffscreenBridge;
}

export function resetSettingsOpenThrottleForTest() {
  lastSettingsOpenedAt = 0;
}

export async function refreshTabBadgeForTest(tab, deps = defaultActionDeps()) {
  return refreshTabBadge(tab, deps);
}

async function defaultOffscreenBridge(message) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage(message);
}

async function authStatus() {
  const response = await offscreenBridge({ target: "offscreen", type: "auth-status" });
  if (!response?.ok) {
    throw new Error(response?.error || "auth status failed");
  }
  const result = {
    isAuthenticated: Boolean(response.result?.isAuthenticated),
    principal: response.result?.principal || null
  };
  if (!result.isAuthenticated) {
    await openSettingsOnce();
  }
  return result;
}

async function listWritableDatabases() {
  const response = await offscreenBridge({
    target: "offscreen",
    type: "list-writable-databases",
    config: withFixedRuntimeConfig(await loadConfig())
  });
  if (!response?.ok) {
    throw new Error(response?.error || "database list failed");
  }
  return response.result || [];
}

async function resetExistingOffscreenAuthState() {
  if (!globalThis.chrome?.runtime?.getContexts) return false;
  const url = chrome.runtime.getURL("offscreen/offscreen.html");
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [url]
  });
  if (contexts.length === 0) return false;
  const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "reset-auth-client" });
  if (!response?.ok) {
    throw new Error(response?.error || "auth reset failed");
  }
  return true;
}

async function readSessionValue(key) {
  requireSessionKey(key);
  const values = await chrome.storage.session.get(key);
  return values?.[key] ?? null;
}

async function writeSessionValue(key, value) {
  requireSessionKey(key);
  const current = await readSessionValue(key);
  if (stateStatus(current) === "cancelled" && stateStatus(value) !== "cancelled") {
    return;
  }
  await chrome.storage.session.set({ [key]: String(value || "") });
}

async function removeSessionValue(key) {
  requireSessionKey(key);
  await chrome.storage.session.remove(key);
}

async function readLatestSourceCaptureStatus() {
  const values = await chrome.storage.session.get(SOURCE_CAPTURE_STATUS_KEY);
  return values?.[SOURCE_CAPTURE_STATUS_KEY] ?? null;
}

async function writeLatestSourceCaptureStatus(status) {
  if (!globalThis.chrome?.storage?.session) return;
  await chrome.storage.session.set({ [SOURCE_CAPTURE_STATUS_KEY]: JSON.stringify(status) });
}

function sourceCaptureStatus(result) {
  if (result?.generationSkipped === true) {
    return {
      status: "source_saved",
      url: result?.url || "",
      title: result?.title || "",
      sourcePath: result?.sourcePath || "",
      message: "Source saved.",
      updatedAt: new Date().toISOString()
    };
  }
  const queued = result?.generationQueued === true;
  return {
    status: queued ? "ok" : "source_saved",
    url: result?.url || "",
    title: result?.title || "",
    sourcePath: result?.sourcePath || "",
    message: queued
      ? "Source saved. Generation queued."
      : `Source saved. Generation queue failed: ${result?.generationError || "worker trigger failed"}`,
    updatedAt: new Date().toISOString()
  };
}

function acceptedSourceCaptureStatus(result) {
  return {
    status: result?.generationRequested === true ? "generation_requested" : "source_save_sent",
    url: result?.url || "",
    title: result?.title || "",
    sourcePath: result?.sourcePath || "",
    message: result?.generationRequested === true ? "Source generation requested." : "Source save sent.",
    updatedAt: new Date().toISOString()
  };
}

function existingSourceStatus(result) {
  return {
    status: "source_exists",
    url: result?.url || "",
    title: result?.title || "",
    sourcePath: result?.sourcePath || "",
    etag: result?.etag || null,
    message: "Source already saved.",
    updatedAt: new Date().toISOString()
  };
}

function errorStatus(message, url = "") {
  return {
    status: "error",
    url,
    message,
    updatedAt: new Date().toISOString()
  };
}

function shouldOpenSettingsForError(message) {
  return message === "UNAUTHENTICATED" || /cycles|balance/i.test(String(message || ""));
}

function setupRequiredStatus(url = "") {
  return {
    status: "setup_required",
    url,
    message: "Login and select a writable database.",
    updatedAt: new Date().toISOString()
  };
}

function busyStatus(url = "") {
  return {
    status: "busy",
    url,
    message: "Source capture is already running for this page.",
    updatedAt: new Date().toISOString()
  };
}

function defaultActionDeps() {
  return {
    loadConfig,
    ensureOffscreen,
    sendOffscreen: (message) => chrome.runtime.sendMessage(message),
    writeStatus: writeLatestSourceCaptureStatus,
    setBadge: setActionBadge,
    openSettings: openSettingsOnce,
    reserveSourceCapture,
    releaseSourceCapture,
    captureTabSource,
    findWebSource,
    tabMatchesUrl
  };
}

function defaultTaskResultDeps() {
  return {
    writeStatus: writeLatestSourceCaptureStatus,
    setBadge: setActionBadge,
    openSettings: openSettingsOnce,
    releaseSourceCapture,
    isActiveSourceCapture,
    loadConfig,
    tabMatchesUrl
  };
}

function isTrustedOffscreenSender(sender) {
  if (!globalThis.chrome?.runtime?.getURL) return false;
  return sender?.url === chrome.runtime.getURL("offscreen/offscreen.html");
}

function newSourceCaptureTaskId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `source-capture-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function findWebSource(config, sourcePath, expectedUrl) {
  await ensureOffscreen();
  const response = await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "web-source-exists",
    sourcePath,
    expectedUrl,
    config
  });
  if (!response?.ok) {
    throw new Error(response?.error || "source lookup failed");
  }
  return {
    exists: Boolean(response.result?.exists),
    path: response.result?.path || sourcePath,
    etag: response.result?.etag || null
  };
}

async function captureTabSource(tab, url) {
  if (!tab?.id) {
    throw new Error("active tab id is required");
  }
  if (!globalThis.chrome?.scripting?.executeScript) {
    throw new Error("page capture is unavailable");
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: collectWebPageSnapshot
  });
  const snapshot = results?.[0]?.result;
  return buildWebEvidenceSource({ ...snapshot, url });
}

async function refreshCurrentTabBadge() {
  if (!globalThis.chrome?.tabs?.query) return { ok: false, reason: "tabs unavailable" };
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return { ok: false, reason: "active tab unavailable" };
  return refreshTabBadge(tab);
}

async function refreshTabBadgeById(tabId) {
  if (!Number.isInteger(tabId) || !globalThis.chrome?.tabs?.get) return { ok: false, reason: "tab unavailable" };
  const tab = await chrome.tabs.get(tabId);
  return refreshTabBadge(tab);
}

async function refreshTabBadge(tab, deps = defaultActionDeps()) {
  const tabId = tab?.id;
  if (!Number.isInteger(tabId)) return { ok: false, reason: "tab id unavailable" };
  const generation = beginTabBadgeRefresh(tabId);
  await deps.setBadge("", "#5f6368", tabId);
  let url;
  try {
    url = normalizedHttpUrl(tab?.url || tab?.pendingUrl || "");
  } catch {
    return { ok: true, state: "clear", reason: "unsupported url" };
  }
  try {
    const config = await deps.loadConfig();
    if (!config.databaseId) {
      return { ok: true, state: "clear", reason: "config required" };
    }
    const sourcePath = await webSourcePathForUrl(url, tab?.title || "");
    const existingSource = await deps.findWebSource(config, sourcePath, url);
    if (!existingSource.exists) {
      return { ok: true, state: "clear", reason: "source missing", sourcePath };
    }
    if (!(await badgeRefreshIsCurrent(tabId, generation, url, deps))) {
      return { ok: true, state: "stale", reason: "tab changed", sourcePath };
    }
    await deps.setBadge("IN", "#137333", tabId);
    return { ok: true, state: "source_exists", sourcePath, etag: existingSource.etag };
  } catch (error) {
    return { ok: false, state: "clear", reason: error instanceof Error ? error.message : String(error) };
  }
}

function beginTabBadgeRefresh(tabId) {
  const generation = ++nextBadgeRefreshGeneration;
  activeBadgeRefreshes.set(tabId, generation);
  return generation;
}

function invalidateTabBadgeRefresh(tabId) {
  if (!Number.isInteger(tabId)) return;
  activeBadgeRefreshes.set(tabId, ++nextBadgeRefreshGeneration);
}

function invalidateAllBadgeRefreshes() {
  nextBadgeRefreshGeneration += 1;
  activeBadgeRefreshes.clear();
}

async function badgeRefreshIsCurrent(tabId, generation, expectedUrl, deps) {
  if (activeBadgeRefreshes.get(tabId) !== generation) return false;
  return deps.tabMatchesUrl(tabId, expectedUrl);
}

async function tabMatchesUrl(tabId, expectedUrl) {
  if (!Number.isInteger(tabId) || !globalThis.chrome?.tabs?.get) return false;
  try {
    const tab = await chrome.tabs.get(tabId);
    return normalizedHttpUrl(tab?.url || tab?.pendingUrl || "") === normalizedHttpUrl(expectedUrl);
  } catch {
    return false;
  }
}

async function invalidateAndClearTabBadges() {
  invalidateAllBadgeRefreshes();
  if (!globalThis.chrome?.tabs?.query || !globalThis.chrome?.action?.setBadgeText) return;
  let tabs;
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  await Promise.allSettled(
    tabs.filter((tab) => Number.isInteger(tab?.id)).map((tab) => setActionBadge("", "#5f6368", tab.id))
  );
}

async function createSettingsContextMenu() {
  if (!globalThis.chrome?.contextMenus) return;
  if (typeof chrome.contextMenus.remove === "function") {
    await Promise.all([CREATE_WIKI_MENU_ID, SAVE_EVIDENCE_MENU_ID, SETTINGS_MENU_ID].map((id) => chrome.contextMenus.remove(id).catch(() => {})));
  }
  chrome.contextMenus.create({
    id: CREATE_WIKI_MENU_ID,
    title: "Save source and create page",
    contexts: ["action"]
  });
  chrome.contextMenus.create({
    id: SAVE_EVIDENCE_MENU_ID,
    title: "Save source only",
    contexts: ["action"]
  });
  chrome.contextMenus.create({
    id: SETTINGS_MENU_ID,
    title: "Settings",
    contexts: ["action"]
  });
}

export function createSettingsContextMenuForTest() {
  return createSettingsContextMenu();
}

async function handleContextMenuClick(info, tab) {
  if (info?.menuItemId === SETTINGS_MENU_ID) {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (info?.menuItemId === CREATE_WIKI_MENU_ID) {
    await handleActionClick(tab);
    return;
  }
  if (info?.menuItemId === SAVE_EVIDENCE_MENU_ID) {
    await handleActionClick(tab, defaultActionDeps(), { queueGeneration: false });
  }
}

export function handleContextMenuClickForTest(info, tab) {
  return handleContextMenuClick(info, tab);
}

export function resetSourceCaptureInFlightForTest() {
  activeSourceCaptures.clear();
}

async function ensureOffscreen() {
  const url = chrome.runtime.getURL("offscreen/offscreen.html");
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [url]
  });
  if (contexts.length > 0) return;
  try {
    await chrome.offscreen.createDocument({
      url: "offscreen/offscreen.html",
      reasons: [chrome.offscreen.Reason.DOM_PARSER],
      justification: "Run Internet Identity and authenticated VFS calls in a DOM context."
    });
  } catch (error) {
    const retryContexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [url]
    });
    if (retryContexts.length > 0) return;
    throw error;
  }
}

export function validateSaveSource(capture, sender) {
  const senderProvider = providerForUrl(sender?.tab?.url);
  if (!senderProvider) {
    throw new Error("save-source sender must be a supported AI conversation tab");
  }
  const captureProvider = providerForUrl(capture?.url);
  if (!captureProvider) {
    throw new Error("capture url must be a supported AI conversation");
  }
  if (senderProvider !== captureProvider) {
    throw new Error("capture provider must match sender origin");
  }
  if (capture.provider !== captureProvider) {
    throw new Error("capture provider must match sender origin");
  }
  const rule = PROVIDERS[captureProvider];
  if (!isConversationUrl(capture.url, rule)) {
    throw new Error(`capture url must use ${rule.pathHint}`);
  }
  if (typeof capture.conversationTitle !== "string") {
    throw new Error("capture conversationTitle must be a string");
  }
  if (!isIsoDateTime(capture.capturedAt)) {
    throw new Error("capture capturedAt must be an ISO timestamp");
  }
  if (!Array.isArray(capture.messages) || capture.messages.length === 0) {
    throw new Error("capture messages must be a non-empty array");
  }
  if (capture.messages.length > MAX_MESSAGE_COUNT) {
    throw new Error(`capture messages must not exceed ${MAX_MESSAGE_COUNT}`);
  }
  for (const message of capture.messages) {
    if (typeof message?.role !== "string" || typeof message?.content !== "string") {
      throw new Error("capture messages must contain string role and content");
    }
    if (!ALLOWED_MESSAGE_ROLES.has(message.role)) {
      throw new Error("capture message role must be user, assistant, or system");
    }
    if (message.content.length > MAX_MESSAGE_CONTENT_CHARS) {
      throw new Error(`capture message content must not exceed ${MAX_MESSAGE_CONTENT_CHARS} characters`);
    }
  }
  if (estimatedEvidenceSourceSize(capture) > MAX_EVIDENCE_SOURCE_CHARS) {
    throw new Error(`capture evidence source must not exceed ${MAX_EVIDENCE_SOURCE_CHARS} characters`);
  }
}

function providerForUrl(value) {
  try {
    const origin = new URL(value).origin;
    for (const [provider, rule] of Object.entries(PROVIDERS)) {
      if (rule.origins.has(origin)) return provider;
    }
    return "";
  } catch {
    return "";
  }
}

function isConversationUrl(value, rule) {
  try {
    return rule.pathPattern.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

function isIsoDateTime(value) {
  if (typeof value !== "string" || !value.includes("T")) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp);
}

function estimatedEvidenceSourceSize(capture) {
  return (
    String(capture.provider || "").length +
    String(capture.url || "").length +
    String(capture.capturedAt || "").length +
    String(capture.conversationTitle || "").length +
    capture.messages.reduce((total, message) => total + message.role.length + message.content.length + 64, 256)
  );
}

async function loadConfig() {
  const stored = await chrome.storage.sync.get(DEFAULT_CONFIG);
  return {
    canisterId: DEFAULT_CONFIG.canisterId,
    databaseId: String(stored.databaseId || DEFAULT_CONFIG.databaseId),
    host: DEFAULT_CONFIG.host,
    showSaveControls: asBoolean(stored.showSaveControls),
    webTargetRoot: normalizeKnowledgeTargetRoot(stored.webTargetRoot ?? DEFAULT_CONFIG.webTargetRoot),
    conversationTargetRoot: normalizeKnowledgeTargetRoot(stored.conversationTargetRoot ?? DEFAULT_CONFIG.conversationTargetRoot)
  };
}

async function saveConfig(config) {
  const stored = await chrome.storage.sync.get(DEFAULT_CONFIG);
  const hasDatabaseId = Object.prototype.hasOwnProperty.call(config || {}, "databaseId");
  const hasShowSaveControls = Object.prototype.hasOwnProperty.call(config || {}, "showSaveControls");
  const databaseId = hasDatabaseId ? String(config?.databaseId || "").trim() : String(stored.databaseId || "").trim();
  const showSaveControls = hasShowSaveControls
    ? asBoolean(config.showSaveControls)
    : asBoolean(stored.showSaveControls);
  const webTargetRoot = normalizeKnowledgeTargetRoot(config?.webTargetRoot === undefined ? stored.webTargetRoot : config.webTargetRoot);
  const conversationTargetRoot = normalizeKnowledgeTargetRoot(config?.conversationTargetRoot === undefined ? stored.conversationTargetRoot : config.conversationTargetRoot);
  await chrome.storage.sync.set({ databaseId, showSaveControls, webTargetRoot, conversationTargetRoot });
  await chrome.storage.sync.remove?.(["canisterId", "host", "generatorUrl", "recallEnabled"]);
}

function withFixedRuntimeConfig(config) {
  return {
    ...config,
    canisterId: DEFAULT_CONFIG.canisterId,
    host: DEFAULT_CONFIG.host
  };
}

function asBoolean(value) {
  return value === true || value === "true";
}

async function setActionBadge(text, color, tabId = undefined) {
  if (!globalThis.chrome?.action) return;
  const details = Number.isInteger(tabId) ? { tabId } : {};
  await chrome.action.setBadgeText({ ...details, text });
  await chrome.action.setBadgeBackgroundColor({ ...details, color });
}

async function openSettings() {
  await chrome.runtime.openOptionsPage();
}

async function openSettingsOnce(open = openSettings) {
  const now = Date.now();
  if (now - lastSettingsOpenedAt < SETTINGS_OPEN_THROTTLE_MS) return;
  lastSettingsOpenedAt = now;
  await open();
}

async function reserveSourceCapture(key, taskId = "") {
  const now = Date.now();
  const active = activeSourceCaptures.get(key);
  if (active !== undefined) {
    if (active.expiresAt <= now) {
      activeSourceCaptures.delete(key);
    } else if (active.pending) {
      return false;
    } else {
      const current = await readInFlightRecord();
      if (current?.key === key && current.taskId === active.taskId && current.expiresAt > now) {
        return false;
      }
      activeSourceCaptures.delete(key);
    }
  }
  const expiresAt = now + SOURCE_CAPTURE_IN_FLIGHT_TTL_MS;
  activeSourceCaptures.set(key, { taskId, expiresAt, pending: true });
  try {
    const current = await readInFlightRecord();
    if (current?.key === key && current.expiresAt > now) {
      activeSourceCaptures.delete(key);
      return false;
    }
    await writeInFlightRecord({ key, taskId, expiresAt });
    activeSourceCaptures.set(key, { taskId, expiresAt, pending: false });
    return true;
  } catch (error) {
    activeSourceCaptures.delete(key);
    throw error;
  }
}

async function releaseSourceCapture(key, taskId = "") {
  activeSourceCaptures.delete(key);
  const current = await readInFlightRecord();
  if (current?.key === key && (!taskId || current.taskId === taskId)) {
    await chrome.storage.session.remove(SOURCE_CAPTURE_IN_FLIGHT_KEY);
  }
}

async function isActiveSourceCapture(key, taskId) {
  const active = activeSourceCaptures.get(key);
  if (active !== undefined) {
    if (active.expiresAt <= Date.now()) {
      activeSourceCaptures.delete(key);
      return false;
    }
    const current = await readInFlightRecord();
    return current?.key === key && current.taskId === taskId;
  }
  const current = await readInFlightRecord();
  return current?.key === key && current.taskId === taskId && current.expiresAt > Date.now();
}

async function readInFlightRecord() {
  if (!globalThis.chrome?.storage?.session) return null;
  const values = await chrome.storage.session.get(SOURCE_CAPTURE_IN_FLIGHT_KEY);
  const raw = values?.[SOURCE_CAPTURE_IN_FLIGHT_KEY];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.key !== "string" || typeof parsed?.expiresAt !== "number") return null;
    return {
      key: parsed.key,
      taskId: typeof parsed.taskId === "string" ? parsed.taskId : "",
      expiresAt: parsed.expiresAt
    };
  } catch {
    return null;
  }
}

async function writeInFlightRecord(record) {
  if (!globalThis.chrome?.storage?.session) return;
  await chrome.storage.session.set({ [SOURCE_CAPTURE_IN_FLIGHT_KEY]: JSON.stringify(record) });
}

function sourceCaptureInFlightKey(databaseId, url) {
  return `${databaseId}:${url}`;
}

function requireSessionKey(key) {
  if (typeof key !== "string" || !key.startsWith("kinic-current-tab-export-")) {
    throw new Error("invalid export state key");
  }
}

function stateStatus(value) {
  try {
    return JSON.parse(value)?.status || "";
  } catch {
    return "";
  }
}

function describeMessageType(message) {
  if (!message || typeof message !== "object") return typeof message;
  return typeof message.type === "string" && message.type ? message.type : "missing";
}
