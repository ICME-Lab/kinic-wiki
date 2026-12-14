// Where: extensions/vault-autofill/src/offscreen.ts
// What: MV3 offscreen document entrypoint hosting the in-memory VaultEngine.
// Why: Internet Identity AuthClient and IndexedDB BrowserDeviceKeys require a DOM context, not a service worker.
import { VaultEngine } from "./vault-engine.ts";
import type { ItemCategoryFilter, SaveCredentialInput, VaultLoginTarget } from "./types.ts";

let engine = new VaultEngine();

export function setOffscreenEngineForTest(nextEngine: VaultEngine): void {
  engine = nextEngine;
}

export async function handleOffscreenMessage(message: Record<string, unknown>): Promise<unknown> {
  switch (message.type) {
    case "auth-status":
      return engine.authStatus();
    case "get-state":
      return engine.getState();
    case "list-vaults":
      return engine.listVaults();
    case "create-vault":
      return engine.createVault();
    case "unlock-vault":
      return engine.unlockVault(
        typeof message.vaultIdHex === "string" ? message.vaultIdHex : undefined
      );
    case "refresh-items":
      return engine.refreshItems();
    case "lock-vault":
      return engine.lockVault();
    case "reload-auth-session":
      return engine.reloadAuthSession();
    case "forget-and-reset":
      return engine.forgetAndReset();
    case "list-items": {
      const url = typeof message.url === "string" ? message.url : undefined;
      const listed = engine.listItems({
        url,
        query: typeof message.query === "string" ? message.query : undefined,
        filter: (message.filter as ItemCategoryFilter | undefined) ?? "all"
      });
      const matches = url ? (await engine.getLoginMatchesForUrl(url)).matches : [];
      return { ...listed, matches };
    }
    case "get-login-matches-for-url":
      return engine.getLoginMatchesForUrl(typeof message.url === "string" ? message.url : "");
    case "read-login-for-url":
      return engine.readLoginForUrl(
        (message.loginTarget ?? message.target) as VaultLoginTarget,
        String(message.url ?? "")
      );
    case "get-matches-for-url":
      return engine.getMatchesForUrl(typeof message.url === "string" ? message.url : "");
    case "read-item":
      if (typeof message.objectIdHex !== "string" || !message.objectIdHex) {
        throw new Error("Item identifier is required.");
      }
      return engine.readItem(message.objectIdHex);
    case "save-credential":
      return engine.saveCredential(message.input as SaveCredentialInput);
    case "delete-item":
      if (typeof message.objectIdHex !== "string" || !message.objectIdHex) {
        throw new Error("Item identifier is required.");
      }
      return engine.deleteItem(message.objectIdHex);
    case "evaluate-submitted-login":
      return engine.evaluateSubmittedLogin({
        url: typeof message.url === "string" ? message.url : "",
        username: typeof message.username === "string" ? message.username : "",
        password: typeof message.password === "string" ? message.password : "",
        pageTitle: typeof message.pageTitle === "string" ? message.pageTitle : undefined
      });
    default:
      throw new Error(`Unsupported offscreen action: ${String(message.type)}`);
  }
}

declare const chrome: {
  runtime?: {
    id?: string;
    onMessage?: {
      addListener: (
        cb: (
          message: Record<string, unknown>,
          sender: { id?: string; tab?: unknown; url?: string },
          sendResponse: (response: unknown) => void
        ) => boolean
      ) => void;
    };
  };
};

export function isTrustedOffscreenSender(
  sender: { id?: string; tab?: unknown; url?: string } | null | undefined,
  runtimeId: string | undefined = typeof chrome !== "undefined" ? chrome.runtime?.id : undefined
): boolean {
  if (!sender || !runtimeId || sender.id !== runtimeId) return false;
  // Reject content scripts (which always have a tab) and any non-extension context.
  if (sender.tab) return false;
  if (sender.url && !sender.url.startsWith(`chrome-extension://${runtimeId}/`)) return false;
  return true;
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== "vault-offscreen") return false;
    if (!isTrustedOffscreenSender(sender)) {
      sendResponse({ ok: false, error: "Unauthorized sender." });
      return false;
    }
    handleOffscreenMessage(message).then(
      (result) => sendResponse({ ok: true, result }),
      (error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
    );
    return true;
  });
}
