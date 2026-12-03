# AI Knowledge Hub Dataset Playbook (Design, Ingestion, Audit & Operations)

This runbook captures operational rules, retrieval constraints, quality standards, and live IC Mainnet learnings for building and maintaining managed Knowledge Hub datasets (`hub:dataset`) on `kinic-wiki`.

---

## 1. Architecture Policy: Jurisdiction-Separated Databases

Split managed legal/regulatory datasets by **jurisdiction** rather than bundling multiple countries into one database:

- **Better `/hub/mcp` routing**: Clear `jurisdiction:*` tags (`jurisdiction:jp`, `jurisdiction:eu`, `jurisdiction:us-ca`, `jurisdiction:sg`) and focused `llm_summary` prevent `ask_hub` misrouting and cross-jurisdiction search noise.
- **Independent update cadences**: Japanese statutory changes (April / October / December tax reforms) follow a completely different calendar from EU, US, or APAC regulatory updates.
- **Clean user mental model**: Keep a cohesive Japan 5-Pack (`tax`, `privacy`, `labor`, `ip-ai`, `corp-ec`) for domestic operations, and publish deep foreign-law packs (e.g., EU GDPR + EU AI Act, US state privacy laws, APAC PIPL/PIPA/PDPA) as separate databases.
  - Exception: High-level cross-border comparison entry nodes (e.g., Japan APPI vs GDPR/PDPA/CCPA onward transfers) may live inside `privacy` as an outbound bridge for Japanese companies.

---

## 2. Node Design & FTS5 / `query_context` Retrieval Rules

### Budget & Canonical Root Constraints
- `query_context` loads up to 10 canonical root pages (`index.md`, `facts.md`, `preferences.md`, `plans.md`, `open_questions.md`, `overview.md`, `schema.md`, `events.md`, `summary.md`, `provenance.md`) **before** search hits, stopping at the first node that exceeds remaining budget (`~4 chars/token`).
  - CLI default: `8,000` tokens (`~32,000` chars)
  - MCP default: `2,000` tokens (`~8,000` chars; max `8,000`)
  - Store API `0`: `~4,000` chars
- **Keep `/Knowledge/index.md` <= 2,000 chars** (ideally `1,000–1,800` chars). If a dataset grows past ~20 topics, split into a compact root catalog + category sub-indexes (`index-<category>.md`).
- **Keep topic nodes compact**:
  - `rules.md`: `800–1,500` chars (`Confidence: deterministic_rule` — enacted law and official agency rules only).
  - `edge-cases.md`: `500–900` chars (`Confidence: edge_case` — exceptions, judgment calls, and pending/draft legislative discussions).
- **Scale coverage horizontally, not vertically**: To increase legal coverage, add **more topic folders** rather than bloating existing files past 3,000 chars.

### Critical Pitfall: Do NOT Run `rebuild-index` Over Custom `/Knowledge/` Catalogs
- `kinic-vfs-cli rebuild-index` overwrites `/Knowledge/index.md` with a 90-byte empty template (`# Index / Scopes: none / Sources: none / ...`) when nodes use custom domain paths such as `/Knowledge/jp/*` or `/Knowledge/privacy/*`.
- `write-node` updates the FTS5 search index automatically. Write `/Knowledge/index.md` directly via `write-node` and **do not run `rebuild-index` afterward**.

### Path & Query Optimization
- Use 3+ character domain terms in paths and headings (FTS5 trigram matching).
- Keep one concept per search query when calling `query-context` (FTS5 AND-matches all tokens within a single node; combining two unrelated topics returns 0 hits).

---

## 3. Primary Source (`/Sources/*.md`) & Fact-Accuracy Standards

1. **Multi-claim evidence coverage**: Every distinct legal claim in `rules.md` or `edge-cases.md` must link to a matching primary source in `/Sources/*.md`.
   - Example: Income tax (`国税庁`) and resident/business tax (`総務省`) require separate sources; Companies Act (`e-Gov`) does not back tax-qualified stock options (`国税庁 No.1543`) or MOJ director-address masking (`法務省`).
2. **Verify every URL before upload**: Run `curl -sS -L -o /dev/null -w "%{http_code}"` on all `/Sources/*.md` URLs. Require **zero 404s** (note: `jftc.go.jp` may return `403` and `eur-lex.europa.eu` `202` to automated clients due to WAF; verify those manually or via search).
3. **Separate enacted law from pending bills**: Never place un-enacted working-group proposals inside `Confidence: deterministic_rule`. Put them in `edge-cases.md` with explicit status (e.g., `検討中・未成立`) and date.
4. **Zero-defect structural checklist** (verify via `export-snapshot` after every batch edit):
   - `/index.md` exists and links to `/Knowledge/index.md` and `/Skills/*`.
   - `/Knowledge/index.md` is non-empty (no `- none`) and `<= 2,000` chars.
   - Broken internal links (`[[/...]]`) = `0`.
   - Orphan `/Sources/*.md` (unreferenced by any Knowledge/Skill node) = `0`.
   - Knowledge topic nodes with zero `/Sources/` links = `0`.
   - Oversized nodes (`> 3,500` chars) = `0`.
   - Representative `query-context --namespace /Knowledge --budget-tokens 2000 --json` returns Rank #1 hit for target topics.

---

## 4. IC Mainnet Operations & CLI Reference

- **VFS Canister**: `6emaw-iyaaa-aaaay-aacka-cai` (`https://icp0.io`)
- **KINIC Ledger**: `73mez-iiaaa-aaaaq-aaasq-cai` (`1 KINIC ≈ 234.5B cycles`, transfer fee `0.001 KINIC = 100,000 e8s`)

### Topping Up Cycles (`icrc2_approve` Required First)
Running `purchase-cycles` without prior allowance fails with `InsufficientAllowance`. Approve `amount + fee` first (e.g., `10100000 : nat` for `0.1 KINIC`):

```bash
icp canister call --network ic 73mez-iiaaa-aaaaq-aaasq-cai icrc2_approve \
  '(record { spender = record { owner = principal "6emaw-iyaaa-aaaay-aacka-cai" }; amount = 10100000 : nat })'
kinic-vfs-cli database purchase-cycles <DATABASE_ID> 0.1
```

### Measured Cost & Latency (Mainnet)
- `query-context` / `search-remote` / `export-snapshot`: **0 cycles**, `~0.8–1.0s`
- `write-node`: **`~60.4M` cycles**, `~1.6s`
- `delete-node`: **`~67.0M` cycles**, `~2.0s`
- `0.1 KINIC` (`~23.45B` cycles) comfortably covers hundreds of writes plus ongoing storage.

### Safe CLI Patterns
- Always pass `--expected-etag` (from `read-node --json`) when overwriting or deleting existing nodes.
- `write-node` reads content from `--input <file>` (there is no `--content` flag).
- `query-context` requires leading slash on namespace: `--namespace /Knowledge --task "<query>" --budget-tokens 2000 --json`.
- `source-evidence` uses `--node-path <path> --json` (not `--path`).
- Bulk read/audit: `export-snapshot --prefix / --limit 100 --json` (skip `kind == "folder"`).

---

## 5. Managed Japan 5-Pack Registry & Expansion Roadmap

### Current Mainnet Inventory (Verified 2026-12-03 — Japan 5-Pack Expanded)

| Slug | Database ID | Topics | Files (K / S / Sk) | Total Chars | Access |
|---|---|---:|---|---:|---|
| `tax` | `db_bcp72pehz52u` | 22 | 99 (45 / 49 / 4 + `/index.md`) | 58,850 | Owner-only (pre-publish) |
| `corp-ec` | `db_yn5ctb7m6i4j` | 15 | 57 (31 / 23 / 2 + `/index.md`) | 36,616 | Owner-only (pre-publish) |
| `labor` | `db_xexrsp7fbwa5` | 15 | 55 (31 / 21 / 2 + `/index.md`) | 36,467 | Owner-only (pre-publish) |
| `privacy` | `db_xgbnb2zas4hy` | 14 | 46 (29 / 15 / 1 + `/index.md`) | 32,527 | Owner-only (pre-publish) |
| `ip-ai` | `db_4bs3tr6ei7fw` | 14 | 46 (29 / 14 / 2 + `/index.md`) | 31,364 | Owner-only (pre-publish) |
| **Total** | **5 DBs** | **80** | **303 (165 / 122 / 11 + 5)** | **195,824** | — |

### Completed Japan-Law Expansion (+22 Topics, Zero-Defect Audited)
1. **`labor` (+5 → 15)**: Discretionary/flex/variable working hours; Industrial Safety & Health (health checks, 2028-04 stress-check expansion to <50 workers, leave/reinstatement); Workers' comp / employment insurance / part-time social insurance (2026-10 106-man wall abolition); Disciplinary action / transfers / side jobs / non-compete; Foreign worker employment.
2. **`corp-ec` (+5 → 15)**: Civil Code B2B SaaS & dev contracts + Electronic Signatures Act; Payment Services Act (prepaid instruments/deposits) & Installment Sales Act; Pharmaceutical & Medical Device Act (薬機法) & Health Promotion Act ad rules; Companies Act M&A / restructuring / share administration; Anti-social forces / AML (eKYC) / Whistleblower Protection Act (2026-12-01 amendment).
3. **`ip-ai` (+4 → 14)**: Portrait / publicity rights, defamation & AI deepfakes; Dev outsourcing, licensing, NDA & joint R&D contracts; Infringement remedies, statutory damages & Information Distribution Platform Act (2025-04); Well-known indications & JP-DRP domain disputes.
4. **`tax` (+5 → 22)**: Inheritance & gift tax (7-year add-back & 1.1M seisan-kazei); Salary / retirement income, year-end adjustment & income walls; Cross-border tax, non-residents & consumption tax export exemption; Tax audits, surtaxes & amended returns; Stamp duty (e-contract exempt) & depreciable asset tax.
5. **`privacy` (+3 → 14)**: My Number Act (番号法); HR / recruiting / employee monitoring under APPI; Privacy policy, vendor DPA & data-inventory operations.

### Publishing Checklist (When Ready for `/hub/mcp`)
1. Complete expansion + zero-defect structural & URL audit.
2. Grant public read access (`2vxsx-fae reader`) on each ready database.
3. Verify `ask_hub` routing on `/hub/mcp` across representative Japanese queries.
