import { createFileRoute } from "@tanstack/react-router";
import SkillsDocsPage from "@/app/docs/skills/page";
import { routeHead } from "@/lib/route-head";

export const Route = createFileRoute("/docs/skills/")({
  head: () => routeHead("Kinic Wiki Skills Docs", "Reusable agent workflow skills for querying, editing, MCP recall, ingesting sources, linting, and maintaining Kinic Wiki databases."),
  component: SkillsDocsPage
});
