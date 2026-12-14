import { createFileRoute } from "@tanstack/react-router";
import VaultPage from "@/app/vault-page";
import { buildVaultLandingJsonLd, serializeJsonLd, SITE_ORIGIN } from "@/lib/public-hub";
import { routeHead } from "@/lib/route-head";

const title = "Kinic Vault — Client-Encrypted Passwords, .env Secrets & Private Files";
const description = "Client-encrypted passwords, .env secrets, private notes, and files on authorized devices, isolated from Kinic Wiki on its own Internet Computer canister and origin.";

export const Route = createFileRoute("/vault")({
  head: () => ({
    ...routeHead(title, description),
    links: [{ rel: "canonical", href: `${SITE_ORIGIN}/vault` }],
    scripts: [
      {
        type: "application/ld+json",
        children: serializeJsonLd(buildVaultLandingJsonLd())
      }
    ]
  }),
  component: VaultPage
});
