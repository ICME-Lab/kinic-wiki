import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { sitemapWithStatus } from "@/app/sitemap";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const result = env.KINIC_DEPLOYMENT_ENV === "staging" ? { entries: [], degraded: true } : await sitemapWithStatus();
        const entries = env.KINIC_DEPLOYMENT_ENV === "staging" ? [] : result.entries;
        const body = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((entry) => `<url><loc>${escapeXml(entry.url)}</loc><lastmod>${entry.lastModified.toISOString()}</lastmod><changefreq>${entry.changeFrequency}</changefreq><priority>${entry.priority}</priority></url>`).join("")}</urlset>`;
        return new Response(body, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": result.degraded ? "no-store" : "public, max-age=3600"
          }
        });
      }
    }
  }
});

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
