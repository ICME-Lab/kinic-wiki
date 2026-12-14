// Where: wikibrowser/app/products-page.tsx
// What: Public overview page showcasing the Kinic Wiki & Vault ecosystem — workspaces, apps, public reference packs, and developer tools.
// Why: Give visitors, teammates, and partners one scannable, accurate catalog showing how each product fits and where trust boundaries sit.

import { AppLink as Link } from "@/components/app-link";
import { CURATED_HUB_DATABASE_IDS, PRODUCT_CATALOG_ITEMS } from "@/lib/public-hub";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Blocks,
  Chrome,
  Cpu,
  Database,
  Globe2,
  LockKeyhole,
  Plug,
  ShieldCheck,
  Smartphone,
  Store,
  TerminalSquare
} from "lucide-react";

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";
const VAULT_ORIGIN = "https://vault.kinic.xyz";
const HUB_PACK_COUNT = CURATED_HUB_DATABASE_IDS.size;

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const navLinkBase = `inline-flex min-h-9 shrink-0 items-center rounded-full px-3 text-xs font-medium no-underline transition-colors sm:min-h-10 sm:px-3.5 sm:text-sm ${focusRing}`;
const navLink = `${navLinkBase} text-muted hover:bg-paper hover:text-ink`;
const activeNavLink = `${navLinkBase} bg-paper text-ink`;
const primaryButtonBase = `inline-flex items-center justify-center gap-2 rounded-full bg-action font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const primaryButton = `${primaryButtonBase} min-h-12 px-6 text-sm`;
const quietButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-midLine bg-white px-5 text-sm font-medium text-ink no-underline transition-colors hover:border-ink hover:bg-paper ${focusRing}`;
const cardAction = `inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-paper px-3.5 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-white hover:ring-midLine ${focusRing}`;
const cardPrimaryAction = `inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-action px-3.5 text-xs font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const textLink = `inline-flex items-center gap-1 rounded-md text-sm font-medium text-muted no-underline transition-colors hover:text-ink ${focusRing}`;

type ProductLink =
  | { kind: "internal"; label: string; href: string; primary?: boolean }
  | { kind: "document"; label: string; href: string; primary?: boolean }
  | { kind: "external"; label: string; href: string; primary?: boolean };

type ProductCatalogId = (typeof PRODUCT_CATALOG_ITEMS)[number]["id"];
type ProductSection = "flagship" | "surfaces" | "developers";

type ProductDetail = {
  section: ProductSection;
  icon: LucideIcon;
  badge: string;
  tagline?: string;
  summary: string;
  highlights: string[];
  codeSnippet?: string;
  codeNote?: string;
  links: ProductLink[];
};

type ProductItem = ProductDetail & {
  id: ProductCatalogId;
  title: string;
};

// Record<ProductCatalogId, ProductDetail> enforces an exact 1:1 mapping with PRODUCT_CATALOG_ITEMS at compile time.
const productDetailsById: Record<ProductCatalogId, ProductDetail> = {
  wiki: {
    section: "flagship",
    icon: BookOpen,
    badge: "Flagship · AI-Readable Memory",
    tagline: "Organize Markdown notes and sources your AI can search and cite.",
    summary: "User-owned workspace that keeps your captured sources, notes, and agent skills structured in one portable database.",
    highlights: [
      "Version-checked edits and atomic batch updates",
      "Owner, Writer, and Reader roles plus optional public read access",
      "Share individual notes via public link or list database access"
    ],
    links: [
      { kind: "internal", label: "Open Dashboard", href: "/dashboard", primary: true },
      { kind: "internal", label: "Read Wiki Docs", href: "/docs" }
    ]
  },
  vault: {
    section: "flagship",
    icon: LockKeyhole,
    badge: "Flagship · Isolated Secrets",
    tagline: "Client-encrypted credentials and .env secrets isolated from Wiki AI connectors.",
    summary: "Dedicated workspace at vault.kinic.xyz with its own sign-in — documents and file attachments are encrypted on authorized devices before upload.",
    highlights: [
      "Passwords, passphrases, .env secrets, private notes, and encrypted files",
      "Structured Web & iOS .env editor; run local commands without a plaintext .env file",
      "Team Vault sharing (Owner / Editor / Viewer) and separate-session Wiki embeds"
    ],
    links: [
      { kind: "internal", label: "Explore Vault", href: "/vault", primary: true },
      { kind: "external", label: "Open Vault", href: VAULT_ORIGIN }
    ]
  },
  ios: {
    section: "surfaces",
    icon: Smartphone,
    badge: "App Store · iOS 18+",
    summary: "Capture links, browse your databases, and unlock your encrypted Vault on iPhone and iPad.",
    highlights: [
      "Save Safari pages and X posts from the iOS Share Sheet, plus saved links on a Home Screen widget",
      "Browse and edit Markdown notes, and ask questions with cited sources attached",
      "Separate Vault tab with .env editor, Face ID unlock, and iOS AutoFill"
    ],
    links: [
      { kind: "internal", label: "View iOS App", href: "/ios", primary: true },
      { kind: "external", label: "App Store", href: APP_STORE_URL },
      { kind: "internal", label: "iOS Setup Guide", href: "/docs/ios" }
    ]
  },
  hub: {
    section: "surfaces",
    icon: Globe2,
    badge: "Live · Free",
    summary: `${HUB_PACK_COUNT} reference packs grounded in official sources across Law & Tax, Payments & Stores, Security & Cloud, and AI & Web3.`,
    highlights: [
      "Reference summaries cite their underlying statutes, standards, and platform docs",
      "Free zero-login, read-only MCP endpoint and /llms.txt for compatible AI tools",
      "Save selected reference summaries straight into your own Wiki"
    ],
    links: [
      { kind: "document", label: "Explore Knowledge Hub", href: "/#knowledge-hub", primary: true },
      { kind: "document", label: "View llms.txt", href: "/llms.txt" }
    ]
  },
  clipper: {
    section: "surfaces",
    icon: Chrome,
    badge: "Chrome Web Store",
    summary: "Save AI chats and web pages into your Wiki — and access your Vault from the same browser toolbar icon.",
    highlights: [
      "Export selected ChatGPT, Claude, and Gemini threads or capture public web pages",
      "Preview related Wiki notes in ChatGPT and choose excerpts to insert",
      "Built-in Kinic Vault popup for logins and notes in a separate Vault session"
    ],
    links: [
      { kind: "external", label: "Install Clipper", href: CLIPPER_STORE_URL, primary: true },
      { kind: "internal", label: "Clipper Guide", href: "/docs/clipper" }
    ]
  },
  marketplace: {
    section: "surfaces",
    icon: Store,
    badge: "Live · Web",
    summary: "List curated Wiki databases for paid reader access, and manage versioned SKILL.md workflows for agents.",
    highlights: [
      "Sell Reader access to curated Wiki databases, settled in KINIC",
      "Manage versioned SKILL.md agent workflows with status tracking and run history",
      "Public skill catalog view for readable databases"
    ],
    links: [
      { kind: "internal", label: "Browse Marketplace", href: "/marketplace", primary: true },
      { kind: "internal", label: "Skill Workflows", href: "/docs/skills" }
    ]
  },
  mcp: {
    section: "developers",
    icon: Plug,
    badge: "ChatGPT · Codex · MCP",
    summary: "Search authorized Wiki notes from your AI tools, and update them when you grant write access.",
    highlights: [
      "Official ChatGPT connector app (authorized databases also work in Codex)",
      "Private OAuth MCP for Claude Code and local MCP clients (read-only or read/write consent)",
      "Free zero-auth, read-only Public Hub MCP for Claude, Codex, and Cursor"
    ],
    links: [
      { kind: "internal", label: "Open Connect Guide", href: "/docs/connect", primary: true },
      { kind: "internal", label: "All Docs", href: "/docs" }
    ]
  },
  cli: {
    section: "developers",
    icon: TerminalSquare,
    badge: "npm · macOS & Linux",
    summary: "Script Wiki reads and edits in CI, and run local commands with secrets from a personal Vault.",
    highlights: [
      "Pass Vault .env variables to a command without writing a plaintext .env file",
      "ETag-guarded Wiki edits, snapshots, and structured JSON output for scripts",
      "Install via npm on macOS and Linux"
    ],
    codeSnippet: "kinic-vfs-cli env run \"my-app/.env\" -- npm run dev",
    codeNote: "Personal Vault example; shared-editable Vaults require an explicit --allow variable list.",
    links: [{ kind: "internal", label: "Open CLI Guide", href: "/docs/cli", primary: true }]
  },
  plugins: {
    section: "developers",
    icon: Blocks,
    badge: "Hooks & SKILL.md",
    summary: "Configurable local hooks and reusable SKILL.md guides for coding agents.",
    highlights: [
      "Configure local hooks to recall relevant Wiki context and record session evidence",
      "Setup commands for Claude Code, Codex, and Hermes skill sync",
      "Six built-in workflow skills: query, edit, mcp, ingest, lint, and maintain"
    ],
    links: [
      { kind: "internal", label: "Browse Workflow Skills", href: "/docs/skills", primary: true },
      { kind: "internal", label: "CLI Hook Setup", href: "/docs/cli" }
    ]
  },
  "store-api": {
    section: "developers",
    icon: Cpu,
    badge: "Direct Candid & SQL",
    summary: "Call Kinic Wiki databases directly from ICP CLI or custom runtimes with raw Candid queries and updates.",
    highlights: [
      "Context recall, search, and restricted read-only SQL queries",
      "Role-based single and batch writes with ETag version-conflict checks",
      "Direct canister calls without intermediate Worker middleware"
    ],
    links: [{ kind: "internal", label: "Canister API Reference", href: "/docs/canister-api", primary: true }]
  }
};

const allProducts: ProductItem[] = PRODUCT_CATALOG_ITEMS.map((item) => ({
  id: item.id,
  title: item.name,
  ...productDetailsById[item.id]
}));

const flagshipProducts = allProducts.filter((item) => item.section === "flagship");
const iosProduct = allProducts.find((item) => item.id === "ios")!;
const otherSurfaces = allProducts.filter((item) => item.section === "surfaces" && item.id !== "ios");
const developerTools = allProducts.filter((item) => item.section === "developers");

export default function ProductsPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-white text-ink">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-white/85 px-4 py-3 backdrop-blur-md sm:px-6">
        <nav
          className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-x-3 gap-y-2"
          aria-label="Primary navigation"
        >
          <Link
            className={`flex shrink-0 items-center gap-2.5 rounded-lg text-sm font-semibold tracking-[-0.01em] text-ink no-underline ${focusRing}`}
            href="/"
          >
            <img className="h-8 w-8 rounded-lg sm:h-9 sm:w-9" src="/kinic-mark.png" alt="" width={36} height={36} />
            <span>Kinic Wiki</span>
          </Link>
          <Link className={`${primaryButtonBase} order-2 min-h-10 px-4 text-sm sm:order-3 sm:ml-1.5`} href="/dashboard">
            Open Dashboard
          </Link>
          <div className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 pt-0.5 sm:order-2 sm:mx-0 sm:ml-auto sm:w-auto sm:overflow-visible sm:pt-0">
            <Link className={navLink} href="/">
              Home
            </Link>
            <Link className={activeNavLink} href="/products" aria-current="page">
              Products
            </Link>
            <Link className={navLink} href="/vault">
              Vault
            </Link>
            <Link className={navLink} href="/ios">
              iOS
            </Link>
            <Link className={navLink} href="/docs">
              Docs
            </Link>
          </div>
        </nav>
      </header>

      <main>
        {/* 1. Hero — user-centered value proposition + direct section navigation */}
        <section className="relative isolate bg-white px-4 pb-14 pt-10 sm:px-6 sm:pb-20 sm:pt-16">
          <div
            className="pointer-events-none absolute right-[-12%] top-[-20%] -z-10 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.10),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto w-full max-w-[1180px]">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
              <Database aria-hidden size={13} />
              <span>Kinic Ecosystem · Wiki, Vault, Apps &amp; AI Tools</span>
            </p>
            <h1 className="mt-6 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[4.75rem]">
              Your AI memory,
              <span className="block text-muted">across the tools you use.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Save sources and Markdown notes once, search and cite them across ChatGPT, Codex, Claude Code, and iOS — while keeping passwords and{" "}
              <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-sm text-ink ring-1 ring-line">.env</code>{" "}
              secrets in a separate, client-encrypted Vault isolated from Wiki AI connectors.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a className={primaryButton} href="#flagship">
                Explore Wiki &amp; Vault
              </a>
              <a className={quietButton} href="#surfaces">
                Apps &amp; Knowledge Hub
              </a>
              <a className={quietButton} href="#developers">
                AI &amp; Developer Tools
              </a>
            </div>
          </div>
        </section>

        {/* 2. Wiki & Vault — 2-up comparison of the two isolated workspaces */}
        <section
          className="scroll-mt-28 border-t border-line/70 bg-paper px-4 py-16 sm:scroll-mt-20 sm:px-6 sm:py-24"
          id="flagship"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="01"
              eyebrowText="Wiki & Vault"
              title="One workspace for AI memory. One vault for private secrets."
              description="Two separate workspaces with a clear boundary between notes you connect to AI tools and credentials that stay client-encrypted in Vault."
            />
            <div className="mt-10 grid gap-6 lg:grid-cols-2">
              {flagshipProducts.map((item) => (
                <FlagshipCard item={item} key={item.id} />
              ))}
            </div>
          </div>
        </section>

        {/* 3. Apps & Knowledge Hub — featured uncropped iOS showcase + 3-up cards */}
        <section
          className="scroll-mt-28 border-t border-line/70 bg-white px-4 py-16 sm:scroll-mt-20 sm:px-6 sm:py-24"
          id="surfaces"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="02"
              eyebrowText="Apps & Knowledge Hub"
              title="Mobile, browser, public reference packs, and marketplace."
              description="Capture web sources on the go, browse reference summaries grounded in official sources, and share curated databases."
            />

            <div className="mt-10 space-y-5">
              {/* Featured iOS card with full-aspect uncropped screenshots */}
              <article className="grid min-w-0 gap-8 rounded-3xl bg-paper p-6 ring-1 ring-line/80 sm:p-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)] lg:items-center">
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-3.5">
                    <img
                      className="h-12 w-12 shrink-0 rounded-2xl ring-1 ring-line"
                      src="/ios/app-icon.webp"
                      alt="KinicWiki iOS app icon"
                      width={48}
                      height={48}
                    />
                    <div className="min-w-0">
                      <span className="block font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
                        {iosProduct.badge}
                      </span>
                      <h3 className="mt-0.5 text-2xl font-semibold tracking-[-0.03em] text-ink">{iosProduct.title}</h3>
                    </div>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-muted sm:text-base sm:leading-7">{iosProduct.summary}</p>

                  <ul className="mt-5 space-y-2.5 border-t border-line/80 pt-5 text-sm leading-6 text-muted">
                    {iosProduct.highlights.map((highlight) => (
                      <li className="flex items-start gap-2.5" key={highlight}>
                        <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                        <span>{highlight}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6 flex flex-wrap items-center gap-2">
                    <ProductLinks links={iosProduct.links} surface="white" />
                  </div>
                </div>

                <div
                  className="grid grid-cols-2 gap-3 sm:gap-4"
                  aria-label="KinicWiki iOS app screenshots"
                >
                  <figure className="mx-auto w-full max-w-[210px] overflow-hidden rounded-[1.5rem] border-4 border-[#17253a] bg-white shadow-card">
                    <img
                      className="block h-auto w-full"
                      src="/ios/browse-knowledge.webp"
                      alt="KinicWiki iOS Browse screen showing Sources, Knowledge, Memory, Sessions, and Skills"
                      loading="lazy"
                      width={720}
                      height={1440}
                    />
                  </figure>
                  <figure className="mx-auto w-full max-w-[210px] overflow-hidden rounded-[1.5rem] border-4 border-[#17253a] bg-white shadow-card">
                    <img
                      className="block h-auto w-full"
                      src="/ios/ask-with-sources.webp"
                      alt="KinicWiki iOS Ask AI screen showing a cited answer and its source document"
                      loading="lazy"
                      width={720}
                      height={1440}
                    />
                  </figure>
                </div>
              </article>

              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {otherSurfaces.map((item) => (
                  <ProductCard item={item} key={item.id} surface="paper" />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. AI Connections & Developer Tools — spacious 2x2 grid */}
        <section
          className="scroll-mt-28 border-t border-line/70 bg-paper px-4 py-16 sm:scroll-mt-20 sm:px-6 sm:py-24"
          id="developers"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="03"
              eyebrowText="AI & Developers"
              title="Connect coding agents, scripts, and custom runtimes."
              description={
                <>
                  OAuth and read-only MCP connections, configurable local agent hooks,{" "}
                  <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink ring-1 ring-line">.env</code>{" "}
                  injection via CLI, and direct canister APIs.
                </>
              }
            />
            <div className="mt-10 grid gap-5 md:grid-cols-2">
              {developerTools.map((item) => (
                <ProductCard item={item} key={item.id} surface="white" />
              ))}
            </div>
          </div>
        </section>

        {/* 5. Final CTA */}
        <section className="border-t border-line/70 bg-white px-4 py-16 sm:px-6 sm:py-24">
          <div className="mx-auto w-full max-w-[1180px]">
            <div className="relative isolate flex flex-col gap-8 overflow-hidden rounded-3xl bg-action px-7 py-12 text-onAction sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:py-16">
              <div
                className="pointer-events-none absolute -right-24 -top-32 -z-10 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.35),transparent)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.035em] sm:text-5xl">
                  Start with one free memory.
                </h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-onAction/70 sm:text-base">
                  Create your Wiki database and connect ChatGPT, Codex, Claude Code, or iOS — and use a separate Vault for credentials you keep isolated from Wiki AI connectors.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                <Link
                  className={`inline-flex min-h-12 items-center justify-center rounded-full bg-onAction px-7 text-sm font-semibold text-action no-underline transition-opacity hover:opacity-90 ${focusRing}`}
                  href="/dashboard"
                >
                  Open Dashboard
                </Link>
                <Link
                  className={`inline-flex min-h-12 items-center justify-center rounded-full border border-onAction/30 px-6 text-sm font-semibold text-onAction no-underline transition-colors hover:bg-onAction/10 ${focusRing}`}
                  href="/docs/connect"
                >
                  Connect Your AI
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-white px-4 py-8 text-sm text-muted sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Footer navigation">
          <span className="font-medium text-ink">Kinic Wiki</span>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Link className={textLink} href="/">Home</Link>
            <Link className={textLink} href="/products">Products</Link>
            <Link className={textLink} href="/vault">Kinic Vault</Link>
            <Link className={textLink} href="/docs">Docs</Link>
            <Link className={textLink} href="/ios">iOS App</Link>
            <Link className={textLink} href="/support">Support</Link>
            <Link className={textLink} href="/metrics">Metrics</Link>
            <a className={textLink} href="/llms.txt">llms.txt</a>
            <Link className={textLink} href="/privacy-policy">Privacy Policy</Link>
          </div>
        </nav>
      </footer>
    </div>
  );
}

function SectionHeader({
  index,
  eyebrowText,
  title,
  description
}: {
  index: string;
  eyebrowText: string;
  title: string;
  description: ReactNode;
}) {
  return (
    <div className="grid gap-2 lg:grid-cols-[195px_minmax(0,1fr)] lg:items-baseline lg:gap-8">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accentText">
        <span className="text-muted">{index} /</span> {eyebrowText}
      </p>
      <div>
        <h2 className="text-2xl font-semibold leading-[1.12] tracking-[-0.035em] text-ink sm:text-3xl lg:text-[2.2rem]">
          {title}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">{description}</p>
      </div>
    </div>
  );
}

function FlagshipCard({ item }: { item: ProductItem }) {
  const Icon = item.icon;
  const isVault = item.id === "vault";
  return (
    <article className={`flex flex-col rounded-3xl bg-white p-6 shadow-card ring-1 sm:p-7 ${isVault ? "ring-line" : "ring-accentLine"}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={18} />
      </div>
      <h3 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-ink">{item.title}</h3>
      {item.tagline ? <p className="mt-1 text-sm font-medium text-ink">{item.tagline}</p> : null}
      <p className="mt-2 text-sm leading-6 text-muted">{item.summary}</p>

      <div className="mt-4 rounded-2xl bg-paper p-3.5 ring-1 ring-line">
        {isVault ? (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-ink">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 ring-1 ring-line">
              <ShieldCheck aria-hidden className="text-accentText" size={12} />
              vault.kinic.xyz
            </span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">Client-side encrypted</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">No Wiki AI / MCP access</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-ink">
            {["/Memory", "/Knowledge", "/Skills", "/Sessions", "/Sources"].map((root) => (
              <span className="rounded-full bg-white px-2.5 py-1 ring-1 ring-line" key={root}>
                {root}
              </span>
            ))}
          </div>
        )}
      </div>

      <ul className="mt-4 space-y-2 text-sm leading-6 text-muted">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2.5" key={highlight}>
            <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        <ProductLinks links={item.links} />
      </div>
    </article>
  );
}

function ProductCard({ item, surface = "paper" }: { item: ProductItem; surface?: "paper" | "white" }) {
  const Icon = item.icon;
  const cardBg = surface === "white" ? "bg-white ring-line hover:shadow-card" : "bg-paper ring-line/80 hover:bg-white hover:shadow-card hover:ring-line";
  return (
    <article className={`flex min-w-0 flex-col rounded-3xl p-6 ring-1 transition-all ${cardBg}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={17} />
      </div>
      <h3 className="mt-3.5 text-xl font-semibold leading-7 tracking-[-0.025em] text-ink">{item.title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{item.summary}</p>
      {item.codeSnippet ? (
        <div className="mt-4">
          <pre
            className={`whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 font-mono text-xs leading-5 text-ink ring-1 ring-line ${
              surface === "white" ? "bg-paper" : "bg-white"
            }`}
          >
            <code>{item.codeSnippet}</code>
          </pre>
          {item.codeNote ? <p className="mt-1.5 text-xs leading-5 text-muted">{item.codeNote}</p> : null}
        </div>
      ) : null}
      <ul className="mt-4 space-y-2 border-t border-line/80 pt-4 text-sm leading-6 text-muted">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2.5" key={highlight}>
            <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <ProductLinks links={item.links} surface={surface === "paper" ? "white" : "paper"} />
      </div>
    </article>
  );
}

function ProductLinks({ links, surface = "paper" }: { links: ProductLink[]; surface?: "paper" | "white" }) {
  const secondaryClass =
    surface === "white"
      ? `inline-flex min-h-9 items-center justify-center gap-1 rounded-full bg-white px-3.5 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper hover:ring-midLine ${focusRing}`
      : cardAction;
  return (
    <>
      {links.map((link) => {
        const className = link.primary ? cardPrimaryAction : secondaryClass;
        if (link.kind === "external") {
          return (
            <a
              className={className}
              href={link.href}
              key={link.label}
              rel="noopener noreferrer"
              target="_blank"
            >
              <span>{link.label}</span>
              <ArrowUpRight aria-hidden size={13} />
              <span className="sr-only"> (opens in new tab)</span>
            </a>
          );
        }
        if (link.kind === "document") {
          return (
            <a className={className} href={link.href} key={link.label}>
              {link.label}
            </a>
          );
        }
        return (
          <Link className={className} href={link.href} key={link.label}>
            {link.label}
          </Link>
        );
      })}
    </>
  );
}
