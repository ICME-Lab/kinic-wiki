# Kinic Wiki Query Workflow

## Goal

Answer questions from Kinic Wiki VFS databases through `kinic-vfs-cli`.
Use this workflow for read-only search, inspection, summarization, and answer-only tasks.

## CLI Reference

- Use `kinic-vfs-cli` for `wiki.kinic.xyz` URLs and raw database IDs.
- Run `kinic-vfs-cli --help` for the command list.
- Run `kinic-vfs-cli <command> --help` before using an unfamiliar command.
- Use `docs/CLI.md` as the full CLI usage reference when working inside this repo.

## Workflow

1. Extract the database ID from `https://wiki.kinic.xyz/db/<database_id>/...` or from the user prompt.
2. Use the mainnet default canister for `wiki.kinic.xyz`; pass `--canister-id` only for an explicitly non-default canister.
3. Start with `status --json` to confirm target and access.
4. Prefer `query-context --namespace /Knowledge --json` for normal questions, using 2–4 space-separated keywords (see Query Formulation below). Answer from returned nodes and evidence, not from search hits alone.
5. Use `search-remote` for content recall and `search-path-remote` for path or basename recall.
6. Use `list-nodes` for inventory and prefix discovery; do not treat inventory output as final evidence.
7. Use `query-sql` for 2 or more known-path body reads or narrow candidate classification.
8. Use `read-node --json` for one final evidence body, exact-value confirmation, or mutation-adjacent etag capture.
9. Use `source-evidence --json` only when the exact `/Knowledge/...` path is known and source refs are needed.
10. Use snapshot/export commands only for whole-scope CLI reads or trusted snapshot sync. Check the command help before use.

## Query Formulation

- `query-context --task` and `search-remote` run SQLite FTS5 trigram matching over whitespace-separated tokens (minimum **3 characters** per FTS token), plus path and substring fallback.
- Avoid passing free-form unsegmented Japanese/CJK sentences verbatim — phrasing differences easily miss because the whole string is treated as one phrase (exact quotes or single short terms can still match via substring fallback).
- Distill the user's question into **2–4 space-separated keywords** (prefer **3+ character** domain terms), translating colloquial phrasing or product names into domain terms (e.g. `MacBookを25万円で買ったんだけど一括で落とせる？` -> `少額減価償却資産 30万円 減価償却`, `令和7年から基礎控除はいくら？` -> `基礎控除 令和7年`).
- Multiple 3+ char terms run both AND and OR recall in FTS, whereas **1–2 character terms act as strict AND filters** (every short term must appear in path, title, or content). Check `search_hits` and target article bodies (not just `nodes`, since `/Knowledge/index.md` is returned even with 0 search hits). If `query-context` returns empty `search_hits` with `truncated: true`, inspect the returned `nodes` first and run `search-remote` with the same keywords if needed before broadening. On a true miss, drop optional 1–2 char modifiers first, narrow to 1–2 core 3+ char terms, or try an alias/English term.
- Choose scope by intent: `/Knowledge` for rules and explanations, `/Skills` for checklists and procedures, `/Sources` for primary-source records. When scope is unclear, run `list-nodes --prefix /` (plain `list-nodes` defaults to `/Knowledge`) or read `/Knowledge/index.md` to jump directly to the target path.

## Broad Questions

- Build a candidate set before answering broad, list, comparison, classification, or corpus-synthesis questions.
- Search multiple terms: the raw user phrase, key nouns, aliases, title terms, and discovered domain terms.
- Start with `/Knowledge`. If it is sparse or misses, inspect `/Sources` and root prefixes.
- Separate title/path matches from topic-term matches before synthesis.
- Group evidence by work, source, path, and prefix.
- Mark cross-work generalization as inference.
- Preserve exact spelling, paths, IDs, titles, dates, and URLs.

## Rules

- Never run destructive or write commands in this skill.
- Do not parse `wiki.kinic.xyz` client-rendered HTML when CLI access is available.
- Do not use Kinic Memory MCP for Kinic Wiki URLs or VFS database IDs.
- Do not answer from `status`, `list-nodes`, `search-remote`, or `search-path-remote` alone.
- Escape SQL literals correctly and do not put untrusted free text into `query-sql`.
- If no candidate remains after content search, path search, and inventory fallback, answer `insufficient evidence`.

## Output

- Cite paths actually read.
- Include source URL and source path only when present in read content or metadata.
- For multi-claim questions, verify that cited `/Sources` evidence actually covers each claim and explicitly note any claim without direct source coverage in the DB.
- For exact-value questions, answer the exact value first, then cite the path.
- For broad synthesis, include scope, evidence groups, confirmed points, inference, and coverage limits.

## Agent catalogs

Use `index.md` for navigation or reading order when useful, not as exhaustive inventory or evidence for an answer. An empty, missing, or stale catalog must not stop content/path search and actual inventory discovery. `query_context` continues to prioritize the index to preserve navigation for broad questions. If large catalogs or other role pages consume the context budget, narrow the namespace or follow up with search and direct article reads. Reader-facing `overview.md` is synthesis, not evidence for exact claims.

When inspecting a narrower Wiki scope, pass its prefix as `--namespace` (or API `namespace`). The public API defaults to `/Memory`; never interpret that default as a complete Knowledge inspection.
