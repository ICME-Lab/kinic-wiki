use crate::{accounting, payment_holds, state};
use candid::Principal;
use kinic_sqlite_compat::{self as sqlite, params};
use proptest::prelude::*;
use std::collections::BTreeMap;

const STORAGE_DENOMINATOR: i64 = 1_073_741_824 * 1000;

fn owner_text(n: u8) -> String {
    Principal::from_slice(&[n.max(1)]).to_text()
}

fn reset_tables() {
    state::initialize().unwrap();
    state::transaction(|db| {
        db.execute_batch(
            "DELETE FROM accounts;
             DELETE FROM vault_cycle_reservations;
             DELETE FROM account_ledger;
             DELETE FROM payments;
             DELETE FROM payment_holds;
             DELETE FROM vault_storage_billing_state;",
        )
        .unwrap();
        Ok(())
    })
    .unwrap();
}

fn seed_account(owner: &str, balance: i64, storage_bytes: i64, at_ms: i64) {
    state::transaction(|db| {
        db.execute(
            "INSERT OR REPLACE INTO accounts(owner, balance_cycles, storage_bytes, storage_charged_at_ms, storage_charge_remainder)
             VALUES(?1, ?2, ?3, ?4, 0)",
            params![owner, balance, storage_bytes, at_ms],
        )
        .unwrap();
        Ok(())
    })
    .unwrap();
}

fn read_account(owner: &str) -> (i64, i64, i64, i64) {
    state::transaction(|db| {
        let row = db
            .query_row(
                "SELECT balance_cycles, storage_bytes, storage_charged_at_ms, storage_charge_remainder
                 FROM accounts WHERE owner=?1",
                params![owner],
                |r| {
                    Ok((
                        sqlite::row_get::<i64>(r, 0).unwrap(),
                        sqlite::row_get::<i64>(r, 1).unwrap(),
                        sqlite::row_get::<i64>(r, 2).unwrap(),
                        sqlite::row_get::<i64>(r, 3).unwrap(),
                    ))
                },
            )
            .unwrap();
        Ok(row)
    })
    .unwrap()
}

#[derive(Debug, Clone)]
enum AccountingOp {
    TrackStorage {
        bytes: u64,
        dt_ms: u32,
    },
    SettleTimer {
        dt_ms: u32,
    },
    ChargeExecution {
        amount: u64,
        dt_ms: u32,
    },
    Credit {
        amount: u64,
        dt_ms: u32,
    },
    ReserveAndSettle {
        reserve: u64,
        actual_pct: u8,
        dt_ms: u32,
    },
}

fn accounting_op_strategy() -> impl Strategy<Value = AccountingOp> {
    prop_oneof![
        (0u64..=100_000_000u64, 0u32..=86_400_000u32)
            .prop_map(|(bytes, dt_ms)| AccountingOp::TrackStorage { bytes, dt_ms }),
        (0u32..=86_400_000u32).prop_map(|dt_ms| AccountingOp::SettleTimer { dt_ms }),
        (0u64..=50_000_000_000u64, 0u32..=60_000u32)
            .prop_map(|(amount, dt_ms)| AccountingOp::ChargeExecution { amount, dt_ms }),
        (1u64..=50_000_000_000u64, 0u32..=60_000u32)
            .prop_map(|(amount, dt_ms)| AccountingOp::Credit { amount, dt_ms }),
        (1u64..=5_000_000_000u64, 0u8..=100u8, 0u32..=60_000u32).prop_map(
            |(reserve, actual_pct, dt_ms)| AccountingOp::ReserveAndSettle {
                reserve,
                actual_pct,
                dt_ms,
            }
        ),
    ]
}

#[derive(Debug, Clone)]
enum PaymentOp {
    UpsertPurchase {
        slot: u8,
        status_idx: u8,
        beneficiary: u8,
        credits: u64,
    },
    UpsertBridge {
        slot: u8,
        status_idx: u8,
        owner: u8,
        amount: u64,
        day: u64,
    },
    Delete {
        slot: u8,
    },
}

fn payment_op_strategy() -> impl Strategy<Value = PaymentOp> {
    prop_oneof![
        (0u8..6u8, 0u8..5u8, 1u8..4u8, 0u64..=1_000_000_000u64).prop_map(
            |(slot, status_idx, beneficiary, credits)| PaymentOp::UpsertPurchase {
                slot,
                status_idx,
                beneficiary,
                credits,
            }
        ),
        (
            0u8..6u8,
            0u8..4u8,
            1u8..4u8,
            0u64..=1_000_000_000u64,
            19_000u64..=19_003u64
        )
            .prop_map(
                |(slot, status_idx, owner, amount, day)| PaymentOp::UpsertBridge {
                    slot,
                    status_idx,
                    owner,
                    amount,
                    day,
                }
            ),
        (0u8..6u8).prop_map(|slot| PaymentOp::Delete { slot }),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Invariant I-1 (Regression for 5fdebdd4):
    /// Across any sequence of storage tracking, timer settlement, execution charges,
    /// reservations, and credits:
    ///   - balance_cycles >= 0
    ///   - 0 <= storage_charge_remainder < STORAGE_DENOMINATOR
    ///   - balance_cycles == 0 ==> storage_charge_remainder == 0
    #[test]
    fn prop_storage_billing_invariants_hold_under_arbitrary_ops(
        initial_balance in 0i64..=20_000_000_000i64,
        initial_bytes in 0i64..=10_000_000i64,
        ops in prop::collection::vec(accounting_op_strategy(), 1..25),
    ) {
        reset_tables();
        let owner = owner_text(1);
        let mut now: i64 = 1_000_000;
        seed_account(&owner, initial_balance, initial_bytes, now);

        for (idx, op) in ops.into_iter().enumerate() {
            match op {
                AccountingOp::TrackStorage { bytes, dt_ms } => {
                    now = now.saturating_add(i64::from(dt_ms));
                    state::State.vault_track_storage(&owner, bytes, now).unwrap();
                }
                AccountingOp::SettleTimer { dt_ms } => {
                    now = now.saturating_add(i64::from(dt_ms));
                    state::State.vault_settle_storage_timer_batch(now).unwrap();
                }
                AccountingOp::ChargeExecution { amount, dt_ms } => {
                    now = now.saturating_add(i64::from(dt_ms));
                    state::State.vault_charge_execution(&owner, amount, now).unwrap();
                }
                AccountingOp::Credit { amount, dt_ms } => {
                    now = now.saturating_add(i64::from(dt_ms));
                    state::transaction(|db| {
                        accounting::admit_credit(db, &owner, amount, None)?;
                        db.execute(
                            "UPDATE accounts SET balance_cycles = balance_cycles + ?2 WHERE owner = ?1",
                            params![&owner, amount as i64],
                        ).unwrap();
                        Ok(())
                    }).unwrap();
                }
                AccountingOp::ReserveAndSettle { reserve, actual_pct, dt_ms } => {
                    now = now.saturating_add(i64::from(dt_ms));
                    let token = format!("pbt:{idx}");
                    if state::State.vault_reserve_cycles(&owner, &token, reserve, now).is_ok() {
                        let actual = (u128::from(reserve) * u128::from(actual_pct) / 100) as u64;
                        state::State.vault_settle_cycles(&owner, &token, actual, now).unwrap();
                    }
                }
            }

            let (balance, bytes, _at, remainder) = read_account(&owner);
            prop_assert!(balance >= 0, "negative balance: {balance}");
            prop_assert!(bytes >= 0, "negative storage_bytes: {bytes}");
            prop_assert!(
                (0..STORAGE_DENOMINATOR).contains(&remainder),
                "remainder out of bounds: {remainder}"
            );
            if balance == 0 {
                prop_assert_eq!(
                    remainder, 0,
                    "storage_charge_remainder must be 0 when balance is exhausted"
                );
            }
        }
    }

    /// Invariant I-2: Storage billing partition independence.
    /// Settling across t0 -> t1 -> t2 -> t3 must yield the exact same
    /// (balance_cycles, storage_charge_remainder) as settling t0 -> t3 in one step.
    #[test]
    fn prop_storage_billing_partition_independence(
        balance in 0i64..=10_000_000_000i64,
        bytes in 0i64..=50_000_000i64,
        dt1 in 0u32..=10_000_000u32,
        dt2 in 0u32..=10_000_000u32,
        dt3 in 0u32..=10_000_000u32,
    ) {
        let owner = owner_text(2);
        let t0: i64 = 1_000_000;
        let t1 = t0 + i64::from(dt1);
        let t2 = t1 + i64::from(dt2);
        let t3 = t2 + i64::from(dt3);

        reset_tables();
        seed_account(&owner, balance, bytes, t0);
        state::State.vault_settle_storage_timer_batch(t1).unwrap();
        state::State.vault_settle_storage_timer_batch(t2).unwrap();
        state::State.vault_settle_storage_timer_batch(t3).unwrap();
        let partitioned = read_account(&owner);

        reset_tables();
        seed_account(&owner, balance, bytes, t0);
        state::State.vault_settle_storage_timer_batch(t3).unwrap();
        let single_shot = read_account(&owner);

        prop_assert_eq!(partitioned.0, single_shot.0, "balance mismatch");
        prop_assert_eq!(partitioned.3, single_shot.3, "remainder mismatch");
    }

    /// Invariant I-3 (Regression for a4130b6f):
    /// Materialized `payment_holds` maintained by SQLite triggers must ALWAYS
    /// equal the direct ground-truth aggregation over `payments`, with no zero/negative rows.
    #[test]
    fn prop_payment_holds_matches_ground_truth(
        ops in prop::collection::vec(payment_op_strategy(), 1..40),
    ) {
        reset_tables();
        let purchase_statuses = ["Quoted", "InFlight", "Unknown", "Paid", "Rejected"];
        let bridge_statuses = ["Prepared", "Accepted", "Expired", "Revoked"];

        for op in ops {
            state::transaction(|db| {
                match op {
                    PaymentOp::UpsertPurchase { slot, status_idx, beneficiary, credits } => {
                        let status = purchase_statuses[usize::from(status_idx)];
                        let ben = owner_text(beneficiary);
                        let record = serde_json::json!({
                            "status": status,
                            "request": { "beneficiary": ben },
                            "credits": credits,
                        }).to_string();
                        let wallet = format!("w:{slot}");
                        let op_id = vec![slot; 16];
                        db.execute(
                            "INSERT INTO payments(wallet, operation, expires, record)
                             VALUES(?1, ?2, 1, ?3)
                             ON CONFLICT(wallet, operation) DO UPDATE SET record=excluded.record",
                            params![wallet, op_id, record],
                        ).unwrap();
                    }
                    PaymentOp::UpsertBridge { slot, status_idx, owner, amount, day } => {
                        let status = bridge_statuses[usize::from(status_idx)];
                        let owner_str = owner_text(owner);
                        let record = serde_json::json!({
                            "bridge_v1": {
                                "Credit": {
                                    "status": status,
                                    "day": day,
                                    "offer": {
                                        "vault_owner": owner_str,
                                        "amount_cycles": amount,
                                    }
                                }
                            }
                        }).to_string();
                        let wallet = format!("w:{slot}");
                        let op_id = vec![slot; 16];
                        db.execute(
                            "INSERT INTO payments(wallet, operation, expires, record)
                             VALUES(?1, ?2, 1, ?3)
                             ON CONFLICT(wallet, operation) DO UPDATE SET record=excluded.record",
                            params![wallet, op_id, record],
                        ).unwrap();
                    }
                    PaymentOp::Delete { slot } => {
                        let wallet = format!("w:{slot}");
                        let op_id = vec![slot; 16];
                        db.execute(
                            "DELETE FROM payments WHERE wallet=?1 AND operation=?2",
                            params![wallet, op_id],
                        ).unwrap();
                    }
                }
                Ok(())
            }).unwrap();

            // Verify payment_holds == ground-truth aggregation from payments.
            state::transaction(|db| {
                let mut expected: BTreeMap<(String, String), i64> = BTreeMap::new();
                let mut stmt = db.prepare("SELECT record FROM payments").unwrap();
                let records: Vec<String> = sqlite::query_map(&mut stmt, params![], |r| sqlite::row_get(r, 0)).unwrap();
                for raw in records {
                    let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
                    if let Some(status) = v.get("status").and_then(|s| s.as_str())
                        && (status == "InFlight" || status == "Unknown")
                        && let (Some(ben), Some(credits)) = (
                            v.pointer("/request/beneficiary").and_then(|s| s.as_str()),
                            v.get("credits").and_then(|n| n.as_i64()),
                        )
                        && credits > 0
                    {
                        *expected
                            .entry(("beneficiary".into(), ben.into()))
                            .or_default() += credits;
                    }
                    if let Some(credit) = v.pointer("/bridge_v1/Credit") {
                        let status = credit.get("status").and_then(|s| s.as_str());
                        let owner = credit.pointer("/offer/vault_owner").and_then(|s| s.as_str());
                        let amount = credit
                            .pointer("/offer/amount_cycles")
                            .and_then(|n| n.as_i64())
                            .unwrap_or(0);
                        let day = credit.get("day").and_then(|d| d.as_u64());
                        if status == Some("Prepared") && amount > 0 {
                            if let Some(o) = owner {
                                *expected
                                    .entry(("beneficiary".into(), o.into()))
                                    .or_default() += amount;
                            }
                            *expected
                                .entry(("bridge_prepared".into(), String::new()))
                                .or_default() += amount;
                        }
                        if status == Some("Accepted")
                            && amount > 0
                            && let Some(d) = day
                        {
                            *expected
                                .entry(("bridge_day".into(), d.to_string()))
                                .or_default() += amount;
                        }
                    }
                }

                let mut actual: BTreeMap<(String, String), i64> = BTreeMap::new();
                let mut hstmt = db.prepare("SELECT kind, bucket, total FROM payment_holds").unwrap();
                let rows: Vec<(String, String, i64)> = sqlite::query_map(&mut hstmt, params![], |r| {
                    Ok((
                        sqlite::row_get(r, 0)?,
                        sqlite::row_get(r, 1)?,
                        sqlite::row_get(r, 2)?,
                    ))
                }).unwrap();
                for (kind, bucket, total) in rows {
                    assert!(total > 0, "non-positive payment_holds row: ({kind}, {bucket}) = {total}");
                    actual.insert((kind, bucket), total);
                }
                assert_eq!(actual, expected, "payment_holds diverged from ground truth");

                // Also verify beneficiary() query matches expected.
                for b in 1u8..4u8 {
                    let ben = owner_text(b);
                    let exp = *expected.get(&("beneficiary".into(), ben.clone())).unwrap_or(&0) as u128;
                    assert_eq!(payment_holds::beneficiary(db, &ben, None).unwrap(), exp);
                }
                Ok(())
            }).unwrap();
        }
    }

    /// Invariant I-4: Execution checkpoints & finish_execution monotonicity.
    #[test]
    fn prop_execution_checkpoint_and_finish_monotonic(
        initial_balance in 0i64..=1_000_000_000i64,
        reserve in 1u64..=100_000_000u64,
        checkpoints in prop::collection::vec(0u64..=200_000_000u64, 1..10),
        finishes in prop::collection::vec(0u64..=200_000_000u64, 1..5),
    ) {
        reset_tables();
        let owner = owner_text(3);
        let start_balance = initial_balance.max(reserve as i64);
        seed_account(&owner, start_balance, 0, 1000);
        state::State.vault_reserve_cycles(&owner, "exec:1", reserve, 1000).unwrap();

        let mut max_seen = 0u64;
        for c in checkpoints {
            max_seen = max_seen.max(c);
            state::State.vault_checkpoint_execution(&owner, "exec:1", c).unwrap();
        }
        let mut total_billed_cap = 0u64;
        for f in finishes {
            max_seen = max_seen.max(f);
            total_billed_cap = total_billed_cap.max(max_seen);
            state::State.vault_finish_execution(&owner, "exec:1", f, 2000).unwrap();
        }

        let (balance, _, _, remainder) = read_account(&owner);
        prop_assert!(balance >= 0);
        if balance == 0 {
            prop_assert_eq!(remainder, 0);
        }
        let expected_after_reserve = start_balance - reserve as i64;
        let expected_final = expected_after_reserve.saturating_sub(total_billed_cap as i64).max(0);
        prop_assert_eq!(balance, expected_final);
    }
}

/// Regression for Counterexample #1 discovered in Phase 1 formal invariant analysis:
/// `admit_credit` assumes `in_flight = 0` reservations can never refund again
/// (`CASE WHEN actual IS NULL THEN reserved WHEN in_flight=1 THEN actual ELSE 0 END`).
/// `settle_reservation` now enforces `in_flight == 1` for downward reconciliation,
/// rejecting post-completion downward refunds with "settlement replay conflict"
/// instead of overflowing `balance_cycles`, while still permitting exact idempotent replay.
#[test]
fn invariant_completed_reservation_rejects_downward_reconcile_and_never_overflows() {
    reset_tables();
    let owner = owner_text(9);
    seed_account(&owner, 1_000_000_000, 0, 1000);

    // 1. Reserve 100M and settle with complete=true (in_flight becomes 0).
    state::State
        .vault_reserve_cycles(&owner, "derive:1", 100_000_000, 1000)
        .unwrap();
    state::State
        .vault_settle_cycles(&owner, "derive:1", 100_000_000, 1001)
        .unwrap();

    // 2. admit_credit ignores in_flight=0 rows and admits crediting up to i64::MAX.
    let current = state::State.balance(&owner).unwrap();
    let top_up = (i64::MAX as u64) - current;
    state::transaction(|db| {
        accounting::admit_credit(db, &owner, top_up, None)?;
        db.execute(
            "UPDATE accounts SET balance_cycles = balance_cycles + ?2 WHERE owner = ?1",
            params![&owner, top_up as i64],
        )
        .unwrap();
        Ok(())
    })
    .unwrap();
    assert_eq!(state::State.balance(&owner).unwrap(), i64::MAX as u64);

    // 3. Exact idempotent replay still succeeds at i64::MAX, while downward reconciliation is rejected.
    state::State
        .vault_reconcile_refunded_cycles(&owner, "derive:1", 100_000_000, 1002)
        .unwrap();
    let err = state::State
        .vault_reconcile_refunded_cycles(&owner, "derive:1", 80_000_000, 1002)
        .unwrap_err();
    assert_eq!(err, "settlement replay conflict");
    assert_eq!(state::State.balance(&owner).unwrap(), i64::MAX as u64);
}
