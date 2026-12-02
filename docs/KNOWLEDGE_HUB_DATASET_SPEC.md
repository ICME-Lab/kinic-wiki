# Kinic Wiki Knowledge Hub — Dataset & Auto-Routing Specification

This document defines the dataset layout, routing metadata conventions, and MCP auto-routing contract for **Kinic Wiki Knowledge Hub**.

All conventions are **100% backward-compatible** with the existing Kinic Wiki canister VFS schema (`DatabaseSummary`, `/Sources`, `/Knowledge`, `/Skills`, `/Memory`, `/Sessions`).

---

## 1. Goals

1. **Zero-setup discovery & mounting**: Users connect a single MCP endpoint (`/hub/mcp`) and ask normal questions; the Hub automatically selects the right dataset(s) and cites primary sources.
2. **Unified AI-readable structure**: Every dataset—whether mirrored from GitHub (e.g. `cool-japan/legalis`, OWASP, official API docs) or curated by a domain expert—uses the same VFS roots and metadata format.
3. **Noise-free routing**: General chitchat or out-of-scope questions return `matched: false` instead of injecting irrelevant context.
4. **Transparent provenance & freshness**: Every routed answer exposes the dataset name, domain, upstream source, last sync date, and cited `/Sources/...` nodes.

---

## 2. Standard Directory Layout (VFS)

Every Knowledge Hub dataset database follows this layout:

```text
/Sources/
  └── <upstream-slug>/       # Raw or normalized primary evidence (commits, official URLs, licenses)
      └── ...

/Knowledge/
  ├── index.md               # Compact overview (<= 2,000 chars), scope, update cadence, and entry links
  ├── catalog.md             # Optional full topic/source listing when a dataset has many pages
  └── <topic-or-jurisdiction>/
      ├── overview.md        # Scope, applicability, and effective date
      ├── rules.md           # Deterministic rules (thresholds, deadlines, API specs) with /Sources links
      └── edge-cases.md      # Discretion / caveats / breaking changes / where human or legal review is required

/Skills/
  └── <workflow-slug>/
      └── SKILL.md           # Step-by-step agent checklist or audit workflow grounded in /Knowledge
```

### Separation of Deterministic Rules vs. Discretion

Inspired by `cool-japan/legalis` (*Deterministic Logic vs. Judicial Discretion*), high-stakes datasets (legal, tax, compliance, security) should explicitly separate:
- **Deterministic facts/rules** (`rules.md`): verifiable thresholds, deadlines, required fields, API limits, exact clauses.
- **Discretion / caveats** (`edge-cases.md`): areas requiring human judgment, jurisdiction-specific counsel, or runtime verification.

---

## 3. Routing Metadata Conventions (Backward-Compatible)

Datasets advertise routing metadata through existing `DatabaseSummary` fields (`tagsJson`, `llmSummary`, `description`) so no canister schema migration is required for Phase 1.

### 3.1 Structured Tags (`tagsJson`)

`tagsJson` remains a JSON array of strings. Hub-aware routers parse the following optional `key:value` prefixes while preserving plain tags:

| Prefix | Example | Purpose |
| :--- | :--- | :--- |
| `hub:dataset` | `"hub:dataset"` | Optional boost marking a curated Knowledge Hub dataset (all active public databases remain routable) |
| `domain:<slug>` | `"domain:privacy"`, `"domain:llm-api"`, `"domain:security"` | Primary domain for filtering and routing |
| `jurisdiction:<code>` | `"jurisdiction:jp"`, `"jurisdiction:eu"`, `"jurisdiction:global"` | Geographic or regulatory scope |
| `source:<ref>` | `"source:github:cool-japan/legalis"` | Upstream repository or official source identifier |
| `synced:<YYYY-MM-DD>` | `"synced:2026-12-01"` | Last successful upstream sync date (freshness badge) |
| `cadence:<freq>` | `"cadence:weekly"`, `"cadence:daily"` | Expected refresh cadence |

### 3.2 Routing Guidance (`llmSummary`)

`llmSummary` may include explicit routing cues in plain text (or JSON):

```text
Summary: Cross-border data protection rules for JP APPI, EU GDPR, SG PDPA, and US state privacy laws.
When to use: Questions comparing privacy compliance, consent, breach notification deadlines, or cross-border data transfers across JP, EU, SG, or US.
When not to use: General coding help, casual conversation, or unrelated criminal/family law questions.
```

The Hub router parses `When to use:` and `When not to use:` (case-insensitive) from plain text, or `summary`, `domain`, `source`, `last_synced_at`, `when_to_use`, and `when_not_to_use` from JSON, to boost relevant datasets and penalize out-of-scope matches.

---

## 4. MCP Auto-Routing (`/hub/mcp` and `ask_hub`)

To preserve the strict descriptor hash contract of existing `/mcp` endpoints (public 7-tool and private 16-tool surfaces), Hub auto-routing is exposed on the public-only `/hub/mcp` endpoint (`createServer(env, { hubMode: true })`) via the `ask_hub` tool. Under `private_required` mode, `/hub/mcp` returns `404`; private and purchased Marketplace databases are accessed via the authenticated `/mcp` endpoint or `kinic-vfs-cli`.

### `ask_hub` Flow

1. **Candidate retrieval**: Fetches public databases (`listDatabases`, cached for 30 seconds), parses Hub metadata, applies optional `domain` / `preferred_database_ids` filters/boosts, and scores candidates using multilingual (ASCII + CJK) token matching plus `when_to_use` / `when_not_to_use` signals.
2. **Noise guard**: If no candidate exceeds the minimum relevance threshold, returns `{ matched: false, reason: "no_relevant_dataset", selected_databases: [], results: [] }` without querying any canister nodes.
3. **Parallel context fetch & cross-lingual fallback**: Queries `queryContext` in parallel across the top `max_databases` (default `2`, max `3`) selected datasets, tolerating partial failures. If a mixed-language query returns 0 nodes, retries once with extracted ASCII tokens.
4. **Provenance-rich response**: Returns each selected dataset's metadata (`database_id`, `name`, `domain`, `source`, `last_synced_at`, `url`, `routing_score`) alongside its retrieved `context` nodes and `/Sources` evidence.

---

## 5. Dataset Curation Guidelines

Individual dataset contents live in Kinic Wiki databases (or dedicated content repositories) rather than in the `kinic-wiki` platform repo. Keep `/Knowledge/index.md` compact (`<= 2,000` chars) and split substantive rules into focused topic pages linked to `/Sources/...` so `query_context` returns high-signal evidence rather than a single oversized index page.
