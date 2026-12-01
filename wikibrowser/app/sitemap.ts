// Where: wikibrowser/app/sitemap.ts
// What: Expose public discovery URLs for search engines.
// Why: Crawlers need explicit entry points before they can follow server-rendered wiki node links.

import { publicDatabasePath } from "@/lib/share-links";

const SITE_ORIGIN = "https://wiki.kinic.xyz";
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
  "/docs/skills/context-pack",
  "/docs/skills/registry",
  "/explore",
  "/marketplace",
  "/privacy-policy",
  "/support"
];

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
    const databaseEntries = databases
      .filter((database) => database.status === "active")
      .map((database) => sitemapEntry(publicDatabasePath(database.databaseId), now, "daily"));
    return [...staticEntries, ...databaseEntries];
  } catch {
    return staticEntries;
  }
}

export type SitemapEntry = { url: string; lastModified: Date; changeFrequency: "daily" | "weekly"; priority: number };

function sitemapEntry(path: string, lastModified: Date, changeFrequency: "daily" | "weekly"): SitemapEntry {
  return {
    url: new URL(path, SITE_ORIGIN).toString(),
    lastModified,
    changeFrequency,
    priority: path === "/" ? 1 : 0.7
  };
}
