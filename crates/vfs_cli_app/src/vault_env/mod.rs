// Where: crates/vfs_cli_app/src/vault_env/mod.rs
// What: Entrypoint for `kinic-vfs-cli env` (Vault encrypted .env secret integration).
// Why: Lets developers list, pull, and inject encrypted Vault .env secrets directly into local commands.

pub mod client;
pub mod commands;
pub mod crypto;
pub mod dotenv;
pub mod wire;

use anyhow::{Context, Result, bail};

use crate::cli::{Command, ConnectionArgs, EnvCommand, EnvFormatArg, IdentityModeArg};
use crate::identity::load_named_or_default_identity;

const VAULT_IDENTITY_ENV: &str = "KINIC_VAULT_IDENTITY";

use self::client::{CanisterVaultClient, resolve_vault_connection};
use self::commands::{
    EnvOutputFormat, RunEnvOptions, execute_env_list, execute_env_pull, execute_env_push,
    execute_env_run,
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
    if matches!(connection.identity_mode, IdentityModeArg::Anonymous) {
        bail!(
            "Vault `env` commands require an authenticated identity and cannot run with `--identity-mode anonymous`"
        );
    }
    if let Some(home) = std::env::var_os("HOME") {
        let cwd = std::env::current_dir()?;
        let scope_root = crate::identity_policy::project_root(&cwd)?;
        let cmd_for_policy = Command::Env {
            command: command.clone(),
        };
        crate::identity_policy::check_workspace_grant_for_command(
            std::path::Path::new(&home),
            &scope_root,
            &cmd_for_policy,
        )?;
    }

    let (vault_canister_id_arg, vault_identity_arg) = match &command {
        EnvCommand::List {
            vault_canister_id,
            vault_identity,
            ..
        }
        | EnvCommand::Pull {
            vault_canister_id,
            vault_identity,
            ..
        }
        | EnvCommand::Push {
            vault_canister_id,
            vault_identity,
            ..
        }
        | EnvCommand::Run {
            vault_canister_id,
            vault_identity,
            ..
        } => (vault_canister_id.as_deref(), vault_identity.as_deref()),
    };
    let explicit_identity = vault_identity_arg.map(str::to_string).or_else(|| {
        std::env::var(VAULT_IDENTITY_ENV)
            .ok()
            .filter(|v| !v.trim().is_empty())
    });
    let resolved = resolve_vault_connection(connection, vault_canister_id_arg)?;
    let canister_text = resolved.canister_id.to_text();
    let identity = load_named_or_default_identity(
        explicit_identity.as_deref(),
        &canister_text,
        connection.allow_non_ii_identity,
    )
    .await
    .with_context(|| {
        format!(
            "failed to load authenticated identity for Vault canister `{canister_text}`; \
             link Internet Identity with `icp identity link ii vault-ii --host https://{canister_text}.icp0.io` \
             and pass `--vault-identity vault-ii` (or set `KINIC_VAULT_IDENTITY=vault-ii`, or pass `--allow-non-ii-identity` for a local/keyring identity)"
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
            trust_shared_env,
            ..
        } => {
            execute_env_pull(
                &client,
                &secret,
                vault.as_deref(),
                &output,
                force,
                format.into(),
                trust_shared_env,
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
            allow,
            trust_shared_env,
            command,
            ..
        } => {
            let status = execute_env_run(
                &client,
                &secret,
                vault.as_deref(),
                &RunEnvOptions {
                    no_override,
                    allow: allow.as_deref(),
                    trust_shared_env,
                },
                &command,
            )
            .await?;
            if !status.success() {
                let code = status.code().unwrap_or(1);
                std::process::exit(code);
            }
            Ok(())
        }
    }
}
