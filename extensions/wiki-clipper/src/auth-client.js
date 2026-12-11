// Where: extensions/wiki-clipper/src/auth-client.js
// What: Internet Identity AuthClient helpers for Wiki extension UI/offscreen pages.
// Why: MV3 service workers lack a stable window context for AuthClient.
import {
  AUTH_SESSION_TTL_MS,
  AUTH_SESSION_TTL_NS,
  MAINNET_II_PROVIDER_URL
} from "../../../shared/ii-auth/index.js";
import { buildIiAuthOptions, createIiAuthClient } from "./ii-auth-client.js";
import { RUNTIME_DERIVATION_ORIGIN } from "./runtime-config.js";

export const AUTH_OPTIONS = buildIiAuthOptions({
  identityProvider: MAINNET_II_PROVIDER_URL,
  derivationOrigin: RUNTIME_DERIVATION_ORIGIN,
  maxTimeToLive: AUTH_SESSION_TTL_NS,
  idleTimeoutMs: AUTH_SESSION_TTL_MS
});

const wikiAuthClient = createIiAuthClient(() => AUTH_OPTIONS);

export const getAuthClient = wikiAuthClient.getAuthClient;
export const resetAuthClient = wikiAuthClient.resetAuthClient;
export const authSnapshot = wikiAuthClient.authSnapshot;
export const loginWithInternetIdentity = wikiAuthClient.loginWithInternetIdentity;
export const logoutInternetIdentity = wikiAuthClient.logoutInternetIdentity;
