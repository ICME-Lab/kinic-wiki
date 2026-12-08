// Where: wikibrowser/src/routes/llms[.]txt.ts
// What: Serve /llms.txt for AI crawlers, coding agents, and LLM discovery.
// Why: Give AI agents a canonical machine-readable entrypoint to the free public Knowledge Hub MCP and curated Hub datasets.

import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { formatLlmsTxt, type LlmsDatabaseItem } from "@/lib/public-hub";

const LLMS_FETCH_TIMEOUT_MS = 5_000;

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
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const { listDatabasesPublic } = await import("@/lib/vfs-client");
            const rows = await Promise.race([
              listDatabasesPublic(canisterId),
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error("llms.txt canister timeout")), LLMS_FETCH_TIMEOUT_MS);
              })
            ]);
            databases = rows.map((row) => ({
              databaseId: row.databaseId,
              name: row.metadata.name || row.name,
              description: row.metadata.description || row.metadata.llmSummary || "",
              status: row.status,
              tagsJson: row.metadata.tagsJson
            }));
          } catch {
            databases = [];
            fetchFailed = true;
          } finally {
            clearTimeout(timer);
          }
        }

        return new Response(formatLlmsTxt(databases, undefined, { curatedOnly: true }), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": fetchFailed ? "no-store" : "public, max-age=3600, s-maxage=3600"
          }
        });
      }
    }
  }
});
