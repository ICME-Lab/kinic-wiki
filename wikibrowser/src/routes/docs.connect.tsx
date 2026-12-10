import { createFileRoute } from "@tanstack/react-router";
import ConnectAiDocsPage from "@/app/docs/connect/page";
import { routeHead } from "@/lib/route-head";

const title = "Connect Kinic Wiki to AI | Kinic Wiki";
const description =
  "Connect your private Kinic Wiki memory via ChatGPT & Codex (official app) or Claude Code (Private Remote MCP), or use the free Public Knowledge Hub.";

export const Route = createFileRoute("/docs/connect")({
  head: () => ({
    ...routeHead(title, description),
    links: [{ rel: "canonical", href: "https://wiki.kinic.xyz/docs/connect" }]
  }),
  component: ConnectAiDocsPage
});
