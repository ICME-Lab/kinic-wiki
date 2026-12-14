// Where: wikibrowser/app/db/[databaseId]/[[...segments]]/page.tsx
// What: Server-render public wiki node content and page-level metadata.
// Why: Crawlers and OGP consumers cannot see VFS content fetched only by the client WikiBrowser shell.

import { canonicalDatabaseId, hrefForPath } from "@/lib/paths";
import { buildWikiDatabaseJsonLd, PUBLIC_HUB_MCP_URL, serializeJsonLd, SITE_ORIGIN } from "@/lib/public-hub";
import { databaseRouteBase } from "@/lib/share-links";
import type { ChildNode } from "@/lib/types";
import { fetchPublicSeoPayload } from "@/lib/public-seo-http";
import {
  extractInternalSeoWikiLinks,
  wikiSeoNodeSummary,
  wikiSeoRouteFromSegments,
  type WikiSeoInternalLink,
  type WikiSeoNodeSummary
} from "@/lib/wiki-seo";

type WikiDatabasePageProps = {
  params: Promise<{
    databaseId: string;
    segments?: string[];
  }>;
};

const MAX_SEO_CHILDREN = 100;
const MAX_SEO_RELATED_LINKS = 40;

export async function generateMetadata({ params }: WikiDatabasePageProps): Promise<Record<string, unknown>> {
  const { databaseId, segments } = await params;
  const data = await loadWikiDatabasePageData(databaseId, segments);
  const { canisterId, databaseId: canonicalId, route, summary } = data;
  const { title, description } = summary;
  const canonicalPath = route.indexable ? hrefForPath(canisterId, canonicalId, route.nodePath) : databaseRouteBase(canonicalId);
  const canonical = new URL(canonicalPath, SITE_ORIGIN).toString();
  const imageBase = databaseRouteBase(canonicalId);
  const ogImageUrl = new URL(`${imageBase}/opengraph-image`, SITE_ORIGIN).toString();
  const twitterImageUrl = new URL(`${imageBase}/twitter-image`, SITE_ORIGIN).toString();
  const imageAlt = `${title} link preview`;
  return {
    title,
    description,
    alternates: {
      canonical
    },
    robots: route.indexable ? undefined : {
      index: false,
      follow: true
    },
    openGraph: {
      title,
      description,
      siteName: "Kinic Wiki",
      type: "article",
      url: canonical,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: imageAlt
        }
      ]
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [
        {
          url: twitterImageUrl,
          alt: imageAlt
        }
      ]
    }
  };
}

export default async function WikiDatabasePage({ params }: WikiDatabasePageProps) {
  const { databaseId, segments } = await params;
  const data = await loadWikiDatabasePageData(databaseId, segments);
  return <WikiDatabaseDocument data={data} />;
}

export type WikiDatabasePageData = {
  canisterId: string;
  databaseId: string;
  route: ReturnType<typeof wikiSeoRouteFromSegments>;
  summary: WikiSeoNodeSummary;
  hasContent: boolean;
  children: Pick<ChildNode, "path" | "name">[];
  childrenTruncated: boolean;
  relatedLinks: WikiSeoInternalLink[];
};

export async function loadWikiDatabasePageData(databaseId: string, segments?: string[]): Promise<WikiDatabasePageData> {
  const canonicalId = canonicalDatabaseId(databaseId);
  const route = wikiSeoRouteFromSegments(segments);
  const canisterId = import.meta.env.VITE_KINIC_WIKI_CANISTER_ID ?? "";
  const payload = route.indexable ? await fetchPublicSeoPayload(canisterId, canonicalId, route.nodePath) : null;
  const renderNode = payload?.node ?? null;
  const summary = route.indexable
    ? wikiSeoNodeSummary(payload?.database ?? null, route.nodePath, renderNode, payload?.children ?? [], canonicalId)
    : { title: `Kinic Wiki: ${canonicalId}`, description: "Use the Kinic Wiki browser tools for search, graph, and help views.", textExcerpt: "" };
  const relatedLinks =
    route.indexable && renderNode
      ? extractInternalSeoWikiLinks(renderNode.content, route.nodePath, MAX_SEO_RELATED_LINKS)
      : [];
  // Serialize only the excerpt and visible links, never the complete VFS document.
  return {
    canisterId, databaseId: canonicalId, route, summary,
    hasContent: payload?.hasContent ?? false,
    children: (payload?.children ?? []).slice(0, MAX_SEO_CHILDREN).map(({ path, name }) => ({ path, name })),
    childrenTruncated: payload?.childrenTruncated ?? false,
    relatedLinks
  };
}

export function WikiDatabaseDocument({ data }: { data: WikiDatabasePageData }) {
  const { canisterId, databaseId: canonicalId, route, summary, children, childrenTruncated, relatedLinks } = data;
  if (!route.indexable || !data.hasContent) return null;
  return (
    <article className="wiki-seo-document markdown-body bg-canvas px-6 py-8 text-ink">
      <header className="mx-auto max-w-3xl border-b border-line pb-6">
        <p className="mb-2 font-mono text-xs text-muted">{route.nodePath}</p>
        <h1>{summary.title}</h1>
        <p className="mt-3 text-base leading-7 text-muted">{summary.description}</p>
      </header>
      <div className="mx-auto max-w-3xl">
        {summary.textExcerpt ? <p className="whitespace-pre-wrap break-words">{summary.textExcerpt}</p> : null}
        {relatedLinks.length > 0 ? (
          <nav aria-label="Linked wiki pages" className="mt-8 border-t border-line pt-6">
            <h2>Linked wiki pages</h2>
            <ul>
              {relatedLinks.map((link) => (
                <li key={link.path}>
                  <a href={hrefForPath(canisterId, canonicalId, link.path)}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {children.length > 0 ? (
          <nav aria-label="Folder contents" className="mt-8 border-t border-line pt-6">
            <h2>Folder contents</h2>
            <ul>
              {children.map((child) => (
                <li key={child.path}>
                  <a href={hrefForPath(canisterId, canonicalId, child.path)}>{child.name}</a>
                </li>
              ))}
            </ul>
            {childrenTruncated ? <p>Showing the first {children.length} entries. Open this folder in the Wiki browser to see all entries.</p> : null}
          </nav>
        ) : null}
        <aside className="mt-10 rounded-xl border border-line bg-paper p-5">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-accentText">Connect via Free MCP</p>
          <p className="mt-2 text-sm leading-6 text-muted">
            Query this public Knowledge Hub directly from Claude Code, Cursor, or Codex with zero auth at{" "}
            <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-ink">{PUBLIC_HUB_MCP_URL}</code>.
          </p>
          <p className="mt-3 text-sm">
            <a className="font-semibold text-accentText underline underline-offset-4" href="/#knowledge-hub">
              1-click MCP setup &amp; live demo →
            </a>
          </p>
        </aside>
      </div>
    </article>
  );
}

export function wikiDatabaseHead(data: WikiDatabasePageData) {
  const { canisterId, databaseId, route, summary } = data;
  const { title, description } = summary;
  const canonicalPath = route.indexable ? hrefForPath(canisterId, databaseId, route.nodePath) : databaseRouteBase(databaseId);
  const canonicalUrl = new URL(canonicalPath, SITE_ORIGIN).toString();
  const ogImageUrl = new URL(`${databaseRouteBase(databaseId)}/opengraph-image`, SITE_ORIGIN).toString();
  const twitterImageUrl = new URL(`${databaseRouteBase(databaseId)}/twitter-image`, SITE_ORIGIN).toString();
  const scripts = route.indexable && data.hasContent
    ? [
        {
          type: "application/ld+json",
          children: serializeJsonLd(
            buildWikiDatabaseJsonLd({
              databaseId,
              nodePath: route.nodePath,
              title,
              description,
              canonicalPath
            })
          )
        }
      ]
    : [];
  return {
    meta: [
      { title },
      { name: "description", content: description },
      ...(!route.indexable ? [{ name: "robots", content: "noindex,follow" }] : []),
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: canonicalUrl },
      { property: "og:image", content: ogImageUrl },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: twitterImageUrl }
    ],
    links: [
      { rel: "canonical", href: canonicalUrl },
      ...(route.indexable && data.hasContent
        ? [{ rel: "alternate", type: "text/markdown", href: `${canonicalUrl}?format=md` }]
        : [])
    ],
    scripts
  };
}
