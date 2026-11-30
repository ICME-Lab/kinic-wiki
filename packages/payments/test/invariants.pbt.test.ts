import { describe, expect, it } from "vitest";
import { formatKinicExact, parseKinic, totalDebit } from "../src/amounts";
import { PaymentFailure } from "../src/errors";
import { createRecoveryStore, recoveryTargetKey } from "../src/recovery-store";
import type { PaymentScope, RecoveryRecord } from "../src/types";

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    raw: map,
  };
}

const VAULT_SCOPE: PaymentScope = {
  origin: "https://vault.example.com",
  host: "https://icp-api.io",
  ledger: "aaaaa-aa",
  spender: "2vxsx-fae",
  payer: { owner: "2vxsx-fae", provider: "ii" },
  target: { kind: "vault", beneficiary: "2vxsx-fae" },
};

const STAGES: RecoveryRecord["stage"][] = [
  "quote-dispatched",
  "approval-dispatched",
  "approved",
  "purchase-dispatched",
  "paid",
];

describe("payments property-based invariants", () => {
  it("I-6: parseKinic(formatKinicExact(x)) === x for all positive e8s amounts", () => {
    const rng = mulberry32(0x7777aaaa);
    const edges = [1n, 10n, 99_999_999n, 100_000_000n, 100_000_001n, 10n ** 18n, (1n << 63n) - 1n];
    for (const x of edges) {
      expect(parseKinic(formatKinicExact(x))).toBe(x);
    }
    for (let i = 0; i < 500; i++) {
      const hi = BigInt(Math.floor(rng() * 1_000_000_000));
      const lo = BigInt(Math.floor(rng() * 100_000_000));
      const x = hi * 100_000_000n + lo + 1n;
      const formatted = formatKinicExact(x);
      expect(parseKinic(formatted)).toBe(x);
      // Canonical formatting has no trailing fractional zeros or trailing dot.
      expect(formatted).not.toMatch(/\.\d*0$/);
      expect(formatted).not.toMatch(/\.$/);
    }
  });

  it("I-6b: totalDebit is monotonic in amount and includes approvalFee iff approvalRequired", () => {
    const rng = mulberry32(0x11223344);
    for (let i = 0; i < 200; i++) {
      const amountE8s = BigInt(Math.floor(rng() * 1e9)) + 1n;
      const transferFeeE8s = BigInt(Math.floor(rng() * 1e5));
      const approvalFeeE8s = BigInt(Math.floor(rng() * 1e5));
      const base = {
        amountE8s,
        transferFeeE8s,
        approvalFeeE8s,
        approvalRequired: false,
      } as Parameters<typeof totalDebit>[0];
      const withApproval = { ...base, approvalRequired: true };
      expect(totalDebit(base)).toBe(amountE8s + transferFeeE8s);
      expect(totalDebit(withApproval)).toBe(amountE8s + transferFeeE8s + approvalFeeE8s);
      expect(totalDebit(withApproval)).toBeGreaterThanOrEqual(totalDebit(base));
    }
  });

  it("I-7a: recovery-store enforces stage monotonicity except explicit approvalRejected rollback", () => {
    const rng = mulberry32(0x99887766);
    for (let trial = 0; trial < 100; trial++) {
      const storage = makeMemoryStorage();
      const store = createRecoveryStore(storage);
      let currentStageIdx = -1;

      for (let step = 0; step < 20; step++) {
        const nextIdx = Math.floor(rng() * STAGES.length);
        const approvalRejected = rng() < 0.25;
        const record: RecoveryRecord = {
          version: 1,
          id: "op-1",
          stage: STAGES[nextIdx],
          scope: VAULT_SCOPE,
          context: { step },
        };

        const isAllowedRollback =
          approvalRejected &&
          currentStageIdx === STAGES.indexOf("approval-dispatched") &&
          nextIdx === STAGES.indexOf("quote-dispatched");

        if (currentStageIdx === -1 || nextIdx >= currentStageIdx || isAllowedRollback) {
          store.put(record, approvalRejected ? { approvalRejected: true } : undefined);
          currentStageIdx = nextIdx;
          expect(store.list(VAULT_SCOPE)[0]?.stage).toBe(STAGES[currentStageIdx]);
        } else {
          expect(() =>
            store.put(record, approvalRejected ? { approvalRejected: true } : undefined),
          ).toThrow(PaymentFailure);
          expect(store.list(VAULT_SCOPE)[0]?.stage).toBe(STAGES[currentStageIdx]);
        }
      }
    }
  });

  it("I-7b: unrelated malformed kinic.payments.v1:* key in storage must not DoS valid vault recovery", () => {
    const storage = makeMemoryStorage();
    // Simulate a stray or corrupted unrelated key sharing the prefix.
    storage.setItem("kinic.payments.v1:not-valid-json", "{}");
    const store = createRecoveryStore(storage);
    expect(store.hasTargetConflict(VAULT_SCOPE)).toBe(false);
    const rec: RecoveryRecord = {
      version: 1,
      id: "op-valid",
      stage: "quote-dispatched",
      scope: VAULT_SCOPE,
      context: {},
    };
    store.put(rec);
    expect(store.list(VAULT_SCOPE)).toHaveLength(1);
    expect(storage.getItem(recoveryTargetKey(VAULT_SCOPE))).not.toBeNull();
  });
});
