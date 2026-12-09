// Where: crates/vfs_cli_app/src/vault_env/client.rs
// What: IC canister client for reading encrypted Vault documents and deriving vetKD keys.
// Why: Decouples Vault RPC transport from CLI command logic so commands can be unit-tested with mocks.

use std::fmt;

use super::wire::{
    AccessRole, DeriveKey, Error as VaultError, KeyReply, Mutation, MutationResult, ObjectPage,
    Revision, VaultAccess, VaultAccessPage, VaultMember, VaultResult,
};
use anyhow::{Context, Result, bail};
use async_trait::async_trait;
use candid::{Decode, Encode, Principal};
use ic_agent::Agent;

#[derive(Debug, Clone, PartialEq)]
pub struct VaultCanisterError {
    pub method: String,
    pub error: VaultError,
}

impl fmt::Display for VaultCanisterError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Vault `{}` returned error: {:?}",
            self.method, self.error
        )
    }
}

impl std::error::Error for VaultCanisterError {}

use super::crypto::{VaultContext, random_operation_id, random_transport_key, verified_root};
use crate::cli::ConnectionArgs;
use zeroize::Zeroizing;

pub const DEFAULT_VAULT_CANISTER_ID: &str = "mcx4q-2qaaa-aaaao-qqn3a-cai";
pub const VAULT_CANISTER_ID_ENV: &str = "KINIC_VAULT_CANISTER_ID";
const LOCAL_REPLICA_HOST: &str = "http://127.0.0.1:8000";
const MAINNET_REPLICA_HOST: &str = "https://icp0.io";

#[async_trait]
pub trait VaultApi: Send + Sync {
    fn canister_id(&self) -> Principal;
    fn is_local(&self) -> bool;

    async fn list_accessible_vaults(&self) -> Result<Vec<VaultAccess>>;
    async fn derive_vault_key(&self, access: &VaultAccess, request: &DeriveKey)
    -> Result<KeyReply>;
    async fn list_objects(&self, access: &VaultAccess) -> Result<Vec<Revision>>;
    async fn get_chunk(
        &self,
        access: &VaultAccess,
        object: &[u8],
        revision: u64,
        index: u32,
    ) -> Result<Vec<u8>>;
    async fn mutate(&self, access: &VaultAccess, mutation: &Mutation) -> Result<MutationResult>;
    async fn list_vault_members(&self, access: &VaultAccess) -> Result<Vec<VaultMember>>;

    async fn unlock_vault_root(&self, access: &VaultAccess) -> Result<Zeroizing<[u8; 32]>> {
        let context = VaultContext::from_header(self.canister_id(), access.owner, &access.header)?;
        let transport = random_transport_key()?;
        let operation = random_operation_id()?.to_vec();
        let request = DeriveKey {
            vault: access.header.id.clone(),
            operation,
            transport: transport.public_key(),
        };
        let reply = self.derive_vault_key(access, &request).await?;
        verified_root(
            &context,
            &access.header.public_key,
            &reply,
            &transport,
            self.is_local(),
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedVaultConnection {
    pub replica_host: String,
    pub canister_id: Principal,
    pub is_local: bool,
}

pub fn resolve_vault_connection(
    connection: &ConnectionArgs,
    vault_canister_id_arg: Option<&str>,
) -> Result<ResolvedVaultConnection> {
    let replica_host = if let Some(host) = &connection.replica_host {
        host.clone()
    } else if connection.local {
        LOCAL_REPLICA_HOST.to_string()
    } else {
        MAINNET_REPLICA_HOST.to_string()
    };
    let is_local = connection.local || is_local_replica(&replica_host);

    let canister_text = vault_canister_id_arg
        .map(str::to_string)
        .or_else(|| {
            std::env::var(VAULT_CANISTER_ID_ENV)
                .ok()
                .filter(|v| !v.trim().is_empty())
        })
        .unwrap_or_else(|| DEFAULT_VAULT_CANISTER_ID.to_string());

    let canister_id = Principal::from_text(canister_text.trim())
        .with_context(|| format!("invalid Vault canister id `{canister_text}`"))?;

    Ok(ResolvedVaultConnection {
        replica_host,
        canister_id,
        is_local,
    })
}

fn is_local_replica(host: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(host) else {
        return false;
    };
    if url.scheme() != "http" {
        return false;
    }
    let Some(host_str) = url.host_str() else {
        return false;
    };
    if host_str.eq_ignore_ascii_case("localhost") {
        return true;
    }
    let ip_str = host_str
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host_str);
    ip_str
        .parse::<std::net::IpAddr>()
        .is_ok_and(|ip| ip.is_loopback())
}

pub struct CanisterVaultClient {
    agent: Agent,
    canister_id: Principal,
    is_local: bool,
}

impl CanisterVaultClient {
    pub async fn new(
        connection: &ResolvedVaultConnection,
        identity: Box<dyn ic_agent::Identity>,
    ) -> Result<Self> {
        let agent = Agent::builder()
            .with_url(&connection.replica_host)
            .with_boxed_identity(identity)
            .build()
            .context("failed to build IC agent for Vault")?;
        if connection.is_local {
            agent
                .fetch_root_key()
                .await
                .context("failed to fetch local replica root key")?;
        }
        Ok(Self {
            agent,
            canister_id: connection.canister_id,
            is_local: connection.is_local,
        })
    }

    async fn update_call<T>(&self, method: &str, args: Vec<u8>) -> Result<T>
    where
        T: candid::CandidType + for<'de> serde::Deserialize<'de>,
    {
        let raw = self
            .agent
            .update(&self.canister_id, method)
            .with_arg(args)
            .call_and_wait()
            .await
            .with_context(|| format!("Vault canister call `{method}` failed"))?;
        let decoded: VaultResult<T> = Decode!(&raw, VaultResult<T>)
            .with_context(|| format!("failed to decode Vault `{method}` response"))?;
        decoded.map_err(|error| {
            anyhow::Error::new(VaultCanisterError {
                method: method.to_string(),
                error,
            })
        })
    }
}

#[async_trait]
impl VaultApi for CanisterVaultClient {
    fn canister_id(&self) -> Principal {
        self.canister_id
    }

    fn is_local(&self) -> bool {
        self.is_local
    }

    async fn list_accessible_vaults(&self) -> Result<Vec<VaultAccess>> {
        let mut all = Vec::new();
        let mut after: Vec<u8> = Vec::new();
        for _ in 0..1000 {
            let args = Encode!(&after)?;
            let page: VaultAccessPage = self.update_call("list_accessible_vaults", args).await?;
            all.extend(page.entries);
            match page.next {
                Some(next) if !next.is_empty() => after = next,
                _ => return Ok(all),
            }
        }
        bail!("Vault list_accessible_vaults exceeded pagination limit")
    }

    async fn derive_vault_key(
        &self,
        access: &VaultAccess,
        request: &DeriveKey,
    ) -> Result<KeyReply> {
        let method = if access.role == AccessRole::Owner {
            "derive_vault_key"
        } else {
            "shared_derive_vault_key"
        };
        let args = Encode!(request)?;
        self.update_call(method, args).await
    }

    async fn list_objects(&self, access: &VaultAccess) -> Result<Vec<Revision>> {
        let method = if access.role == AccessRole::Owner {
            "list_objects"
        } else {
            "shared_list_objects"
        };
        let mut all = Vec::new();
        let mut after: Vec<u8> = Vec::new();
        for _ in 0..1000 {
            let args = Encode!(&access.header.id, &after)?;
            let page: ObjectPage = self.update_call(method, args).await?;
            all.extend(page.entries);
            match page.next {
                Some(next) if !next.is_empty() => after = next,
                _ => return Ok(all),
            }
        }
        bail!("Vault `{method}` exceeded pagination limit")
    }

    async fn get_chunk(
        &self,
        access: &VaultAccess,
        object: &[u8],
        revision: u64,
        index: u32,
    ) -> Result<Vec<u8>> {
        let method = if access.role == AccessRole::Owner {
            "get_chunk"
        } else {
            "shared_get_chunk"
        };
        let object_vec = object.to_vec();
        let args = Encode!(&access.header.id, &object_vec, &revision, &index)?;
        self.update_call(method, args).await
    }

    async fn mutate(&self, access: &VaultAccess, mutation: &Mutation) -> Result<MutationResult> {
        if access.role == AccessRole::Owner {
            let args = Encode!(mutation)?;
            self.update_call("mutate", args).await
        } else {
            let args = Encode!(&access.header.id, mutation)?;
            self.update_call("shared_mutate", args).await
        }
    }

    async fn list_vault_members(&self, access: &VaultAccess) -> Result<Vec<VaultMember>> {
        let args = Encode!(&access.header.id)?;
        self.update_call("list_vault_members", args).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli::IdentityModeArg;

    fn base_connection() -> ConnectionArgs {
        ConnectionArgs {
            local: false,
            replica_host: None,
            canister_id: None,
            database_id: None,
            identity_mode: IdentityModeArg::Auto,
            allow_non_ii_identity: false,
        }
    }

    #[test]
    fn resolve_vault_connection_defaults_and_overrides() {
        let conn = base_connection();
        let resolved = resolve_vault_connection(&conn, None).unwrap();
        assert_eq!(resolved.replica_host, "https://icp0.io");
        assert!(!resolved.is_local);
        assert_eq!(resolved.canister_id.to_text(), DEFAULT_VAULT_CANISTER_ID);

        let mut local_conn = base_connection();
        local_conn.local = true;
        let local_resolved = resolve_vault_connection(&local_conn, Some("aaaaa-aa")).unwrap();
        assert_eq!(local_resolved.replica_host, "http://127.0.0.1:8000");
        assert!(local_resolved.is_local);
        assert_eq!(local_resolved.canister_id.to_text(), "aaaaa-aa");

        // Spoofed localhost prefix must NOT be classified as local.
        assert!(!is_local_replica("http://localhost.example:8000"));
        assert!(!is_local_replica("https://localhost:8000"));
        assert!(is_local_replica("http://localhost:8000"));
        assert!(is_local_replica("http://127.0.0.1:4943"));
        assert!(is_local_replica("http://[::1]:8000"));
    }
}
