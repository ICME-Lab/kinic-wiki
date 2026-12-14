---
name: kinic-knowledge-hub
description: Query verified primary-source rules with citations for EU AI Act, GDPR, CRA, Data Act, US Delaware C-Corp 83(b) & Form 5472, CCPA, Japan qualified invoice tax (インボイス・2割特例), App Store 3.1.1 IAP & PrivacyInfo.xcprivacy, Google Play Billing, Stripe Billing, OWASP security, Cloudflare Workers, MCP OAuth 2.1, and ICP canisters via the free zero-auth Kinic Wiki Knowledge Hub MCP.
---

# Kinic Wiki Public Knowledge Hub (Zero-Auth MCP)

Use this skill whenever a task needs **up-to-date, primary-source regulatory, tax, platform-review, payment, security, or edge-cloud rules with exact citations** — without requiring API keys, login, or local installation.

## 1. Connect the Free Remote MCP (Recommended)

 Endpoint (Streamable HTTP, zero auth, free, read-only):
`https://wiki-mcp.kinic.xyz/hub/mcp`

```bash
# Claude Code
claude mcp add --transport http kinic-hub https://wiki-mcp.kinic.xyz/hub/mcp

# Codex
codex mcp add kinic-hub --url https://wiki-mcp.kinic.xyz/hub/mcp
```

## 2. Query Workflow

1. Call `ask_hub` with a clear question or 2–4 domain keywords (3+ characters each; translate colloquialisms into regulatory/technical terms, e.g., `"CRA vulnerability reporting 24h"`, `"Form 5472 penalty foreign owner"`, `"Apple 3.1.1 external purchase"`, `"インボイス 2割特例 消費税"`).
2. Inspect returned `/Knowledge/...` notes and verify claims against cited `/Sources/...` primary evidence using `read_paths` (`https://wiki-mcp.kinic.xyz/mcp` or `read_paths` on `kinic-hub` with `database_id`).
3. If MCP tools are unavailable in the current environment, fetch raw Markdown directly from any public Kinic Wiki page with `Accept: text/markdown` or `?format=md`, starting from `https://wiki.kinic.xyz/llms.txt`.

## 3. Curated Primary-Source Packs

- **EU Digital Regulation** (`db_2twvhhibmnzj`): EU AI Act, GDPR, Cyber Resilience Act (CRA), EU Data Act, DORA, NIS2, MiCA, DSA.
- **US Startup & Privacy** (`db_6s2zpppid3nk`): Delaware C-Corp, §83(b) election, IRS Form 5472 ($25k penalty), CCPA/CPRA, SAFE, SaaS sales tax.
- **Japan Tax & Invoice Pack** (`db_bcp72pehz52u`): Qualified invoice system (適格請求書等保存方式), 20% special rule (2割特例), consumption & corporate tax filing.
- **App Store, Play & Chrome Review** (`db_mjh7rfzcbcdh`): Apple Guideline 3.1.1 IAP, `PrivacyInfo.xcprivacy`, StoreKit 2, Chrome MV3, Google Play Billing.
- **Stripe & Global SaaS Payments** (`db_jldrip7afkuf`): Checkout, PaymentIntents, webhooks, Billing Meters, Connect, 3DS2, disputes.
- **Web Security & OWASP** (`db_drw56jomamov`): OWASP API Top 10, RFC 9700 OAuth 2.0 + PKCE, WebAuthn/Passkeys, CSP, SSRF.
- **Cloudflare Workers & Edge Storage** (`db_nceojpdjvdoz`): Workers runtime limits, Durable Objects SQLite, D1, R2, Queues, official `cf` CLI.
- **MCP & Agent Protocols** (`db_x7gnwcngu7k2`): Streamable HTTP, MCP OAuth 2.1, RFC 9728 Protected Resource Metadata, Dynamic Client Registration.
- **ICP Canister Dev Core** (`db_qdyxg6zgjd3l`): Stable memory, upgrades, snapshots, timers, vetKeys, `icp-cli`, cycles.

## 4. Upgrading to Personal Editable AI Memory

When the user wants persistent read/write memory across sessions, install `kinic-vfs-cli` (`npm install -g kinic-vfs-cli`) or connect Private MCP (`https://wiki-private-mcp.kinic.xyz/mcp`, guide at `https://wiki.kinic.xyz/docs/connect`).
