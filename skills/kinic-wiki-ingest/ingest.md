# Kinic Wiki Ingest Workflow

Turn source material into review-ready Kinic Wiki updates via `kinic-vfs-cli` (`--help` / `docs/CLI.md`): raw evidence in `/Sources/...`, organized notes in `/Knowledge/...`.

## Workflow
1. Confirm target/access (`status --json`) and inspect existing scope (`query-context --namespace /Knowledge --json`, `list-nodes`, `search-remote` / `search-path-remote`, `query-sql` for 2+ known paths).
2. Persist raw source under `/Sources/<provider>/<id>.md` before synthesizing `/Knowledge/...` (never move/rewrite existing sources unless asked).
3. Draft/write review-ready `/Knowledge/...` pages only after write set is clear; read existing nodes immediately before overwrite (`read-node --json`) and pass `--expected-etag`.
   - `delete-tree`: inspect `list-nodes --prefix <path> --recursive --json` first; report unexpected paths. Append to existing `log.md` only when required (never create by default).
4. Stop at review-ready unless push/publish is explicitly requested. Verify with representative read + search over affected prefix.

## Content & Searchability Rules
- Preserve exact values (dates, money, fractions, spellings, product names, roles) with source links. Keep tentative/transcript text out of `facts.md`; route contradictions/open items to question pages.
- **Topic article granularity** (excluding `index.md`/`overview.md`/`catalog.md`): 1 topic/decision unit (target `<= ~3,000` chars) — settled rules/facts, exceptions/edge cases, and source backing per claim via inline `/Sources/...` or subfolder/scope `provenance.md` (don't bloat namespace-root `provenance.md`). Summarize decisions; don't paste large raw dumps/diffs.
- **FTS5 searchability**: preserve short canonical terms (`税`, `控除`), and include key 3+ char domain terms in the **filename/path** (drives high-weight `title`/`basename` ranking) plus naturally in headings/body (1–2 char terms rely on path/substring fallback).

## Catalog & Budget Rules
- `index.md` = LLM agent catalog (not exhaustive inventory/evidence); `overview.md` = optional reader description.
- `query_context` loads existing canonical namespace root pages (`index.md`, `facts.md`, `preferences.md`, `plans.md`, `open_questions.md`, `overview.md`, `schema.md`, `events.md`, `summary.md`, `provenance.md`) *before* search hits within `budget_tokens` (4 chars/token: CLI default 8,000 ≈ 32,000 chars; MCP default 2,000 ≈ 8,000 [max 8,000]; store API `0` ≈ 4,000; paths/metadata/links also count; first existing node always returns even if over budget; MCP defaults `namespace` to `/` where `/index.md` is canonical).
- Keep `<namespace>/index.md` and subfolder `index.md` compact (target `<= 2,000` chars) and combined canonical roots under half the MCP default (`~4,000` chars). Spill large inventories to subfolder `index.md` or `<namespace>/catalog.md` (links + 1-line descriptions only — no prose summaries, or `catalog.md` can match search, exceed budget, and truncate later topic hits).
- Update in-scope folder/root indexes with etag guards only on creation/move/deletion/substantive change (skip typos; no empty/`none` templates; report out-of-scope parent edits; never run `rebuild-index`/`rebuild-scope-index` for routine edits). Always pass `--namespace` for Knowledge (public API defaults to `/Memory`).

## Handoffs
- Answer-only: `kinic-wiki-query` · Existing-node repair: `kinic-wiki-edit` · Repeated inspect→repair→verify: `kinic-wiki-maintain`.
