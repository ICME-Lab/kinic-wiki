// Where: extensions/wiki-clipper/src/ii-auth-client.js
// What: Shared Internet Identity AuthClient factory for extension UI/offscreen pages.
// Why: Keep Wiki and Vault extension authentication flows identical while isolating their derivation origins.
import { AuthClient, IdbStorage } from "@icp-sdk/auth/client";
import { authClientCreateOptions } from "../../../shared/ii-auth/index.js";

export const DEFAULT_II_WINDOW_FEATURES =
  "toolbar=0,location=0,menubar=0,width=500,height=500,left=100,top=100";

export function buildIiAuthOptions({
  identityProvider,
  derivationOrigin,
  maxTimeToLive,
  idleTimeoutMs,
  storageDbName,
  windowOpenerFeatures = DEFAULT_II_WINDOW_FEATURES
}) {
  const createOptions = authClientCreateOptions(idleTimeoutMs);
  if (storageDbName) {
    createOptions.storage = new IdbStorage({ dbName: storageDbName });
  }
  return {
    createOptions,
    loginOptions: {
      identityProvider,
      derivationOrigin,
      maxTimeToLive,
      windowOpenerFeatures
    }
  };
}

export function createIiAuthClient(getOptions, { createAuthClient = (opts) => AuthClient.create(opts) } = {}) {
  let clientPromise = null;

  function getAuthClient() {
    if (!clientPromise) {
      const { createOptions } = getOptions();
      const pending = Promise.resolve()
        .then(() => createAuthClient(createOptions))
        .catch((error) => {
          if (clientPromise === pending) {
            clientPromise = null;
          }
          throw error;
        });
      clientPromise = pending;
    }
    return clientPromise;
  }

  function resetAuthClient() {
    clientPromise = null;
  }

  async function authSnapshot() {
    const client = await getAuthClient();
    const authenticated = await client.isAuthenticated();
    if (!authenticated) {
      return { isAuthenticated: false, identity: null, principal: null };
    }
    const identity = client.getIdentity();
    const principal = identity.getPrincipal();
    if (principal.isAnonymous()) {
      return { isAuthenticated: false, identity: null, principal: null };
    }
    return {
      isAuthenticated: true,
      identity,
      principal: principal.toText()
    };
  }

  async function loginWithInternetIdentity() {
    const client = await getAuthClient();
    const { loginOptions } = getOptions();
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };

      const hasWindowOpen =
        typeof globalThis.window !== "undefined" &&
        typeof globalThis.window.open === "function";
      const originalOpen = hasWindowOpen ? globalThis.window.open : null;
      let popupBlocked = false;

      if (hasWindowOpen) {
        globalThis.window.open = function (...args) {
          const opened = originalOpen.apply(this, args);
          if (!opened) {
            popupBlocked = true;
          }
          return opened;
        };
      }

      try {
        Promise.resolve(
          client.login({
            ...loginOptions,
            onSuccess: () => finish(resolve),
            onError: (error) =>
              finish(
                reject,
                new Error(error ? String(error) : "Internet Identity sign-in failed.")
              )
          })
        ).catch((error) => finish(reject, error));
      } catch (error) {
        finish(reject, error);
      } finally {
        if (hasWindowOpen) {
          globalThis.window.open = originalOpen;
        }
      }

      if (popupBlocked) {
        finish(
          reject,
          new Error(
            "Could not open the Internet Identity window. Allow popups for this extension and try again."
          )
        );
      }
    });
    const snapshot = await authSnapshot();
    if (!snapshot.isAuthenticated || !snapshot.principal) {
      throw new Error("Internet Identity returned an anonymous principal.");
    }
    return snapshot;
  }

  async function logoutInternetIdentity() {
    const client = await getAuthClient();
    await client.logout();
    resetAuthClient();
    return { isAuthenticated: false, identity: null, principal: null };
  }

  return {
    getAuthClient,
    resetAuthClient,
    authSnapshot,
    loginWithInternetIdentity,
    logoutInternetIdentity
  };
}
