import assert from "node:assert/strict";
import test from "node:test";
import { Session } from "@kinic/vault-client/session";
import { VaultEngine } from "../src/vault/vault-engine.ts";

const id = new Uint8Array(16).fill(7);
const objectIdHex = "07".repeat(16);
const passphraseMetadata = {
  kind: "note",
  title: "Hardware Wallet",
  mime: "application/vnd.kinic.passphrase+json",
  favorite: true,
  tags: ["seed"],
};
const revision = { object: id, vault: id, revision: 1n, sequence: 1n, deleted: false };

test("VaultEngine.readItem parses passphrase JSON payload separately from notes and preserves mime", async () => {
  const session = new Session();
  const payload = { phrase: "alpha bravo charlie delta", notes: "ledger backup" };
  const client = {
    session,
    listVaults: async () => [{ id, state: { Active: null }, name: ["Vault"] }],
    listAccessibleVaults: async () => ({ entries: [], next: [] }),
    open: async () => { session.root = {}; },
    items: async () => [{ revision, metadata: passphraseMetadata }],
    read: async () => ({
      metadata: passphraseMetadata,
      plaintext: new TextEncoder().encode(JSON.stringify(payload)),
    }),
  };
  const engine = new VaultEngine({
    authSnapshot: async () => ({ isAuthenticated: true, identity: {}, principal: "owner" }),
    createVaultClient: async () => client,
  });
  await engine.unlockVault();

  const listed = engine.listItems({ filter: "notes" });
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].mime, "application/vnd.kinic.passphrase+json");

  const view = await engine.readItem(objectIdHex);
  assert.equal(view.summary.mime, "application/vnd.kinic.passphrase+json");
  assert.equal(view.passphrase, "alpha bravo charlie delta");
  assert.equal(view.notes, "ledger backup");
});
