import { createFileRoute } from "@tanstack/react-router";
import ExplorePage from "@/app/explore/page";
import { routeHead } from "@/lib/route-head";

export const Route = createFileRoute("/explore")({
  head: () =>
    routeHead(
      "Explore Kinic Knowledge Hub",
      "Discover public and Marketplace AI datasets with verified sources, test them in your browser, and connect one auto-routing MCP endpoint."
    ),
  component: ExplorePage
});
