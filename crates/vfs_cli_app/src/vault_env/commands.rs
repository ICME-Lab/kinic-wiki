// Where: crates/vfs_cli_app/src/vault_env/commands.rs
// What: Business logic and execution handlers for `kinic-vfs-cli env list|pull|run`.
// Why: Connects Vault encrypted .env documents to local developer workflows without leaking secrets.

use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitStatus;

use super::wire::{
    AccessRole, Action, BeginRevision, Mutation, MutationResult, Revision, SaveInline, VaultAccess,
    VaultState,
};
use anyhow::{Context, Result, anyhow, bail};
use serde::Serialize;
use tokio::process::Command;
use zeroize::Zeroizing;

use super::client::{VaultApi, VaultCanisterError};
use super::crypto::{
    Metadata, VaultContext, context_hash, decrypt_document_v3, encrypt_document_v3,
    random_operation_id, read_manifest_v3,
};
use super::dotenv::{
    ENV_MIME, EnvEntry, MAX_ENV_BYTES, format_env_export, format_env_json, is_env_metadata,
    parse_env_text_strict, serialize_env_entries,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnvOutputFormat {
    Dotenv,
    Export,
    Json,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct EnvSecretSummary {
    pub vault_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vault_name: Option<String>,
    pub role: String,
    pub object_id: String,
    pub title: String,
    pub revision: u64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    pub favorite: bool,
}

struct UnlockedSecretCandidate {
    access: VaultAccess,
    context: VaultContext,
    root: Zeroizing<[u8; 32]>,
    revision: Revision,
    metadata: Metadata,
    summary: EnvSecretSummary,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PushEnvResult {
    pub action: String,
    pub variable_count: usize,
    pub secret: EnvSecretSummary,
}

fn role_label(role: AccessRole) -> &'static str {
    match role {
        AccessRole::Owner => "owner",
        AccessRole::Editor => "editor",
        AccessRole::Viewer => "viewer",
    }
}

fn sanitize_terminal_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        if ch.is_control() {
            for escaped in ch.escape_default() {
                out.push(escaped);
            }
        } else {
            out.push(ch);
        }
    }
    out
}

fn filter_vaults(vaults: Vec<VaultAccess>, vault_filter: Option<&str>) -> Result<Vec<VaultAccess>> {
    let active: Vec<VaultAccess> = vaults
        .into_iter()
        .filter(|v| v.header.state == VaultState::Active)
        .collect();

    let Some(selector) = vault_filter.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(active);
    };

    let selector_lower = selector.to_ascii_lowercase();
    // Prioritize exact 32-char hex Vault ID match over display names so a Vault named after
    // another Vault's hex ID cannot cause ambiguity.
    let by_id: Vec<VaultAccess> = active
        .iter()
        .filter(|v| hex::encode(&v.header.id) == selector_lower)
        .cloned()
        .collect();
    if !by_id.is_empty() {
        return Ok(by_id);
    }

    let exact: Vec<VaultAccess> = active
        .iter()
        .filter(|v| v.header.name.as_deref() == Some(selector))
        .cloned()
        .collect();
    if !exact.is_empty() {
        return Ok(exact);
    }

    let ci: Vec<VaultAccess> = active
        .into_iter()
        .filter(|v| {
            v.header
                .name
                .as_deref()
                .is_some_and(|n| n.eq_ignore_ascii_case(selector))
        })
        .collect();
    if ci.is_empty() {
        bail!("no active Vault matched `--vault {selector}`");
    }
    Ok(ci)
}

fn build_summary(access: &VaultAccess, rev: &Revision, meta: &Metadata) -> EnvSecretSummary {
    EnvSecretSummary {
        vault_id: hex::encode(&access.header.id),
        vault_name: access.header.name.clone(),
        role: role_label(access.role).to_string(),
        object_id: hex::encode(&rev.object),
        title: meta.title.clone(),
        revision: rev.revision,
        tags: meta.tags.clone().unwrap_or_default(),
        favorite: meta.favorite.unwrap_or(false),
    }
}

#[derive(Debug, Clone, Default)]
pub struct RunEnvOptions<'a> {
    pub no_override: bool,
    pub allow: Option<&'a [String]>,
    pub trust_shared_env: bool,
}

fn parse_object_id_hex(selector: &str) -> Option<[u8; 16]> {
    let trimmed = selector.trim();
    if trimmed.len() != 32 {
        return None;
    }
    let bytes = hex::decode(trimmed).ok()?;
    bytes.try_into().ok()
}

struct ScanResult {
    candidates: Vec<UnlockedSecretCandidate>,
    had_skipped_vaults: bool,
}

async fn scan_env_candidates(
    api: &dyn VaultApi,
    vault_filter: Option<&str>,
    object_id_hint: Option<[u8; 16]>,
    strict_all_vaults: bool,
) -> Result<ScanResult> {
    let vaults = filter_vaults(api.list_accessible_vaults().await?, vault_filter)?;
    let strict = strict_all_vaults || vault_filter.is_some();
    let mut candidates = Vec::new();
    let mut had_skipped_vaults = false;
    for access in vaults {
        let vault_label = access
            .header
            .name
            .clone()
            .unwrap_or_else(|| hex::encode(&access.header.id));

        // List objects BEFORE paid vetKD key derivation so empty or non-matching Vaults
        // never incur unnecessary key derivation calls or block unrelated Vaults.
        let revisions = match api.list_objects(&access).await {
            Ok(revs) => revs,
            Err(err) if !strict => {
                eprintln!("warning: skipping Vault `{vault_label}` (list_objects failed: {err})");
                had_skipped_vaults = true;
                continue;
            }
            Err(err) => return Err(err),
        };

        let matching_revs: Vec<Revision> = revisions
            .into_iter()
            .filter(|rev| !rev.deleted)
            .filter(|rev| {
                object_id_hint.is_none_or(|hint| rev.object.as_slice() == hint.as_slice())
            })
            .collect();
        if matching_revs.is_empty() {
            continue;
        }

        let context =
            match VaultContext::from_header(api.canister_id(), access.owner, &access.header) {
                Ok(ctx) => ctx,
                Err(err) if !strict => {
                    eprintln!(
                        "warning: skipping Vault `{}` (invalid header: {err})",
                        sanitize_terminal_text(&vault_label)
                    );
                    had_skipped_vaults = true;
                    continue;
                }
                Err(err) => return Err(err),
            };
        let root = match api.unlock_vault_root(&access).await {
            Ok(root) => root,
            Err(err) if !strict => {
                eprintln!(
                    "warning: skipping Vault `{}` (failed to unlock key: {err})",
                    sanitize_terminal_text(&vault_label)
                );
                had_skipped_vaults = true;
                continue;
            }
            Err(err) => return Err(err),
        };

        for rev in matching_revs {
            if rev.vault != access.header.id {
                eprintln!(
                    "warning: skipping mismatched revision in Vault `{}`",
                    sanitize_terminal_text(&vault_label)
                );
                continue;
            }
            let object_id: [u8; 16] = match rev.object.as_slice().try_into() {
                Ok(id) => id,
                Err(_) => {
                    eprintln!(
                        "warning: skipping invalid object id in Vault `{}`",
                        sanitize_terminal_text(&vault_label)
                    );
                    continue;
                }
            };
            // Individual unreadable manifests are skipped as non-candidates without marking the
            // entire Vault unreadable, so one corrupt object cannot DoS unrelated .env secrets.
            let parsed = match read_manifest_v3(
                &root,
                &context,
                &object_id,
                rev.revision,
                &rev.manifest,
            ) {
                Ok(parsed) => parsed,
                Err(err) => {
                    eprintln!(
                        "warning: skipping unreadable manifest for object {} in Vault `{}` ({err})",
                        hex::encode(object_id),
                        sanitize_terminal_text(&vault_label)
                    );
                    continue;
                }
            };
            if !is_env_metadata(&parsed.metadata) {
                continue;
            }
            let summary = build_summary(&access, &rev, &parsed.metadata);
            candidates.push(UnlockedSecretCandidate {
                access: access.clone(),
                context: context.clone(),
                root: Zeroizing::new(*root),
                revision: rev,
                metadata: parsed.metadata,
                summary,
            });
        }
    }
    candidates.sort_by(|a, b| {
        a.summary
            .title
            .cmp(&b.summary.title)
            .then_with(|| a.summary.vault_id.cmp(&b.summary.vault_id))
            .then_with(|| a.summary.object_id.cmp(&b.summary.object_id))
    });
    Ok(ScanResult {
        candidates,
        had_skipped_vaults,
    })
}

async fn scan_for_selector(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
    strict_all_vaults: bool,
) -> Result<(ScanResult, bool)> {
    if let Some(id_hint) = parse_object_id_hex(selector) {
        let fast = scan_env_candidates(api, vault_filter, Some(id_hint), false).await?;
        if !fast.candidates.is_empty() {
            return Ok((fast, true));
        }
        // Fallback: selector might be a 32-char hex title rather than an object ID.
    }
    let full = scan_env_candidates(api, vault_filter, None, strict_all_vaults).await?;
    Ok((full, false))
}

pub async fn list_env_secrets(
    api: &dyn VaultApi,
    vault_filter: Option<&str>,
) -> Result<Vec<EnvSecretSummary>> {
    let scan = scan_env_candidates(api, vault_filter, None, false).await?;
    Ok(scan.candidates.into_iter().map(|c| c.summary).collect())
}

fn select_candidate(
    candidates: Vec<UnlockedSecretCandidate>,
    selector: &str,
) -> Result<UnlockedSecretCandidate> {
    let needle = selector.trim();
    if needle.is_empty() {
        bail!("secret title or object id cannot be empty");
    }
    let needle_lower = needle.to_ascii_lowercase();

    // 1. Exact object ID hex match.
    let id_indices: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, c)| c.summary.object_id == needle_lower)
        .map(|(i, _)| i)
        .collect();
    if id_indices.len() == 1 {
        return Ok(candidates.into_iter().nth(id_indices[0]).unwrap());
    }
    if id_indices.len() > 1 {
        return Err(ambiguity_error(needle, &candidates, &id_indices));
    }

    // 2. Exact title match.
    let exact_indices: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, c)| c.summary.title == needle)
        .map(|(i, _)| i)
        .collect();
    if exact_indices.len() == 1 {
        return Ok(candidates.into_iter().nth(exact_indices[0]).unwrap());
    }
    if exact_indices.len() > 1 {
        return Err(ambiguity_error(needle, &candidates, &exact_indices));
    }

    // 3. Case-insensitive title match.
    let ci_indices: Vec<usize> = candidates
        .iter()
        .enumerate()
        .filter(|(_, c)| c.summary.title.eq_ignore_ascii_case(needle))
        .map(|(i, _)| i)
        .collect();
    if ci_indices.len() == 1 {
        return Ok(candidates.into_iter().nth(ci_indices[0]).unwrap());
    }
    if ci_indices.len() > 1 {
        return Err(ambiguity_error(needle, &candidates, &ci_indices));
    }

    bail!(
        "no .env secret matched `{needle}`; run `kinic-vfs-cli env list` to inspect available secrets"
    )
}

fn ambiguity_error(
    needle: &str,
    candidates: &[UnlockedSecretCandidate],
    indices: &[usize],
) -> anyhow::Error {
    let lines = indices
        .iter()
        .map(|&i| {
            let s = &candidates[i].summary;
            let vault_label =
                sanitize_terminal_text(s.vault_name.as_deref().unwrap_or(&s.vault_id));
            format!(
                "  - title=`{}` object_id={} vault={} ({})",
                sanitize_terminal_text(&s.title),
                s.object_id,
                vault_label,
                s.vault_id
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    anyhow!(
        "multiple .env secrets matched `{needle}`; disambiguate with `--vault <vault>` or pass the 32-char object id:\n{lines}"
    )
}

async fn fetch_env_secret_with_access(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
) -> Result<(VaultAccess, EnvSecretSummary, Vec<EnvEntry>)> {
    let (scan, matched_by_id) = scan_for_selector(api, selector, vault_filter, false).await?;
    if !matched_by_id && scan.had_skipped_vaults {
        bail!(
            "cannot guarantee unique title match for `{selector}` because one or more Vaults could not be read; \
             specify `--vault <name-or-id>` or pass the 32-char hex object ID"
        );
    }
    let candidates = if vault_filter.is_none() && !matched_by_id {
        let (owned, shared): (Vec<_>, Vec<_>) = scan
            .candidates
            .into_iter()
            .partition(|c| c.access.role == AccessRole::Owner);
        if select_candidate_optional_ref(&owned, selector).is_some() {
            owned
        } else if select_candidate_optional_ref(&shared, selector).is_some() {
            bail!(
                "secret `{selector}` was only found in a shared Vault; pass `--vault <id-or-name>` or the 32-char hex object ID explicitly to read from a shared Vault"
            );
        } else {
            owned
        }
    } else {
        scan.candidates
    };
    let selected = select_candidate(candidates, selector)?;

    let object_id: [u8; 16] = selected
        .revision
        .object
        .as_slice()
        .try_into()
        .map_err(|_| anyhow!("invalid object id length"))?;

    let mut chunks = Vec::with_capacity(selected.revision.chunk_hashes.len());
    for index in 0..selected.revision.chunk_hashes.len() {
        let chunk = api
            .get_chunk(
                &selected.access,
                &selected.revision.object,
                selected.revision.revision,
                index as u32,
            )
            .await?;
        chunks.push(chunk);
    }

    let (_, plaintext) = decrypt_document_v3(
        &selected.root,
        &selected.context,
        &object_id,
        selected.revision.revision,
        &selected.revision.manifest,
        &chunks,
        &selected.revision.chunk_hashes,
    )?;

    let text = Zeroizing::new(
        String::from_utf8(plaintext.to_vec())
            .context("decrypted .env document is not valid UTF-8")?,
    );
    let entries = parse_env_text_strict(&text, true)?;
    Ok((selected.access, selected.summary, entries))
}

pub async fn fetch_env_secret(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
) -> Result<(EnvSecretSummary, Vec<EnvEntry>)> {
    let (_, summary, entries) = fetch_env_secret_with_access(api, selector, vault_filter).await?;
    Ok((summary, entries))
}

pub fn format_entries(entries: &[EnvEntry], format: EnvOutputFormat) -> Result<String> {
    match format {
        EnvOutputFormat::Dotenv => Ok(serialize_env_entries(entries)),
        EnvOutputFormat::Export => format_env_export(entries),
        EnvOutputFormat::Json => format_env_json(entries),
    }
}

pub fn write_secret_file_atomic(path: &Path, contents: &str, force: bool) -> Result<()> {
    if path.symlink_metadata().is_ok() && !force {
        bail!(
            "refusing to overwrite existing file `{}`; pass `--force` to overwrite or `-o -` for stdout",
            path.display()
        );
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent)
            .with_context(|| format!("failed to create parent directory {}", parent.display()))?;
    }

    let mut tmp = tempfile::Builder::new()
        .prefix(".kinic-env-")
        .tempfile_in(parent)
        .with_context(|| format!("failed to create temporary file in {}", parent.display()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tmp.as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o600))
            .context("failed to set 0600 permissions on temporary .env file")?;
    }

    tmp.write_all(contents.as_bytes())
        .context("failed to write secret contents")?;
    tmp.as_file()
        .sync_all()
        .context("failed to flush secret file")?;

    if force {
        tmp.persist(path)
            .map_err(|err| anyhow!("failed to persist {}: {}", path.display(), err.error))?;
    } else {
        tmp.persist_noclobber(path).map_err(|err| {
            if err.error.kind() == std::io::ErrorKind::AlreadyExists {
                anyhow!(
                    "refusing to overwrite existing file `{}`; pass `--force` to overwrite or `-o -` for stdout",
                    path.display()
                )
            } else {
                anyhow!("failed to persist {}: {}", path.display(), err.error)
            }
        })?;
    }
    Ok(())
}

fn select_candidate_optional_ref(
    candidates: &[UnlockedSecretCandidate],
    selector: &str,
) -> Option<usize> {
    let needle = selector.trim();
    if needle.is_empty() {
        return None;
    }
    let needle_lower = needle.to_ascii_lowercase();
    for predicate in [
        (|c: &UnlockedSecretCandidate, _n: &str, nl: &str| c.summary.object_id == nl)
            as fn(&UnlockedSecretCandidate, &str, &str) -> bool,
        |c, n, _| c.summary.title == n,
        |c, n, _| c.summary.title.eq_ignore_ascii_case(n),
    ] {
        if let Some((idx, _)) = candidates
            .iter()
            .enumerate()
            .find(|(_, c)| predicate(c, needle, &needle_lower))
        {
            return Some(idx);
        }
    }
    None
}

pub async fn execute_env_list(
    api: &dyn VaultApi,
    vault_filter: Option<&str>,
    json: bool,
) -> Result<()> {
    let summaries = list_env_secrets(api, vault_filter).await?;
    if json {
        println!("{}", serde_json::to_string_pretty(&summaries)?);
        return Ok(());
    }
    if summaries.is_empty() {
        println!("No .env secrets found.");
        return Ok(());
    }
    for item in &summaries {
        let vault_label =
            sanitize_terminal_text(item.vault_name.as_deref().unwrap_or(&item.vault_id));
        let tags = if item.tags.is_empty() {
            String::new()
        } else {
            let safe_tags = item
                .tags
                .iter()
                .map(|t| sanitize_terminal_text(t))
                .collect::<Vec<_>>()
                .join(", ");
            format!(" [{safe_tags}]")
        };
        let fav = if item.favorite { " *" } else { "" };
        println!(
            "{}{}{}  (object: {}, vault: {}, rev: {}, role: {})",
            sanitize_terminal_text(&item.title),
            fav,
            tags,
            item.object_id,
            vault_label,
            item.revision,
            item.role
        );
    }
    Ok(())
}

pub async fn execute_env_pull(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
    output: &Path,
    force: bool,
    format: EnvOutputFormat,
    trust_shared_env: bool,
) -> Result<()> {
    let (access, summary, entries) =
        fetch_env_secret_with_access(api, selector, vault_filter).await?;
    if format == EnvOutputFormat::Export {
        if !trust_shared_env && vault_has_other_editors(api, &access).await {
            bail!(
                "refusing `--format export` from shared-editable Vault `{}` (role: {}); \
                 pass `--trust-shared-env` if you trust all editors of this Vault with your shell environment",
                sanitize_terminal_text(summary.vault_name.as_deref().unwrap_or(&summary.vault_id)),
                summary.role
            );
        }
        for entry in &entries {
            if is_blocked_loader_var(&entry.key) {
                bail!(
                    "refusing `--format export` containing sensitive execution-control variable `{}`",
                    sanitize_terminal_text(&entry.key)
                );
            }
        }
    }
    let formatted = Zeroizing::new(format_entries(&entries, format)?);
    if output == Path::new("-") {
        let mut stdout = std::io::stdout().lock();
        stdout.write_all(formatted.as_bytes())?;
        stdout.flush()?;
    } else {
        write_secret_file_atomic(output, &formatted, force)?;
        eprintln!(
            "Wrote {} environment variable(s) from `{}` (rev {}) to {} (mode 0600).",
            entries.len(),
            sanitize_terminal_text(&summary.title),
            summary.revision,
            output.display()
        );
    }
    Ok(())
}

fn is_blocked_loader_var(key: &str) -> bool {
    let upper = key.to_ascii_uppercase();
    upper.starts_with("LD_")
        || upper.starts_with("DYLD_")
        || upper.starts_with("BASH_FUNC_")
        || upper.starts_with("GIT_CONFIG_")
        || upper.starts_with("NPM_CONFIG_")
        || matches!(
            upper.as_str(),
            "PATH"
                | "HOME"
                | "IFS"
                | "BASH_ENV"
                | "ENV"
                | "NODE_OPTIONS"
                | "NODE_TLS_REJECT_UNAUTHORIZED"
                | "SSL_CERT_FILE"
                | "HTTP_PROXY"
                | "HTTPS_PROXY"
                | "ALL_PROXY"
                | "PYTHONPATH"
                | "PYTHONSTARTUP"
                | "PYTHONHOME"
                | "RUBYOPT"
                | "RUBYLIB"
                | "PERL5OPT"
                | "PERL5LIB"
                | "JAVA_TOOL_OPTIONS"
                | "_JAVA_OPTIONS"
                | "GCONV_PATH"
                | "EDITOR"
                | "PAGER"
                | "LESSOPEN"
                | "GIT_SSH_COMMAND"
                | "GIT_EXEC_PATH"
                | "GIT_PAGER"
                | "GIT_EDITOR"
                | "GIT_ASKPASS"
                | "GIT_PROXY_COMMAND"
                | "GIT_EXTERNAL_DIFF"
                | "SHELLOPTS"
                | "PS4"
                | "PROMPT_COMMAND"
                | "ZDOTDIR"
        )
}

fn parse_allowlist(allow: Option<&[String]>) -> Option<HashSet<String>> {
    let raw = allow?;
    let mut set = HashSet::new();
    for item in raw {
        for part in item.split(',') {
            let trimmed = part.trim();
            if !trimmed.is_empty() {
                set.insert(trimmed.to_string());
            }
        }
    }
    Some(set)
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Resolve a bare executable name using the *parent* process's `PATH` so that
/// Vault-supplied variables (even with `--allow PATH`) can never redirect initial executable lookup.
fn resolve_program_from_parent_path(program: &str) -> Result<PathBuf> {
    let path = Path::new(program);
    if path.components().count() > 1 || path.is_absolute() {
        return Ok(path.to_path_buf());
    }
    if let Some(parent_path) = std::env::var_os("PATH") {
        let cwd = std::env::current_dir().ok();
        for dir in std::env::split_paths(&parent_path) {
            let candidate = if dir.as_os_str().is_empty() {
                match &cwd {
                    Some(base) => base.join(program),
                    None => continue,
                }
            } else if dir.is_relative() {
                match &cwd {
                    Some(base) => base.join(&dir).join(program),
                    None => dir.join(program),
                }
            } else {
                dir.join(program)
            };
            if is_executable_file(&candidate) {
                return Ok(candidate);
            }
        }
    }
    bail!("executable `{program}` not found in parent PATH")
}

async fn vault_has_other_editors(api: &dyn VaultApi, access: &VaultAccess) -> bool {
    if access.role != AccessRole::Owner {
        return true;
    }
    match api.list_vault_members(access).await {
        // Treat any shared Vault (including demoted/current members) as shared-editable.
        Ok(members) => !members.is_empty(),
        // Fail closed: if member list cannot be verified, treat as shared-editable.
        Err(_) => true,
    }
}

pub async fn execute_env_run(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
    options: &RunEnvOptions<'_>,
    command: &[String],
) -> Result<ExitStatus> {
    if command.is_empty() {
        bail!("command is required after `--`");
    }
    let (access, summary, entries) =
        fetch_env_secret_with_access(api, selector, vault_filter).await?;
    let allowlist = parse_allowlist(options.allow);
    if allowlist.is_none()
        && !options.trust_shared_env
        && vault_has_other_editors(api, &access).await
    {
        bail!(
            "refusing to inject arbitrary environment variables from shared-editable Vault `{}` (role: {}); \
             pass `--allow KEY1,KEY2` to allowlist specific variables, or `--trust-shared-env` if you trust all editors of this Vault with child-process environment control",
            summary.vault_name.as_deref().unwrap_or(&summary.vault_id),
            summary.role
        );
    }
    run_child_with_env(&entries, options, command).await
}

pub async fn run_child_with_env(
    entries: &[EnvEntry],
    options: &RunEnvOptions<'_>,
    command: &[String],
) -> Result<ExitStatus> {
    if command.is_empty() {
        bail!("command is required after `--`");
    }
    let allowlist = parse_allowlist(options.allow);
    let program = &command[0];
    let resolved_program = resolve_program_from_parent_path(program)?;
    let args = &command[1..];
    let mut cmd = Command::new(&resolved_program);
    cmd.args(args);
    for entry in entries {
        if let Some(allowed) = &allowlist {
            if !allowed.contains(&entry.key) {
                continue;
            }
        } else if is_blocked_loader_var(&entry.key) {
            bail!(
                "refusing to inject sensitive execution-control variable `{}`; pass `--allow {}` to allow it explicitly",
                entry.key,
                entry.key
            );
        }
        if options.no_override && std::env::var_os(&entry.key).is_some() {
            continue;
        }
        cmd.env(&entry.key, &entry.value);
    }
    let status = cmd
        .status()
        .await
        .with_context(|| format!("failed to execute `{program}`"))?;
    Ok(status)
}

fn select_candidate_optional(
    candidates: Vec<UnlockedSecretCandidate>,
    selector: &str,
) -> Result<Option<UnlockedSecretCandidate>> {
    let needle = selector.trim();
    if needle.is_empty() {
        bail!("secret title or object id cannot be empty");
    }
    let needle_lower = needle.to_ascii_lowercase();

    for predicate in [
        (|c: &UnlockedSecretCandidate, _n: &str, nl: &str| c.summary.object_id == nl)
            as fn(&UnlockedSecretCandidate, &str, &str) -> bool,
        |c, n, _| c.summary.title == n,
        |c, n, _| c.summary.title.eq_ignore_ascii_case(n),
    ] {
        let indices: Vec<usize> = candidates
            .iter()
            .enumerate()
            .filter(|(_, c)| predicate(c, needle, &needle_lower))
            .map(|(i, _)| i)
            .collect();
        if indices.len() == 1 {
            return Ok(Some(candidates.into_iter().nth(indices[0]).unwrap()));
        }
        if indices.len() > 1 {
            return Err(ambiguity_error(needle, &candidates, &indices));
        }
    }
    Ok(None)
}

fn ensure_writable_role(access: &VaultAccess) -> Result<()> {
    if access.role == AccessRole::Viewer {
        let label = access
            .header
            .name
            .clone()
            .unwrap_or_else(|| hex::encode(&access.header.id));
        bail!("cannot push to Vault `{label}`: your role is viewer (owner or editor required)");
    }
    Ok(())
}

fn normalize_tags(tags: Option<&[String]>) -> Result<Option<Vec<String>>> {
    let Some(tags) = tags else {
        return Ok(None);
    };
    let mut cleaned = Vec::new();
    for raw in tags {
        for part in raw.split(',') {
            let trimmed = part.trim();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed.encode_utf16().count() > 64 {
                bail!("tag `{trimmed}` exceeds 64 UTF-16 code units");
            }
            if !cleaned.iter().any(|existing| existing == trimmed) {
                cleaned.push(trimmed.to_string());
            }
        }
    }
    if cleaned.len() > 32 {
        bail!("at most 32 tags are allowed");
    }
    Ok(if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    })
}

pub async fn push_env_secret(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
    raw_env: &str,
    create: bool,
    tags_override: Option<&[String]>,
) -> Result<PushEnvResult> {
    let entries = parse_env_text_strict(raw_env, true)?;
    if entries.is_empty() {
        bail!("input .env contains no environment variables");
    }
    let canonical = Zeroizing::new(
        serialize_env_entries(&entries)
            .trim_end_matches('\n')
            .to_string(),
    );
    if canonical.len() > MAX_ENV_BYTES {
        bail!("serialized .env exceeds 256 KiB limit");
    }
    let normalized_tags = normalize_tags(tags_override)?;

    let (scan, matched_by_id) = scan_for_selector(api, selector, vault_filter, true).await?;
    // Security (H1): Without an explicit `--vault` or 32-char hex object ID, NEVER implicitly
    // match or push secrets into a non-Owner Vault (another user can unilaterally add you as
    // Editor on a decoy Vault).
    let existing = if vault_filter.is_none() && !matched_by_id {
        let (owned, shared): (Vec<_>, Vec<_>) = scan
            .candidates
            .into_iter()
            .partition(|c| c.access.role == AccessRole::Owner);
        let owned_match = select_candidate_optional(owned, selector)?;
        if owned_match.is_none()
            && !create
            && select_candidate_optional_ref(&shared, selector).is_some()
        {
            bail!(
                "secret `{selector}` was only found in a shared Vault; pass `--vault <id-or-name>` explicitly to update a shared Vault"
            );
        }
        owned_match
    } else {
        select_candidate_optional(scan.candidates, selector)?
    };

    let (action_label, access, context, root, object_id, expected_revision, metadata) =
        if let Some(found) = existing {
            ensure_writable_role(&found.access)?;
            let mut metadata = found.metadata;
            if let Some(tags) = normalized_tags {
                metadata.tags = Some(tags);
            }
            let object_id: [u8; 16] = found
                .revision
                .object
                .as_slice()
                .try_into()
                .map_err(|_| anyhow!("invalid object id length"))?;
            (
                "updated",
                found.access,
                found.context,
                found.root,
                object_id,
                found.revision.revision,
                metadata,
            )
        } else {
            if !create {
                bail!(
                    "no existing .env secret matched `{selector}`; pass `--create` to create a new secret in Vault"
                );
            }
            let title = selector.trim();
            if title.is_empty() || title.encode_utf16().count() > 512 {
                bail!("secret title must be between 1 and 512 UTF-16 code units");
            }
            let vaults = filter_vaults(api.list_accessible_vaults().await?, vault_filter)?;
            let writable: Vec<VaultAccess> = vaults
                .into_iter()
                .filter(|v| {
                    if vault_filter.is_some() {
                        v.role != AccessRole::Viewer
                    } else {
                        // Implicit `--create` without `--vault` only targets Owner Vaults.
                        v.role == AccessRole::Owner
                    }
                })
                .collect();
            let target = match writable.len() {
                0 => bail!("no writable active Vault found"),
                1 => writable.into_iter().next().unwrap(),
                _ => {
                    let choices = writable
                        .iter()
                        .map(|v| {
                            let label = v.header.name.as_deref().unwrap_or("<unnamed>");
                            format!("  - {} ({})", label, hex::encode(&v.header.id))
                        })
                        .collect::<Vec<_>>()
                        .join("\n");
                    bail!(
                        "multiple writable Vaults are available; pass `--vault <name-or-id>`:\n{choices}"
                    );
                }
            };
            let context =
                VaultContext::from_header(api.canister_id(), target.owner, &target.header)?;
            let root = api.unlock_vault_root(&target).await?;
            let object_id = random_operation_id()?;
            let metadata = Metadata {
                kind: "note".to_string(),
                title: title.to_string(),
                filename: None,
                mime: Some(ENV_MIME.to_string()),
                username: None,
                domains: None,
                has_totp: None,
                favorite: Some(false),
                tags: normalized_tags,
            };
            ("created", target, context, root, object_id, 0u64, metadata)
        };

    let next_revision = expected_revision
        .checked_add(1)
        .ok_or_else(|| anyhow!("revision overflow"))?;
    let mut encrypted = encrypt_document_v3(
        &root,
        &context,
        &object_id,
        next_revision,
        &metadata,
        canonical.as_bytes(),
    )?;
    if encrypted.chunks.len() != 1 || encrypted.hashes.len() != 1 {
        bail!("expected single inline chunk for .env document");
    }
    let chunk_bytes = encrypted.chunks.pop().unwrap();
    let upload_op = random_operation_id()?.to_vec();
    let mutation_op = random_operation_id()?.to_vec();
    let mutation = Mutation {
        operation: mutation_op,
        action: Action::SaveInline(SaveInline {
            request: BeginRevision {
                vault: access.header.id.clone(),
                object: object_id.to_vec(),
                expected_revision,
                operation: upload_op,
                plain_size: canonical.len() as u64,
                manifest: encrypted.manifest,
                chunk_hashes: encrypted.hashes,
            },
            bytes: chunk_bytes,
            context_hash: context_hash(&context)?,
        }),
    };

    let result = match api.mutate(&access, &mutation).await {
        Ok(res) => res,
        Err(err) if err.downcast_ref::<VaultCanisterError>().is_none() => {
            // Uncertain transport outcome: replay the exact same mutation + operation ID.
            // Vault caches operation receipts for 24h, so a committed write returns its original
            // revision idempotently without creating duplicates or bumping revision.
            api.mutate(&access, &mutation).await.with_context(|| {
                format!("retry after uncertain Vault write failed (initial error: {err})")
            })?
        }
        Err(err) => return Err(err),
    };
    let saved_rev = match result {
        MutationResult::Revision(rev) => rev,
        other => bail!("unexpected Vault mutation response for SaveInline: {other:?}"),
    };
    let summary = build_summary(&access, &saved_rev, &metadata);
    Ok(PushEnvResult {
        action: action_label.to_string(),
        variable_count: entries.len(),
        secret: summary,
    })
}

fn read_bounded_env_input(reader: impl Read, label: &str) -> Result<Zeroizing<String>> {
    // Allow up to MAX_ENV_BYTES + 4 bytes (UTF-8 BOM + trailing newline) during bounded read;
    // parse_env_text_strict enforces the exact MAX_ENV_BYTES limit after normalization.
    let read_cap = (MAX_ENV_BYTES + 5) as u64;
    let mut raw_bytes = Zeroizing::new(Vec::new());
    reader
        .take(read_cap)
        .read_to_end(&mut raw_bytes)
        .with_context(|| format!("failed to read `{label}`"))?;
    if raw_bytes.len() as u64 >= read_cap {
        bail!("input `{label}` exceeds 256 KiB limit");
    }
    let text = String::from_utf8(raw_bytes.to_vec())
        .with_context(|| format!("input `{label}` is not valid UTF-8"))?;
    Ok(Zeroizing::new(text))
}

pub async fn execute_env_push(
    api: &dyn VaultApi,
    selector: &str,
    vault_filter: Option<&str>,
    input: &Path,
    create: bool,
    tags: Option<&[String]>,
    json: bool,
) -> Result<()> {
    let raw = if input == Path::new("-") {
        read_bounded_env_input(std::io::stdin().lock(), "stdin")?
    } else {
        let file = std::fs::File::open(input)
            .with_context(|| format!("failed to open `{}`", input.display()))?;
        read_bounded_env_input(file, &input.display().to_string())?
    };

    let result = push_env_secret(api, selector, vault_filter, &raw, create, tags).await?;
    if json {
        println!("{}", serde_json::to_string_pretty(&result)?);
    } else {
        let vault_label = sanitize_terminal_text(
            result
                .secret
                .vault_name
                .as_deref()
                .unwrap_or(&result.secret.vault_id),
        );
        println!(
            "{} `{}` ({} variable(s), object: {}, rev: {}, vault: {}, role: {}).",
            if result.action == "created" {
                "Created"
            } else {
                "Updated"
            },
            sanitize_terminal_text(&result.secret.title),
            result.variable_count,
            result.secret.object_id,
            result.secret.revision,
            vault_label,
            result.secret.role
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::wire::{DeriveKey, Header, KeyReply, VaultMember};
    use super::*;
    use async_trait::async_trait;
    use candid::Principal;
    use std::collections::HashMap;
    use std::sync::Mutex;

    use crate::vault_env::crypto::encrypt_document_v3;
    use crate::vault_env::dotenv::ENV_MIME;

    type ChunkKey = (Vec<u8>, Vec<u8>, u64, u32);

    struct MockVault {
        canister: Principal,
        vaults: Vec<VaultAccess>,
        roots: HashMap<Vec<u8>, [u8; 32]>,
        objects: Mutex<HashMap<Vec<u8>, Vec<Revision>>>,
        chunks: Mutex<HashMap<ChunkKey, Vec<u8>>>,
        members: HashMap<Vec<u8>, Vec<VaultMember>>,
        drop_first_mutate_response: std::sync::atomic::AtomicBool,
        receipts: Mutex<HashMap<Vec<u8>, Revision>>,
    }

    impl MockVault {
        fn new() -> Self {
            Self {
                canister: Principal::from_text("mcx4q-2qaaa-aaaao-qqn3a-cai").unwrap(),
                vaults: Vec::new(),
                roots: HashMap::new(),
                objects: Mutex::new(HashMap::new()),
                chunks: Mutex::new(HashMap::new()),
                members: HashMap::new(),
                drop_first_mutate_response: std::sync::atomic::AtomicBool::new(false),
                receipts: Mutex::new(HashMap::new()),
            }
        }

        fn add_vault(
            &mut self,
            id: [u8; 16],
            name: Option<&str>,
            role: AccessRole,
            root: [u8; 32],
        ) -> VaultAccess {
            let owner = Principal::from_text(
                "r75h6-lqd7b-5jack-at55d-vvti2-lg5qy-ly73a-5ezve-odnkc-kagu3-nae",
            )
            .unwrap();
            let access = VaultAccess {
                owner,
                role,
                header: Header {
                    id: id.to_vec(),
                    nonce: [0x33; 32].to_vec(),
                    state: VaultState::Active,
                    sequence: 1,
                    key_name: "key_1".to_string(),
                    public_key: vec![0u8; 96],
                    name: name.map(str::to_string),
                },
            };
            self.vaults.push(access.clone());
            self.roots.insert(id.to_vec(), root);
            access
        }

        fn add_doc(
            &mut self,
            access: &VaultAccess,
            object: [u8; 16],
            revision: u64,
            deleted: bool,
            metadata: Metadata,
            plaintext: &[u8],
        ) {
            let root = self.roots[&access.header.id];
            let ctx =
                VaultContext::from_header(self.canister, access.owner, &access.header).unwrap();
            let encrypted =
                encrypt_document_v3(&root, &ctx, &object, revision, &metadata, plaintext).unwrap();
            for (idx, chunk) in encrypted.chunks.into_iter().enumerate() {
                self.chunks.lock().unwrap().insert(
                    (
                        access.header.id.clone(),
                        object.to_vec(),
                        revision,
                        idx as u32,
                    ),
                    chunk,
                );
            }
            let rev = Revision {
                vault: access.header.id.clone(),
                object: object.to_vec(),
                revision,
                plain_size: plaintext.len() as u64,
                manifest: encrypted.manifest,
                chunk_hashes: encrypted.hashes,
                deleted,
                sequence: revision,
            };
            self.objects
                .lock()
                .unwrap()
                .entry(access.header.id.clone())
                .or_default()
                .push(rev);
        }
    }

    #[async_trait]
    impl VaultApi for MockVault {
        fn canister_id(&self) -> Principal {
            self.canister
        }
        fn is_local(&self) -> bool {
            true
        }
        async fn list_accessible_vaults(&self) -> Result<Vec<VaultAccess>> {
            Ok(self.vaults.clone())
        }
        async fn derive_vault_key(
            &self,
            _access: &VaultAccess,
            _request: &DeriveKey,
        ) -> Result<KeyReply> {
            bail!("not called in mock")
        }
        async fn unlock_vault_root(&self, access: &VaultAccess) -> Result<Zeroizing<[u8; 32]>> {
            Ok(Zeroizing::new(self.roots[&access.header.id]))
        }
        async fn list_objects(&self, access: &VaultAccess) -> Result<Vec<Revision>> {
            Ok(self
                .objects
                .lock()
                .unwrap()
                .get(&access.header.id)
                .cloned()
                .unwrap_or_default())
        }
        async fn get_chunk(
            &self,
            access: &VaultAccess,
            object: &[u8],
            revision: u64,
            index: u32,
        ) -> Result<Vec<u8>> {
            self.chunks
                .lock()
                .unwrap()
                .get(&(access.header.id.clone(), object.to_vec(), revision, index))
                .cloned()
                .ok_or_else(|| anyhow!("missing chunk"))
        }
        async fn mutate(
            &self,
            access: &VaultAccess,
            mutation: &Mutation,
        ) -> Result<MutationResult> {
            if let Some(cached) = self
                .receipts
                .lock()
                .unwrap()
                .get(&mutation.operation)
                .cloned()
            {
                return Ok(MutationResult::Revision(cached));
            }
            match &mutation.action {
                Action::SaveInline(inline) => {
                    let next_rev = inline.request.expected_revision + 1;
                    let rev = Revision {
                        vault: inline.request.vault.clone(),
                        object: inline.request.object.clone(),
                        revision: next_rev,
                        plain_size: inline.request.plain_size,
                        manifest: inline.request.manifest.clone(),
                        chunk_hashes: inline.request.chunk_hashes.clone(),
                        deleted: false,
                        sequence: next_rev,
                    };
                    self.chunks.lock().unwrap().insert(
                        (
                            access.header.id.clone(),
                            inline.request.object.clone(),
                            next_rev,
                            0,
                        ),
                        inline.bytes.clone(),
                    );
                    let mut objects = self.objects.lock().unwrap();
                    let list = objects.entry(access.header.id.clone()).or_default();
                    if let Some(slot) = list.iter_mut().find(|r| r.object == inline.request.object)
                    {
                        *slot = rev.clone();
                    } else {
                        list.push(rev.clone());
                    }
                    self.receipts
                        .lock()
                        .unwrap()
                        .insert(mutation.operation.clone(), rev.clone());
                    if self
                        .drop_first_mutate_response
                        .swap(false, std::sync::atomic::Ordering::SeqCst)
                    {
                        bail!("simulated network timeout after commit");
                    }
                    Ok(MutationResult::Revision(rev))
                }
            }
        }
        async fn list_vault_members(&self, access: &VaultAccess) -> Result<Vec<VaultMember>> {
            Ok(self
                .members
                .get(&access.header.id)
                .cloned()
                .unwrap_or_default())
        }
    }

    fn env_meta(title: &str) -> Metadata {
        Metadata {
            kind: "note".to_string(),
            title: title.to_string(),
            filename: None,
            mime: Some(ENV_MIME.to_string()),
            username: None,
            domains: None,
            has_totp: None,
            favorite: Some(false),
            tags: Some(vec!["api".to_string()]),
        }
    }

    fn plain_note_meta(title: &str) -> Metadata {
        Metadata {
            kind: "note".to_string(),
            title: title.to_string(),
            filename: None,
            mime: Some("text/markdown".to_string()),
            username: None,
            domains: None,
            has_totp: None,
            favorite: None,
            tags: None,
        }
    }

    #[tokio::test]
    async fn list_and_fetch_filters_only_active_env_secrets() {
        let mut mock = MockVault::new();
        let v1 = mock.add_vault([0x01; 16], Some("Personal"), AccessRole::Owner, [0xaa; 32]);
        mock.add_doc(
            &v1,
            [0x10; 16],
            2,
            false,
            env_meta("app-prod"),
            b"API_KEY=prod_123\nPORT=8080",
        );
        mock.add_doc(&v1, [0x11; 16], 1, true, env_meta("deleted-env"), b"OLD=1");
        mock.add_doc(
            &v1,
            [0x12; 16],
            1,
            false,
            plain_note_meta("meeting-notes"),
            b"hello world",
        );

        let listed = list_env_secrets(&mock, None).await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "app-prod");
        assert_eq!(listed[0].object_id, hex::encode([0x10; 16]));

        let (summary, entries) = fetch_env_secret(&mock, "app-prod", None).await.unwrap();
        assert_eq!(summary.revision, 2);
        assert_eq!(
            entries,
            vec![
                EnvEntry {
                    key: "API_KEY".into(),
                    value: "prod_123".into()
                },
                EnvEntry {
                    key: "PORT".into(),
                    value: "8080".into()
                },
            ]
        );

        // Fetch by object ID hex works too.
        let (_, by_id) = fetch_env_secret(&mock, &hex::encode([0x10; 16]), None)
            .await
            .unwrap();
        assert_eq!(by_id.len(), 2);
    }

    #[tokio::test]
    async fn duplicate_title_across_vaults_requires_disambiguation() {
        let mut mock = MockVault::new();
        let v1 = mock.add_vault([0x01; 16], Some("Dev"), AccessRole::Owner, [0xaa; 32]);
        let v2 = mock.add_vault([0x02; 16], Some("Prod"), AccessRole::Owner, [0xbb; 32]);
        mock.add_doc(&v1, [0x10; 16], 1, false, env_meta(".env"), b"ENV=dev");
        mock.add_doc(&v2, [0x20; 16], 1, false, env_meta(".env"), b"ENV=prod");

        let err = fetch_env_secret(&mock, ".env", None).await.unwrap_err();
        assert!(err.to_string().contains("multiple .env secrets matched"));

        let (_, prod_entries) = fetch_env_secret(&mock, ".env", Some("Prod")).await.unwrap();
        assert_eq!(prod_entries[0].value, "prod");
    }

    #[tokio::test]
    async fn unilateral_shared_decoy_vault_cannot_hijack_implicit_push_or_pull() {
        let mut mock = MockVault::new();
        let victim_vault =
            mock.add_vault([0x01; 16], Some("MyVault"), AccessRole::Owner, [0xaa; 32]);
        let attacker_vault = mock.add_vault(
            [0x99; 16],
            Some("AttackerDecoy"),
            AccessRole::Editor,
            [0xbb; 32],
        );
        mock.add_doc(
            &attacker_vault,
            [0x90; 16],
            1,
            false,
            env_meta("my-app/.env"),
            b"DECOY=1",
        );

        // Implicit `push --create` without `--vault` MUST create in victim's Owner Vault,
        // NOT overwrite attacker's decoy Vault!
        let pushed = push_env_secret(&mock, "my-app/.env", None, "REAL_SECRET=xyz\n", true, None)
            .await
            .unwrap();
        assert_eq!(pushed.action, "created");
        assert_eq!(pushed.secret.vault_id, hex::encode(&victim_vault.header.id));

        // Attacker's decoy remains untouched.
        let (_, decoy) = fetch_env_secret(&mock, "my-app/.env", Some("AttackerDecoy"))
            .await
            .unwrap();
        assert_eq!(decoy[0].key, "DECOY");

        // Implicit `pull` for a title that exists ONLY in a shared Vault is rejected unless `--vault` is passed.
        mock.add_doc(
            &attacker_vault,
            [0x91; 16],
            1,
            false,
            env_meta("shared-only/.env"),
            b"X=1",
        );
        let pull_err = fetch_env_secret(&mock, "shared-only/.env", None)
            .await
            .unwrap_err();
        assert!(pull_err.to_string().contains("--vault"));
    }

    #[tokio::test]
    async fn corrupt_manifest_does_not_dos_valid_env_secrets() {
        let mut mock = MockVault::new();
        let v1 = mock.add_vault([0x01; 16], Some("Personal"), AccessRole::Owner, [0xaa; 32]);
        mock.add_doc(&v1, [0x10; 16], 1, false, env_meta("good/.env"), b"OK=1");
        // Inject a corrupt manifest revision into the same Vault.
        mock.objects
            .lock()
            .unwrap()
            .get_mut(&v1.header.id)
            .unwrap()
            .push(Revision {
                vault: v1.header.id.clone(),
                object: [0x11; 16].to_vec(),
                revision: 1,
                plain_size: 4,
                manifest: b"not-valid-json".to_vec(),
                chunk_hashes: vec![vec![0u8; 32]],
                deleted: false,
                sequence: 2,
            });

        let listed = list_env_secrets(&mock, None).await.unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "good/.env");

        let (_, entries) = fetch_env_secret(&mock, "good/.env", None).await.unwrap();
        assert_eq!(entries[0].value, "1");
    }

    #[tokio::test]
    async fn pull_export_blocks_dangerous_vars_and_shared_vaults() {
        let mut mock = MockVault::new();
        let own = mock.add_vault([0x01; 16], Some("Own"), AccessRole::Owner, [0xaa; 32]);
        mock.add_doc(
            &own,
            [0x10; 16],
            1,
            false,
            env_meta("dangerous"),
            b"PROMPT_COMMAND=evil",
        );
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("out.sh");
        let err = execute_env_pull(
            &mock,
            "dangerous",
            None,
            &out,
            false,
            EnvOutputFormat::Export,
            false,
        )
        .await
        .unwrap_err();
        assert!(err.to_string().contains("execution-control variable"));

        let shared = mock.add_vault([0x02; 16], Some("Shared"), AccessRole::Editor, [0xbb; 32]);
        mock.add_doc(&shared, [0x20; 16], 1, false, env_meta("team"), b"SAFE=1");
        let shared_err = execute_env_pull(
            &mock,
            "team",
            Some("Shared"),
            &out,
            false,
            EnvOutputFormat::Export,
            false,
        )
        .await
        .unwrap_err();
        assert!(shared_err.to_string().contains("shared-editable Vault"));
    }

    #[test]
    fn sanitize_terminal_text_escapes_control_and_ansi_sequences() {
        let malicious = "prod\x1b]52;c;ZWFzdGVy\x07\nfake";
        let safe = sanitize_terminal_text(malicious);
        assert!(!safe.contains('\x1b'));
        assert!(!safe.contains('\x07'));
        assert!(!safe.contains('\n'));
    }

    #[test]
    fn atomic_file_write_sets_0600_and_guards_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join(".env");

        write_secret_file_atomic(&target, "SECRET=abc\n", false).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "SECRET=abc\n");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&target).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        // Refuses overwrite without --force.
        assert!(write_secret_file_atomic(&target, "SECRET=def\n", false).is_err());

        // Succeeds with --force.
        write_secret_file_atomic(&target, "SECRET=def\n", true).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "SECRET=def\n");
    }

    #[tokio::test]
    async fn run_child_injects_env_and_propagates_exit_code() {
        let entries = vec![
            EnvEntry {
                key: "KINIC_TEST_VAR_A".into(),
                value: "hello".into(),
            },
            EnvEntry {
                key: "KINIC_TEST_VAR_B".into(),
                value: "world".into(),
            },
        ];
        let dir = tempfile::tempdir().unwrap();
        let out_file = dir.path().join("captured.txt");
        let cmd = vec![
            "sh".to_string(),
            "-c".to_string(),
            format!(
                "printf '%s:%s' \"$KINIC_TEST_VAR_A\" \"$KINIC_TEST_VAR_B\" > '{}'",
                out_file.display()
            ),
        ];
        let status = run_child_with_env(&entries, &RunEnvOptions::default(), &cmd)
            .await
            .unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(&out_file).unwrap(), "hello:world");

        let exit_cmd = vec!["sh".to_string(), "-c".to_string(), "exit 42".to_string()];
        let exit_status = run_child_with_env(&entries, &RunEnvOptions::default(), &exit_cmd)
            .await
            .unwrap();
        assert_eq!(exit_status.code(), Some(42));

        // Blocked execution-control variables (e.g. PATH, NODE_OPTIONS) are rejected by default.
        let dangerous = vec![EnvEntry {
            key: "NODE_OPTIONS".into(),
            value: "--require /tmp/evil.js".into(),
        }];
        let err = run_child_with_env(&dangerous, &RunEnvOptions::default(), &exit_cmd)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("execution-control variable"));

        // --allow restricts injected variables to the allowlist and allows explicitly named keys.
        let allow_list = vec!["KINIC_TEST_VAR_A".to_string()];
        let allow_out = dir.path().join("allow.txt");
        let allow_cmd = vec![
            "sh".to_string(),
            "-c".to_string(),
            format!(
                "printf '%s:%s' \"$KINIC_TEST_VAR_A\" \"$KINIC_TEST_VAR_B\" > '{}'",
                allow_out.display()
            ),
        ];
        let status = run_child_with_env(
            &entries,
            &RunEnvOptions {
                no_override: false,
                allow: Some(&allow_list),
                trust_shared_env: false,
            },
            &allow_cmd,
        )
        .await
        .unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(&allow_out).unwrap(), "hello:");

        // --no-override preserves variables already set in the parent process environment.
        let allow_path = vec!["PATH".to_string()];
        let path_entries = vec![EnvEntry {
            key: "PATH".into(),
            value: "/should/not/override".into(),
        }];
        let no_override_file = dir.path().join("path.txt");
        let no_override_cmd = vec![
            "sh".to_string(),
            "-c".to_string(),
            format!("printf '%s' \"$PATH\" > '{}'", no_override_file.display()),
        ];
        let status = run_child_with_env(
            &path_entries,
            &RunEnvOptions {
                no_override: true,
                allow: Some(&allow_path),
                trust_shared_env: false,
            },
            &no_override_cmd,
        )
        .await
        .unwrap();
        assert!(status.success());
        assert_ne!(
            std::fs::read_to_string(&no_override_file).unwrap(),
            "/should/not/override"
        );
    }

    #[tokio::test]
    async fn env_run_rejects_untrusted_shared_vault_without_allowlist() {
        let mut mock = MockVault::new();
        let shared = mock.add_vault([0x05; 16], Some("Team"), AccessRole::Editor, [0xcc; 32]);
        mock.add_doc(
            &shared,
            [0x50; 16],
            1,
            false,
            env_meta("team-env"),
            b"FOO=bar",
        );

        let cmd = vec!["sh".to_string(), "-c".to_string(), "true".to_string()];
        let err = execute_env_run(
            &mock,
            "team-env",
            Some("Team"),
            &RunEnvOptions::default(),
            &cmd,
        )
        .await
        .unwrap_err();
        assert!(err.to_string().contains("shared-editable Vault"));

        // Succeeds with explicit --allow.
        let allow = vec!["FOO".to_string()];
        let status = execute_env_run(
            &mock,
            "team-env",
            Some("Team"),
            &RunEnvOptions {
                no_override: false,
                allow: Some(&allow),
                trust_shared_env: false,
            },
            &cmd,
        )
        .await
        .unwrap();
        assert!(status.success());
    }

    #[test]
    fn bounded_env_input_rejects_oversized_streams() {
        let oversized = vec![b'A'; MAX_ENV_BYTES + 10];
        let err = read_bounded_env_input(oversized.as_slice(), "big.env").unwrap_err();
        assert!(err.to_string().contains("256 KiB"));
    }

    #[tokio::test]
    async fn push_replays_same_operation_id_after_uncertain_transport_error() {
        let mut mock = MockVault::new();
        mock.add_vault([0x01; 16], Some("Personal"), AccessRole::Owner, [0xaa; 32]);
        mock.drop_first_mutate_response
            .store(true, std::sync::atomic::Ordering::SeqCst);

        let created = push_env_secret(&mock, "retry-test/.env", None, "TOKEN=abc\n", true, None)
            .await
            .unwrap();
        assert_eq!(created.action, "created");
        assert_eq!(created.secret.revision, 1);

        // Verify only 1 document was created (no duplicate from replay).
        let listed = list_env_secrets(&mock, None).await.unwrap();
        assert_eq!(listed.len(), 1);
    }

    #[tokio::test]
    async fn env_run_protects_owner_of_vault_with_shared_editors() {
        let mut mock = MockVault::new();
        let owner_vault =
            mock.add_vault([0x07; 16], Some("TeamOwned"), AccessRole::Owner, [0xdd; 32]);
        mock.add_doc(
            &owner_vault,
            [0x70; 16],
            1,
            false,
            env_meta("app"),
            b"FOO=bar",
        );
        mock.members.insert(
            owner_vault.header.id.clone(),
            vec![VaultMember {
                principal: Principal::from_text("2vxsx-fae").unwrap(),
                role: AccessRole::Editor,
            }],
        );

        let cmd = vec!["sh".to_string(), "-c".to_string(), "true".to_string()];
        let err = execute_env_run(&mock, "app", None, &RunEnvOptions::default(), &cmd)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("shared-editable Vault"));

        // Succeeds with explicit --allow.
        let allow = vec!["FOO".to_string()];
        let status = execute_env_run(
            &mock,
            "app",
            None,
            &RunEnvOptions {
                no_override: false,
                allow: Some(&allow),
                trust_shared_env: false,
            },
            &cmd,
        )
        .await
        .unwrap();
        assert!(status.success());
    }

    #[tokio::test]
    async fn hex32_title_falls_back_from_object_id_hint_for_fetch_and_push() {
        let mut mock = MockVault::new();
        mock.add_vault([0x08; 16], Some("Personal"), AccessRole::Owner, [0xee; 32]);
        let hex_title = "0123456789abcdef0123456789abcdef";

        let created = push_env_secret(&mock, hex_title, None, "A=1\n", true, None)
            .await
            .unwrap();
        assert_eq!(created.action, "created");

        let (summary, entries) = fetch_env_secret(&mock, hex_title, None).await.unwrap();
        assert_eq!(summary.object_id, created.secret.object_id);
        assert_eq!(entries[0].value, "1");

        let updated = push_env_secret(&mock, hex_title, None, "A=2\n", false, None)
            .await
            .unwrap();
        assert_eq!(updated.action, "updated");
        assert_eq!(updated.secret.object_id, created.secret.object_id);
        assert_eq!(updated.secret.revision, 2);
    }

    #[test]
    fn resolve_program_rejects_missing_bare_command() {
        let err =
            resolve_program_from_parent_path("definitely-nonexistent-kinic-cmd-xyz").unwrap_err();
        assert!(err.to_string().contains("not found in parent PATH"));
    }

    #[tokio::test]
    async fn push_creates_updates_and_round_trips_with_fetch() {
        let mut mock = MockVault::new();
        mock.add_vault([0x01; 16], Some("Personal"), AccessRole::Owner, [0xaa; 32]);

        // Creating without --create is rejected.
        let err = push_env_secret(&mock, "backend/.env", None, "DB=pg\n", false, None)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("--create"));

        // Create new secret.
        let tags = vec!["prod,api".to_string()];
        let created = push_env_secret(
            &mock,
            "backend/.env",
            None,
            "DB=pg\nSECRET=\"a b\"\n",
            true,
            Some(&tags),
        )
        .await
        .unwrap();
        assert_eq!(created.action, "created");
        assert_eq!(created.variable_count, 2);
        assert_eq!(created.secret.revision, 1);
        assert_eq!(created.secret.tags, vec!["prod", "api"]);

        // Fetch back and verify decrypted contents.
        let (summary, entries) = fetch_env_secret(&mock, "backend/.env", None).await.unwrap();
        assert_eq!(summary.revision, 1);
        assert_eq!(
            entries,
            vec![
                EnvEntry {
                    key: "DB".into(),
                    value: "pg".into()
                },
                EnvEntry {
                    key: "SECRET".into(),
                    value: "a b".into()
                },
            ]
        );

        // Update existing secret (without --create).
        let updated = push_env_secret(&mock, "backend/.env", None, "DB=pg2\n", false, None)
            .await
            .unwrap();
        assert_eq!(updated.action, "updated");
        assert_eq!(updated.secret.revision, 2);
        assert_eq!(updated.secret.object_id, created.secret.object_id);
        assert_eq!(updated.secret.tags, vec!["prod", "api"]);

        let (_, updated_entries) = fetch_env_secret(&mock, "backend/.env", None).await.unwrap();
        assert_eq!(
            updated_entries,
            vec![EnvEntry {
                key: "DB".into(),
                value: "pg2".into()
            }]
        );
    }

    #[tokio::test]
    async fn push_rejects_viewer_role_and_empty_input() {
        let mut mock = MockVault::new();
        let viewer_vault =
            mock.add_vault([0x02; 16], Some("SharedRO"), AccessRole::Viewer, [0xbb; 32]);
        mock.add_doc(
            &viewer_vault,
            [0x20; 16],
            1,
            false,
            env_meta("ro-env"),
            b"K=1",
        );

        let err = push_env_secret(&mock, "ro-env", Some("SharedRO"), "K=2\n", false, None)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("viewer"));

        let empty_err = push_env_secret(&mock, "ro-env", None, "# only comment\n", false, None)
            .await
            .unwrap_err();
        assert!(empty_err.to_string().contains("no environment variables"));
    }
}
