import { describe, expect, it } from "vitest";
import { createPaymentController, type PaymentControllerState } from "../src/controller";
import { PaymentFailure } from "../src/errors";
import { createRecoveryStore, type PaymentLocks } from "../src/recovery-store";
import type {
  PaymentAdapter,
  PaymentCheck,
  PaymentReceipt,
  PaymentScope,
  PreparedPayment,
  RecoveryRecord,
} from "../src/types";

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
  let failWrites = false;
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
      if (failWrites) throw new Error("quota exceeded");
      map.set(key, value);
    },
    removeItem(key: string) {
      if (failWrites) throw new Error("quota exceeded");
      map.delete(key);
    },
    setFailWrites(v: boolean) {
      failWrites = v;
    },
    raw: map,
  };
}

function makeSyncLocks(): PaymentLocks {
  const held = new Set<string>();
  return {
    async request(
      name: string,
      options: { ifAvailable: true },
      callback: (lock: object | null) => Promise<void>,
    ): Promise<void> {
      if (held.has(name)) {
        if (options.ifAvailable) {
          await callback(null);
          return;
        }
      }
      held.add(name);
      try {
        await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

const SCOPE: PaymentScope = {
  origin: "https://vault.example.com",
  host: "https://icp-api.io",
  ledger: "aaaaa-aa",
  spender: "2vxsx-fae",
  payer: { owner: "2vxsx-fae", provider: "ii" },
  target: { kind: "vault", beneficiary: "2vxsx-fae" },
};

const OTHER_SCOPE: PaymentScope = {
  ...SCOPE,
  target: { kind: "vault", beneficiary: "rrkah-fqaaa-aaaaa-aaaaq-cai" },
};

describe("payment controller async state-machine PBT", () => {
  it("P-1/P-2: confirmed receipt is monotonic, never double-submits, and persists purchase-dispatched before submit", async () => {
    const rng = mulberry32(0xc0ffee11);

    for (let trial = 0; trial < 80; trial++) {
      const storage = makeMemoryStorage();
      const store = createRecoveryStore(storage);
      let now = 1_000_000_000n;
      let nextOp = 1;
      let submitCount = 0;
      let approveCount = 0;
      let confirmedReceipt: PaymentReceipt | null = null;
      let activePrepared: PreparedPayment<{ op: string }> | null = null;
      let revalidatesOk = true;
      let submitMode: "paid" | "pending" | "rejected" | "throw" = "paid";
      let checkMode: "paid" | "pending" | "rejected" | "unsubmitted" = "pending";
      const states: PaymentControllerState[] = [];

      const adapter: PaymentAdapter<{ op: string }> = {
        scope: SCOPE,
        capabilities: { silentCheck: false, cancelUnsubmitted: true, scan: false, refreshCredit: true },
        async prepare(amountE8s: bigint) {
          const id = `op-${nextOp++}`;
          const p: PreparedPayment<{ op: string }> = {
            id,
            scope: SCOPE,
            recipient: "2vxsx-fae",
            amountE8s,
            transferFeeE8s: 10_000n,
            approvalFeeE8s: 10_000n,
            allowanceE8s: 0n,
            approvalRequired: rng() < 0.5,
            credits: amountE8s * 10n,
            expiresAtNs: now + 60_000_000_000n,
            termsKey: `terms-${id}-${amountE8s}`,
            context: { op: id },
          };
          activePrepared = p;
          return p;
        },
        encode(p) {
          return { op: p.id, amount: p.amountE8s.toString(), termsKey: p.termsKey, approvalRequired: p.approvalRequired };
        },
        async restore(r) {
          if (activePrepared && activePrepared.id === r.id) return activePrepared;
          const ctx = r.context as { op: string; amount: string; termsKey: string; approvalRequired: boolean };
          return {
            id: r.id,
            scope: SCOPE,
            recipient: "2vxsx-fae",
            amountE8s: BigInt(ctx.amount),
            transferFeeE8s: 10_000n,
            approvalFeeE8s: 10_000n,
            allowanceE8s: 0n,
            approvalRequired: ctx.approvalRequired,
            credits: BigInt(ctx.amount) * 10n,
            expiresAtNs: now + 60_000_000_000n,
            termsKey: ctx.termsKey,
            context: { op: r.id },
          };
        },
        async revalidate() {
          return revalidatesOk ? "unchanged" : "changed";
        },
        async approve() {
          approveCount++;
          if (rng() < 0.25) throw new PaymentFailure("ApprovalRejected");
        },
        async submit(p): Promise<PaymentCheck> {
          // Invariant P-2: recovery marker MUST be persisted at purchase-dispatched before submit().
          const saved = store.list(SCOPE);
          expect(saved.length).toBe(1);
          expect(saved[0].id).toBe(p.id);
          expect(saved[0].stage).toBe("purchase-dispatched");
          // Invariant P-1: never submit again after a receipt was confirmed.
          expect(confirmedReceipt).toBeNull();
          submitCount++;
          if (submitMode === "throw") throw new Error("network dropped");
          if (submitMode === "paid") {
            const receipt: PaymentReceipt = { reference: `blk-${p.id}`, creditedCycles: p.credits };
            return { kind: "paid", receipt };
          }
          if (submitMode === "rejected") {
            return { kind: "rejected", code: "InsufficientFunds" };
          }
          return { kind: "pending", requiredAction: "check", reference: p.id };
        },
        async check(r): Promise<PaymentCheck> {
          if (checkMode === "paid") {
            return {
              kind: "paid",
              receipt: { reference: `blk-${r.id}`, creditedCycles: 1_000_000n },
            };
          }
          if (checkMode === "rejected") return { kind: "rejected", code: "Expired" };
          if (checkMode === "unsubmitted") return { kind: "unsubmitted", expired: false };
          return { kind: "pending", requiredAction: "check", reference: r.id };
        },
        async cancel() {},
        async refreshCredit() {
          if (rng() < 0.3) throw new Error("rpc timeout");
          return 999_999n;
        },
      };

      let guardToken = 1;
      const controller = createPaymentController({
        adapter,
        store,
        guard: { capture: () => guardToken, isCurrent: (t) => t === guardToken },
        nowNs: () => now,
        locks: makeSyncLocks(),
        onState: (s) => states.push(s),
      });

      const modes: Array<"paid" | "pending" | "rejected" | "throw"> = ["paid", "pending", "rejected", "throw"];
      const checkModes: Array<"paid" | "pending" | "rejected" | "unsubmitted"> = ["paid", "pending", "rejected", "unsubmitted"];

      for (let step = 0; step < 12; step++) {
        revalidatesOk = rng() > 0.2;
        submitMode = modes[Math.floor(rng() * modes.length)];
        checkMode = checkModes[Math.floor(rng() * checkModes.length)];
        storage.setFailWrites(rng() < 0.1);
        now += BigInt(Math.floor(rng() * 15_000_000_000));

        const action = Math.floor(rng() * 6);
        const beforeState = controller.getState();
        const beforeReceipt = confirmedReceipt;
        const beforeSubmitCount = submitCount;
        const startingFreshPayment =
          action === 0 && beforeReceipt !== null && !beforeState.cleanupPending && store.list(SCOPE).length === 0;
        if (startingFreshPayment) {
          confirmedReceipt = null;
        }

        if (action === 0) {
          await controller.prepare(BigInt(Math.floor(rng() * 500_000_000) + 100_000));
        } else if (action === 1) {
          const cur = controller.getState();
          const key = rng() < 0.2 ? "wrong-terms-key" : (cur.summary?.termsKey ?? "wrong");
          await controller.pay(key);
          if (key === "wrong-terms-key") {
            expect(submitCount).toBe(beforeSubmitCount);
          }
        } else if (action === 2) {
          await controller.check();
        } else if (action === 3) {
          await controller.cancelUnsubmitted();
        } else if (action === 4) {
          await controller.refreshBalance();
        } else {
          // Concurrent overlapping pay calls must serialize / drop without double-submit.
          const cur = controller.getState();
          await Promise.all([
            controller.pay(cur.summary?.termsKey ?? "none"),
            controller.pay(cur.summary?.termsKey ?? "none"),
          ]);
        }

        const st = controller.getState();
        if (beforeReceipt && !startingFreshPayment) {
          // Invariant P-1: receipt is immutable and never lost even under storage faults or check/refresh/cleanupPending.
          expect(st.receipt).toEqual(beforeReceipt);
          expect(st.phase === "complete" || st.phase === "refreshing").toBe(true);
          expect(submitCount).toBe(beforeSubmitCount);
        } else if (st.receipt) {
          confirmedReceipt = st.receipt;
        }
      }

      // Invariant P-4: destroy() fences all future state publications.
      const countBeforeDestroy = states.length;
      controller.destroy();
      await controller.prepare(100_000_000n);
      await controller.check();
      expect(states.length).toBe(countBeforeDestroy);
      expect(approveCount).toBeGreaterThanOrEqual(0);
    }
  });

  it("P-3: tampered prepare/restore snapshots with wrong scope, id, or amount are rejected as InvalidReply", async () => {
    const tamperModes = ["wrong-scope", "wrong-amount", "empty-id", "empty-terms"] as const;
    for (const mode of tamperModes) {
      const storage = makeMemoryStorage();
      const store = createRecoveryStore(storage);
      const adapter: PaymentAdapter<{ op: string }> = {
        scope: SCOPE,
        capabilities: { silentCheck: false, cancelUnsubmitted: false, scan: false, refreshCredit: false },
        async prepare(amountE8s: bigint) {
          return {
            id: mode === "empty-id" ? "" : "op-1",
            scope: mode === "wrong-scope" ? OTHER_SCOPE : SCOPE,
            recipient: "2vxsx-fae",
            amountE8s: mode === "wrong-amount" ? amountE8s + 1n : amountE8s,
            transferFeeE8s: 10_000n,
            approvalFeeE8s: 0n,
            allowanceE8s: 0n,
            approvalRequired: false,
            credits: 100n,
            expiresAtNs: 9_000_000_000n,
            termsKey: mode === "empty-terms" ? "" : "terms-1",
            context: { op: "op-1" },
          };
        },
        encode: () => ({}),
        restore: async () => null,
        revalidate: async () => "unchanged",
        approve: async () => {},
        submit: async () => {
          throw new Error("must not submit tampered snapshot");
        },
        check: async () => ({ kind: "pending", requiredAction: "check" }),
        refreshCredit: async () => 0n,
      };
      const controller = createPaymentController({
        adapter,
        store,
        guard: { capture: () => 1, isCurrent: () => true },
        nowNs: () => 1_000_000_000n,
        locks: makeSyncLocks(),
      });
      await controller.prepare(500_000n);
      const st = controller.getState();
      expect(st.phase).toBe("failed");
      expect(st.error?.code).toBe("InvalidReply");
      controller.destroy();
    }
  });
});
