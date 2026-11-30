import assert from "node:assert/strict";
import test from "node:test";
import { Session } from "@kinic/vault-client/session";
import { buildCredentialMetadata, matchesDomain } from "@kinic/vault-crypto/credential";
import { VaultEngine } from "../src/vault/vault-engine.ts";

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOMAIN_POOL = [
  "alpha.example.com",
  "beta.example.com",
  "gamma.example.org",
  "delta.service.net",
  "app.bank.co.jp",
];

async function makeEngine(record) {
  const id = new Uint8Array(16).fill(7);
  const objectIdHex = "07".repeat(16);
  const metadata = buildCredentialMetadata(record.label, record);
  const revision = { object: id, vault: id, revision: 1n, sequence: 1n, deleted: false };
  const session = new Session();
  let saved = null;
  let currentRecord = record;
  let currentMetadata = metadata;
  let currentRevision = revision;

  const client = {
    session,
    listVaults: async () => [{ id, state: { Active: null }, name: ["Vault"] }],
    listAccessibleVaults: async () => ({ entries: [], next: [] }),
    open: async () => {
      session.root = {};
    },
    items: async () => [{ revision: currentRevision, metadata: currentMetadata }],
    read: async () => ({
      metadata: currentMetadata,
      plaintext: new TextEncoder().encode(JSON.stringify(currentRecord)),
    }),
    save: async (nextMetadata, plaintext) => {
      currentMetadata = nextMetadata;
      currentRecord = JSON.parse(new TextDecoder().decode(plaintext));
      currentRevision = { ...currentRevision, revision: currentRevision.revision + 1n };
      saved = { metadata: currentMetadata, record: currentRecord };
      return currentRevision;
    },
  };

  const engine = new VaultEngine({
    authSnapshot: async () => ({ isAuthenticated: true, identity: {}, principal: "owner" }),
    createVaultClient: async () => client,
  });
  await engine.unlockVault();
  return { engine, objectIdHex, saved: () => saved };
}

test("I-9a (PBT): multi-login autofill never leaks passwords in listings, binds each login strictly to its domain, and enforces revision checks", async () => {
  const rng = mulberry32(0x2026cafe);

  for (let trial = 0; trial < 40; trial++) {
    const primaryDomain = DOMAIN_POOL[Math.floor(rng() * DOMAIN_POOL.length)];
    const extraCount = Math.floor(rng() * 4);
    const additionalLogins = Array.from({ length: extraCount }, (_, i) => {
      const dom = DOMAIN_POOL[Math.floor(rng() * DOMAIN_POOL.length)];
      return {
        username: `extra_${trial}_${i}`,
        password: `pw_extra_${trial}_${i}`,
        URL: `https://${dom}/login`,
      };
    });
    const record = {
      label: `Site-${trial}`,
      username: `primary_${trial}`,
      password: `pw_primary_${trial}`,
      URL: `https://${primaryDomain}/signin`,
      urls: [`https://${primaryDomain}/signin`],
      additionalLogins,
    };
    const allLogins = [
      { username: record.username, password: record.password, URL: record.URL },
      ...additionalLogins,
    ];

    const { engine } = await makeEngine(record);

    for (const queryDomain of DOMAIN_POOL) {
      const queryUrl = `https://sub.${queryDomain}/auth`;
      const result = await engine.getLoginMatchesForUrl(queryUrl);

      // Expected matching logins from ground truth
      const expected = allLogins
        .map((login, idx) => ({ ...login, idx }))
        .filter((login) => matchesDomain([login.URL], queryUrl));

      assert.equal(result.matches.length, expected.length);

      for (const match of result.matches) {
        // Invariant: password must never leak in listing responses
        assert.equal("password" in match, false);
        const expectedLogin = allLogins[match.loginIndex];
        assert.ok(expectedLogin);
        assert.equal(match.username, expectedLogin.username);

        // Bound read on matching URL returns exact bound credentials
        const filled = await engine.readLoginForUrl(match, queryUrl);
        assert.equal(filled.username, expectedLogin.username);
        assert.equal(filled.password, expectedLogin.password);

        // Cross-domain read must always fail with CREDENTIAL_DOMAIN_MISMATCH
        await assert.rejects(
          engine.readLoginForUrl(match, "https://unrelated.invalid/login"),
          /CREDENTIAL_DOMAIN_MISMATCH/,
        );

        // Stale revision must always fail with ITEM_CHANGED
        await assert.rejects(
          engine.readLoginForUrl({ ...match, revision: "999" }, queryUrl),
          /ITEM_CHANGED/,
        );
      }
    }
  }
});

test("I-9b (PBT): updating any selected login preserves all other logins untouched", async () => {
  const rng = mulberry32(0x1234abcd);

  for (let trial = 0; trial < 30; trial++) {
    const primaryDomain = DOMAIN_POOL[trial % DOMAIN_POOL.length];
    const additionalLogins = Array.from({ length: 1 + (trial % 3) }, (_, i) => ({
      username: `u_${trial}_${i}`,
      password: `p_${trial}_${i}`,
      URL: `https://${DOMAIN_POOL[(trial + i + 1) % DOMAIN_POOL.length]}/login`,
    }));
    const record = {
      label: `Multi-${trial}`,
      username: `main_${trial}`,
      password: `main_pw_${trial}`,
      URL: `https://${primaryDomain}/login`,
      urls: [`https://${primaryDomain}/login`],
      additionalLogins,
    };

    const { engine, objectIdHex, saved } = await makeEngine(record);
    const totalLogins = 1 + additionalLogins.length;
    const targetIdx = Math.floor(rng() * totalLogins);
    const target = targetIdx === 0 ? record : additionalLogins[targetIdx - 1];
    const newPassword = `rotated_${trial}_${targetIdx}`;

    await engine.saveCredential({
      objectIdHex,
      loginIndex: targetIdx,
      expectedRevision: "1",
      title: record.label,
      username: target.username,
      password: newPassword,
      url: target.URL,
    });

    const next = saved().record;
    if (targetIdx === 0) {
      assert.equal(next.password, newPassword);
      assert.deepEqual(next.additionalLogins, additionalLogins);
    } else {
      assert.equal(next.password, record.password);
      assert.equal(next.username, record.username);
      for (let i = 0; i < additionalLogins.length; i++) {
        if (i === targetIdx - 1) {
          assert.equal(next.additionalLogins[i].password, newPassword);
        } else {
          assert.deepEqual(next.additionalLogins[i], additionalLogins[i]);
        }
      }
    }
  }
});
