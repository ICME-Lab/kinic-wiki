// Where: crates/vfs_cli_app/src/vault_env/wire.rs
// What: Minimal Candid wire types matching crates/vault_canister/vault.did.
// Why: Keeps kinic-vfs-cli decoupled from internal Vault crates (enforced by check-vault-boundary.mjs).

use candid::{CandidType, Principal};
use serde::{Deserialize, Serialize};

pub const KEY_CONTEXT: &[u8] = b"kinic-vault/ii-only/v1";
pub type Id = Vec<u8>;
pub type VaultResult<T> = std::result::Result<T, Error>;

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub enum Error {
    Unauthorized,
    InvalidInput,
    NotFound,
    Conflict,
    Expired,
    Busy,
    QuotaExceeded,
    Storage,
    KeyService,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub enum VaultState {
    Pending,
    Active,
    Deleting,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Header {
    pub id: Id,
    pub nonce: Vec<u8>,
    pub state: VaultState,
    pub sequence: u64,
    pub key_name: String,
    pub public_key: Vec<u8>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct DeriveKey {
    pub vault: Id,
    pub operation: Id,
    pub transport: Vec<u8>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct KeyReply {
    pub encrypted_key: Vec<u8>,
    pub public_key: Vec<u8>,
    pub input: Vec<u8>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct BeginRevision {
    pub vault: Id,
    pub object: Id,
    pub expected_revision: u64,
    pub operation: Id,
    pub plain_size: u64,
    pub manifest: Vec<u8>,
    pub chunk_hashes: Vec<Vec<u8>>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct SaveInline {
    pub request: BeginRevision,
    pub bytes: Vec<u8>,
    pub context_hash: Vec<u8>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct Upload {
    pub id: Id,
    pub revision: u64,
    pub expires: u64,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct Revision {
    pub vault: Id,
    pub object: Id,
    pub revision: u64,
    pub plain_size: u64,
    pub manifest: Vec<u8>,
    pub chunk_hashes: Vec<Vec<u8>>,
    pub deleted: bool,
    pub sequence: u64,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct ObjectPage {
    pub entries: Vec<Revision>,
    pub next: Option<Id>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct Mutation {
    pub operation: Id,
    pub action: Action,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub enum Action {
    SaveInline(SaveInline),
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub enum MutationResult {
    Upload(Upload),
    Revision(Revision),
    Done,
    Progress(bool),
    Collected(u64),
}

#[derive(CandidType, Serialize, Deserialize, Debug, Copy, Clone, PartialEq, Eq)]
pub enum AccessRole {
    Owner,
    Editor,
    Viewer,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct VaultAccess {
    pub owner: Principal,
    pub header: Header,
    pub role: AccessRole,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone)]
pub struct VaultAccessPage {
    pub entries: Vec<VaultAccess>,
    pub next: Option<Id>,
}

#[derive(CandidType, Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct VaultMember {
    pub principal: Principal,
    pub role: AccessRole,
}
