import { createFileRoute } from "@tanstack/react-router";
import ProductsPage from "@/app/products-page";
import { buildProductsLandingJsonLd, serializeJsonLd, SITE_ORIGIN } from "@/lib/public-hub";
import { routeHead } from "@/lib/route-head";

const title = "Kinic Products & Ecosystem — Wiki, Vault, iOS, Clipper, MCP & CLI";
const description = "Explore Kinic Wiki, Public Knowledge Hub, Private Vault, iOS app, Chrome Clipper, Remote MCP, CLI, and Canister APIs.";
const canonicalUrl = `${SITE_ORIGIN}/products`;

export const Route = createFileRoute("/products")({
  head: () => {
    const baseHead = routeHead(title, description);
    return {
      ...baseHead,
      meta: [
        ...baseHead.meta,
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "Kinic Wiki" },
        { property: "og:url", content: canonicalUrl },
        { property: "og:image", content: `${SITE_ORIGIN}/opengraph-image.png` },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: `${SITE_ORIGIN}/twitter-image.png` }
      ],
      links: [{ rel: "canonical", href: canonicalUrl }],
      scripts: [
        {
          type: "application/ld+json",
          children: serializeJsonLd(buildProductsLandingJsonLd())
        }
      ]
    };
  },
  component: ProductsPage
});
