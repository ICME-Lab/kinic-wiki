import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import robots from "@/app/robots";

export const Route = createFileRoute("/robots.txt")({ server: { handlers: { GET: () => {
  if (env.KINIC_DEPLOYMENT_ENV === "staging") {
    return new Response("User-agent: *\nDisallow: /\n", {
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
  const config = robots();
  const disallowLines = config.rules.disallow.map((path) => `Disallow: ${path}`).join("\n");
  const aiBlocks = config.aiUserAgents
    .map((agent) => `User-agent: ${agent}\nAllow: /\nAllow: /llms.txt\nAllow: /.well-known/mcp.json\n${disallowLines}`)
    .join("\n\n");
  const body = [
    `User-agent: ${config.rules.userAgent}\nAllow: ${config.rules.allow}\n${disallowLines}`,
    aiBlocks,
    `Sitemap: ${config.sitemap}\n# LLMs-Txt: ${config.llmsTxt}\n# MCP-Discovery: ${config.mcpDiscovery}\n`
  ].join("\n\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
} } } });
