# Kinic Wiki Edit Workflow

## Goal

Safely repair, redact, or update existing Kinic Wiki nodes.
Use this workflow only when the user asked for mutation or accepted a specific repair.

## CLI Reference

- Use `kinic-vfs-cli` for all remote reads and mutations.
- Run `kinic-vfs-cli --help` for the command list.
- Run `kinic-vfs-cli <command> --help` before using an unfamiliar mutation command.
- Use `docs/CLI.md` as the full CLI usage reference when working inside this repo.

## Workflow

1. Confirm target database and access with `status --json`.
2. Build the candidate path set with `query-context --namespace <target-prefix>`, search, inventory, or link commands. For `query-context --task` and `search-remote`, prefer 2–4 space-separated keywords (3+ chars each; avoid unsegmented Japanese/CJK sentences or 1–2-char-only terms). Inspect `nodes` and `search_hits` for `query-context` (if `search_hits` is empty with `truncated: true`, inspect returned `nodes` first and run an independent `search-remote` using the exact same space-joined `task` and `entities` query string with `--prefix <target-prefix> --top-k 10`); use `list-nodes --prefix /` when scope is unclear.
3. Use `query-sql` for 2 or more known-path reads when narrowing candidates.
4. Read every accepted target immediately before mutation with `read-node --json` or selected fields including `path`, `etag`, and `content`.
5. Apply the smallest safe mutation: `write-node`, `append-node`, `edit-node`, `multi-edit-node`, `delete-node`, or `delete-tree`.
6. Pass `--expected-etag` whenever the command supports it.
7. Verify the affected prefix with a narrow search or representative read.
8. Update the relevant scope `log.md` append-only when the repo workflow requires it.

## Mutation Safety

- Do not mutate from stale reads.
- Do not edit paths that were not explicitly accepted into the repair set.
- For `delete-tree`, inspect first with `list-nodes --prefix <path> --recursive --json` and stop if unexpected paths are present.
- Ask before destructive deletion, unclear redaction policy, or API-contract changes.
- For multi-node repairs, keep a path-by-path summary of old state, intended replacement, etag, command, and verification result.

## Boundaries

- Use `kinic-wiki-query` for answer-only work.
- Use `kinic-wiki-ingest` when new source material must be persisted or synthesized.
- Use `kinic-wiki-lint` for report-only health checks.

## Catalog and maintenance repairs

An explicitly authorized `kinic-wiki-maintain` repair run accepts supported, non-destructive repairs within its declared prefix; it does not need a second acceptance for each path. Its budgets and exclusions still apply. Ordinary lint findings do not authorize edits.

For article creation, moves, deletion, or substantive changes, inspect affected folder and parent indexes and update navigation when necessary, within the authorized scope. Do not rewrite indexes for typo-only changes. Read actual inventory and verify links rather than trusting the index to be exhaustive. Preserve curated descriptions; broad rebuilds are not normal maintenance.

Indexes are agent catalogs. Keep `<namespace>/index.md` (and subfolder `index.md` files) compact (target `<= 2,000` chars) so combined canonical namespace root pages (`index.md`, `facts.md`, `overview.md`, `summary.md`, etc.) stay under half of the tightest default `query_context` budget (estimated at 4 chars/token: MCP default 2,000 tokens ≈ 8,000 chars [max 8,000 tokens]; CLI default 8,000 tokens ≈ 32,000 chars; paths, metadata, and links also count). Reader descriptions belong in optional `overview.md`. To split a mixed index, first read both files, merge unique prose and references into the overview, verify that write, then remove only transferred prose from the index. To split exhaustive listings out of a bloated `<namespace>/index.md`, follow the same crash-safe order (without moving or deleting article nodes): read any existing destination (subfolder `index.md` or non-canonical `<namespace>/catalog.md`, keeping links and one-line descriptions only so the destination itself does not bloat search results), adjust relative links for the destination path, merge unique links/claims, write and read back to verify all destination links, and only then shorten `<namespace>/index.md` with an etag guard while adding a link to the split destination and verifying that link after saving. Never delete the catalog or overwrite an existing overview or destination wholesale. A failed split remains an unresolved repair.

After repair, read the saved body and rerun relevant lint checks (for a `bloated-canonical-root` split, also re-run `query-context` with the same `task`/`entities` and effective budget to confirm previously omitted matched paths now appear in `nodes`). Write acknowledgement alone does not demonstrate resolution. For a maintenance run, report conflicts, partial progress, and unresolved findings under its execution contract.
