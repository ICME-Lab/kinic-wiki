use super::*;
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn shared_upload_replay_checks_current_access(byte in any::<u8>(), roles in prop::collection::vec(0u8..3, 1..12)) {
        use store::sharing::{remove_member, set_member};
        let e = Env::new();
        let h = e.create();
        let caller = Principal::from_slice(&[31]);
        let stranger = Principal::from_slice(&[32]);
        let bytes = vec![byte; 17];
        let upload = vec![4; 16];
        let request = BeginRevision {
            vault: h.id.clone(), object: vec![3; 16], operation: upload.clone(),
            expected_revision: 0, plain_size: 1, manifest: vec![1; 64],
            chunk_hashes: vec![Sha256::digest(&bytes).to_vec()],
        };
        let change = |principal, op, action| shared_mutate(&e, principal, &h.id, Mutation {operation: vec![op; 16], action});
        for principal in [caller, stranger] {
            e.transaction(|db| set_member(db, e.owner(), &h.id, principal, AccessRole::Editor)).unwrap();
        }
        change(caller, 10, Action::BeginRevision(request)).unwrap();
        let put = Action::PutChunk {upload: upload.clone(), index: 0, bytes};
        prop_assert!(change(stranger, 11, put.clone()).is_err());
        change(caller, 11, put).unwrap();
        let commit = Action::CommitRevision { upload };
        let receipt = candid::encode_one(change(caller, 12, commit.clone()).unwrap()).unwrap();
        for role in roles {
            e.transaction(|db| match role {
                0 => remove_member(db, e.owner(), &h.id, caller),
                1 => set_member(db, e.owner(), &h.id, caller, AccessRole::Viewer),
                _ => set_member(db, e.owner(), &h.id, caller, AccessRole::Editor),
            }).unwrap();
            let before = e.transaction(store::content::usage).unwrap();
            let result = change(caller, 12, commit.clone());
            if role == 2 {
                prop_assert_eq!(candid::encode_one(result.unwrap()).unwrap(), receipt.clone());
            } else {
                prop_assert!(matches!(result, Err(Error::Unauthorized)));
            }
            prop_assert_eq!(e.transaction(store::content::usage).unwrap(), before);
        }
    }

    #[test]
    fn membership_tracks_latest_grant(commands in prop::collection::vec(0u8..3, 1..18)) {
        use store::sharing::*;
        let e = Env::new();
        let h = e.create();
        let owner = e.owner();
        let member = Principal::from_slice(&[31]);
        let baseline = e.transaction(store::content::usage).unwrap();
        let mut charge = None;
        for command in commands {
            let role = match command {
                0 => None,
                1 => Some(AccessRole::Viewer),
                _ => Some(AccessRole::Editor),
            };
            if let Some(role) = role.clone() {
                e.transaction(|db| set_member(db, owner, &h.id, member, role)).unwrap();
            } else {
                e.transaction(|db| remove_member(db, owner, &h.id, member)).unwrap();
            }
            let entries = e.transaction(|db| accessible(db, member, &[])).unwrap().entries;
            prop_assert_eq!(entries.len(), usize::from(role.is_some()));
            prop_assert_eq!(entries.first().map(|v| v.role.clone()), role.clone());
            let usage = e.transaction(store::content::usage).unwrap();
            if role.is_some() {
                prop_assert!(usage > baseline);
                prop_assert_eq!(usage, *charge.get_or_insert(usage));
            } else {
                prop_assert_eq!(usage, baseline);
            }
            prop_assert!(e.transaction(|db| remove_member(db, member, &h.id, owner)).is_err());
            prop_assert!(e.transaction(|db| set_member(db, owner, &h.id, owner, AccessRole::Viewer)).is_err());
            prop_assert_eq!(e.transaction(|db| access(db, owner, &h.id)).unwrap().role, AccessRole::Owner);
        }
    }

    #[test]
    fn revisions_sequences_and_replay(commands in prop::collection::vec((0u8..4, any::<u8>()), 1..10)) {
        let e = Env::new();
        let first = committed_document(&e);
        let mut revision = 1;
        let mut sequence = 1;
        let mut deleted = false;
        for (step, (command, byte)) in commands.into_iter().enumerate() {
            let operation = 20 + step as u8;
            let action = match command {
                0 => Action::RenameVault { vault: first.vault.clone(), name: format!("vault-{byte}"), expected_sequence: sequence },
                1 => Action::DeleteObject { vault: first.vault.clone(), object: first.object.clone(), expected_revision: revision },
                _ => {
                    let mut request = first.clone();
                    request.expected_revision = revision + u64::from(command == 3);
                    request.operation = vec![operation;16];
                    let bytes = vec![byte;17];
                    request.chunk_hashes = vec![Sha256::digest(&bytes).to_vec()];
                    let header = e.transaction(|db| store::header(db,&first.vault)).unwrap();
                    Action::SaveInline(SaveInline { request, bytes, context_hash: Sha256::digest(key_input(e.canister(),e.owner(),&header).unwrap()).to_vec() })
                }
            };
            let before = e.transaction(store::content::usage).unwrap();
            let result = e.change(operation, action.clone());
            if command == 3 || (command == 1 && deleted) {
                prop_assert!(matches!(result, Err(Error::Conflict)));
                prop_assert_eq!(e.transaction(store::content::usage).unwrap(), before);
            } else {
                let receipt = candid::encode_one(result.unwrap()).unwrap();
                let usage = e.transaction(store::content::usage).unwrap();
                prop_assert_eq!(candid::encode_one(e.change(operation, action).unwrap()).unwrap(), receipt);
                prop_assert_eq!(e.transaction(store::content::usage).unwrap(), usage);
                sequence += 1;
                if command != 0 {
                    revision += 1;
                    deleted = command == 1;
                }
            }
            let head = e.transaction(|db| store::content::manifest(db,&first.vault,&first.object,0)).unwrap();
            prop_assert_eq!((head.revision,head.deleted), (revision,deleted));
            prop_assert_eq!(e.transaction(|db| store::header(db,&first.vault)).unwrap().sequence, sequence);
        }
    }

    #[test]
    fn begin_digest_binds_each_field(seed in any::<[u8;16]>(), number in any::<u64>()) {
        let request = BeginRevision { vault: seed.to_vec(), object: seed.to_vec(), operation: seed.to_vec(), expected_revision: number, plain_size: number, manifest: seed.to_vec(), chunk_hashes: vec![seed.to_vec()] };
        let digest = |operation, request| ops::mutation_digest(&Mutation {operation,action: Action::BeginRevision(request)}).unwrap();
        let original = digest(seed.to_vec(),request.clone());
        prop_assert_eq!(&original,&digest(seed.to_vec(),request.clone()));
        for field in 0..8 {
            let mut operation = seed.to_vec();
            let mut changed = request.clone();
            match field {
                0 => operation[0] ^= 1,
                1 => changed.operation[0] ^= 1,
                2 => changed.vault[0] ^= 1,
                3 => changed.object[0] ^= 1,
                4 => changed.expected_revision ^= 1,
                5 => changed.plain_size ^= 1,
                6 => changed.manifest[0] ^= 1,
                _ => changed.chunk_hashes[0][0] ^= 1,
            }
            prop_assert_ne!(&original,&digest(operation,changed));
        }
    }
}
