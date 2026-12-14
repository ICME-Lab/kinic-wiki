import { createFileRoute } from "@tanstack/react-router";
import HomePage, { metadata } from "@/app/page";
import { buildLandingJsonLd, serializeJsonLd, SITE_ORIGIN } from "@/lib/public-hub";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: metadataToTags(metadata),
    links: [{ rel: "canonical", href: SITE_ORIGIN }],
    scripts: [
      {
        type: "application/ld+json",
        children: serializeJsonLd(buildLandingJsonLd())
      }
    ]
  }),
  component: HomePage
});

function metadataToTags(value: Record<string, unknown>) {
  const title = String(value.title ?? "Kinic Wiki");
  const description = String(value.description ?? "");
  const ogImages = (value.openGraph as { images?: Array<{ alt?: string }> } | undefined)?.images;
  const imageAlt = typeof ogImages?.[0]?.alt === "string" ? ogImages[0].alt : "";
  return [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Kinic Wiki" },
    { property: "og:url", content: SITE_ORIGIN },
    { property: "og:image", content: `${SITE_ORIGIN}/opengraph-image.png` },
    ...(imageAlt ? [{ property: "og:image:alt", content: imageAlt }] : []),
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: `${SITE_ORIGIN}/twitter-image.png` },
    ...(imageAlt ? [{ name: "twitter:image:alt", content: imageAlt }] : [])
  ];
}
