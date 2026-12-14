// Where: wikibrowser/app/sitemap.ts
// What: Expose public discovery URLs (static pages, all active public DB roots, and curated Hub topic pages) for search engines.
// Why: Crawlers need explicit entry points for both DB roots and curated /Knowledge topic articles without slowing down sitemap responses.

import { hrefForPath } from "@/lib/paths";
import { extractKnowledgePathsFromIndex, isCuratedHubDatabaseId, SITE_ORIGIN } from "@/lib/public-hub";
import { fetchPublicSeoPayloadWithStatus, type PublicSeoPayload } from "@/lib/public-seo-http";
import { isRoutableDatabaseId, publicDatabasePath } from "@/lib/share-links";

const STATIC_PATHS = [
  "/",
  "/llms.txt",
  "/products",
  "/vault",
  "/ios",
  "/docs",
  "/docs/connect",
  "/docs/ios",
  "/docs/clipper",
  "/docs/cli",
  "/docs/canister-api",
  "/docs/skills",
  "/docs/skills/query",
  "/docs/skills/edit",
  "/docs/skills/mcp",
  "/docs/skills/ingest",
  "/docs/skills/lint",
  "/docs/skills/maintain",
  "/marketplace",
  "/privacy-policy",
  "/support"
];

const MAX_SITEMAP_INDEX_FETCHES = 40;
const MAX_SITEMAP_TOPIC_URLS = 500;
const SITEMAP_INDEX_BUDGET_MS = 4_000;

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<SitemapEntry[]> {
  const { entries } = await sitemapWithStatus();
  return entries;
}

export async function sitemapWithStatus(): Promise<{ entries: SitemapEntry[]; degraded: boolean }> {
  const now = new Date();
  const staticEntries = STATIC_PATHS.map((path) => sitemapEntry(path, now, "weekly"));
  const canisterId = import.meta.env.VITE_KINIC_WIKI_CANISTER_ID ?? "";
  if (!canisterId) return { entries: staticEntries, degraded: false };
  try {
    // The router imports this handler for every request. Load the SDK only when
    // the sitemap itself is requested, not when serving an article's SEO HTML.
    const { listDatabasesPublic } = await import("@/lib/vfs-client");
    const databases = await listDatabasesPublic(canisterId);
    const activeDatabases = databases.filter(
      (database) => database.status === "active" && isRoutableDatabaseId(database.databaseId)
    );

    // Always include every active database root URL in the sitemap.
    const databaseEntries = activeDatabases.map((database) =>
      sitemapEntry(publicDatabasePath(database.databaseId), now, "daily", 0.8)
    );

    // Expand /Knowledge/index.md only for operator-curated Hub datasets (up to MAX_SITEMAP_INDEX_FETCHES)
    // with a hard AbortController budget so slow gateway calls are cancelled promptly.
    const indexedDatabases = activeDatabases
      .filter((database) => isCuratedHubDatabaseId(database.databaseId))
      .slice(0, MAX_SITEMAP_INDEX_FETCHES);
    const resolvedPayloads: Array<PublicSeoPayload | null> = Array.from({ length: indexedDatabases.length }, () => null);
    let degraded = false;
    const budgetController = new AbortController();
    await new Promise<void>((resolve) => {
      if (indexedDatabases.length === 0) {
        resolve();
        return;
      }
      let settled = 0;
      let done = false;
      const finish = (timedOut: boolean) => {
        if (done) return;
        done = true;
        if (timedOut) {
          degraded = true;
          budgetController.abort();
        }
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => finish(true), SITEMAP_INDEX_BUDGET_MS);
      indexedDatabases.forEach((database, index) => {
        fetchPublicSeoPayloadWithStatus(canisterId, database.databaseId, "/Knowledge/index.md", budgetController.signal)
          .then((result) => {
            if (result.status === "ok") {
              resolvedPayloads[index] = result.payload;
            } else if (result.status === "error") {
              degraded = true;
            }
          })
          .catch(() => {
            degraded = true;
          })
          .finally(() => {
            settled += 1;
            if (settled === indexedDatabases.length) finish(false);
          });
      });
    });

    const seen = new Set<string>([...staticEntries, ...databaseEntries].map((entry) => entry.url));
    const topicEntries: SitemapEntry[] = [];
    for (let i = 0; i < indexedDatabases.length; i += 1) {
      if (topicEntries.length >= MAX_SITEMAP_TOPIC_URLS) break;
      const database = indexedDatabases[i];
      const indexContent = resolvedPayloads[i]?.node?.content;
      if (!database || !indexContent) continue;
      for (const nodePath of extractKnowledgePathsFromIndex(indexContent)) {
        const entry = sitemapEntry(hrefForPath(canisterId, database.databaseId, nodePath), now, "weekly", 0.7);
        if (seen.has(entry.url)) continue;
        seen.add(entry.url);
        topicEntries.push(entry);
        if (topicEntries.length >= MAX_SITEMAP_TOPIC_URLS) break;
      }
    }

    return { entries: [...staticEntries, ...databaseEntries, ...topicEntries], degraded };
  } catch {
    return { entries: staticEntries, degraded: true };
  }
}

export type SitemapEntry = { url: string; lastModified: Date; changeFrequency: "daily" | "weekly"; priority: number };

function sitemapEntry(
  path: string,
  lastModified: Date,
  changeFrequency: "daily" | "weekly",
  priority = path === "/" ? 1 : 0.7
): SitemapEntry {
  return {
    url: new URL(path, SITE_ORIGIN).toString(),
    lastModified,
    changeFrequency,
    priority
  };
}
