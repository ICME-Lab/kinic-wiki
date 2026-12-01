import { Suspense } from "react";
import { ExploreClient } from "./explore-client";

export const metadata: Record<string, unknown> = {
  title: "Explore Kinic Knowledge Hub",
  description: "Discover public and Marketplace AI datasets with verified sources, test them in your browser, and connect one auto-routing MCP endpoint."
};

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-paper" />}>
      <ExploreClient canisterId={import.meta.env.VITE_KINIC_WIKI_CANISTER_ID || ""} />
    </Suspense>
  );
}
