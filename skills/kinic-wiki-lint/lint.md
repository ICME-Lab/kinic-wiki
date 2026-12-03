# Kinic Wiki Lint Workflow

Read-only local/remote wiki health inspection via `kinic-vfs-cli` (`--help` / `docs/CLI.md`). Never mutate, rebuild, or hand off to edit without separate authorization (`kinic-wiki-maintain` repair mode, `kinic-wiki-edit`, or `kinic-wiki-ingest`).

## Workflow
1. Remote: confirm access (`status --json`). Keep local Markdown checks separate from remote canister checks.
2. Inventory/structure: `list-nodes` (reconcile bounded limits via subtree decomposition or ordered SQL keyset batches; otherwise report partial coverage and uninspected ranges).
3. Targeted inspection: `read-node-context` (link/catalog context only), `search-remote` / `search-path-remote` + link commands, `query-context --namespace <prefix> --json` (public API defaults to `/Memory`), `query-sql` (2+ known paths), `read-node --json` (final offending line), snapshot/export only for whole-scope checks.

## Findings
Report each finding with stable ID, exact paths, severity/impact, command/inspected evidence, and a focused repair (no vague style commentary).
- **Canonicality**: exact-value drift in `facts.md`; exact evidence leaking into summaries.
- **Structure/catalog**: empty root templates despite existing knowledge, broken links, missing navigation to important articles/child scopes, misleading summaries, duplicate/isolated notes, note-role violations (curated omission alone is not a defect; don't require indexes in empty folders; legacy prose-mixing indexes need preserved merge into `overview.md`, not deletion; never treat stale catalogs as proof articles are absent).
- **`bloated-canonical-root`**: treat `<namespace>/index.md` (or subfolder `index.md`) > `~2,000` chars — or combined canonical roots (`index.md`, `facts.md`, `overview.md`, `summary.md`, etc.) > half the tightest caller budget (recommended: MCP default `query-context --namespace <ns> --task <q> --budget-tokens 2000 --json` ≈ 8,000 chars, since CLI defaults to 8,000 tokens) — as an **inspection trigger**, not an auto-defect. Verify crowding via independent `search-remote <q> --prefix <ns> --top-k 10 --json` using the exact same space-joined `task` + `entities` query (since `query_context.search_hits` is budget-trimmed); compare top-10 against `nodes[].node.path`, and compare returned `nodes[].node.content` length against `query-sql` `length(content)` of canonical roots and omitted top hits to distinguish canonical-root bloat from an oversized regular article (e.g. bloated `catalog.md`).
- **`unbacked-claim`**: for multi-claim topic articles, inspect the body alongside inline `/Sources/...` links and the two store-resolved provenance files (immediate parent `provenance.md` and `/Knowledge/<scope>/provenance.md`; `source-evidence` alone aggregates links without per-claim mapping). Flag only when distinct claims lack backing across both.
- Surface incomplete inspection, permission errors, and ambiguity explicitly. Re-verify modified content and inventory before closing any repair finding.
