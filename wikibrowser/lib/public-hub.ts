// Where: wikibrowser/lib/public-hub.ts
// What: Shared public Knowledge Hub MCP metadata, llms.txt builder, sitemap link extractor, SSE parser, and demo presets.
// Why: Keep discovery endpoints (/llms.txt, /sitemap.xml) and landing-page MCP onboarding aligned without duplicating constants.

import { hrefForPath } from "@/lib/paths";
import { publicDatabasePath } from "@/lib/share-links";

export const SITE_ORIGIN = "https://wiki.kinic.xyz";
export const PUBLIC_HUB_MCP_URL = "https://wiki-mcp.kinic.xyz/hub/mcp";
export const CLAUDE_MCP_ADD_COMMAND = `claude mcp add --transport http kinic-hub ${PUBLIC_HUB_MCP_URL}`;
export const CODEX_MCP_ADD_COMMAND = `codex mcp add kinic-hub --url ${PUBLIC_HUB_MCP_URL}`;

export type FeaturedHubPack = {
  databaseId: string;
  category: string;
  title: string;
  summary: string;
};

export const FEATURED_HUB_PACKS: readonly FeaturedHubPack[] = [
  {
    databaseId: "db_2twvhhibmnzj",
    category: "EU Law",
    title: "EU Digital Regulation",
    summary: "EU AI Act, GDPR, CRA 2026 deadlines, EU Data Act, DORA, NIS2, MiCA & DSA."
  },
  {
    databaseId: "db_6s2zpppid3nk",
    category: "US Startup",
    title: "US Startup & Privacy",
    summary: "Delaware C-Corp, optional §83(b), Form 5472 ($25k), CCPA/CPRA, SAFE & sales tax."
  },
  {
    databaseId: "db_jldrip7afkuf",
    category: "Payments",
    title: "Stripe & Global SaaS Payments",
    summary: "Checkout, PaymentIntents, webhooks, Billing Meters, Connect, 3DS2 & disputes."
  },
  {
    databaseId: "db_drw56jomamov",
    category: "Security",
    title: "Web Security & OWASP",
    summary: "OWASP API Top 10, RFC 9700 OAuth 2.0 + PKCE, WebAuthn/Passkeys, CSP & SSRF."
  },
  {
    databaseId: "db_nceojpdjvdoz",
    category: "Edge / Cloud",
    title: "Cloudflare Workers & Edge Storage",
    summary: "Workers runtime limits, Durable Objects SQLite, D1, R2, Queues & cf CLI."
  },
  {
    databaseId: "db_mjh7rfzcbcdh",
    category: "Store Review",
    title: "App Store, Play & Chrome Review",
    summary: "Apple 3.1.1 IAP, PrivacyInfo.xcprivacy, StoreKit 2, MV3 & Google Play Billing."
  },
  {
    databaseId: "db_x7gnwcngu7k2",
    category: "AI Agents",
    title: "MCP & Agent Protocols",
    summary: "Streamable HTTP, OAuth 2.1, RFC 9728 protected resource metadata & DCR."
  },
  {
    databaseId: "db_qdyxg6zgjd3l",
    category: "ICP",
    title: "ICP Canister Dev Core",
    summary: "Stable memory, upgrades, snapshots, timers, vetKeys, icp-cli & cycles."
  },
  {
    databaseId: "db_bcp72pehz52u",
    category: "Japan Tax",
    title: "Japan Tax & Invoice Pack",
    summary: "日本の確定申告・インボイス制度・2割特例・法人税・消費税の実務ルール。"
  }
];

export type HubDemoPreset = {
  id: string;
  label: string;
  question: string;
};

export const HUB_DEMO_PRESETS: readonly HubDemoPreset[] = [
  {
    id: "eu-cra",
    label: "EU CRA & Data Act 2027",
    question: "デスクトップアプリをEU向けに販売する予定。CRAの脆弱性・重大インシデント報告期限と、EU Data Actの2027年1月以降のスイッチング料金ルールを教えて"
  },
  {
    id: "us-83b-5472",
    label: "US 83(b) & Form 5472",
    question: "I'm a non-US founder incorporating a Delaware C-Corp. Is an 83(b) election mandatory, and what's the IRS Form 5472 penalty?"
  },
  {
    id: "mcp-rfc9728",
    label: "MCP OAuth 2.1 / RFC 9728",
    question: "Building a remote MCP server over Streamable HTTP with OAuth 2.1. What does RFC 9728 protected resource metadata require?"
  },
  {
    id: "jp-invoice",
    label: "日本のインボイス制度",
    question: "日本のインボイス制度の適格請求書と2割特例について教えて"
  }
];

export function buildCursorMcpInstallUrl(mcpUrl = PUBLIC_HUB_MCP_URL): string {
  const payload = JSON.stringify({ url: mcpUrl });
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=kinic-hub&config=${encodeURIComponent(encoded)}`;
}

const WIKI_INDEX_LINK_RE = /\[\[(\/Knowledge\/[^\]|#]+?\.md)(?:[#|][^\]]*)?\]\]/g;

export function extractKnowledgePathsFromIndex(content: string, limit = 40): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of content.matchAll(WIKI_INDEX_LINK_RE)) {
    const rawPath = match[1]?.trim();
    if (!rawPath || rawPath.includes("..") || seen.has(rawPath)) continue;
    seen.add(rawPath);
    out.push(rawPath);
    if (out.length >= limit) break;
  }
  return out;
}

export function safePublicHubNodeHref(databaseId: string, nodePath: string): string | null {
  const trimmed = nodePath.trim();
  if (!trimmed.startsWith("/")) return null;
  const segments = trimmed.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === "." || seg === "..")) {
    return null;
  }
  return hrefForPath("", databaseId, `/${segments.join("/")}`);
}

export type JsonRpcResponseEnvelope = {
  id?: number | string | null;
  result?: { content?: Array<{ text?: string }> };
  error?: { message?: string };
};

export function parseMcpJsonRpcResponse(rawText: string, expectedId: number): JsonRpcResponseEnvelope {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Empty MCP response");
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as JsonRpcResponseEnvelope | JsonRpcResponseEnvelope[];
    if (Array.isArray(parsed)) {
      const matched = parsed.find((item) => item && item.id === expectedId);
      if (matched) return matched;
      throw new Error("No matching JSON-RPC response id");
    }
    return parsed;
  }

  // SSE stream: split events by blank line, concatenate multi-line `data:` fields per event.
  const events = rawText.replace(/\r\n/gu, "\n").split(/\n\n+/u);
  let fallback: JsonRpcResponseEnvelope | null = null;
  for (const eventBlock of events) {
    const dataLines: string[] = [];
    for (const line of eventBlock.split("\n")) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /u, ""));
      }
    }
    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n").trim();
    if (!payload) continue;
    try {
      const parsed = JSON.parse(payload) as JsonRpcResponseEnvelope;
      if (parsed && typeof parsed === "object") {
        if (parsed.id === expectedId) return parsed;
        if (!fallback && (parsed.result !== undefined || parsed.error !== undefined)) {
          fallback = parsed;
        }
      }
    } catch {
      // Skip non-JSON SSE event data
    }
  }
  if (fallback) return fallback;
  throw new Error("No JSON-RPC payload found in MCP stream");
}

export function escapeLlmsMarkdownText(value: string): string {
  return value
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/([\\[\]()<>`])/gu, "\\$1");
}

export type LlmsDatabaseItem = {
  databaseId: string;
  name: string;
  description: string;
  status: string;
};

export function formatLlmsTxt(databases: readonly LlmsDatabaseItem[], origin = SITE_ORIGIN): string {
  const active = databases.filter((db) => db.status === "active");
  const lines: string[] = [
    "# Kinic Wiki",
    "",
    "> Canister-backed AI memory and public Knowledge Hub with primary-source evidence attached to every answer.",
    "",
    "## Free Public Knowledge Hub MCP (No Auth Required)",
    "",
    `- MCP Endpoint (Streamable HTTP): ${PUBLIC_HUB_MCP_URL}`,
    `- Claude Code: \`${CLAUDE_MCP_ADD_COMMAND}\``,
    `- Codex CLI: \`${CODEX_MCP_ADD_COMMAND}\``,
    "- Recommended Tools: `ask_hub` (automatic routing across all public datasets with primary-source evidence), `read_paths` (read exact `/Knowledge/...` or `/Sources/...` pages), `search`, `find_databases`.",
    "",
    "## Core Documentation",
    "",
    `- [Home & Live MCP Demo](${origin}/)`,
    `- [Documentation](${origin}/docs)`,
    `- [CLI Guide](${origin}/docs/cli)`,
    `- [MCP Skill Guide](${origin}/docs/skills/mcp)`,
    `- [iOS App](${origin}/ios)`,
    `- [Wiki Clipper](${origin}/docs/clipper)`,
    `- [Sitemap](${origin}/sitemap.xml)`,
    ""
  ];

  if (active.length > 0) {
    lines.push(`## Public Knowledge Hub Datasets (${active.length} active)`, "");
    for (const db of active) {
      const url = new URL(publicDatabasePath(db.databaseId), origin).toString();
      const cleanName = escapeLlmsMarkdownText(db.name) || escapeLlmsMarkdownText(db.databaseId);
      const cleanDesc = escapeLlmsMarkdownText(db.description);
      lines.push(cleanDesc ? `- [${cleanName}](${url}): ${cleanDesc}` : `- [${cleanName}](${url})`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
