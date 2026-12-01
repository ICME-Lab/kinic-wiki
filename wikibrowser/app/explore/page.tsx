import { Suspense } from "react";
import { ExploreClient } from "./explore-client";

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-paper" />}>
      <ExploreClient canisterId={import.meta.env.VITE_KINIC_WIKI_CANISTER_ID || ""} />
    </Suspense>
  );
}
