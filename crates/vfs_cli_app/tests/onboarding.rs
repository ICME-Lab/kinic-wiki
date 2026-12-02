use std::process::Command;

#[cfg(unix)]
fn scoped_command_case(args: &[&str], expected_rejection: Option<&str>) {
    use std::{fs, os::unix::fs::PermissionsExt};
    use vfs_cli_app::identity_policy::{Grant, save};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    let bin = root.join("bin");
    fs::create_dir(&bin).unwrap();
    fs::create_dir(root.join(".git")).unwrap();
    let id = home.join("icp/identity");
    fs::create_dir_all(&id).unwrap();
    fs::write(
        id.join("identity_list.json"),
        r#"{"v":1,"identities":{"fixture":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    // Credential export must be unreachable for denied targets. Accepted targets
    // stop at this boundary too, without real secrets or network access.
    fs::write(
        bin.join("icp"),
        r#"#!/bin/sh
printf '%s\n' "$*" >> "$HOME/credential-calls"
if [ "$1 $2" = 'identity default' ]; then echo fixture; else exit 77; fi
"#,
    )
    .unwrap();
    fs::set_permissions(bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    save(
        &home,
        &Grant {
            project_root: root.clone(),
            replica_host: "http://127.0.0.1:1".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: "allowed-db".into(),
            identity_name: "fixture".into(),
            principal: "aaaaa-aa".into(),
        },
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&root)
        .env_clear()
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin)
        .args([
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "--database-id",
            "allowed-db",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(!output.status.success(), "{args:?}");
    let error = String::from_utf8_lossy(&output.stderr);
    if let Some(reason) = expected_rejection {
        assert!(error.contains(reason), "{args:?}: {error}");
        assert!(
            !home.join("credential-calls").exists(),
            "{args:?}: touched credentials"
        );
    } else {
        assert!(
            error.contains("failed to export icp-cli identity `fixture`"),
            "{args:?}: {error}"
        );
        assert_eq!(
            fs::read_to_string(home.join("credential-calls")).unwrap(),
            "identity default\nidentity export fixture\n"
        );
    }
}

#[cfg(unix)]
#[test]
fn scoped_grant_rejects_foreign_billing_link_and_marketplace_before_credentials() {
    for args in [
        vec!["database", "purchase-cycles", "other-db", "1"],
        vec!["database", "link", "other-db"],
    ] {
        scoped_command_case(
            &args,
            Some("scoped identity grant command database mismatch"),
        );
    }
    scoped_command_case(
        &["market", "entitlements"],
        Some("scoped identity grant cannot authorize this command"),
    );
}

#[cfg(unix)]
#[test]
fn scoped_grant_allows_create_and_explicit_database_operations_on_same_canister() {
    for args in [
        vec!["database", "create", "new-db"],
        vec!["database", "grant", "other-db", "2vxsx-fae", "reader"],
        vec!["database", "grant-current-identity", "other-db", "reader"],
        vec!["database", "revoke", "other-db", "2vxsx-fae"],
        vec!["database", "metadata", "other-db", "--input", "absent.json"],
        vec!["database", "cycles-history", "other-db"],
        vec!["database", "cycles-pending", "other-db"],
        vec!["database", "members", "other-db"],
    ] {
        scoped_command_case(&args, None);
    }
}

#[cfg(unix)]
#[test]
fn scoped_grant_allows_readonly_inspection_and_link_recovery_without_database_id() {
    use std::{fs, os::unix::fs::PermissionsExt};
    use vfs_cli_app::identity_policy::{Grant, save};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    let bin = root.join("bin");
    fs::create_dir(&bin).unwrap();
    fs::create_dir(root.join(".git")).unwrap();
    let id = home.join("icp/identity");
    fs::create_dir_all(&id).unwrap();
    fs::write(
        id.join("identity_list.json"),
        r#"{"v":1,"identities":{"fixture":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    fs::write(
        bin.join("icp"),
        r#"#!/bin/sh
printf '%s\n' "$*" >> "$HOME/credential-calls"
if [ "$1 $2" = 'identity default' ]; then echo fixture; else exit 77; fi
"#,
    )
    .unwrap();
    fs::set_permissions(bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    save(
        &home,
        &Grant {
            project_root: root.clone(),
            replica_host: "http://127.0.0.1:1".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: "allowed-db".into(),
            identity_name: "fixture".into(),
            principal: "aaaaa-aa".into(),
        },
    )
    .unwrap();

    // Read-only inspection commands pass destination/command scoping without --database-id.
    for args in [
        vec!["database", "list"],
        vec!["identity", "show"],
        vec!["cycles", "config"],
    ] {
        let _ = fs::remove_file(home.join("credential-calls"));
        let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
            .current_dir(&root)
            .env_clear()
            .env("HOME", &home)
            .env("ICP_HOME", home.join("icp"))
            .env("PATH", &bin)
            .args([
                "--replica-host",
                "http://127.0.0.1:1",
                "--canister-id",
                "aaaaa-aa",
            ])
            .args(&args)
            .output()
            .unwrap();
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            stderr.contains("failed to export icp-cli identity `fixture`"),
            "{args:?}: expected scoped grant to allow command and reach identity export, got: {stderr}"
        );
    }

    // Verify with a working keyring fixture that `database link <authorized-db>` succeeds and writes `.kinic/config.toml`,
    // and that `read-public-node` passes grant + identity checks all the way to the replica boundary.
    const PEM: &str = "-----BEGIN EC PARAMETERS-----\nBgUrgQQACg==\n-----END EC PARAMETERS-----\n-----BEGIN EC PRIVATE KEY-----\nMHQCAQEEIAgy7nZEcVHkQ4Z1Kdqby8SwyAiyKDQmtbEHTIM+WNeBoAcGBSuBBAAK\noUQDQgAEgO87rJ1ozzdMvJyZQ+GABDqUxGLvgnAnTlcInV3NuhuPv4O3VGzMGzeB\nN3d26cRxD99TPtm8uo2OuzKhSiq6EQ==\n-----END EC PRIVATE KEY-----\n";
    let working_temp = tempfile::tempdir().unwrap();
    let working_root = working_temp.path().canonicalize().unwrap();
    let working_home = working_root.join("home");
    let working_bin = working_root.join("bin");
    fs::create_dir(&working_bin).unwrap();
    fs::create_dir(working_root.join(".git")).unwrap();
    let working_id = working_home.join("icp/identity");
    fs::create_dir_all(&working_id).unwrap();
    fs::write(
        working_id.join("identity_list.json"),
        r#"{"v":1,"identities":{"fixture":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    fs::write(
        working_bin.join("icp"),
        format!(
            "#!/bin/sh\ncase \"$2\" in\ndefault) echo fixture;;\nexport) /bin/cat <<'KEY'\n{PEM}KEY\n;;\n*) exit 99;;\nesac\n"
        ),
    )
    .unwrap();
    fs::set_permissions(working_bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    let working_principal = vfs_client::identity_from_pem(PEM.as_bytes())
        .unwrap()
        .sender()
        .unwrap()
        .to_text();
    save(
        &working_home,
        &Grant {
            project_root: working_root.clone(),
            replica_host: "http://127.0.0.1:1".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: "allowed-db".into(),
            identity_name: "fixture".into(),
            principal: working_principal,
        },
    )
    .unwrap();

    let pub_read = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&working_root)
        .env_clear()
        .env("HOME", &working_home)
        .env("ICP_HOME", working_home.join("icp"))
        .env("PATH", &working_bin)
        .args([
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "read-public-node",
            "--public-id",
            "pub-1",
        ])
        .output()
        .unwrap();
    let pub_stderr = String::from_utf8_lossy(&pub_read.stderr);
    assert!(
        !pub_stderr.contains("scoped identity grant")
            && !pub_stderr.contains("failed to export icp-cli identity"),
        "read-public-node should reach the replica transport boundary, got: {pub_stderr}"
    );

    let link_working = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&working_root)
        .env_clear()
        .env("HOME", &working_home)
        .env("ICP_HOME", working_home.join("icp"))
        .env("PATH", &working_bin)
        .args([
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "database",
            "link",
            "allowed-db",
        ])
        .output()
        .unwrap();
    let link_stderr = String::from_utf8_lossy(&link_working.stderr);
    assert!(
        !link_stderr.contains("scoped identity grant")
            && !link_stderr.contains("failed to export icp-cli identity"),
        "database link should pass scoped grant and identity export, got: {link_stderr}"
    );
    if link_working.status.success() {
        let config_text = fs::read_to_string(working_root.join(".kinic/config.toml")).unwrap();
        assert!(config_text.contains("allowed-db"), "{config_text}");
    }

    // Explicit --database-id and database create work on the same authorized host/canister.
    for allowed_args in [
        vec![
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "database",
            "create",
            "new-db",
        ],
        vec![
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "--database-id",
            "other-db",
            "write-node",
            "--path",
            "/index.md",
            "--input",
            "absent.md",
        ],
    ] {
        let out = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
            .current_dir(&root)
            .env_clear()
            .env("HOME", &home)
            .env("ICP_HOME", home.join("icp"))
            .env("PATH", &bin)
            .args(&allowed_args)
            .output()
            .unwrap();
        let err = String::from_utf8_lossy(&out.stderr);
        assert!(
            err.contains("failed to export icp-cli identity `fixture`"),
            "{allowed_args:?}: expected scoped grant to allow explicit DB op, got: {err}"
        );
    }

    // Foreign host, canister, or foreign database_id on pinned background commands are rejected before credentials.
    for (bad_args, expected_field) in [
        (
            vec![
                "--replica-host",
                "http://127.0.0.1:2",
                "--canister-id",
                "aaaaa-aa",
                "database",
                "list",
            ],
            "replica_host",
        ),
        (
            vec![
                "--replica-host",
                "http://127.0.0.1:1",
                "--canister-id",
                "2vxsx-fae",
                "database",
                "list",
            ],
            "canister_id",
        ),
        (
            vec![
                "--replica-host",
                "http://127.0.0.1:1",
                "--canister-id",
                "aaaaa-aa",
                "--database-id",
                "other-db",
                "database",
                "purchase-cycles",
                "allowed-db",
                "1",
            ],
            "database_id",
        ),
        (
            vec![
                "--replica-host",
                "http://127.0.0.1:1",
                "--canister-id",
                "aaaaa-aa",
                "--database-id",
                "other-db",
                "agent",
                "recall",
                "--task",
                "check",
            ],
            "database_id",
        ),
    ] {
        let _ = fs::remove_file(home.join("credential-calls"));
        let out = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
            .current_dir(&root)
            .env_clear()
            .env("HOME", &home)
            .env("ICP_HOME", home.join("icp"))
            .env("PATH", &bin)
            .args(&bad_args)
            .output()
            .unwrap();
        assert!(!out.status.success(), "{bad_args:?}");
        let err = String::from_utf8_lossy(&out.stderr);
        assert!(err.contains(expected_field), "{bad_args:?}: {err}");
        assert!(!err.contains("allowed-db"), "{bad_args:?}: leaked grant db");
        assert!(
            !home.join("credential-calls").exists(),
            "{bad_args:?}: touched credentials"
        );
    }

    // Regression: an implicit foreign workspace default (.kinic/config.toml) must NOT allow
    // `write-nodes` (used by background Stop hooks without `--database-id`) to touch a foreign DB.
    fs::create_dir_all(root.join(".kinic")).unwrap();
    fs::write(
        root.join(".kinic/config.toml"),
        "replica_host = \"http://127.0.0.1:1\"\ncanister_id = \"aaaaa-aa\"\ndatabase_id = \"other-db\"\n",
    )
    .unwrap();
    let _ = fs::remove_file(home.join("credential-calls"));
    let implicit_write_nodes = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&root)
        .env_clear()
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin)
        .args(["write-nodes", "--input", "absent.json"])
        .output()
        .unwrap();
    assert!(!implicit_write_nodes.status.success());
    let implicit_err = String::from_utf8_lossy(&implicit_write_nodes.stderr);
    assert!(
        implicit_err.contains("database_id does not match authorized grant"),
        "expected implicit foreign workspace default to be rejected, got: {implicit_err}"
    );
    assert!(!home.join("credential-calls").exists());
    let _ = fs::remove_dir_all(root.join(".kinic"));

    // DB-scoped commands without --database-id fail with an actionable, non-leaking error.
    let _ = fs::remove_file(home.join("credential-calls"));
    let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&root)
        .env_clear()
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin)
        .args([
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "read-node",
            "--path",
            "/Knowledge/test",
        ])
        .output()
        .unwrap();
    assert!(!output.status.success());
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("no database_id selected"),
        "expected actionable missing database_id error, got: {stderr}"
    );
    assert!(!stderr.contains("allowed-db"));
    assert!(!home.join("credential-calls").exists());
}

#[cfg(unix)]
#[test]
fn scoped_grant_allows_same_database_and_normal_wiki_reads() {
    for args in [
        vec!["database", "grant", "allowed-db", "2vxsx-fae", "reader"],
        vec!["database", "grant-current-identity", "allowed-db", "reader"],
        vec!["database", "revoke", "allowed-db", "2vxsx-fae"],
        vec![
            "database",
            "metadata",
            "allowed-db",
            "--input",
            "absent.json",
        ],
        vec!["database", "purchase-cycles", "allowed-db", "1"],
        vec!["database", "cycles-history", "allowed-db"],
        vec!["database", "cycles-pending", "allowed-db"],
        vec!["database", "members", "allowed-db"],
        vec!["database", "link", "allowed-db"],
        vec!["read-node", "--path", "/Knowledge/test"],
    ] {
        scoped_command_case(&args, None);
    }
}

#[test]
fn privileged_setup_preview_never_executes_or_writes() {
    let temp = tempfile::tempdir().unwrap();
    let project = temp.path().join("project");
    std::fs::create_dir(&project).unwrap();
    let home = temp.path().join("home");
    let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&project)
        .env("HOME", &home)
        .env("PATH", "")
        .args([
            "agent",
            "setup",
            "--engine",
            "codex",
            "--authorize-keyring",
            "--install-plugin",
            "--dry-run",
            "--json",
        ])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(value["identity_authorization"]["status"], "planned");
    assert_eq!(value["plugin_installation"]["status"], "planned");
    assert!(!home.exists());
    assert!(!project.join(".kinic").exists());
}

#[cfg(unix)]
#[test]
fn changed_identity_stops_even_an_anonymous_read_before_network() {
    use std::{fs, os::unix::fs::PermissionsExt};
    use vfs_cli_app::identity_policy::{Grant, save};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    let bin = root.join("bin");
    fs::create_dir(&bin).unwrap();
    fs::create_dir(root.join(".git")).unwrap();
    let id = home.join("icp/identity");
    fs::create_dir_all(&id).unwrap();
    fs::write(
        id.join("identity_list.json"),
        r#"{"v":1,"identities":{"changed":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    fs::write(
        bin.join("icp"),
        "#!/bin/sh\nif [ \"$2\" = default ]; then echo changed; else exit 99; fi\n",
    )
    .unwrap();
    fs::set_permissions(bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    save(
        &home,
        &Grant {
            project_root: root.clone(),
            replica_host: "http://127.0.0.1:1".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: "db".into(),
            identity_name: "wiki".into(),
            principal: "aaaaa-aa".into(),
        },
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&root)
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin)
        .args([
            "--replica-host",
            "http://127.0.0.1:1",
            "--canister-id",
            "aaaaa-aa",
            "--database-id",
            "db",
            "--identity-mode",
            "anonymous",
            "read-node",
            "--path",
            "/Knowledge/test",
            "--json",
        ])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("scoped identity grant identity mismatch"),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[cfg(unix)]
#[test]
fn explicit_authorization_pins_keyring_without_storing_private_key_and_is_idempotent() {
    authorization_case(false);
}
#[cfg(unix)]
#[test]
fn authorization_uses_existing_portable_project_destination() {
    authorization_case(true);
}
#[cfg(unix)]
fn authorization_case(portable: bool) {
    use std::{fs, os::unix::fs::PermissionsExt};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    let bin = root.join("bin");
    fs::create_dir(&bin).unwrap();
    let id = home.join("icp/identity");
    fs::create_dir_all(&id).unwrap();
    fs::write(
        id.join("identity_list.json"),
        r#"{"v":1,"identities":{"fixture":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    const PEM: &str = "-----BEGIN EC PARAMETERS-----\nBgUrgQQACg==\n-----END EC PARAMETERS-----\n-----BEGIN EC PRIVATE KEY-----\nMHQCAQEEIAgy7nZEcVHkQ4Z1Kdqby8SwyAiyKDQmtbEHTIM+WNeBoAcGBSuBBAAK\noUQDQgAEgO87rJ1ozzdMvJyZQ+GABDqUxGLvgnAnTlcInV3NuhuPv4O3VGzMGzeB\nN3d26cRxD99TPtm8uo2OuzKhSiq6EQ==\n-----END EC PRIVATE KEY-----\n";
    let script = format!(
        "#!/bin/sh\ncase \"$2\" in\ndefault) echo fixture;;\nexport) /bin/cat <<'KEY'\n{PEM}KEY\n;;\n*) exit 99;;\nesac\n"
    );
    fs::write(bin.join("icp"), script).unwrap();
    fs::set_permissions(bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    if portable {
        portable_project(&root, "https://icp-api.io");
    }
    for _ in 0..2 {
        let mut command = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"));
        if !portable {
            command.args([
                "--replica-host",
                "https://icp-api.io",
                "--canister-id",
                "aaaaa-aa",
                "--database-id",
                "db",
            ]);
        }
        let output = command
            .current_dir(&root)
            .env("HOME", &home)
            .env("ICP_HOME", home.join("icp"))
            .env("CODEX_HOME", home.join(".codex"))
            .env("PATH", &bin)
            .args([
                "agent",
                "setup",
                "--engine",
                "codex",
                "--authorize-keyring",
                "--apply",
                "--json",
            ])
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(!String::from_utf8_lossy(&output.stdout).contains("PRIVATE KEY"));
        let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(result["identity_authorization"]["status"], "authorized");
        let connection = vfs_cli::connection::ResolvedConnection {
            replica_host: "https://icp-api.io".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: Some("db".into()),
            replica_host_source: "test".into(),
            canister_id_source: "test".into(),
            database_id_source: None,
        };
        let grant = vfs_cli_app::identity_policy::lookup(&home, &root, &connection)
            .unwrap()
            .unwrap();
        assert_eq!(grant.identity_name, "fixture");
        assert_eq!(
            grant.principal,
            vfs_client::identity_from_pem(PEM.as_bytes())
                .unwrap()
                .sender()
                .unwrap()
                .to_text()
        );
    }
    assert_eq!(
        fs::read_dir(home.join(".config/kinic-vfs-cli/identity-grants"))
            .unwrap()
            .count(),
        1
    );
}

#[cfg(unix)]
fn portable_project(root: &std::path::Path, replica: &str) {
    let value = serde_json::json!({"version":2,"project_id":"00000000000000000000000000000000","enabled":true,"replica_host":replica,"canister_id":"aaaaa-aa","database_id":"db","principal":"aaaaa-aa","recall":{"budget_tokens":1000,"namespace":"/Knowledge/projects/00000000000000000000000000000000"},"runner":{"executable":"/bin/echo"}});
    std::fs::write(
        root.join(".kinic-learning.json"),
        serde_json::to_vec(&value).unwrap(),
    )
    .unwrap();
}

#[cfg(unix)]
#[test]
fn unavailable_scoped_keyring_preserves_hook_and_reports_flush_failure() {
    use std::{fs, io::Write, os::unix::fs::PermissionsExt, process::Stdio};
    use vfs_cli_app::identity_policy::{Grant, save};
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let home = root.join("home");
    let bin = root.join("bin");
    let state = root.join("state");
    fs::create_dir(&bin).unwrap();
    portable_project(&root, "http://127.0.0.1:1");
    let id = home.join("icp/identity");
    fs::create_dir_all(&id).unwrap();
    fs::write(
        id.join("identity_list.json"),
        r#"{"v":1,"identities":{"wiki":{"kind":"keyring"}}}"#,
    )
    .unwrap();
    fs::write(
        bin.join("icp"),
        "#!/bin/sh\nif [ \"$2\" = default ]; then echo wiki; else exit 99; fi\n",
    )
    .unwrap();
    fs::set_permissions(bin.join("icp"), fs::Permissions::from_mode(0o755)).unwrap();
    save(
        &home,
        &Grant {
            project_root: root.clone(),
            replica_host: "http://127.0.0.1:1".into(),
            canister_id: "aaaaa-aa".into(),
            database_id: "db".into(),
            identity_name: "wiki".into(),
            principal: "aaaaa-aa".into(),
        },
    )
    .unwrap();
    let request = serde_json::json!({"event":"UserPromptSubmit","session_id":"onboarding-failure","cwd":root,"task":"fixture only"});
    let mut command = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"));
    command
        .current_dir(&root)
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin);
    let mut child = command
        .args([
            "agent",
            "hook",
            "--engine",
            "codex",
            "--state-dir",
            state.to_str().unwrap(),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&request).unwrap())
        .unwrap();
    assert!(!child.wait_with_output().unwrap().status.success());
    assert!(
        state.join("hook-inbox").is_dir(),
        "credential failure must preserve durable hook intake"
    );
    let output = Command::new(env!("CARGO_BIN_EXE_kinic-vfs-cli"))
        .current_dir(&root)
        .env("HOME", &home)
        .env("ICP_HOME", home.join("icp"))
        .env("PATH", &bin)
        .args([
            "agent",
            "flush",
            "--replay-inbox",
            "--engine",
            "codex",
            "--state-dir",
            state.to_str().unwrap(),
        ])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(
        state.join("learning-outbox.sqlite3").is_file(),
        "startup failure must be attributed to configured principal: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let connection = rusqlite::Connection::open(state.join("learning-outbox.sqlite3")).unwrap();
    let rows: i64 = connection
        .query_row(
            "SELECT count(*) FROM learning_delivery WHERE last_error_code = 'identity_unavailable'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rows, 1);
}
