# CLI

`kinic-vfs-cli` is the shell interface for the canister-backed VFS.
This document covers wiki/database operator operations: connection, database management, node reads and writes, search, and links.
Skill Registry commands use the same binary under `kinic-vfs-cli skill ...`; their source of truth is [`SKILL_REGISTRY.md`](SKILL_REGISTRY.md).

The CLI exposes the read-only Store API methods `memory_manifest`, `query_context`, `source_evidence`, `export_snapshot`, and `fetch_updates` as shell commands; see [`STORE_API.md`](STORE_API.md).
Use the CLI commands below for shell workflows against the remote VFS.
Run `kinic-vfs-cli --help` for the command list and `kinic-vfs-cli <command> --help` for command-specific examples, notes, and safety guidance.
For embedded agent tool calling, use the shared Rust library described in [`AGENT_TOOL_CALLING.md`](AGENT_TOOL_CALLING.md).
For portable generated AI context artifacts, use Context Pack commands described in [`Context Pack.md`](Context%20Pack.md).

## Build

Examples in this document use the installed `kinic-vfs-cli` binary.
During development, run the current checkout by replacing `kinic-vfs-cli` with `cargo run -p kinic-vfs-cli --bin kinic-vfs-cli --`.
For operator use, build the binary once:

```bash
cargo build -p kinic-vfs-cli --bin kinic-vfs-cli --release
target/release/kinic-vfs-cli --help
target/release/kinic-vfs-cli database current
```

GitHub Actions also produces unsigned `kinic-vfs-cli` artifacts with SHA-256 checksums. See [`RELEASE.md`](RELEASE.md).

Authenticated commands require `icp-cli` on `PATH`. The CLI signs with the identity selected by `icp identity default`.
Internet Identity-backed identities are the default authenticated path. Non-II `icp-cli` identities are rejected unless `--allow-non-ii-identity` is passed.

## Connection

Mainnet commands default to the Kinic VFS canister. Use `--canister-id` only to select a different canister explicitly. DB-backed VFS commands require an explicit database selection from `--database-id`, `VFS_DATABASE_ID`, `.kinic/config.toml`, or user config. No production `default` database is created implicitly.
This is a breaking change for older single-DB clients that omitted `database_id`.

```bash
kinic-vfs-cli --database-id <database-id> status
```

Use `--local` for the default local replica host, or `--replica-host` for a project-local network on a custom port.

```bash
kinic-vfs-cli --local --canister-id <local-canister-id> --database-id <database-id> status
kinic-vfs-cli --replica-host http://127.0.0.1:8011 --canister-id <local-canister-id> --database-id <database-id> status
```

`--replica-host` takes precedence over configured hosts. `--database-id` takes precedence over `VFS_DATABASE_ID`.

List, search, glob, and graph commands default to the VFS root `/`.
Pass `--prefix /Knowledge` or `--path /Knowledge` when the human-facing knowledge tree is the intended scope.

Without `--canister-id`, the CLI reads configuration from:

- `VFS_CANISTER_ID`
- `.kinic/config.toml`
- `~/.config/kinic-vfs-cli/config.toml`
- `~/.kinic-vfs-cli.toml`
- mainnet default `6emaw-iyaaa-aaaay-aacka-cai` when the replica host is `https://icp0.io`

Link a workspace once to avoid repeating `--database-id`:

```bash
kinic-vfs-cli database link <database-id>
kinic-vfs-cli database current
kinic-vfs-cli status
```

Resolution priority is CLI flag, env, `.kinic/config.toml`, user config, then host default. Use `database unlink` to remove the workspace DB link.

## Store API

Store API commands are read-only and use the same database access policy as `read-node`.
Agents should prefer `--json`.
The CLI intentionally does not expose `delete_database`, `canister_health`, `wiki_metrics`, or `wiki_metrics_series`.
`export-snapshot` and `fetch-updates` are CLI sync/export commands and are intentionally not exposed by the wiki MCP tools.

```bash
kinic-vfs-cli --database-id <database-id> memory-manifest --json
kinic-vfs-cli --database-id <database-id> query-context --task "answer auth question" --namespace /Knowledge --entity auth --budget-tokens 8000 --depth 1 --json
kinic-vfs-cli --database-id <database-id> source-evidence --node-path /Knowledge/auth.md --json
kinic-vfs-cli --database-id <database-id> export-snapshot --prefix /Knowledge --limit 100 --json
kinic-vfs-cli --database-id <database-id> fetch-updates --known-snapshot-revision <revision> --prefix /Knowledge --limit 100 --json
```

## Database Setup

`--identity-mode auto` is the default. Mutating and owner commands always use the selected `icp identity`. Read-only DB commands first check anonymous access; if the selected identity is a DB member, the command still uses identity. Public DB reads use anonymous only when the selected identity is not a member.

```bash
kinic-vfs-cli --identity-mode identity --database-id <database-id> read-node --path /Knowledge/index.md
kinic-vfs-cli --identity-mode anonymous --database-id <public-database-id> read-node --path /Knowledge/index.md
```

`--identity-mode anonymous` rejects write and owner commands.

Create a database before reading or writing:

```bash
kinic-vfs-cli cycles config
# Approve the VFS canister on the listed KINIC ICRC-2 ledger before CLI cycle purchase. The allowance must cover the KINIC amount plus ledger transfer fee.
DB_ID="$(kinic-vfs-cli database create "<database-name>")"
kinic-vfs-cli database list
kinic-vfs-cli database cycles "$DB_ID"
# First eligible databases are active immediately with the initial free grant. Run cycle purchase only when the database is pending.
kinic-vfs-cli database purchase-cycles "$DB_ID" 1.25
kinic-vfs-cli database cycles-history "$DB_ID"
kinic-vfs-cli database cycles-pending "$DB_ID"
kinic-vfs-cli database grant "$DB_ID" <principal> reader
kinic-vfs-cli database link "$DB_ID"
kinic-vfs-cli write-node --path /Knowledge/file.md --input file.md
kinic-vfs-cli search-remote "budget" --prefix /Knowledge --top-k 10 --json
kinic-vfs-cli query-sql "SELECT json_object('path', path, 'updated_at', updated_at) FROM fs_nodes ORDER BY updated_at DESC LIMIT 20" --limit 20 --json
```

`cycles config` prints the KINIC ledger canister, billing authority principal, `cycles_per_kinic`, `min_update_cycles`, and fixed ledger transfer fee `100_000 e8s`.
`database create <database-name>` creates a generated database ID and prints it on success. The caller's first database consumes the initial free grant, starts active, and receives `10_000_000_000` cycles. Later databases start pending with zero DB cycles balance and do not allocate a DB mount until the first successful cycle purchase.
Every database uses the same four-store roots and the same VFS schema.

Common examples:

```bash
kinic-vfs-cli database create "My agent memory"
kinic-vfs-cli database create "Team skills"
```
`database purchase-cycles <database-id> <kinic>` pulls the KINIC payment from the caller through the ledger allowance already approved outside the CLI and adds raw cycles to the DB cycles balance. Any authenticated payer can purchase cycles for an existing DB. The allowance must include the fixed ledger transfer fee.
`database cycles <database-id>` prints and opens `https://wiki.kinic.xyz/cycles?...` for browser funding from the logged-in Internet Identity account or a connected OISY/Plug wallet. The database ID must match `[a-zA-Z0-9_-]+`, matching the browser `/cycles` route. This command does not use the CLI identity or contact the canister, so it can still print the payment URL when the local replica is stopped. Pass `--browser-origin` or set `KINIC_WIKI_BROWSER_ORIGIN` for local or staging browser hosts. The purchase amount and payment source are selected in the browser flow; balances remain separate and are never combined or used as an automatic fallback. The browser flow is limited to the configured canonical wiki canister, requires the purchase amount plus `0.002 KINIC`, approves `payment_amount_e8s + ledger_fee_e8s` with a 30 minute expiry, and purchases cycles using the current canister config. The selected account also pays the approve transaction fee. The first successful purchase activates a pending DB.
`database cycles-history <database-id> [--json]` lists DB cycles ledger entries. Reader and writer principals see payer/caller principals as `redacted`; DB owner and billing authority see full details.
`database cycles-pending <database-id> [--json]` lists pending purchase operations visible to the DB owner, billing authority, or payer. Output includes `operation_id`, `status`, and `required_action`.
`database list` prints databases attached to the caller principal, including marketplace-purchased databases as `reader`, DB cycles balance, and suspension time.
`database metadata <database-id> --input <metadata.json> [--json]` replaces the database discovery metadata. The input JSON must include `name`, `description`, `tags_json`, and may set `llm_summary` to a string or `null`. `tags_json` is itself a JSON string containing an array of strings.
Successful DB updates consume DB cycles balance. CLI write commands use the canister `check_database_write_cycles` preflight before mutation. Browser write surfaces disable writes when the DB is suspended, below `min_update_cycles`, or cycles config cannot be loaded. source capture and query-answer sessions are checked again before external Worker or DeepSeek execution, so a session issued before suspension can still fail after DB cycles balance changes.

Database metadata input example:

```json
{
  "name": "Project Knowledge",
  "description": "Public project documentation and operational knowledge.",
  "llm_summary": "Covers project architecture, operations, decisions, and source-backed implementation guidance.",
  "tags_json": "[\"project\",\"documentation\",\"operations\",\"architecture\"]"
}
```

```bash
kinic-vfs-cli database metadata "$DB_ID" --input metadata.json --json
```

Database names are a breaking index-schema change. Existing local or canister index databases from older builds must be recreated; no automatic backfill is provided.

## Public Node Sharing

Publishing exposes one Markdown file through an opaque public ID without making the rest of its database anonymously readable. Publication management uses the selected `icp identity`; `publish-node` and `unpublish-node` require the database owner, while `get-node-publication` is available to database members with read access.

```bash
PUBLIC_ID="$(kinic-vfs-cli --database-id <database-id> \
  publish-node --path /Knowledge/share.md)"

kinic-vfs-cli --database-id <database-id> \
  get-node-publication --path /Knowledge/share.md --json

printf 'https://wiki.kinic.xyz/p/%s\n' "$PUBLIC_ID"
```

Without `--json`, `publish-node` and `get-node-publication` print the public ID. An unpublished node prints `unpublished`; with `--json`, the same state is `null`. Re-publishing an already published node returns its existing publication record.

`read-public-node` takes only the public ID, does not require `--database-id`, and uses anonymous access in the default `auto` identity mode:

```bash
kinic-vfs-cli read-public-node --public-id "$PUBLIC_ID"
kinic-vfs-cli read-public-node --public-id "$PUBLIC_ID" --json
```

Remove public access with:

```bash
kinic-vfs-cli --database-id <database-id> \
  unpublish-node --path /Knowledge/share.md
```

The text output is the unpublished path; `--json` prints `null`, matching the canister's unit response. Publication updates are not content writes and do not run the database cycles preflight. Local and staging deployments should combine the returned public ID with their own browser origin instead of the production URL above.

## Marketplace Entitlements

Use `market entitlements` to list databases purchased through the marketplace by the current identity. The command is authenticated and does not require `--database-id` because it discovers database IDs.

```bash
kinic-vfs-cli market entitlements
kinic-vfs-cli market entitlements --limit 50 --json
```

Text output is tab-separated: `database_id`, `listing_id`, `order_id`, `status`, and `purchased_at_ms`. If more results are available, the final line prints `next_cursor	<cursor>`; pass it back with `--cursor`.

Purchased databases also appear in `database list` as `reader`. After selecting a purchased database ID, use `database link <database-id>` or pass `--database-id` to the existing database-scoped read commands:

```bash
kinic-vfs-cli database link <database-id>
kinic-vfs-cli --database-id <database-id> list-nodes --prefix /Knowledge
kinic-vfs-cli --database-id <database-id> read-node --path /Knowledge/index.md
kinic-vfs-cli --database-id <database-id> query-sql "SELECT json_object('path', path) FROM fs_nodes LIMIT 20"
```

The CLI v1 marketplace surface is intentionally read-only. Marketplace purchase, listing creation, listing publication, and deposit flows are not CLI commands.

For public browser reads, grant anonymous reader access explicitly:

```bash
kinic-vfs-cli database grant <database-id> 2vxsx-fae reader
kinic-vfs-cli --identity-mode anonymous --database-id <database-id> query-sql "SELECT json_object('path', path) FROM fs_nodes LIMIT 20"
```

## Identity Mode

`identity show --json` reports the principal of the selected `icp-cli` identity.

Authenticated CLI calls depend on `icp-cli`.
`kinic-vfs-cli` shells out to `icp identity default`, `icp identity export <name>`, and expects an Internet Identity delegation created by `icp identity link ii` / refreshed by `icp identity login`.
Install an `icp` version that supports II linking:

```bash
icp identity link ii --help
```

The CLI uses the default `icp identity` for mutating and owner operations.
Read-only DB commands default to `--identity-mode auto`: private databases use the selected `icp identity`; public databases use the selected identity when it is a DB member, otherwise anonymous.
The auto check calls `status` as anonymous once. If anonymous can read, it checks `list_databases` with the selected identity so owner/writer/reader context is preserved for public DBs owned by the caller.
By default, the selected identity must be an Internet Identity identity. Pass `--allow-non-ii-identity` only for explicit operator workflows that need PEM or other non-II `icp-cli` identities.

```bash
icp identity link ii kinic-ii --host https://<wiki-canister-id>.icp0.io
icp identity default kinic-ii
kinic-vfs-cli --database-id <database-id> read-node --path /Knowledge/index.md
```

`--host` must point at the wiki canister origin, not the Cloudflare browser host. The canister serves `/.well-known/ic-cli-login` and `/login`, so Internet Identity derives the same principal used by browser flows that pin the wiki canister as `derivationOrigin`.
If Internet Identity asks for an identity number during this flow, that is the II account selector, not a Kinic DB index or VFS path. II needs it to choose the user identity before it can issue a delegation to the local `icp` session key.
The browser posts the delegation to the loopback callback URL opened by `icp-cli`. That local callback must answer CORS preflight with `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: POST, OPTIONS`, and `Access-Control-Allow-Headers: content-type`. Its `POST` response must also include `Access-Control-Allow-Origin`. If the callback URL carries a state or nonce query, the local CLI must verify it as one-time data before accepting the delegation.

Refresh expired II delegations before running private DB commands:

```bash
icp identity login kinic-ii
```

Use explicit modes when automation must avoid auto selection:

```bash
kinic-vfs-cli --identity-mode identity --database-id <database-id> read-node --path /Knowledge/index.md
kinic-vfs-cli --identity-mode anonymous --database-id <public-database-id> read-node --path /Knowledge/index.md
kinic-vfs-cli --allow-non-ii-identity --identity-mode identity --database-id <database-id> status
```

`--identity-mode anonymous` is valid only for read-only public operations.
Writes, database grants, private Skill Registry writes, and owner commands require `--identity-mode identity` or `auto`.

## Context Pack

`context-pack` exports a local OKF v0.1 markdown bundle from `/Knowledge/...` without copying raw source transcripts from `/Sources/...`.
It is read-only against the selected database.

```bash
kinic-vfs-cli --database-id <database-id> \
  context-pack export \
  --task "review auth token refresh design" \
  --namespace /Knowledge/projects/acme \
  --out ./okf \
  --expires-at 2026-09-22T00:00:00Z \
  --trust-level team-approved \
  --approved-by principal:aaaaa-aa

kinic-vfs-cli context-pack verify ./okf --fail-on-truncated
kinic-vfs-cli context-pack inspect ./okf --json
```

`verify` and `inspect` read only the local OKF bundle and do not require `--database-id` or a canister connection.
`export` is task-scoped and writes `okf.yaml` provenance metadata for machine verification.
Pass `--overwrite` to `export` when replacing existing markdown files.

## Database SQL

`query-sql` runs one read-only `SELECT` query against the selected wiki DB through `query_database_sql_json`. It uses the same read access as `read-node`, so direct readers, marketplace-entitled buyers, and anonymous callers for public-readable DBs can query only the DB they can already read.

```bash
kinic-vfs-cli --database-id <database-id> \
  query-sql "SELECT json_object('path', path, 'updated_at', updated_at) FROM fs_nodes ORDER BY updated_at DESC LIMIT 20" \
  --limit 20

kinic-vfs-cli --database-id <database-id> \
  query-sql "SELECT json_object('path', path, 'kind', kind) FROM fs_nodes LIMIT 20" \
  --limit 20 --json
```

Text output prints each returned JSON row on its own line. `--json` prints the result envelope with `rows`, `row_count`, and `limit`. The SQL must be a restricted JSON `SELECT` from `fs_nodes` or `fs_links`, include SQL `LIMIT 1..100`, and return exactly one non-null valid JSON object TEXT column, usually via SQLite `json_object(...)`. Optional `ORDER BY` is limited to one allowed column plus optional `ASC` or `DESC`, followed directly by `LIMIT`; `OFFSET` is rejected. Joins, compound selects, subqueries, grouping, comments, mutating/admin tokens, and large generated/aggregate values are rejected. Each row is capped at 256 KiB and the total rows payload is capped at 1 MiB. This command cannot query the canister index DB, session tables, marketplace orders, billing tables, migration tables, change-log tables, path-state tables, or other internal tables. `query_index_sql_json` is controller-only operational SQL and is not exposed to database readers. Browser Query panel `sql:` uses the same database-scoped API.

`query-sql` uses the same `--identity-mode auto` behavior as read-only DB commands: private DBs use the selected `icp identity`; public-readable DBs use anonymous when the selected identity is not a DB member, and identity when it is a member. Pass `--identity-mode identity` or `--identity-mode anonymous` to force one mode.

## Search

Full-text search uses `search-remote`.

```bash
kinic-vfs-cli search-remote "budget" --prefix /Knowledge --top-k 10 --json
```

Path search uses `search-path-remote`.

```bash
kinic-vfs-cli search-path-remote "meeting" --prefix /Knowledge --top-k 10 --json
```

`--preview-mode` is optional. If omitted, canister defaults are preserved:

- `search-remote`: light match preview
- `search-path-remote`: no preview

Available preview modes:

- `none`: no `SearchNodeHit.preview`
- `light`: match-oriented preview
- `content-start`: body-start preview in `SearchNodeHit.preview.excerpt`

Use `content-start` when the caller needs the first 200 normalized body characters without an extra `read-node` call.

```bash
kinic-vfs-cli search-path-remote "meeting" --prefix /Knowledge --preview-mode content-start --json
kinic-vfs-cli search-remote "budget" --prefix /Knowledge --preview-mode content-start --json
```

## Node Operations

Common read and write commands:

- `read-node --path /Knowledge/file.md`
- `read-node-context --path /Knowledge/file.md --link-limit 20 --json`
- `list-children --path /Knowledge --json`
- `list-nodes --prefix /Knowledge --recursive --limit 100 --json`
- `write-node --path /Knowledge/file.md --input file.md`
- `write-nodes --input nodes.json --json`
- `append-node --path /Knowledge/file.md --input append.md`
- `edit-node --path /Knowledge/file.md --old-text before --new-text after`
- `multi-edit-node --path /Knowledge/file.md --edits-file edits.json --expected-etag <etag> --json`
- `mkdir-node --path /Knowledge/new-folder`
- `delete-node --path /Knowledge/file.md`
- `delete-tree --path /Knowledge/obsolete-scope --json`
- `move-node --from-path /Knowledge/a.md --to-path /Knowledge/b.md`
- `move-node --from-path /Knowledge/a.md --to-path /Knowledge/b.md --overwrite --expected-target-etag <etag>`
- `glob-nodes "**/*.md" --path /Knowledge --json`

Use `list-children` for one-level tree views and UI-style navigation.
Use `list-nodes --prefix <path> --recursive --limit 100 --json` for bulk repair, lint, inventory, and destructive operation review.
Use `write-nodes` for one atomic batch write when the full node bodies are already prepared:

```json
[
  {
    "path": "/Knowledge/a.md",
    "kind": "file",
    "content": "body",
    "metadata_json": "{}",
    "expected_etag": "optional-etag"
  }
]
```

`kind` is `file`, `source`, or `folder`. `metadata_json` and `expected_etag` may be omitted. Source nodes are allowed under safe `/Sources/...` paths; canonical `/Sources/<provider>/<id>.md` shape is not required. Folder writes are create-only and idempotent; use empty `content`, `metadata_json: "{}"`, and omit `expected_etag`.
For `move-node --overwrite`, pass `--expected-target-etag` when the destination currently exists. Omit it when the destination is absent. The flag is rejected without `--overwrite`, so callers must read and preserve both the source and destination etags before replacing a live destination.
`multi-edit-node` applies several prepared replacements to one node; the edits file is a JSON array of `{"old_text": "...", "new_text": "..."}` objects. Read the node immediately before and pass `--expected-etag`.
`delete-node` deletes one node path. `delete-tree` deletes real node paths under a prefix, deepest-first; inspect the target first with `list-nodes --prefix <path> --recursive --limit 100 --json`.

Catalogs are curated by LLM ingest/edit and bounded maintenance skills; see [the maintenance skill](../skills/kinic-wiki-maintain/maintain.md). `rebuild-index` and `rebuild-scope-index` replace catalog bodies and are explicit broad-repair tools, not routine save-time updates.

Maintenance and database lifecycle operations live in their own command groups:

- `rebuild-index`
- `rebuild-scope-index`
- `status`
- `database create`
- `database delete`
- `database purchase-cycles`

## Link Graph

Use `read-node-context` when the caller needs a node plus incoming and outgoing links in one response.

```bash
kinic-vfs-cli read-node-context --path /Knowledge/file.md --link-limit 20 --json
```

Use graph commands for explicit link inspection.

```bash
kinic-vfs-cli graph-neighborhood --center-path /Knowledge/file.md --depth 1 --limit 100 --json
kinic-vfs-cli graph-links --prefix /Knowledge --limit 100 --json
kinic-vfs-cli incoming-links --path /Knowledge/file.md --limit 20 --json
kinic-vfs-cli outgoing-links --path /Knowledge/file.md --limit 20 --json
```

## Evidence Ingest

```bash
kinic-vfs-cli github ingest issue <owner>/<repo>#<number> --json
kinic-vfs-cli github ingest pr <owner>/<repo>#<number> --json
kinic-vfs-cli generate-conversation-wiki --source-path /Sources/chatgpt/<conversation-id>.md
kinic-vfs-cli purge-source-capture --url <url> --json
kinic-vfs-cli purge-source-capture --url <url> --yes --json
```

`github ingest` writes one GitHub issue or pull request into source nodes. `generate-conversation-wiki` creates knowledge pages from a saved conversation source; see [`extensions/wiki-clipper/USAGE.md`](../extensions/wiki-clipper/USAGE.md).
`purge-source-capture` removes a source capture request, its source and its generated pages, matched by `--url` or `--source-path`. Without `--yes` it is a dry run that prints the delete plan. Deleting a wide generated tree also requires `--force-target-prefix <prefix>`.

## Agent Integration and Learning

These command groups have their own guides:

- `agent setup|doctor|status|run|recall`: project setup, diagnostics and agent execution; see [`AGENT_CONFIGURATION.md`](AGENT_CONFIGURATION.md).
- `codex setup`, `claude setup`, `dsh setup`: agent plugin installation; see [`AGENT_CONFIGURATION.md`](AGENT_CONFIGURATION.md).
- `hermes setup|pull|status|flush-pending|shadows`: Hermes skill plugin; see [`plugins/hermes/README.md`](../plugins/hermes/README.md).
- `learn ...`: continual learning setup, status, proposals and promotion; see [`CONTINUAL_LEARNING.md`](CONTINUAL_LEARNING.md) and [`PORTABLE_LEARNING.md`](PORTABLE_LEARNING.md).
- `eval run|compare|report`: offline learning evaluation without a canister connection; see [`CONTINUAL_LEARNING.md`](CONTINUAL_LEARNING.md) and [`evaluation/continual-learning/README.md`](../evaluation/continual-learning/README.md).

## Vault `.env` Secrets

`env` connects directly to the Kinic Vault canister (`mcx4q-2qaaa-aaaao-qqn3a-cai` on mainnet by default, or `KINIC_VAULT_CANISTER_ID` / `--vault-canister-id`), verifies the IC vetKD root key locally, and decrypts `text/x-dotenv` secrets client-side.

Link Internet Identity to the Vault canister's canonical derivation origin before running `env` commands (pass `--vault-identity <name>` or set `KINIC_VAULT_IDENTITY=<name>` to avoid switching `icp identity default` away from Wiki):

```bash
icp identity link ii vault-ii --host https://mcx4q-2qaaa-aaaao-qqn3a-cai.icp0.io
export KINIC_VAULT_IDENTITY=vault-ii
```

List, pull, push, or inject encrypted `.env` secrets:

```bash
kinic-vfs-cli env list --json
kinic-vfs-cli env pull "my-app/.env" -o .env --force
kinic-vfs-cli env pull "my-app/.env" -o - --format export
kinic-vfs-cli env push "my-app/.env" -i .env --create --tags prod,api
kinic-vfs-cli env run "my-app/.env" -- npm run dev
kinic-vfs-cli env run "my-app/.env" --vault Personal --no-override -- env
```

- `env list`: lists metadata only (never fetches ciphertext chunks or prints secret values).
- `env pull`: writes atomically with `0600` permissions on Unix and refuses to overwrite an existing file (`persist_noclobber`) unless `--force` is passed. Use `-o -` for stdout (`--format dotenv|export|json`). `--format export` is for POSIX shells (`sh`/`bash`/`zsh`, not `fish`), rejects best-effort blocked execution-control variables, and requires `--trust-shared-env` for shared-editable Vaults.
- `env push`: validates, strips comments, canonicalizes, and encrypts a local `.env` file (or `-` stdin, bounded to 256 KiB) with AES-256-GCM v3 via `SaveInline`. Without `--vault`, title matching and `--create` only target Vaults you own (preventing accidental writes to unilaterally shared Vaults); pass `--vault <id-or-name>` explicitly to target a shared Vault.
- `env run`: decrypts in memory without writing plaintext to disk, resolves bare executables from the parent `PATH`, applies a best-effort blocklist for loader/execution-control variables (`PATH`, `LD_*`, `DYLD_*`, `NODE_OPTIONS`, `BASH_FUNC_*`, `GIT_CONFIG_*`, etc.) unless allowlisted with `--allow`, and requires `--allow <KEYS>` or `--trust-shared-env` whenever other editors currently have write access to the Vault (note: Vault revisions do not record the author principal, so access checks reflect current Vault membership). Propagates the child exit code.

## Wiki Skill Distribution

Repository `skills/` is the canonical source for the Wiki workflow packages. Before replacing an installed package, compare it and review installed-only instructions; preserve useful customizations in the repository deliberately, not by blindly copying obsolete instructions. Back up the installed packages outside the install root, then install each complete repository package through the environment's skill installation flow. Ship the five query/ingest/edit/lint/maintain packages from the same Git revision and record that revision with the deployment. Do not modify arbitrary user skills as a side effect of application deployment.

```sh
node scripts/check-wiki-skill-distribution.mjs --installed-root /absolute/path/to/installed/skills
```

The command only reads files, reports missing/different/installed-only paths, and exits 1 on drift (0 on parity, 2 on bad usage). It compares supporting files as well as SKILL.md, ignoring Python caches. Run again after installation. Local installed skills and published registry packages are separate deployment targets; repository edits do not silently update either.
