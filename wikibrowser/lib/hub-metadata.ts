// Where: wikibrowser/lib/hub-metadata.ts
// What: Client-side parser for Knowledge Hub dataset metadata and 1-click MCP connection snippets.
// Why: Shared between /explore, dataset cards, and Connect-to-AI panels without requiring canister schema changes.

export type HubDatasetMetadata = {
  isHubDataset: boolean;
  domain: string | null;
  jurisdictions: string[];
  source: string | null;
  lastSyncedAt: string | null;
  cadence: string | null;
  plainTags: string[];
  whenToUse: string | null;
  whenNotToUse: string | null;
};

export type McpClientKind = "claude-code" | "claude-desktop" | "cursor" | "codex";

export type McpConnectSnippet = {
  id: McpClientKind;
  label: string;
  description: string;
  code: string;
};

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

function parseTags(tagsJson: string): string[] {
  try {
    const decoded: unknown = JSON.parse(tagsJson);
    if (Array.isArray(decoded)) {
      return decoded
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim());
    }
  } catch {
    return [];
  }
  return [];
}

function extractLabeledLine(text: string | null | undefined, label: string): string | null {
  if (!text) return null;
  const regex = new RegExp(`(?:^|\\n)\\s*${label}\\s*:\\s*([^\\n]+)`, "i");
  const match = text.match(regex);
  return match?.[1]?.trim() || null;
}

export function parseHubDatasetMetadata(tagsJson: string, llmSummary?: string | null): HubDatasetMetadata {
  const tags = parseTags(tagsJson);
  let isHubDataset = false;
  let domain: string | null = null;
  const jurisdictions: string[] = [];
  let source: string | null = null;
  let lastSyncedAt: string | null = null;
  let cadence: string | null = null;
  const plainTags: string[] = [];

  for (const tag of tags) {
    const lower = tag.toLowerCase();
    if (lower === "hub:dataset") {
      isHubDataset = true;
    } else if (lower.startsWith("domain:") && tag.length > 7) {
      domain = tag.slice(7).trim().toLowerCase();
    } else if (lower.startsWith("jurisdiction:") && tag.length > 13) {
      jurisdictions.push(tag.slice(13).trim().toLowerCase());
    } else if (lower.startsWith("source:") && tag.length > 7) {
      source = tag.slice(7).trim();
    } else if (lower.startsWith("synced:") && tag.length > 7) {
      lastSyncedAt = tag.slice(7).trim();
    } else if (lower.startsWith("cadence:") && tag.length > 8) {
      cadence = tag.slice(8).trim().toLowerCase();
    } else {
      plainTags.push(tag);
    }
  }

  return {
    isHubDataset,
    domain,
    jurisdictions,
    source,
    lastSyncedAt,
    cadence,
    plainTags,
    whenToUse: extractLabeledLine(llmSummary, "when to use"),
    whenNotToUse: extractLabeledLine(llmSummary, "when not to use")
  };
}

export function formatDomainLabel(domain: string | null): string {
  if (!domain) return "General";
  return DOMAIN_LABELS[domain.toLowerCase()] ?? domain;
}

export function buildMcpConnectSnippets(options: { hubUrl?: string; databaseId?: string; datasetName?: string } = {}): McpConnectSnippet[] {
  const url = options.hubUrl ?? PUBLIC_HUB_MCP_URL;
  const hint = options.databaseId
    ? ` (prefer database_id: ${options.databaseId})`
    : "";

  return [
    {
      id: "claude-code",
      label: "Claude Code",
      description: `Run once in your terminal to connect Kinic Knowledge Hub with auto-routing${hint}.`,
      code: `claude mcp add --transport http kinic-hub ${url}`
    },
    {
      id: "cursor",
      label: "Cursor",
      description: "Add to .cursor/mcp.json to let Cursor automatically route questions to relevant datasets.",
      code: JSON.stringify(
        {
          mcpServers: {
            "kinic-hub": {
              url
            }
          }
        },
        null,
        2
      )
    },
    {
      id: "claude-desktop",
      label: "Claude Desktop",
      description: "Add to claude_desktop_config.json or Settings → Connectors using this remote MCP URL.",
      code: JSON.stringify(
        {
          mcpServers: {
            "kinic-hub": {
              command: "npx",
              args: ["-y", "mcp-remote", url]
            }
          }
        },
        null,
        2
      )
    },
    {
      id: "codex",
      label: "Codex CLI",
      description: "Register Kinic Hub as an HTTP MCP server in Codex CLI.",
      code: `codex mcp add kinic-hub --url ${url}`
    }
  ];
}

export function defaultSampleQueriesForDataset(domain: string | null, name: string): string[] {
  switch (domain?.toLowerCase()) {
    case "privacy":
      return [
        "EU GDPR breach notification deadline",
        "Japan APPI cross-border data transfer rules",
        "Consent requirements comparison"
      ];
    case "tax-jp":
      return [
        "インボイス制度の登録番号と記載要件",
        "青色申告とフリーランス新法の注意点",
        "2割特例の適用条件"
      ];
    case "llm-api":
      return [
        "MCP Streamable HTTP transport rules",
        "Tool outputSchema and structuredContent",
        "Latest API rate limits and breaking changes"
      ];
    case "security":
      return [
        "JWT and OAuth token validation checklist",
        "SSRF and auth bypass prevention",
        "PR security review checklist"
      ];
    default:
      return [
        `Key rules in ${name}`,
        `Primary sources and edge cases`,
        `Overview and recommended workflow`
      ];
  }
}
