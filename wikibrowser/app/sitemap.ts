// Where: wikibrowser/app/sitemap.ts
// What: Expose public discovery URLs (static pages, active public DBs, and indexed Knowledge topic pages) for search engines.
// Why: Crawlers need explicit entry points for both DB roots and high-value /Knowledge topic articles.

import { hrefForPath } from "@/lib/paths";
import { extractKnowledgePathsFromIndex, SITE_ORIGIN } from "@/lib/public-hub";
import { fetchPublicSeoPayload } from "@/lib/public-seo-http";
import { publicDatabasePath } from "@/lib/share-links";

const STATIC_PATHS = [
  "/",
  "/ios",
  "/docs",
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
  "/marketplace",
  "/privacy-policy",
  "/support"
];

const MAX_SITEMAP_DATABASES = 40;
const MAX_SITEMAP_TOPIC_URLS = 500;

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<SitemapEntry[]> {
  const now = new Date();
  const staticEntries = STATIC_PATHS.map((path) => sitemapEntry(path, now, "weekly"));
  const canisterId = import.meta.env.VITE_KINIC_WIKI_CANISTER_ID ?? "";
  if (!canisterId) return staticEntries;
  try {
    // The router imports this handler for every request. Load the SDK only when
    // the sitemap itself is requested, not when serving an article's SEO HTML.
    const { listDatabasesPublic } = await import("@/lib/vfs-client");
    const databases = await listDatabasesPublic(canisterId);
    const activeDatabases = databases
      .filter((database) => database.status === "active")
      .slice(0, MAX_SITEMAP_DATABASES);

    const databaseEntries = activeDatabases.map((database) =>
      sitemapEntry(publicDatabasePath(database.databaseId), now, "daily", 0.8)
    );

    // Fetch each active DB's /Knowledge/index.md via the lightweight HTTP SEO gateway
    // so Google & AI search crawlers discover individual topic pages directly.
    const indexPayloads = await Promise.allSettled(
      activeDatabases.map((database) => fetchPublicSeoPayload(canisterId, database.databaseId, "/Knowledge/index.md"))
    );
    const seen = new Set<string>([...staticEntries, ...databaseEntries].map((entry) => entry.url));
    const topicEntries: SitemapEntry[] = [];
    for (let i = 0; i < activeDatabases.length; i += 1) {
      if (topicEntries.length >= MAX_SITEMAP_TOPIC_URLS) break;
      const result = indexPayloads[i];
      const database = activeDatabases[i];
      if (!result || result.status !== "fulfilled" || !database) continue;
      const indexContent = result.value?.node?.content;
      if (!indexContent) continue;
      for (const nodePath of extractKnowledgePathsFromIndex(indexContent)) {
        const entry = sitemapEntry(hrefForPath(canisterId, database.databaseId, nodePath), now, "weekly", 0.7);
        if (seen.has(entry.url)) continue;
        seen.add(entry.url);
        topicEntries.push(entry);
        if (topicEntries.length >= MAX_SITEMAP_TOPIC_URLS) break;
      }
    }

    return [...staticEntries, ...databaseEntries, ...topicEntries];
  } catch {
    return staticEntries;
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
