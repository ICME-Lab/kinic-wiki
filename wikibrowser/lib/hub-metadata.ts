// Where: wikibrowser/lib/hub-metadata.ts
// What: Re-exports shared Hub metadata parser plus MCP connection snippets and sample queries.

import { parseHubDatasetMetadata, type HubDatasetMetadata } from "@kinic/vfs-client-core/hub-metadata";

export { parseHubDatasetMetadata, type HubDatasetMetadata };
export type McpClientKind = "claude-code" | "claude-desktop" | "cursor" | "codex";
export type McpConnectSnippet = { id: McpClientKind; label: string; description: string; code: string };

export const PUBLIC_HUB_MCP_URL = "https://wiki-mcp.kinic.xyz/hub/mcp";
export const PUBLIC_MCP_URL = "https://wiki-mcp.kinic.xyz/mcp";

const DOMAIN_LABELS: Record<string, string> = {
  "llm-api": "LLM API & MCP",
  security: "Security & OWASP",
  privacy: "Privacy & Data Law",
  "tax-jp": "Japan Tax & Freelance",
  legal: "Legal & Compliance",
  web3: "Web3 & ICP",
  dev: "Developer Docs"
};

const DOMAIN_SAMPLES: Record<string, string[]> = {
  privacy: ["EU GDPR breach notification deadline", "Japan APPI cross-border data transfer rules", "Consent requirements comparison"],
  "tax-jp": ["令和7年改正の基礎控除（所得250万円はいくら？）", "2026年10月以降のインボイス経過措置と3割特例", "フリーランス法の60日支払・30日前解除予告"],
  "llm-api": ["MCP Streamable HTTP transport rules", "Tool outputSchema and structuredContent", "Latest API rate limits and breaking changes"],
  security: ["JWT and OAuth token validation checklist", "SSRF and auth bypass prevention", "PR security review checklist"]
};

export const formatDomainLabel = (domain: string | null): string =>
  domain ? (DOMAIN_LABELS[domain.toLowerCase()] ?? domain) : "General";

export function buildMcpConnectSnippets(options: { hubUrl?: string; databaseId?: string; datasetName?: string } = {}): McpConnectSnippet[] {
  const url = options.hubUrl ?? PUBLIC_HUB_MCP_URL;
  const hint = options.databaseId ? ` (prefer database_id: ${options.databaseId})` : "";
  return [
    { id: "claude-code", label: "Claude Code", description: `Connect Kinic Knowledge Hub once with auto-routing${hint}.`, code: `claude mcp add --transport http kinic-hub ${url}` },
    { id: "cursor", label: "Cursor", description: "Add to .cursor/mcp.json to enable automatic dataset routing.", code: JSON.stringify({ mcpServers: { "kinic-hub": { url } } }, null, 2) },
    { id: "claude-desktop", label: "Claude Desktop", description: "Add to claude_desktop_config.json or Settings → Connectors.", code: JSON.stringify({ mcpServers: { "kinic-hub": { command: "npx", args: ["-y", "mcp-remote", url] } } }, null, 2) },
    { id: "codex", label: "Codex CLI", description: "Register Kinic Hub as an HTTP MCP server in Codex CLI.", code: `codex mcp add kinic-hub --url ${url}` }
  ];
}

export const defaultSampleQueriesForDataset = (domain: string | null, name: string): string[] =>
  (domain && DOMAIN_SAMPLES[domain.toLowerCase()]) || [`Key rules in ${name}`, "Primary sources and edge cases", "Overview and recommended workflow"];
