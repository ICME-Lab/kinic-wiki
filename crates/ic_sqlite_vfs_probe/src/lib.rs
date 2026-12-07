// Where: crates/ic_sqlite_vfs_probe/src/lib.rs
// What: Minimal compile/runtime probe for ic-sqlite-vfs DbHandle usage.
// Why: Validate MemoryManager-backed SQLite images before touching VFS storage.
use ic_sqlite_vfs::db::migrate::Migration;
use ic_sqlite_vfs::{DbError, DbHandle, DbMemory, params};

const MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    sql: "CREATE TABLE probe_kv (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
    );",
}];

pub fn init_probe(memory: DbMemory) -> Result<DbHandle, DbError> {
    let handle = DbHandle::init(memory)?;
    handle.migrate(MIGRATIONS)?;
    Ok(handle)
}

pub fn put(handle: DbHandle, key: &str, value: &str) -> Result<(), DbError> {
    handle.update(|connection| {
        connection.execute(
            "INSERT INTO probe_kv(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
    })
}

pub fn get(handle: DbHandle, key: &str) -> Result<Option<String>, DbError> {
    handle.query(|connection| {
        connection.query_optional_scalar::<String>(
            "SELECT value FROM probe_kv WHERE key = ?1",
            params![key],
        )
    })
}

#[cfg(target_arch = "wasm32")]
mod canister;

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    use ic_sqlite_vfs::{DefaultMemoryImpl, WideMemoryId, WideMemoryManager};
    use proptest::prelude::*;
    use proptest::test_runner::{Config as ProptestConfig, FileFailurePersistence};

    static PROBE_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn get_from_update(handle: DbHandle, key: &str) -> Result<Option<String>, DbError> {
        handle.update(|connection| {
            connection.query_optional_scalar::<String>(
                "SELECT value FROM probe_kv WHERE key = ?1",
                params![key],
            )
        })
    }

    #[test]
    #[ignore = "ic-sqlite-vfs 2.x native test handles can abort during TLS teardown; use canister probe for runtime coverage"]
    fn db_handles_are_isolated_by_memory_id() {
        let _guard = PROBE_TEST_LOCK
            .lock()
            .expect("probe test lock should acquire");
        let manager = WideMemoryManager::init_strict(DefaultMemoryImpl::default())
            .expect("test memory should initialize");
        let first =
            init_probe(manager.get(WideMemoryId::new(120))).expect("first handle initializes");
        let second =
            init_probe(manager.get(WideMemoryId::new(121))).expect("second handle initializes");

        put(first, "shared-key", "first-value").expect("first write succeeds");
        put(second, "shared-key", "second-value").expect("second write succeeds");

        assert_eq!(
            get_from_update(first, "shared-key").expect("first read succeeds"),
            Some("first-value".to_string())
        );
        assert_eq!(
            get_from_update(second, "shared-key").expect("second read succeeds"),
            Some("second-value".to_string())
        );
    }

    #[derive(Clone, Debug)]
    enum Operation {
        Put {
            slot: u8,
            key: String,
            value: String,
        },
        FailedPut {
            slot: u8,
            key: String,
            value: String,
        },
        Reinitialize,
    }

    fn operation_strategy() -> impl Strategy<Value = Operation> {
        let slot = 0_u8..=1;
        let text = prop::collection::vec(any::<char>(), 0..32)
            .prop_map(|chars| chars.into_iter().collect::<String>());

        prop_oneof![
            7 => (slot.clone(), text.clone(), text.clone()).prop_map(|(slot, key, value)| {
                Operation::Put { slot, key, value }
            }),
            2 => (slot, text.clone(), text).prop_map(|(slot, key, value)| {
                Operation::FailedPut { slot, key, value }
            }),
            1 => Just(Operation::Reinitialize),
        ]
    }

    fn property_config() -> ProptestConfig {
        ProptestConfig {
            cases: 128,
            failure_persistence: Some(Box::new(FileFailurePersistence::Off)),
            ..ProptestConfig::default()
        }
    }

    fn init_handles(manager: &WideMemoryManager<DefaultMemoryImpl>) -> (DbHandle, DbHandle) {
        let first =
            init_probe(manager.get(WideMemoryId::new(120))).expect("first handle initializes");
        let second =
            init_probe(manager.get(WideMemoryId::new(121))).expect("second handle initializes");
        (first, second)
    }

    fn handle_for_slot(slot: u8, first: DbHandle, second: DbHandle) -> DbHandle {
        match slot {
            0 => first,
            1 => second,
            _ => unreachable!("strategy only generates known slots"),
        }
    }

    fn put_then_fail(handle: DbHandle, key: &str, value: &str) -> Result<(), DbError> {
        handle.update(|connection| {
            connection.execute(
                "INSERT INTO probe_kv(key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )?;
            connection.execute(
                "INSERT INTO missing_table(value) VALUES (?1)",
                params![1_i64],
            )?;
            Ok(())
        })
    }

    fn assert_slot_matches_model(
        first: DbHandle,
        second: DbHandle,
        model: &BTreeMap<(u8, String), String>,
    ) {
        for ((slot, key), expected) in model {
            let handle = handle_for_slot(*slot, first, second);
            let actual = get_from_update(handle, key).expect("model key reads after operation");
            assert_eq!(actual.as_deref(), Some(expected.as_str()));
        }
    }

    proptest! {
        #![proptest_config(property_config())]

        #[test]
        #[ignore = "ic-sqlite-vfs 2.x native test handles can abort during TLS teardown; use canister probe for runtime coverage"]
        fn random_operation_sequences_match_a_map_model(
            operations in prop::collection::vec(operation_strategy(), 1..80),
        ) {
            let _guard = PROBE_TEST_LOCK.lock().expect("probe test lock should acquire");
            let manager = WideMemoryManager::init_strict(DefaultMemoryImpl::default())
                .expect("test memory should initialize");
            let (mut first, mut second) = init_handles(&manager);
            let mut model = BTreeMap::<(u8, String), String>::new();

            for operation in operations {
                match operation {
                    Operation::Put { slot, key, value } => {
                        let handle = handle_for_slot(slot, first, second);
                        put(handle, &key, &value).expect("generated put succeeds");
                        model.insert((slot, key.clone()), value.clone());
                        let actual = get_from_update(handle, &key).expect("written key reads");
                        prop_assert_eq!(actual, Some(value));
                    }
                    Operation::FailedPut { slot, key, value } => {
                        let handle = handle_for_slot(slot, first, second);
                        let before = model.get(&(slot, key.clone())).cloned();
                        prop_assert!(put_then_fail(handle, &key, &value).is_err());
                        let actual = get_from_update(handle, &key).expect("rolled back key reads");
                        prop_assert_eq!(actual, before);
                    }
                    Operation::Reinitialize => {
                        (first, second) = init_handles(&manager);
                        assert_slot_matches_model(first, second, &model);
                    }
                }
            }

            (first, second) = init_handles(&manager);
            assert_slot_matches_model(first, second, &model);
        }
    }

    #[test]
    fn mgr_v2_header_migrates_to_mgw_v1_and_restores_on_error() {
        use ic_sqlite_vfs::Memory;

        fn migrate_and_open<M: Memory + Clone>(
            memory: M,
        ) -> Result<WideMemoryManager<M>, ic_sqlite_vfs::MemoryManagerInitError> {
            let mut migrated = false;
            if memory.size() > 0 {
                let mut magic_ver = [0_u8; 4];
                memory.read(0, &mut magic_ver);
                if magic_ver == [b'M', b'G', b'R', 2] {
                    memory.write(0, &[b'M', b'G', b'W', 1]);
                    migrated = true;
                }
            }
            match WideMemoryManager::init_strict(memory.clone()) {
                Ok(manager) => Ok(manager),
                Err(err) => {
                    if migrated {
                        memory.write(0, &[b'M', b'G', b'R', 2]);
                    }
                    Err(err)
                }
            }
        }

        // 1. Valid wide image written as legacy MGR v2 migrates to MGW v1 and preserves data above ID 255.
        let backing = DefaultMemoryImpl::default();
        let manager = WideMemoryManager::init_strict(backing.clone()).expect("init wide manager");
        let high_mem = manager.get(WideMemoryId::new(300));
        assert!(high_mem.grow(1) >= 0);
        high_mem.write(0, b"hello-wide-300");

        // Simulate legacy forked MGR v2 header.
        backing.write(0, &[b'M', b'G', b'R', 2]);
        let migrated = migrate_and_open(backing.clone()).expect("MGR v2 should migrate to MGW v1");
        let mut header = [0_u8; 4];
        backing.read(0, &mut header);
        assert_eq!(header, [b'M', b'G', b'W', 1]);

        let mut buf = [0_u8; 14];
        migrated.get(WideMemoryId::new(300)).read(0, &mut buf);
        assert_eq!(&buf, b"hello-wide-300");

        // 2. Corrupt MGR v2 image returns Err and restores the original 4-byte header.
        let corrupt = DefaultMemoryImpl::default();
        assert!(corrupt.grow(1) >= 0);
        corrupt.write(0, &[b'M', b'G', b'R', 2]);
        assert!(migrate_and_open(corrupt.clone()).is_err());
        let mut restored = [0_u8; 4];
        corrupt.read(0, &mut restored);
        assert_eq!(restored, [b'M', b'G', b'R', 2]);

        // 3. Legacy MGR v1 (u8) image is left untouched and rejected.
        let v1 = DefaultMemoryImpl::default();
        assert!(v1.grow(1) >= 0);
        v1.write(0, &[b'M', b'G', b'R', 1]);
        assert!(migrate_and_open(v1.clone()).is_err());
        let mut untouched = [0_u8; 4];
        v1.read(0, &mut untouched);
        assert_eq!(untouched, [b'M', b'G', b'R', 1]);
    }
}
