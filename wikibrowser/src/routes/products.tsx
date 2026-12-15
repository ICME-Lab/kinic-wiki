import { createFileRoute } from "@tanstack/react-router";
import ProductsPage from "@/app/products-page";
import { buildProductsLandingJsonLd, PRODUCTS_PAGE_DESCRIPTION, serializeJsonLd, SITE_ORIGIN } from "@/lib/public-hub";
import { routeHead } from "@/lib/route-head";

const title = "Kinic Products & Ecosystem — Wiki, Vault, iOS, Clipper, MCP & CLI";
const canonicalUrl = `${SITE_ORIGIN}/products`;

export const Route = createFileRoute("/products")({
  head: () => {
    const baseHead = routeHead(title, PRODUCTS_PAGE_DESCRIPTION);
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
