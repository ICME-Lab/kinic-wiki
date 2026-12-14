// Where: extensions/vault-autofill/src/types.ts
// What: Shared type definitions for Kinic Vault Chrome extension messaging and UI state.
// Why: Keep popup, service worker, offscreen engine, and content scripts strongly typed.
import type { CredentialCustomField } from "@kinic/vault-crypto/credential";

export type VaultSummary = {
  idHex: string;
  name: string;
  role: "Owner" | "Editor" | "Viewer";
  isOwned: boolean;
  canWrite: boolean;
};

export type VaultItemSummary = {
  objectIdHex: string;
  vaultIdHex: string;
  revision: string;
  kind: "credential" | "note" | "attachment";
  mime?: string;
  title: string;
  username: string;
  domains: string[];
  favorite: boolean;
  tags: string[];
  updatedAtMs: number;
};

export type VaultLoginTarget = Pick<VaultItemSummary, "objectIdHex" | "revision"> & {
  loginIndex: number;
};

export type VaultLoginMatch = VaultItemSummary & VaultLoginTarget;

export type DecryptedLoginEntry = {
  username: string;
  password: string;
  URL: string;
};

export type DecryptedItemView = {
  summary: VaultItemSummary;
  label: string;
  username: string;
  password: string;
  url: string;
  urls: string[];
  additionalLogins?: DecryptedLoginEntry[];
  passphrase?: string;
  notes: string;
  customFields: CredentialCustomField[];
  favorite: boolean;
  tags: string[];
};

export type VaultEngineState = {
  isAuthenticated: boolean;
  principal: string | null;
  vaults: VaultSummary[];
  activeVaultIdHex: string | null;
  activeVaultName: string | null;
  activeVaultCanWrite: boolean;
  isUnlocked: boolean;
  itemCount: number;
  unlockedAtMs: number | null;
};

export type SaveCredentialInput = {
  objectIdHex?: string;
  expectedVaultIdHex?: string;
  expectedPrincipal?: string | null;
  expectedUnlockedAtMs?: number | null;
  expectedRevision?: string;
  loginIndex?: number;
  submittedUrl?: string;
  title: string;
  username: string;
  password: string;
  url: string;
  urls?: string[];
  additionalLogins?: DecryptedLoginEntry[];
  notes?: string;
  customFields?: CredentialCustomField[];
  favorite?: boolean;
  tags?: string[];
};

export type PendingSavePrompt = {
  id: string;
  tabId: number;
  vaultIdHex: string;
  vaultName?: string;
  principal?: string | null;
  unlockedAtMs?: number | null;
  mode: "create" | "update";
  existingObjectIdHex?: string;
  existingRevision?: string;
  existingLoginIndex?: number;
  domain: string;
  url: string;
  title: string;
  username: string;
  password: string;
  createdAtMs: number;
};

export type VaultExtensionSettings = {
  selectedVaultIdHex: string;
  autoLockMinutes: number;
  inlineTriggerEnabled: boolean;
  saveBannerEnabled: boolean;
};

export const DEFAULT_EXTENSION_SETTINGS: VaultExtensionSettings = {
  selectedVaultIdHex: "",
  autoLockMinutes: 30,
  inlineTriggerEnabled: true,
  saveBannerEnabled: true
};

export type ItemCategoryFilter = "all" | "logins" | "favorites" | "notes";
