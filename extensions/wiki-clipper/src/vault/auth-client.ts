// Where: extensions/wiki-clipper/src/vault/auth-client.ts
// What: Internet Identity AuthClient wrapper for the Kinic Vault extension.
// Why: Share the exact same II auth implementation as Kinic Wiki while deriving the Vault canister principal.
import type { Identity } from "@icp-sdk/core/agent";
import { buildIiAuthOptions, createIiAuthClient } from "../ii-auth-client.js";
import { RUNTIME_CONFIG, validateVaultRuntimeConfig } from "./runtime-config.ts";

// 7-day delegation TTL (well below II's 30-day maximum). Unlocked vault keys still
// auto-lock separately according to the user's idle timeout setting (default 30 min).
const VAULT_DELEGATION_DAYS = 7n;
const NANOSECONDS_PER_DAY = 24n * 60n * 60n * 1_000_000_000n;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export const VAULT_AUTH_SESSION_TTL_NS = VAULT_DELEGATION_DAYS * NANOSECONDS_PER_DAY;
export const VAULT_AUTH_SESSION_TTL_MS = Number(VAULT_DELEGATION_DAYS) * MILLISECONDS_PER_DAY;

export const VAULT_AUTH_STORAGE_DB_NAME = "kinic-vault-auth-db";

export function buildVaultAuthOptions(config = RUNTIME_CONFIG) {
  const validated = validateVaultRuntimeConfig(config);
  return buildIiAuthOptions({
    identityProvider: validated.identityProvider,
    derivationOrigin: validated.derivationOrigin,
    maxTimeToLive: VAULT_AUTH_SESSION_TTL_NS,
    idleTimeoutMs: VAULT_AUTH_SESSION_TTL_MS,
    storageDbName: VAULT_AUTH_STORAGE_DB_NAME
  });
}

export type AuthSnapshot = {
  isAuthenticated: boolean;
  identity: Identity | null;
  principal: string | null;
};

const vaultAuthClient = createIiAuthClient(() => buildVaultAuthOptions());

export function getAuthClient() {
  return vaultAuthClient.getAuthClient();
}

export function resetAuthClient(): void {
  vaultAuthClient.resetAuthClient();
}

export function authSnapshot(): Promise<AuthSnapshot> {
  return vaultAuthClient.authSnapshot();
}

export function loginWithInternetIdentity(): Promise<AuthSnapshot> {
  return vaultAuthClient.loginWithInternetIdentity();
}

export function logoutInternetIdentity(): Promise<AuthSnapshot> {
  return vaultAuthClient.logoutInternetIdentity();
}
