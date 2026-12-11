import test from "node:test";
import assert from "node:assert/strict";
import { IdbStorage } from "@icp-sdk/auth/client";
import { AUTH_OPTIONS } from "../src/auth-client.js";
import { buildIiAuthOptions, createIiAuthClient } from "../src/ii-auth-client.js";

function createFakeAuthClientFactory(stores) {
  return async (createOptions) => {
    const dbKey = createOptions?.storage ? "vault-db" : "default-db";
    if (!stores.has(dbKey)) {
      stores.set(dbKey, { principal: null });
    }
    const store = stores.get(dbKey);
    return {
      async isAuthenticated() {
        return store.principal !== null;
      },
      getIdentity() {
        const principal = store.principal;
        return {
          getPrincipal: () => ({
            isAnonymous: () => principal === null,
            toText: () => principal ?? "2vxsx-fae"
          })
        };
      },
      login({ derivationOrigin, onSuccess }) {
        store.principal = `principal-for-${derivationOrigin}`;
        onSuccess();
      },
      async logout() {
        store.principal = null;
      }
    };
  };
}

test("Wiki and Vault II auth sessions remain isolated across login, reload, and logout", async () => {
  const stores = new Map();
  const createAuthClient = createFakeAuthClientFactory(stores);

  const wikiOptions = buildIiAuthOptions({
    identityProvider: "https://id.ai",
    derivationOrigin: "https://6emaw-iyaaa-aaaay-aacka-cai.icp0.io",
    maxTimeToLive: 1000n,
    idleTimeoutMs: 1000
  });
  const vaultOptions = buildIiAuthOptions({
    identityProvider: "https://id.ai",
    derivationOrigin: "https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io",
    maxTimeToLive: 1000n,
    idleTimeoutMs: 1000,
    storageDbName: "kinic-vault-auth-db"
  });

  assert.equal(wikiOptions.createOptions.storage, undefined);
  assert.ok(vaultOptions.createOptions.storage instanceof IdbStorage);
  assert.equal(AUTH_OPTIONS.createOptions.storage, undefined);

  const wiki = createIiAuthClient(() => wikiOptions, { createAuthClient });
  const vault = createIiAuthClient(() => vaultOptions, { createAuthClient });

  // Signing into Wiki must not authenticate Vault.
  await wiki.loginWithInternetIdentity();
  assert.equal((await wiki.authSnapshot()).isAuthenticated, true);
  assert.equal((await vault.authSnapshot()).isAuthenticated, false);

  // Signing into Vault keeps distinct principals after client reload.
  await vault.loginWithInternetIdentity();
  wiki.resetAuthClient();
  vault.resetAuthClient();
  const wikiReloaded = await wiki.authSnapshot();
  const vaultReloaded = await vault.authSnapshot();
  assert.equal(wikiReloaded.principal, "principal-for-https://6emaw-iyaaa-aaaay-aacka-cai.icp0.io");
  assert.equal(vaultReloaded.principal, "principal-for-https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io");

  // Logging out of Vault must not clear Wiki's session.
  await vault.logoutInternetIdentity();
  wiki.resetAuthClient();
  assert.equal((await vault.authSnapshot()).isAuthenticated, false);
  assert.equal((await wiki.authSnapshot()).isAuthenticated, true);
});

test("loginWithInternetIdentity rejects when popup is blocked or SDK login rejects", async () => {
  const previousWindow = globalThis.window;
  globalThis.window = { open: () => null };
  try {
    const blockedClient = createIiAuthClient(
      () =>
        buildIiAuthOptions({
          identityProvider: "https://id.ai",
          derivationOrigin: "https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io",
          maxTimeToLive: 1000n,
          idleTimeoutMs: 1000,
          storageDbName: "kinic-vault-auth-db"
        }),
      {
        createAuthClient: async () => ({
          async isAuthenticated() {
            return false;
          },
          login() {
            // Simulate SDK calling window.open and returning without invoking callbacks.
            globalThis.window.open("https://id.ai");
          }
        })
      }
    );
    await assert.rejects(
      () => blockedClient.loginWithInternetIdentity(),
      /Could not open the Internet Identity window/
    );
  } finally {
    globalThis.window = previousWindow;
  }

  const rejectingClient = createIiAuthClient(
    () =>
      buildIiAuthOptions({
        identityProvider: "https://id.ai",
        derivationOrigin: "https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io",
        maxTimeToLive: 1000n,
        idleTimeoutMs: 1000,
        storageDbName: "kinic-vault-auth-db"
      }),
    {
      createAuthClient: async () => ({
        async isAuthenticated() {
          return false;
        },
        async login() {
          throw new Error("SDK login rejected");
        }
      })
    }
  );
  await assert.rejects(() => rejectingClient.loginWithInternetIdentity(), /SDK login rejected/);
});
