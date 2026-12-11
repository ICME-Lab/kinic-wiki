import { createFileRoute } from "@tanstack/react-router";
import ClipperPage from "@/app/docs/clipper/page";
import { routeHead } from "@/lib/route-head";

export const Route = createFileRoute("/docs/clipper")({
  head: () => routeHead("Kinic Wiki Clipper", "Save ChatGPT, Claude, and Gemini conversations or web pages to Kinic Wiki, recall notes in ChatGPT, and access Kinic Vault from Chrome."),
  component: ClipperPage
});
