# Kinic Wiki Ingest Workflow

## Goal

Turn source material into review-ready Kinic Wiki updates.
Keep raw evidence under `/Sources/...` and organized notes under `/Knowledge/...`.

## CLI Reference

- Use `kinic-vfs-cli` for all remote VFS reads and writes.
- Run `kinic-vfs-cli --help` for the command list.
- Run `kinic-vfs-cli <command> --help` before using an unfamiliar read or mutation command.
- Use `docs/CLI.md` as the full CLI usage reference when working inside this repo.

## Workflow

1. Confirm target database and access with `status --json`.
2. Inspect existing scope before drafting changes.
3. Prefer `query-context --namespace /Knowledge --json` for current wiki context.
4. Use `list-nodes` for path inventory, overwrite checks, and destructive-operation review.
5. Use `search-remote` or `search-path-remote` to find existing related notes before creating new pages.
6. Use `query-sql` for 2 or more known-path reads or bulk overwrite checks.
7. Persist source material under `/Sources/<provider>/<id>.md` before linking or synthesizing `/Knowledge/...`.
8. Write review-ready `/Knowledge/...` pages through CLI mutation commands only after the write set is clear.
9. Use `read-node --json` immediately before overwriting existing nodes and pass the returned etag through mutation guards.
10. Verify with a representative read and search over the affected prefix.

## Content Rules

- Preserve exact values such as dates, money, fractions, spellings, product names, and role labels, along with source links.
- Keep transcript-like acknowledgements, tentative plans, and question phrasing out of `facts.md` unless they are canonical facts.
- Route unresolved items and contradictions to the appropriate question/open item page instead of promoting them into settled notes.
- Avoid copying implementation bodies or large diffs into knowledge pages: summarize decisions and link to the source.
- Keep each topic article (excluding navigation/synthesis pages such as `index.md`, `overview.md`, or `catalog.md`) focused on a single topic or decision unit (target ~3,000 chars or less when practical) — settled facts/rules, exceptions/edge cases, and source coverage for each distinct claim via inline `/Sources/...` links or subfolder/scope `provenance.md` (avoid bloating namespace-root `provenance.md`) — so multiple search-hit articles fit inside a single `query_context` budget.
- Keep exact short canonical terms (such as `税` or `控除`), and include key 3+ character domain terms in the filename/path (which drives high-weight `title`/`basename` ranking) as well as naturally in headings and body text (1–2 character terms rely on path/substring fallback).
- Keep source persistence separate from wiki synthesis.
- Do not move or rewrite existing evidence sources unless the user explicitly asks.
- Stop at review-ready unless the user explicitly asks to push or publish.

## Mutation Safety

- For existing nodes, always read current content and etag before mutation.
- Use `--expected-etag` when the command supports it.
- For `delete-tree`, inspect first with `list-nodes --prefix <path> --recursive --json` and report unexpected paths before deletion.
- Update an existing relevant `log.md` append-only when the workflow or user requires logging. Do not create `log.md` by default.

## Handoffs

- Use `kinic-wiki-query` for answer-only questions.
- Use `kinic-wiki-edit` for existing-node repair without new source intake.
- Use `kinic-context-pack` for portable AI handoff after the wiki structure exists.

## Catalog maintenance

The repository skills are the distribution source of truth. `index.md` is an LLM-maintained agent catalog, not a live inventory or factual evidence. `overview.md` is an optional reader-facing description; the browser does not embed catalog bodies.

`query_context` loads existing canonical namespace root pages (`index.md`, `facts.md`, `preferences.md`, `plans.md`, `open_questions.md`, `overview.md`, `schema.md`, `events.md`, `summary.md`, `provenance.md`) *before* search-hit articles within `budget_tokens` (estimated at 4 chars/token: CLI default 8,000 tokens ≈ 32,000 chars, MCP default 2,000 tokens ≈ 8,000 chars [max 8,000 tokens], store API `0` ≈ 4,000 chars; paths, metadata, and link edges also consume budget, the first existing node is returned even if it alone exceeds the budget, and MCP defaults `namespace` to `/` where `/index.md` is canonical rather than `/Knowledge/index.md`). As an authoring guideline, keep `<namespace>/index.md` (and subfolder `index.md` files, which become canonical when queried with `--namespace <subfolder>`) compact (target `<= 2,000` chars) and keep combined canonical root pages under half of the MCP default (~4,000 chars) so they do not crowd out matched topic articles. When a corpus grows large, spill full listings into subfolder `index.md` pages or a non-canonical page (such as `<namespace>/catalog.md`) linked from `<namespace>/index.md`, keeping those pages to links and one-line descriptions only (no prose summaries, since a large `catalog.md` that hits search can exceed remaining budget and truncate all subsequent topic articles).

After creating, moving, deleting, or substantially changing a Knowledge article, inspect its existing folder index and the relevant parent/root navigation. Make focused etag-guarded updates when navigation or descriptions need to change; a normal authorized ingest includes these related in-scope edits. Report necessary out-of-scope parent edits. Skip catalog writes for typo-only changes or when content is already accurate. Do not create empty folder indexes or `none` templates. Create a useful root entry when ingest would otherwise leave the new knowledge undiscoverable through the root catalog.

Keep curated summaries and reading order; do not run `rebuild-index` or `rebuild-scope-index` for routine edits. Use listing/search to check actual inventory. For repeated inspection → repair → verification, use `kinic-wiki-maintain`; lint alone remains read-only.

When inspecting a narrower Wiki scope, pass its prefix as `--namespace` (or API `namespace`). The public API defaults to `/Memory`; never interpret that default as a complete Knowledge inspection.
