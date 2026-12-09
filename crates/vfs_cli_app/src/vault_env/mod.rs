// Where: crates/vfs_cli_app/src/vault_env/mod.rs
// What: Entrypoint for `kinic-vfs-cli env` (Vault encrypted .env secret integration).
// Why: Lets developers list, pull, and inject encrypted Vault .env secrets directly into local commands.

pub mod client;
pub mod commands;
pub mod crypto;
pub mod dotenv;

use anyhow::{Context, Result};

use crate::cli::{ConnectionArgs, EnvCommand, EnvFormatArg};
use crate::identity::load_default_identity;

use self::client::{CanisterVaultClient, resolve_vault_connection};
use self::commands::{
    EnvOutputFormat, execute_env_list, execute_env_pull, execute_env_push, execute_env_run,
};

impl From<EnvFormatArg> for EnvOutputFormat {
    fn from(value: EnvFormatArg) -> Self {
        match value {
            EnvFormatArg::Dotenv => EnvOutputFormat::Dotenv,
            EnvFormatArg::Export => EnvOutputFormat::Export,
            EnvFormatArg::Json => EnvOutputFormat::Json,
        }
    }
}

pub async fn run_env_command(command: EnvCommand, connection: &ConnectionArgs) -> Result<()> {
    let vault_canister_id_arg = match &command {
        EnvCommand::List {
            vault_canister_id, ..
        }
        | EnvCommand::Pull {
            vault_canister_id, ..
        }
        | EnvCommand::Push {
            vault_canister_id, ..
        }
        | EnvCommand::Run {
            vault_canister_id, ..
        } => vault_canister_id.as_deref(),
    };
    let resolved = resolve_vault_connection(connection, vault_canister_id_arg)?;
    let canister_text = resolved.canister_id.to_text();
    let identity = load_default_identity(&canister_text, connection.allow_non_ii_identity)
        .await
        .with_context(|| {
            format!(
                "failed to load authenticated identity for Vault canister `{canister_text}`; \
                 link Internet Identity with `icp identity link ii <name> --host https://{canister_text}.icp0.io` \
                 (or pass `--allow-non-ii-identity` for a local/keyring identity)"
            )
        })?;
    let client = CanisterVaultClient::new(&resolved, identity).await?;

    match command {
        EnvCommand::List { vault, json, .. } => {
            execute_env_list(&client, vault.as_deref(), json).await
        }
        EnvCommand::Pull {
            secret,
            vault,
            output,
            force,
            format,
            ..
        } => {
            execute_env_pull(
                &client,
                &secret,
                vault.as_deref(),
                &output,
                force,
                format.into(),
            )
            .await
        }
        EnvCommand::Push {
            secret,
            input,
            vault,
            create,
            tags,
            json,
            ..
        } => {
            execute_env_push(
                &client,
                &secret,
                vault.as_deref(),
                &input,
                create,
                tags.as_deref(),
                json,
            )
            .await
        }
        EnvCommand::Run {
            secret,
            vault,
            no_override,
            command,
            ..
        } => {
            let status =
                execute_env_run(&client, &secret, vault.as_deref(), no_override, &command).await?;
            if !status.success() {
                let code = status.code().unwrap_or(1);
                std::process::exit(code);
            }
            Ok(())
        }
    }
}
