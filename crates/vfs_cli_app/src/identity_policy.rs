//! User-owned, project- and destination-scoped authorization for keyring identities.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use vfs_cli::connection::ResolvedConnection;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Grant {
    pub project_root: PathBuf,
    pub replica_host: String,
    pub canister_id: String,
    pub database_id: String,
    pub identity_name: String,
    pub principal: String,
}
impl Grant {
    /// Check the operation as well as its connection before accessing credentials.
    /// Positional database arguments must not widen a saved connection grant.
    pub fn check_command(&self, command: &crate::cli::Command) -> Result<()> {
        use crate::cli::{Command, DatabaseCommand, IdentityCommand};
        use vfs_cli::cli::CyclesCommand;
        match command {
            Command::Database { command } => match command {
                DatabaseCommand::Metadata { database_id, .. }
                | DatabaseCommand::PurchaseCycles { database_id, .. }
                | DatabaseCommand::CyclesHistory { database_id, .. }
                | DatabaseCommand::CyclesPending { database_id, .. }
                | DatabaseCommand::Grant { database_id, .. }
                | DatabaseCommand::GrantCurrentIdentity { database_id, .. }
                | DatabaseCommand::Revoke { database_id, .. }
                | DatabaseCommand::Members { database_id, .. }
                | DatabaseCommand::Link { database_id }
                | DatabaseCommand::Cycles { database_id, .. } => ensure!(
                    database_id == &self.database_id,
                    "scoped identity grant command database mismatch; use the authorized database"
                ),
                DatabaseCommand::EvidenceRebuild { command } => {
                    use vfs_cli::cli::EvidenceRebuildCommand as E;
                    let target = match command {
                        E::Preview { database_id } | E::Begin { database_id, .. } => database_id,
                        E::Step { args } | E::Verify { args } => &args.database_id,
                        E::Activate { args } | E::Rollback { args } | E::ResumeWrites { args } => {
                            &args.database_id
                        }
                    };
                    ensure!(
                        target == &self.database_id,
                        "scoped identity grant command database mismatch; use the authorized database"
                    );
                }
                DatabaseCommand::Create { .. } => {
                    anyhow::bail!(
                        "scoped identity grant cannot authorize this command; use a separately authorized administration workspace"
                    );
                }
                DatabaseCommand::List { .. }
                | DatabaseCommand::Current { .. }
                | DatabaseCommand::Unlink => {}
            },
            Command::Market { .. } => {
                anyhow::bail!(
                    "scoped identity grant cannot authorize this command; use a separately authorized administration workspace"
                );
            }
            // Read-only canister/public inspection commands (exhaustively matched so future mutating variants require a policy decision).
            Command::Cycles { command } => match command {
                CyclesCommand::Config { .. } => {}
            },
            Command::Identity { command } => match command {
                IdentityCommand::Show { .. } => {}
            },
            Command::ReadPublicNode { .. } => {}
            // These commands use the checked connection's database (or are local).
            // Keep this exhaustive so new command families require a scope decision.
            Command::Agent { .. }
            | Command::Learn { .. }
            | Command::Eval { .. }
            | Command::Dsh { .. }
            | Command::Skill { .. }
            | Command::Hermes { .. }
            | Command::Codex { .. }
            | Command::Claude { .. }
            | Command::Github { .. }
            | Command::ContextPack { .. }
            | Command::RebuildIndex
            | Command::RebuildScopeIndex { .. }
            | Command::GenerateConversationWiki { .. }
            | Command::ReadNode { .. }
            | Command::PublishNode { .. }
            | Command::GetNodePublication { .. }
            | Command::UnpublishNode { .. }
            | Command::ListNodes { .. }
            | Command::ListChildren { .. }
            | Command::WriteNode { .. }
            | Command::WriteNodes { .. }
            | Command::AppendNode { .. }
            | Command::EditNode { .. }
            | Command::DeleteNode { .. }
            | Command::DeleteTree { .. }
            | Command::PurgeSourceCapture { .. }
            | Command::MkdirNode { .. }
            | Command::MoveNode { .. }
            | Command::GlobNodes { .. }
            | Command::ReadNodeContext { .. }
            | Command::GraphNeighborhood { .. }
            | Command::GraphLinks { .. }
            | Command::IncomingLinks { .. }
            | Command::OutgoingLinks { .. }
            | Command::MultiEditNode { .. }
            | Command::SearchRemote { .. }
            | Command::SearchPathRemote { .. }
            | Command::QuerySql { .. }
            | Command::MemoryManifest { .. }
            | Command::QueryContext { .. }
            | Command::SourceEvidence { .. }
            | Command::ExportSnapshot { .. }
            | Command::FetchUpdates { .. }
            | Command::Status { .. } => {}
        }
        Ok(())
    }

    pub fn check_target(&self, connection: &ResolvedConnection) -> Result<()> {
        self.check_target_for_command(connection, None)
    }

    pub fn check_target_for_command(
        &self,
        connection: &ResolvedConnection,
        command: Option<&crate::cli::Command>,
    ) -> Result<()> {
        let expected_host = self.replica_host.trim_end_matches('/');
        let actual_host = connection.replica_host.trim_end_matches('/');
        ensure!(
            expected_host == actual_host,
            "scoped identity grant destination mismatch: replica_host does not match authorized grant; review agent setup --authorize-keyring"
        );
        ensure!(
            self.canister_id == connection.canister_id,
            "scoped identity grant destination mismatch: canister_id does not match authorized grant; review agent setup --authorize-keyring"
        );
        match connection.database_id.as_deref() {
            Some(actual_db) => ensure!(
                self.database_id == actual_db,
                "scoped identity grant destination mismatch: database_id does not match authorized grant; review agent setup --authorize-keyring"
            ),
            None => ensure!(
                command.is_some_and(allows_unspecified_database),
                "scoped identity grant destination mismatch: no database_id selected; pass --database-id <authorized-db>, run `kinic-vfs-cli database link <authorized-db>`, or review agent setup --authorize-keyring"
            ),
        }
        Ok(())
    }
    pub fn check_identity(&self, name: &str, kind: &str, principal: &str) -> Result<()> {
        self.check_name(name, kind)?;
        ensure!(
            self.principal == principal,
            "scoped identity grant principal mismatch"
        );
        Ok(())
    }
    pub fn check_name(&self, name: &str, kind: &str) -> Result<()> {
        ensure!(
            self.identity_name == name && kind == "keyring",
            "scoped identity grant identity mismatch"
        );
        Ok(())
    }
}

pub fn project_root(cwd: &Path) -> Result<PathBuf> {
    if let Some(config) = crate::learning::project::discover_config(cwd)? {
        return Ok(config
            .parent()
            .context("project config has no parent")?
            .canonicalize()?);
    }
    Ok(vfs_cli::connection::find_workspace_root_at(cwd)?.unwrap_or(cwd.canonicalize()?))
}
fn grant_path(home: &Path, root: &Path) -> PathBuf {
    home.join(".config/kinic-vfs-cli/identity-grants")
        .join(format!(
            "{}.json",
            crate::learning::hash(&root.to_string_lossy())
        ))
}
fn read_grant(path: &Path) -> Result<Grant> {
    let metadata = fs::symlink_metadata(path).context("cannot inspect scoped identity grant")?;
    ensure!(
        metadata.is_file(),
        "scoped identity grant must be a regular file"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        ensure!(
            metadata.permissions().mode() & 0o077 == 0,
            "scoped identity grant must have private permissions"
        );
    }
    serde_json::from_slice(&vfs_cli::connection::read_local_config_bytes(path)?)
        .map_err(|_| anyhow::anyhow!("invalid scoped identity grant"))
}
pub fn allows_unspecified_database(command: &crate::cli::Command) -> bool {
    use crate::cli::{Command, DatabaseCommand, IdentityCommand};
    use vfs_cli::cli::CyclesCommand;
    match command {
        Command::Identity { command } => match command {
            IdentityCommand::Show { .. } => true,
        },
        Command::Database { command } => matches!(
            command,
            DatabaseCommand::List { .. }
                | DatabaseCommand::Current { .. }
                | DatabaseCommand::Unlink
                | DatabaseCommand::Link { .. }
        ),
        Command::Cycles { command } => match command {
            CyclesCommand::Config { .. } => true,
        },
        Command::ReadPublicNode { .. } => true,
        _ => false,
    }
}

pub fn lookup(home: &Path, root: &Path, connection: &ResolvedConnection) -> Result<Option<Grant>> {
    lookup_inner(home, root, connection, None)
}

pub fn lookup_for_command(
    home: &Path,
    root: &Path,
    connection: &ResolvedConnection,
    command: &crate::cli::Command,
) -> Result<Option<Grant>> {
    lookup_inner(home, root, connection, Some(command))
}

fn lookup_inner(
    home: &Path,
    root: &Path,
    connection: &ResolvedConnection,
    command: Option<&crate::cli::Command>,
) -> Result<Option<Grant>> {
    let path = grant_path(home, root);
    if !path.try_exists()? {
        return Ok(None);
    }
    let grant = read_grant(&path)?;
    ensure!(
        grant.project_root == root,
        "scoped identity grant project mismatch"
    );
    grant.check_target_for_command(connection, command)?;
    Ok(Some(grant))
}
pub fn save(home: &Path, grant: &Grant) -> Result<()> {
    let path = grant_path(home, &grant.project_root);
    if path.try_exists()? {
        let existing = read_grant(&path)?;
        ensure!(
            existing == *grant,
            "existing scoped identity grant differs; explicit reconciliation required"
        );
        return Ok(());
    }
    let parent = path.parent().context("grant parent missing")?;
    ensure!(
        !parent.is_symlink(),
        "identity grant directory must not be a symlink"
    );
    fs::create_dir_all(parent)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(parent, fs::Permissions::from_mode(0o700))?;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&path)?;
    file.write_all(&serde_json::to_vec_pretty(grant)?)?;
    file.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn grant() -> Grant {
        Grant {
            project_root: PathBuf::from("/project"),
            replica_host: "https://icp-api.io".into(),
            canister_id: "canister".into(),
            database_id: "private-db".into(),
            identity_name: "wiki".into(),
            principal: "principal-a".into(),
        }
    }
    fn connection() -> ResolvedConnection {
        ResolvedConnection {
            replica_host: "https://icp-api.io/".into(),
            canister_id: "canister".into(),
            database_id: Some("private-db".into()),
            replica_host_source: "test".into(),
            canister_id_source: "test".into(),
            database_id_source: None,
        }
    }
    #[test]
    fn scoped_grant_rejects_each_changed_destination() {
        use clap::Parser;
        let parsed = crate::cli::Cli::try_parse_from([
            "kinic",
            "database",
            "evidence-rebuild",
            "preview",
            "another-db",
        ])
        .unwrap();
        assert!(grant().check_command(&parsed.command).is_err());
        let g = grant();
        let base = connection();
        assert!(g.check_target(&base).is_ok());
        let mut changed = base.clone();
        changed.replica_host = "https://user:secret@foreign.example?token=1".into();
        let host_err = g.check_target(&changed).unwrap_err().to_string();
        assert!(host_err.contains("replica_host"));
        assert!(!host_err.contains("secret"));
        assert!(!host_err.contains("token=1"));
        let mut changed = base.clone();
        changed.canister_id = "foreign".into();
        assert!(
            g.check_target(&changed)
                .unwrap_err()
                .to_string()
                .contains("canister_id")
        );
        let mut changed = base.clone();
        changed.database_id = Some("foreign".into());
        let db_err = g.check_target(&changed).unwrap_err().to_string();
        assert!(db_err.contains("database_id"));
        assert!(!db_err.contains("private-db"));
        let mut no_db = base;
        no_db.database_id = None;
        let missing_db_err = g.check_target(&no_db).unwrap_err().to_string();
        assert!(missing_db_err.contains("no database_id selected"));
        assert!(!missing_db_err.contains("private-db"));
        for args in [
            vec!["kinic", "database", "list"],
            vec!["kinic", "database", "link", "private-db"],
            vec!["kinic", "identity", "show"],
            vec!["kinic", "cycles", "config"],
            vec!["kinic", "read-public-node", "--public-id", "pub-1"],
        ] {
            let parsed = crate::cli::Cli::try_parse_from(args).unwrap();
            assert!(g.check_command(&parsed.command).is_ok());
            assert!(
                g.check_target_for_command(&no_db, Some(&parsed.command))
                    .is_ok()
            );
        }
        let link_other =
            crate::cli::Cli::try_parse_from(["kinic", "database", "link", "other-db"]).unwrap();
        assert!(g.check_command(&link_other.command).is_err());
        for denied in [
            vec!["kinic", "database", "create", "x"],
            vec!["kinic", "market", "entitlements"],
        ] {
            let parsed = crate::cli::Cli::try_parse_from(denied).unwrap();
            assert!(g.check_command(&parsed.command).is_err());
        }
        let read_node =
            crate::cli::Cli::try_parse_from(["kinic", "read-node", "--path", "/index.md"]).unwrap();
        assert!(
            g.check_target_for_command(&no_db, Some(&read_node.command))
                .is_err()
        );
    }
    #[test]
    fn scoped_grant_requires_same_keyring_identity_and_principal() {
        let g = grant();
        assert!(g.check_identity("wiki", "keyring", "principal-a").is_ok());
        assert!(g.check_identity("other", "keyring", "principal-a").is_err());
        assert!(g.check_identity("wiki", "keyring", "principal-b").is_err());
        assert!(g.check_identity("wiki", "pem", "principal-a").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn grant_must_be_private_regular_file() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let temp = tempfile::tempdir().unwrap();
        let g = grant();
        save(temp.path(), &g).unwrap();
        let path = grant_path(temp.path(), &g.project_root);
        fs::set_permissions(&path, fs::Permissions::from_mode(0o666)).unwrap();
        assert!(lookup(temp.path(), &g.project_root, &connection()).is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        let other = temp.path().join("other.json");
        fs::rename(&path, &other).unwrap();
        symlink(&other, &path).unwrap();
        assert!(lookup(temp.path(), &g.project_root, &connection()).is_err());
    }
    #[test]
    fn grants_are_user_owned_isolated_and_idempotent() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path().join("home");
        let g = grant();
        save(&home, &g).unwrap();
        assert_eq!(
            lookup(&home, &g.project_root, &connection()).unwrap(),
            Some(g.clone())
        );
        assert!(
            lookup(&home, Path::new("/other-project"), &connection())
                .unwrap()
                .is_none()
        );
        save(&home, &g).unwrap();
        let mut changed = g.clone();
        changed.principal = "other".into();
        assert!(save(&home, &changed).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(grant_path(&home, &g.project_root))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
    }
}
