// Where: wikibrowser/lib/public-hub.ts
// What: Shared public Knowledge Hub MCP metadata, llms.txt builder, sitemap link extractor, SSE parser, and demo presets.
// Why: Keep discovery endpoints (/llms.txt, /sitemap.xml) and landing-page MCP onboarding aligned without duplicating constants.

import curatedHubDatabases from "../../shared/curated-hub-databases.json";
import { hrefForPath } from "@/lib/paths";
import { isRoutableDatabaseId, publicDatabasePath } from "@/lib/share-links";

export const SITE_ORIGIN = "https://wiki.kinic.xyz";
export const PUBLIC_HUB_MCP_URL = "https://wiki-mcp.kinic.xyz/hub/mcp";
export const CLAUDE_MCP_ADD_COMMAND = `claude mcp add --transport http kinic-hub ${PUBLIC_HUB_MCP_URL}`;
export const CODEX_MCP_ADD_COMMAND = `codex mcp add kinic-hub --url ${PUBLIC_HUB_MCP_URL}`;
export const HUB_CLIP_STORAGE_KEY = "kinic-wiki.pending-hub-clip";
export const HUB_DATASET_TAG = "hub:dataset";

export type HubPackGroup = "Law & Tax" | "Payments & Stores" | "Security & Cloud" | "AI & Web3";

export const HUB_PACK_GROUPS: readonly ("All" | HubPackGroup)[] = [
  "All",
  "Law & Tax",
  "Payments & Stores",
  "Security & Cloud",
  "AI & Web3"
];

// Operator-maintained allowlist of official Knowledge Hub datasets eligible for
// /llms.txt listing, /sitemap.xml topic-article expansion, and /hub/mcp routing.
export const CURATED_HUB_DATABASE_IDS: ReadonlySet<string> = new Set([
  ...curatedHubDatabases.global,
  ...curatedHubDatabases.japan
]);

export function isCuratedHubDatabaseId(databaseId: string): boolean {
  return CURATED_HUB_DATABASE_IDS.has(databaseId);
}

export type FeaturedHubPack = {
  databaseId: string;
  category: string;
  group: HubPackGroup;
  title: string;
  summary: string;
};

export const FEATURED_HUB_PACKS: readonly FeaturedHubPack[] = [
  {
    databaseId: "db_2twvhhibmnzj",
    category: "EU Law",
    group: "Law & Tax",
    title: "EU Digital Regulation",
    summary: "EU AI Act, GDPR, CRA 2026 deadlines, EU Data Act, DORA, NIS2, MiCA & DSA."
  },
  {
    databaseId: "db_6s2zpppid3nk",
    category: "US Startup",
    group: "Law & Tax",
    title: "US Startup & Privacy",
    summary: "Delaware C-Corp, optional §83(b), Form 5472 ($25k), CCPA/CPRA, SAFE & sales tax."
  },
  {
    databaseId: "db_bcp72pehz52u",
    category: "Japan Tax",
    group: "Law & Tax",
    title: "Japan Tax & Invoice Pack",
    summary: "Japan qualified invoice system, 20% special tax rule, consumption & corporate tax filing rules."
  },
  {
    databaseId: "db_mjh7rfzcbcdh",
    category: "Store Review",
    group: "Payments & Stores",
    title: "App Store, Play & Chrome Review",
    summary: "Apple 3.1.1 IAP, PrivacyInfo.xcprivacy, StoreKit 2, MV3 & Google Play Billing."
  },
  {
    databaseId: "db_jldrip7afkuf",
    category: "Payments",
    group: "Payments & Stores",
    title: "Stripe & Global SaaS Payments",
    summary: "Checkout, PaymentIntents, webhooks, Billing Meters, Connect, 3DS2 & disputes."
  },
  {
    databaseId: "db_drw56jomamov",
    category: "Security",
    group: "Security & Cloud",
    title: "Web Security & OWASP",
    summary: "OWASP API Top 10, RFC 9700 OAuth 2.0 + PKCE, WebAuthn/Passkeys, CSP & SSRF."
  },
  {
    databaseId: "db_nceojpdjvdoz",
    category: "Edge / Cloud",
    group: "Security & Cloud",
    title: "Cloudflare Workers & Edge Storage",
    summary: "Workers runtime limits, Durable Objects SQLite, D1, R2, Queues & cf CLI."
  },
  {
    databaseId: "db_x7gnwcngu7k2",
    category: "AI Agents",
    group: "AI & Web3",
    title: "MCP & Agent Protocols",
    summary: "Streamable HTTP, OAuth 2.1, RFC 9728 protected resource metadata & DCR."
  },
  {
    databaseId: "db_qdyxg6zgjd3l",
    category: "ICP",
    group: "AI & Web3",
    title: "ICP Canister Dev Core",
    summary: "Stable memory, upgrades, snapshots, timers, vetKeys, icp-cli & cycles."
  }
];

export type HubDemoPreset = {
  id: string;
  badge: string;
  label: string;
  question: string;
};

export const HUB_DEMO_PRESETS: readonly HubDemoPreset[] = [
  {
    id: "global-saas-eu",
    badge: "EU Law + SaaS",
    label: "Selling Apps / SaaS to the EU",
    question: "Selling a desktop app or SaaS in the EU: what are the EU CRA vulnerability reporting deadlines and EU Data Act 2027 switching fee rules?"
  },
  {
    id: "us-83b-5472",
    badge: "US Startup",
    label: "US Delaware C-Corp & Form 5472",
    question: "I'm a non-US founder incorporating a Delaware C-Corp. Is an 83(b) election mandatory, and what's the IRS Form 5472 penalty?"
  },
  {
    id: "app-store-iap",
    badge: "App Store / Play",
    label: "iOS & Android In-App Billing",
    question: "Adding subscriptions to an iOS and Android app: what are the Apple 3.1.1 IAP rules, PrivacyInfo.xcprivacy requirements, and Google Play Billing rules?"
  },
  {
    id: "jp-invoice",
    badge: "Japan Tax",
    label: "Japan Invoice & 20% Tax Rule",
    question: "What are the key rules for Japan's qualified invoice system (インボイス制度) and 20% special rule (2割特例)?"
  }
];

export type HubPromptResultGroup = {
  databaseId: string;
  databaseName: string;
  nodes: Array<{
    path: string;
    href: string;
    content: string;
  }>;
};

export type PendingHubClip = {
  databaseId: string;
  databaseName: string;
  nodePath: string;
  href: string;
  excerpt: string;
  question: string;
  clippedAt: string;
};

export function buildGroundedPromptForAi(question: string, groups: readonly HubPromptResultGroup[]): string {
  const lines: string[] = [
    "Answer my question using ONLY the Knowledge Hub excerpts below. Cite each note path, distinguish reference summaries from original primary sources, and flag anything the excerpts do not establish.",
    "",
    `Question: ${question.trim()}`,
    "",
    "Knowledge Hub excerpts:"
  ];
  for (const group of groups) {
    lines.push("", `### Pack: ${group.databaseName} (${group.databaseId})`);
    for (const node of group.nodes) {
      const fullUrl = new URL(node.href, SITE_ORIGIN).toString();
      lines.push(`- ${node.path} (${fullUrl}): ${node.content}`);
    }
  }
  return lines.join("\n");
}

const MAX_SHARE_QUERY_CHARS = 240;
const MAX_CHAT_LAUNCH_PROMPT_CHARS = 1800;

export function formatHubSnippetPlainText(raw: string): string {
  return raw
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/gu, "$2")
    .replace(/\[\[([^\]]+)\]\]/gu, (_match, target: string) => {
      const leaf = target.split("/").pop() ?? target;
      return leaf.replace(/\.md$/u, "");
    })
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/gu, "$1")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\*\*([^*]+)\*\*/gu, "$1")
    .replace(/__([^_]+)__/gu, "$1")
    .replace(/(^|\s)#{1,6}\s+/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

export function buildHubShareUrl(question: string, origin = SITE_ORIGIN): string {
  const trimmed = question.trim().slice(0, MAX_SHARE_QUERY_CHARS);
  const url = new URL("/", origin);
  if (trimmed) {
    url.searchParams.set("q", trimmed);
  }
  url.hash = "knowledge-hub";
  return url.toString();
}

export function readHubShareQuery(search: string): string | null {
  try {
    const raw = new URLSearchParams(search).get("q");
    if (!raw) return null;
    const trimmed = raw.trim().slice(0, MAX_SHARE_QUERY_CHARS);
    return trimmed || null;
  } catch {
    return null;
  }
}

export function buildAiChatLaunchUrls(
  question: string,
  groups: readonly HubPromptResultGroup[]
): { chatgpt: string; claude: string } {
  const lines: string[] = [
    "Answer using ONLY these Kinic Wiki Knowledge Hub excerpts (cite each note path and distinguish summaries from original sources):",
    "",
    `Question: ${question.trim().slice(0, MAX_SHARE_QUERY_CHARS)}`,
    "",
    "Excerpts:"
  ];
  for (const group of groups.slice(0, 3)) {
    for (const node of group.nodes.slice(0, 2)) {
      const fullUrl = new URL(node.href, SITE_ORIGIN).toString();
      const snippet = node.content.replace(/\s+/gu, " ").trim().slice(0, 240);
      lines.push(`- [${group.databaseName}] ${node.path} (${fullUrl}): ${snippet}`);
    }
  }
  const prompt = lines.join("\n").slice(0, MAX_CHAT_LAUNCH_PROMPT_CHARS);
  const encoded = encodeURIComponent(prompt);
  return {
    chatgpt: `https://chatgpt.com/?q=${encoded}`,
    claude: `https://claude.ai/new?q=${encoded}`
  };
}

export function hubClipDisplayTitle(nodePath: string): string {
  const fileName = nodePath.split("/").pop() ?? "";
  const cleaned = fileName.replace(/\.md$/u, "").replace(/[-_]+/g, " ").trim();
  return cleaned || "Saved Hub Rule";
}

export function hubClipTargetPath(nodePath: string, databaseId = "", now: Date = new Date()): string {
  const fileName = nodePath.split("/").pop() ?? "rule.md";
  const base = fileName
    .replace(/\.md$/u, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  if (base.length >= 2) {
    return `/Knowledge/hub-clips/${base}.md`;
  }
  const dbPrefix = databaseId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
  const ts = now.toISOString().replace(/[-:]/g, "").slice(0, 15).replace("T", "-");
  const slug = dbPrefix ? `${dbPrefix}-${ts}` : `clip-${ts}`;
  return `/Knowledge/hub-clips/${slug}.md`;
}

export function buildHubClipMarkdown(clip: PendingHubClip, now: Date = new Date()): string {
  const safeHref = safePublicHubNodeHref(clip.databaseId, clip.nodePath) ?? "/dashboard";
  const fullUrl = new URL(safeHref, SITE_ORIGIN).toString();
  const title = hubClipDisplayTitle(clip.nodePath);
  const escapedLabel = escapeLlmsMarkdownText(clip.nodePath);
  const date = now.toISOString().slice(0, 10);
  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    "kind: knowledge",
    `source_pack: ${JSON.stringify(clip.databaseName)}`,
    `source_database_id: ${JSON.stringify(clip.databaseId)}`,
    `source_path: ${JSON.stringify(clip.nodePath)}`,
    `source_url: ${JSON.stringify(fullUrl)}`,
    `clipped_at: ${date}`,
    "---",
    "",
    `# ${title}`,
    "",
    `- **Pack**: ${clip.databaseName}`,
    `- **Knowledge Hub reference**: [${escapedLabel}](${fullUrl})`,
    clip.question.trim() ? `- **Saved while checking**: ${clip.question.trim()}` : null,
    "",
    "## Key excerpt",
    "",
    clip.excerpt.trim(),
    "",
    "## My notes & how this applies to me",
    "",
    "- ",
    ""
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

const SAFE_DATABASE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function savePendingHubClip(clip: PendingHubClip): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(HUB_CLIP_STORAGE_KEY, JSON.stringify(clip));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function readPendingHubClip(): PendingHubClip | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(HUB_CLIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingHubClip> | null;
    if (
      !parsed ||
      typeof parsed.databaseId !== "string" ||
      typeof parsed.databaseName !== "string" ||
      typeof parsed.nodePath !== "string" ||
      typeof parsed.excerpt !== "string"
    ) {
      return null;
    }
    const databaseId = parsed.databaseId.trim();
    const nodePath = parsed.nodePath.trim();
    if (!SAFE_DATABASE_ID_RE.test(databaseId) || !nodePath.startsWith("/Knowledge/")) {
      return null;
    }
    const safeHref = safePublicHubNodeHref(databaseId, nodePath);
    if (!safeHref) return null;
    return {
      databaseId,
      databaseName: parsed.databaseName.trim() || databaseId,
      nodePath,
      href: safeHref,
      excerpt: parsed.excerpt,
      question: typeof parsed.question === "string" ? parsed.question : "",
      clippedAt: typeof parsed.clippedAt === "string" ? parsed.clippedAt : ""
    };
  } catch {
    return null;
  }
}

export function clearPendingHubClip(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(HUB_CLIP_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function summarizeHubNodeExcerpt(content: string): string {
  const cleaned = content
    .replace(/^---[\s\S]*?---\s*/u, "")
    .replace(/^#+\s+/gmu, "")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned.length > 260 ? `${cleaned.slice(0, 257)}...` : cleaned;
}

export function parseAskHubToolResult(rawText: string, expectedId: number, maxNodesPerPack = 2): HubPromptResultGroup[] {
  const parsed = parseMcpJsonRpcResponse(rawText, expectedId);
  if (parsed.error?.message) {
    throw new Error(parsed.error.message);
  }
  if (parsed.result?.isError) {
    throw new Error("Couldn't answer that — try rephrasing.");
  }
  const payloadText = parsed.result?.content?.[0]?.text;
  if (!payloadText) {
    throw new Error("No matching rules found.");
  }
  let payload: {
    results?: Array<{
      database_id?: string;
      name?: string;
      context?: { nodes?: Array<{ path?: string; kind?: string; content?: string }> } | null;
    }>;
  };
  try {
    payload = JSON.parse(payloadText) as typeof payload;
  } catch {
    throw new Error("Unexpected response. Please try again.");
  }
  const groups: HubPromptResultGroup[] = [];
  for (const entry of payload.results ?? []) {
    if (!entry?.database_id) continue;
    const nodes: HubPromptResultGroup["nodes"] = [];
    for (const node of entry.context?.nodes ?? []) {
      if (node.kind === "folder" || !node.path || node.path === "/Knowledge/index.md" || !node.content) continue;
      const href = safePublicHubNodeHref(entry.database_id, node.path);
      if (!href) continue;
      nodes.push({
        path: node.path,
        href,
        content: summarizeHubNodeExcerpt(node.content)
      });
      if (nodes.length >= maxNodesPerPack) break;
    }
    if (nodes.length > 0) {
      const featured = FEATURED_HUB_PACKS.find((pack) => pack.databaseId === entry.database_id);
      groups.push({
        databaseId: entry.database_id,
        databaseName: featured?.title || entry.name || entry.database_id,
        nodes
      });
    }
  }
  if (groups.length === 0) {
    throw new Error("No matching rules found. Try another keyword.");
  }
  return groups;
}

export function buildCursorMcpInstallUrl(mcpUrl = PUBLIC_HUB_MCP_URL): string {
  const payload = JSON.stringify({ url: mcpUrl });
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=kinic-hub&config=${encodeURIComponent(encoded)}`;
}

export function hasHubDatasetTag(tagsJson: string | undefined): boolean {
  if (!tagsJson) return false;
  try {
    const parsed = JSON.parse(tagsJson);
    return Array.isArray(parsed) && parsed.some((tag) => typeof tag === "string" && tag.trim() === HUB_DATASET_TAG);
  } catch {
    return false;
  }
}

const WIKI_INDEX_LINK_RE = /\[\[(\/Knowledge\/[^\]|#\r\n]+?\.md)(?:[#|][^\r\n\]]*)?\]\]/g;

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
  if (!isRoutableDatabaseId(databaseId)) return null;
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
  result?: { isError?: boolean; content?: Array<{ text?: string }> };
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
    if (parsed && typeof parsed === "object" && parsed.id === expectedId) {
      return parsed;
    }
    throw new Error("No matching JSON-RPC response id");
  }

  // SSE stream: split events by blank line, concatenate multi-line `data:` fields per event.
  const events = rawText.replace(/\r\n/gu, "\n").split(/\n\n+/u);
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
      if (parsed && typeof parsed === "object" && parsed.id === expectedId) {
        return parsed;
      }
    } catch {
      // Skip non-JSON SSE event data
    }
  }
  throw new Error("No matching JSON-RPC payload found in MCP stream");
}

export function escapeLlmsMarkdownText(value: string, maxChars = 200): string {
  const withoutUrls = value.replace(/\b(?:https?|ftp):\/\/[^\s)>]+/giu, "").replace(/\s+/gu, " ").trim();
  const clipped = withoutUrls.length > maxChars ? `${withoutUrls.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...` : withoutUrls;
  return clipped.replace(/([\\[\]()<>`*_#|])/gu, "\\$1");
}

export type LlmsDatabaseItem = {
  databaseId: string;
  name: string;
  description: string;
  status: string;
  tagsJson?: string;
};

export function formatLlmsTxt(
  databases: readonly LlmsDatabaseItem[],
  origin = SITE_ORIGIN,
  options: { curatedOnly?: boolean } = {}
): string {
  const active = databases.filter(
    (db) =>
      db.status === "active" &&
      isRoutableDatabaseId(db.databaseId) &&
      (!options.curatedOnly || isCuratedHubDatabaseId(db.databaseId))
  );
  const lines: string[] = [
    "# Kinic Wiki",
    "",
    "> User-owned, portable AI memory in editable Markdown, client-encrypted .env secrets vault, and free curated Knowledge Hub with source references.",
    "",
    "## Free Public Knowledge Hub MCP (No Auth Required)",
    "",
    `- MCP Endpoint (Streamable HTTP): ${PUBLIC_HUB_MCP_URL}`,
    `- Per-Database Public MCP (Streamable HTTP, read-only): https://wiki-mcp.kinic.xyz/mcp`,
    `- Claude Code: \`${CLAUDE_MCP_ADD_COMMAND}\``,
    `- Codex CLI: \`${CODEX_MCP_ADD_COMMAND}\``,
    "- Recommended Tools: `ask_hub` (search curated public datasets and retrieve matching context with source references when available), `read_paths` (read exact `/Knowledge/...` or `/Sources/...` pages), `search`, `find_databases`.",
    "- Topics Covered: EU Digital Regulation (EU AI Act, GDPR, CRA, Data Act, DORA, NIS2, MiCA, DSA), US Startup & Privacy (Delaware C-Corp, 83(b), IRS Form 5472, CCPA/CPRA), Japan Tax & Qualified Invoice (インボイス制度・2割特例), App Store / Google Play / Chrome review rules, Stripe SaaS billing, OWASP web security & OAuth 2.0 PKCE, Cloudflare Workers & `cf` CLI, MCP & OAuth 2.1 / RFC 9728, and ICP canister development.",
    "",
    "## Persistent AI Agent Memory, Personal Wiki & Vault",
    "",
    "- Private Read/Write MCP (OAuth with Internet Identity): https://wiki-private-mcp.kinic.xyz/mcp",
    "- Operator & Coding-Agent CLI: `npm install -g kinic-vfs-cli`",
    "- Four Structured Stores per Database: `/Memory` (active context & preferences), `/Knowledge` (linked long-term wiki notes), `/Skills` (versioned `SKILL.md` packages & run evaluations), `/Sessions` (agent session state), plus `/Sources` (raw primary evidence).",
    "- Continual Learning & Hooks: Built-in recall, session capture, and guarded lesson promotion for Claude Code, Codex, and Hermes (`kinic-vfs-cli claude setup`, `kinic-vfs-cli codex setup --apply`, `kinic-vfs-cli hermes setup`).",
    "- Kinic Vault (Client-Side Encrypted Secrets & `.env`): Client-side vetKD + AES-GCM encrypted `.env` files (`kinic-vfs-cli env list/pull/push/run`), credentials, and private notes isolated from Wiki AI connectors at https://vault.kinic.xyz.",
    "",
    "## Machine-Readable Discovery & Raw Markdown",
    "",
    `- MCP Server Discovery Manifest: ${origin}/.well-known/mcp.json`,
    `- Raw Markdown for Any Public Page: Send \`Accept: text/markdown\` or append \`?format=md\` to any \`${origin}/db/<database_id>/...\` URL.`,
    "",
    "## Core Documentation",
    "",
    `- [Home & Live MCP Demo](${origin}/)`,
    `- [Products & Ecosystem](${origin}/products)`,
    `- [Documentation](${origin}/docs)`,
    `- [Connect AI (ChatGPT, Codex & Claude)](${origin}/docs/connect)`,
    `- [CLI Guide](${origin}/docs/cli)`,
    `- [MCP Skill Guide](${origin}/docs/skills/mcp)`,
    `- [iOS App](${origin}/ios)`,
    `- [Private Vault](${origin}/vault)`,
    `- [Wiki Clipper](${origin}/docs/clipper)`,
    `- [Sitemap](${origin}/sitemap.xml)`,
    ""
  ];

  if (active.length > 0) {
    lines.push(`## Public Knowledge Hub Datasets (${active.length} active)`, "");
    for (const db of active) {
      const url = new URL(publicDatabasePath(db.databaseId), origin).toString();
      const cleanName = escapeLlmsMarkdownText(db.name, 100) || escapeLlmsMarkdownText(db.databaseId, 100);
      const cleanDesc = escapeLlmsMarkdownText(db.description, 200);
      lines.push(cleanDesc ? `- [${cleanName}](${url}): ${cleanDesc}` : `- [${cleanName}](${url})`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function serializeJsonLd(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
    .replace(/</gu, "\\u003c")
    .replace(/\u2028/gu, "\\u2028")
    .replace(/\u2029/gu, "\\u2029");
}

export function buildVaultLandingJsonLd(origin = SITE_ORIGIN): Record<string, unknown> {
  const normalizedOrigin = origin.replace(/\/+$/u, "");
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Kinic Vault",
    url: `${normalizedOrigin}/vault`,
    applicationCategory: "SecurityApplication",
    operatingSystem: "Web, iOS, macOS, Linux",
    description: "Client-encrypted passwords, .env secrets, private notes, and files on authorized devices, isolated from Kinic Wiki AI connectors on its own canister and origin."
  };
}

export const PRODUCT_CATALOG_ITEMS = [
  { id: "wiki", name: "Kinic Wiki & Dashboard", path: "/dashboard" },
  { id: "vault", name: "Kinic Vault", path: "/vault" },
  { id: "ios", name: "KinicWiki for iOS", path: "/ios" },
  { id: "hub", name: "Public Knowledge Hub", path: "/#knowledge-hub" },
  { id: "clipper", name: "Kinic Wiki Clipper", path: "/docs/clipper" },
  { id: "marketplace", name: "Marketplace & Skill Registry", path: "/marketplace" },
  { id: "mcp", name: "AI Connectors & Remote MCP", path: "/docs/connect" },
  { id: "cli", name: "Kinic VFS CLI (kinic-vfs-cli)", path: "/docs/cli" },
  { id: "plugins", name: "Agent Hooks & Workflow Skills", path: "/docs/skills" },
  { id: "store-api", name: "Wiki Canister API", path: "/docs/canister-api" }
] as const;

export const PRODUCTS_PAGE_DESCRIPTION =
  "Explore Kinic Wiki apps and AI connections, browse public reference packs grounded in official sources, and keep credentials in a separate, client-encrypted Vault.";

export function buildProductsLandingJsonLd(origin = SITE_ORIGIN): Record<string, unknown> {
  const normalizedOrigin = origin.replace(/\/+$/u, "");
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Kinic Products & Ecosystem",
    url: `${normalizedOrigin}/products`,
    description: PRODUCTS_PAGE_DESCRIPTION,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: PRODUCT_CATALOG_ITEMS.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: `${normalizedOrigin}${item.path}`
      }))
    }
  };
}

export function buildLandingJsonLd(origin = SITE_ORIGIN): Record<string, unknown> {
  const normalizedOrigin = origin.replace(/\/+$/u, "");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "Kinic Wiki",
        url: normalizedOrigin,
        description: "Portable, user-owned AI memory and cited law & tax knowledge packs grounded in official sources for Claude, ChatGPT, Cursor, Codex, and iOS.",
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web, iOS, macOS, Linux",
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD"
        }
      },
      {
        "@type": "DataCatalog",
        name: "Kinic Wiki Public Knowledge Hub",
        url: `${normalizedOrigin}/#knowledge-hub`,
        description: "Free, read-only law, tax, security, and platform regulation packs grounded in official sources, accessible via zero-auth MCP.",
        isAccessibleForFree: true,
        dataset: FEATURED_HUB_PACKS.map((pack) => ({
          "@type": "Dataset",
          name: pack.title,
          description: pack.summary,
          url: `${normalizedOrigin}${publicDatabasePath(pack.databaseId)}`,
          keywords: [pack.category, pack.group, "MCP", "AI Knowledge Hub"],
          isAccessibleForFree: true
        }))
      }
    ]
  };
}

export function buildWikiDatabaseJsonLd(input: {
  databaseId: string;
  nodePath: string;
  title: string;
  description: string;
  canonicalPath: string;
  origin?: string;
}): Record<string, unknown> {
  const normalizedOrigin = (input.origin ?? SITE_ORIGIN).replace(/\/+$/u, "");
  const canonicalUrl = new URL(input.canonicalPath, normalizedOrigin).toString();
  const packRootUrl = new URL(publicDatabasePath(input.databaseId), normalizedOrigin).toString();
  const isPackRoot = input.nodePath === "/Knowledge" || input.nodePath === "/";
  const featured = FEATURED_HUB_PACKS.find((pack) => pack.databaseId === input.databaseId);
  const packName = featured?.title ?? input.databaseId;

  const breadcrumbs: Array<Record<string, unknown>> = [
    { "@type": "ListItem", position: 1, name: "Kinic Wiki", item: normalizedOrigin },
    { "@type": "ListItem", position: 2, name: "Knowledge Hub", item: `${normalizedOrigin}/#knowledge-hub` },
    { "@type": "ListItem", position: 3, name: packName, item: packRootUrl }
  ];
  if (!isPackRoot) {
    breadcrumbs.push({
      "@type": "ListItem",
      position: 4,
      name: input.title,
      item: canonicalUrl
    });
  }

  const entity = isPackRoot
    ? {
        "@type": "Dataset",
        name: input.title,
        description: input.description,
        url: canonicalUrl,
        isAccessibleForFree: true,
        includedInDataCatalog: {
          "@type": "DataCatalog",
          name: "Kinic Wiki Public Knowledge Hub",
          url: `${normalizedOrigin}/#knowledge-hub`
        }
      }
    : {
        "@type": "TechArticle",
        headline: input.title,
        description: input.description,
        url: canonicalUrl,
        isAccessibleForFree: true,
        isPartOf: {
          "@type": "Dataset",
          name: packName,
          url: packRootUrl
        },
        publisher: {
          "@type": "Organization",
          name: "Kinic Wiki",
          url: normalizedOrigin
        }
      };

  return {
    "@context": "https://schema.org",
    "@graph": [
      entity,
      {
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbs
      }
    ]
  };
}
