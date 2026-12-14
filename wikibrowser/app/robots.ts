// Where: wikibrowser/app/robots.ts
// What: Publish crawler access rules, explicit AI search-bot allowances, and discovery locations.
// Why: Search engines and AI grounding crawlers need an explicit policy for public Kinic Wiki pages and /llms.txt.

const SITE_ORIGIN = "https://wiki.kinic.xyz";

export const AI_SEARCH_USER_AGENTS = [
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "ClaudeBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended"
] as const;

export default function robots() {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/_next/image", "/api/", "/dashboard/", "/profile/", "/cycles/", "/metrics/"]
    },
    aiUserAgents: AI_SEARCH_USER_AGENTS,
    sitemap: new URL("/sitemap.xml", SITE_ORIGIN).toString(),
    llmsTxt: new URL("/llms.txt", SITE_ORIGIN).toString(),
    mcpDiscovery: new URL("/.well-known/mcp.json", SITE_ORIGIN).toString()
  };
}
