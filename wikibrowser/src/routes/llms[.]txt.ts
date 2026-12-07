// Where: wikibrowser/src/routes/llms[.]txt.ts
// What: Serve /llms.txt for AI crawlers, coding agents, and LLM discovery.
// Why: Give AI agents a canonical machine-readable entrypoint to the free public Knowledge Hub MCP and all active public datasets.

import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { formatLlmsTxt, type LlmsDatabaseItem } from "@/lib/public-hub";

export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: async () => {
        if (env.KINIC_DEPLOYMENT_ENV === "staging") {
          return new Response("# Kinic Wiki (Staging)\n\nStaging environment is not indexed.\n", {
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store"
            }
          });
        }

        let databases: LlmsDatabaseItem[] = [];
        let fetchFailed = false;
        const canisterId = import.meta.env.VITE_KINIC_WIKI_CANISTER_ID ?? "";
        if (canisterId) {
          try {
            const { listDatabasesPublic } = await import("@/lib/vfs-client");
            const rows = await listDatabasesPublic(canisterId);
            databases = rows.map((row) => ({
              databaseId: row.databaseId,
              name: row.metadata.name || row.name,
              description: row.metadata.description || row.metadata.llmSummary || "",
              status: row.status
            }));
          } catch {
            databases = [];
            fetchFailed = true;
          }
        }

        return new Response(formatLlmsTxt(databases), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": fetchFailed ? "no-store" : "public, max-age=3600"
          }
        });
      }
    }
  }
});
