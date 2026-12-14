import { Principal } from "@icp-sdk/core/principal";

const ARCHITECTURE_PATH = "/.well-known/ic-architecture";
const DERIVATION_ORIGIN_PATH = "/.well-known/ii-derivation-origin";
const MCP_DISCOVERY_PATH = "/.well-known/mcp.json";

export function buildMcpDiscoveryManifest() {
  return {
    version: "1.0",
    name: "Kinic Wiki",
    description:
      "User-owned, portable AI memory in editable Markdown and free curated Public Knowledge Hub grounded in official sources.",
    websiteUrl: "https://wiki.kinic.xyz",
    documentationUrl: "https://wiki.kinic.xyz/docs/connect",
    llmsTxtUrl: "https://wiki.kinic.xyz/llms.txt",
    servers: [
      {
        id: "io.github.ICME-Lab/kinic-wiki-hub",
        name: "kinic-hub",
        title: "Kinic Wiki Public Knowledge Hub",
        url: "https://wiki-mcp.kinic.xyz/hub/mcp",
        transport: "streamable-http",
        authentication: "none",
        readOnly: true,
        description:
          "Free, zero-auth MCP hub routing questions across curated EU/US/Japan law & tax, App Store/Play review, Stripe payments, OWASP security, Cloudflare Workers, MCP/OAuth 2.1, and ICP reference packs grounded in official sources."
      },
      {
        id: "kinic-wiki-public",
        name: "kinic-wiki-public",
        title: "Kinic Wiki Public Database MCP",
        url: "https://wiki-mcp.kinic.xyz/mcp",
        transport: "streamable-http",
        authentication: "none",
        readOnly: true,
        description: "Anonymous read-only MCP access to any public Kinic Wiki database by database_id."
      },
      {
        id: "kinic-wiki-private",
        name: "kinic-wiki-private",
        title: "Kinic Wiki Private Memory MCP",
        url: "https://wiki-private-mcp.kinic.xyz/mcp",
        transport: "streamable-http",
        authentication: "oauth2",
        readOnly: false,
        description:
          "OAuth-authenticated access to personal AI memory, Knowledge/Skills/Sessions stores, and team wiki backed by Internet Identity. Writes require Actions & questions consent and a writable database role."
      }
    ],
    cli: {
      npmPackage: "kinic-vfs-cli",
      installCommand: "npm install -g kinic-vfs-cli",
      documentationUrl: "https://wiki.kinic.xyz/docs/cli"
    }
  };
}

/**
 * Serve discovery before redirects, HTML and page caching. Deploy the canister's
 * get_api_doc query before publishing this manifest. Publishing opts the app into
 * ICP MCP and its operator terms; removing the manifest stops new calls once observed.
 */
export function serviceDiscoveryResponse(
  request: Request,
  canisterId: unknown,
  deploymentEnv?: unknown
): Response | null {
  const path = new URL(request.url).pathname;
  if (path !== ARCHITECTURE_PATH && path !== DERIVATION_ORIGIN_PATH && path !== MCP_DISCOVERY_PATH) {
    return null;
  }
  const headers = { "cache-control": "no-store" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, allow: "GET, HEAD" } });
  }

  if (path === MCP_DISCOVERY_PATH) {
    const isStaging = deploymentEnv === "staging";
    const body = JSON.stringify(buildMcpDiscoveryManifest());
    return new Response(request.method === "HEAD" ? null : body, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": isStaging ? "no-store" : "public, max-age=3600, s-maxage=3600",
        "access-control-allow-origin": "*"
      }
    });
  }

  if (!isCanisterId(canisterId)) {
    return new Response(request.method === "HEAD" ? null : JSON.stringify({ error: "discovery_not_configured" }), {
      status: 503, headers: { ...headers, "content-type": "application/json" }
    });
  }

  const architecture = path === ARCHITECTURE_PATH;
  const body = architecture
    ? JSON.stringify({ version: "1.0.0", canisters: [{
      id: canisterId, name: "wiki", role: "backend", description: "Kinic Wiki content API; call get_api_doc() first."
    }] })
    // Match the browser's reachable II origin: ic0.app can reject this canister
    // with client_domain_canister_mismatch, preventing alternative-origin checks.
    // II normalizes icp0.io to the existing ic0.app principal seed.
    // Before release, verify the same II identity/account has the same principal through
    // the browser, Private MCP and ICP MCP. Do not change ACLs to mask a mismatch.
    : `https://${canisterId}.icp0.io\n`;
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { ...headers, "content-type": architecture ? "application/json" : "text/plain; charset=utf-8" }
  });
}

function isCanisterId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const principal = Principal.fromText(value);
    const bytes = principal.toUint8Array();
    // Canister IDs are nonempty opaque principals; reject identities and management.
    return principal.toText() === value && bytes.length > 0 && bytes[bytes.length - 1] === 1;
  } catch {
    return false;
  }
}
