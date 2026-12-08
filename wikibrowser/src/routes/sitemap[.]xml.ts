import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { sitemapWithStatus } from "@/app/sitemap";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const isStaging = env.KINIC_DEPLOYMENT_ENV === "staging";
        const result = isStaging ? { entries: [], degraded: true } : await sitemapWithStatus();
        const entries = env.KINIC_DEPLOYMENT_ENV === "staging" ? [] : result.entries;
        const body = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<url><loc>${escapeXml(entry.url)}</loc><lastmod>${entry.lastModified.toISOString()}</lastmod><changefreq>${entry.changeFrequency}</changefreq><priority>${entry.priority}</priority></url>`).join("")}</urlset>`;
        const cacheControl = isStaging
          ? "no-store"
          : result.degraded
            ? "public, max-age=60, s-maxage=60"
            : "public, max-age=300, s-maxage=300";
        return new Response(body, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": cacheControl
          }
        });
      }
    }
  }
});

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
