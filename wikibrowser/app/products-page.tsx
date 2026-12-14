// Where: wikibrowser/app/products-page.tsx
// What: Public overview page showcasing the Kinic Wiki & Vault ecosystem — shipped channels, flagship canisters, apps, and developer tools.
// Why: Give visitors, teammates, and partners one scannable, accurate catalog showing what is live today and how each piece fits.

import { AppLink as Link } from "@/components/app-link";
import { CURATED_HUB_DATABASE_IDS, PRODUCT_CATALOG_ITEMS } from "@/lib/public-hub";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  ArrowRight,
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
const navLinkBase = `hidden min-h-10 items-center rounded-full px-3.5 text-sm font-medium no-underline transition-colors ${focusRing}`;
const navLink = `${navLinkBase} text-muted hover:bg-paper hover:text-ink`;
const activeNavLink = `${navLinkBase} bg-paper text-ink`;
const primaryButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-sm font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const quietButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-midLine bg-white px-6 text-sm font-medium text-ink no-underline transition-colors hover:border-ink hover:bg-paper ${focusRing}`;
const cardAction = `inline-flex min-h-8 items-center justify-center gap-1 rounded-full bg-paper px-3 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-white hover:ring-midLine ${focusRing}`;
const cardPrimaryAction = `inline-flex min-h-8 items-center justify-center gap-1 rounded-full bg-action px-3 text-xs font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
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
  links: ProductLink[];
};

type ProductItem = ProductDetail & {
  id: ProductCatalogId;
  title: string;
};

const shippedChannels = [
  { label: "Web Apps", value: "wiki.kinic.xyz & Vault" },
  { label: "iOS App", value: "iPhone & iPad" },
  { label: "Chrome Web Store", value: "Wiki & Vault Clipper" },
  { label: "ChatGPT & Codex", value: "Official Connector App" },
  { label: "Developers", value: "Remote MCP & CLI" },
  { label: "Architecture", value: "Separate Wiki & Vault" }
];

// Record<ProductCatalogId, ProductDetail> enforces an exact 1:1 mapping with PRODUCT_CATALOG_ITEMS at compile time.
const productDetailsById: Record<ProductCatalogId, ProductDetail> = {
  wiki: {
    section: "flagship",
    icon: BookOpen,
    badge: "Flagship · AI-Readable Memory",
    tagline: "Structured, cited notes your AI can search and update.",
    summary: "Portable Markdown workspace that keeps your sources, notes, and agent skills organized in one database you own.",
    highlights: [
      "Conflict-safe AI edits and atomic batch updates",
      "Owner, Writer, and Reader roles plus optional public access",
      "Share single notes via public link or sell database access"
    ],
    links: [
      { kind: "internal", label: "Open Dashboard", href: "/dashboard", primary: true },
      { kind: "internal", label: "Read Docs", href: "/docs" }
    ]
  },
  vault: {
    section: "flagship",
    icon: LockKeyhole,
    badge: "Flagship · Isolated Secrets",
    tagline: "Client-encrypted secrets isolated from Wiki AI connectors.",
    summary: "Separate canister and origin for credentials and developer secrets — documents and files are encrypted on authorized devices before upload.",
    highlights: [
      "Passwords, .env secrets, private notes, and encrypted files",
      "Structured Web & iOS .env editor plus diskless CLI run",
      "Team sharing (Owner / Editor / Viewer) & isolated Wiki embeds"
    ],
    links: [
      { kind: "internal", label: "Vault Overview", href: "/vault", primary: true },
      { kind: "external", label: "Open Vault", href: VAULT_ORIGIN }
    ]
  },
  ios: {
    section: "surfaces",
    icon: Smartphone,
    badge: "App Store · iOS 18+",
    summary: "Carry your knowledge base and encrypted vault on iPhone and iPad.",
    highlights: [
      "Safari & X Share Sheet capture, Work Items & Home Screen widget",
      "Browse & edit notes, and ask AI with cited sources",
      "Isolated Vault tab with .env editor, Face ID & iOS AutoFill"
    ],
    links: [
      { kind: "internal", label: "Overview", href: "/ios", primary: true },
      { kind: "external", label: "App Store", href: APP_STORE_URL },
      { kind: "internal", label: "Guide", href: "/docs/ios" }
    ]
  },
  hub: {
    section: "surfaces",
    icon: Globe2,
    badge: "Live · Free",
    summary: `${HUB_PACK_COUNT} rule packs grounded in official sources across Law & Tax, Payments & Stores, Security & Cloud, and AI & Web3.`,
    highlights: [
      "Grounded in primary official docs with source citations",
      "Free zero-login MCP & llms.txt ready for any AI",
      "One-click clip of any rule into your own Wiki"
    ],
    links: [
      { kind: "document", label: "Explore Hub", href: "/#knowledge-hub", primary: true },
      { kind: "document", label: "llms.txt", href: "/llms.txt" }
    ]
  },
  clipper: {
    section: "surfaces",
    icon: Chrome,
    badge: "Chrome Web Store",
    summary: "Turn everyday browsing and AI chats into reusable memory from one toolbar icon.",
    highlights: [
      "Clip ChatGPT, Claude & Gemini threads or any web page",
      "Recall and insert related Wiki notes directly inside ChatGPT",
      "Quick-access Kinic Vault popup built into the same extension"
    ],
    links: [
      { kind: "external", label: "Install Clipper", href: CLIPPER_STORE_URL, primary: true },
      { kind: "internal", label: "Guide", href: "/docs/clipper" }
    ]
  },
  marketplace: {
    section: "surfaces",
    icon: Store,
    badge: "Live · Web",
    summary: "Turn curated expertise and tested agent workflows into shareable or paid packages.",
    highlights: [
      "Sell reader access to curated databases, settled in KINIC",
      "Publish reviewed, versioned SKILL.md workflows for agents",
      "Shareable public skill catalog for published databases"
    ],
    links: [
      { kind: "internal", label: "Marketplace", href: "/marketplace", primary: true },
      { kind: "internal", label: "Skill Docs", href: "/docs/skills" }
    ]
  },
  mcp: {
    section: "developers",
    icon: Plug,
    badge: "On-Demand AI Tools",
    summary: "Let AI assistants search and update your Wiki on demand during any conversation.",
    highlights: [
      "Official ChatGPT app (shared automatically with Codex)",
      "Private OAuth MCP to search, read & update notes in Claude Code",
      "Free zero-auth Public Hub MCP for Claude, Codex & Cursor"
    ],
    links: [
      { kind: "internal", label: "Connect Guide", href: "/docs/connect", primary: true },
      { kind: "internal", label: "Docs", href: "/docs" }
    ]
  },
  cli: {
    section: "developers",
    icon: TerminalSquare,
    badge: "npm · macOS & Linux",
    summary: "Automate Wiki updates in scripts and CI — and run local apps with Vault secrets.",
    highlights: [
      "Inject Vault .env secrets in memory — zero plaintext on disk",
      "Conflict-safe Wiki edits, snapshots & JSON output for CI",
      "One-command npm install on macOS & Linux"
    ],
    codeSnippet: "kinic-vfs-cli env run \"my-app/.env\" -- npm run dev",
    links: [{ kind: "internal", label: "CLI Guide", href: "/docs/cli", primary: true }]
  },
  plugins: {
    section: "developers",
    icon: Blocks,
    badge: "Lifecycle Hooks & Skills",
    summary: "Automatic lifecycle hooks and reusable SKILL.md guides that help local coding agents improve over time.",
    highlights: [
      "Auto-inject relevant memory on prompt & log run evidence",
      "Local hooks for Claude Code, Codex & Hermes",
      "Six workflow skills: query, edit, mcp, ingest, lint & maintain"
    ],
    links: [
      { kind: "internal", label: "CLI & Agent Setup", href: "/docs/cli", primary: true },
      { kind: "internal", label: "Workflow Skills", href: "/docs/skills" }
    ]
  },
  "store-api": {
    section: "developers",
    icon: Cpu,
    badge: "Direct API",
    summary: "Call Kinic Wiki databases directly from ICP CLI or custom runtimes with raw Candid queries and writes.",
    highlights: [
      "Direct context recall, search & restricted SQL queries",
      "Safe single and batch write endpoints with conflict checks",
      "Connects straight to your database without middleware"
    ],
    links: [{ kind: "internal", label: "Canister API", href: "/docs/canister-api", primary: true }]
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
      <header className="sticky top-0 z-30 border-b border-line/70 bg-white/80 px-4 py-3 backdrop-blur-md sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className={`flex shrink-0 items-center gap-2.5 rounded-lg text-sm font-semibold tracking-[-0.01em] text-ink no-underline ${focusRing}`} href="/">
            <img className="h-8 w-8 rounded-lg sm:h-9 sm:w-9" src="/kinic-mark.png" alt="" width={36} height={36} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex items-center gap-1">
            <Link className={`${navLink} sm:inline-flex`} href="/">
              Home
            </Link>
            <Link className={`${activeNavLink} sm:inline-flex`} href="/products" aria-current="page">
              Products
            </Link>
            <Link className={`${navLink} md:inline-flex`} href="/vault">
              Vault
            </Link>
            <Link className={`${navLink} md:inline-flex`} href="/ios">
              iOS
            </Link>
            <Link className={`${navLink} md:inline-flex`} href="/docs">
              Docs
            </Link>
            <Link className={`${primaryButton} ml-1.5 min-h-10 px-4 text-sm`} href="/dashboard">
              Open Dashboard
            </Link>
          </div>
        </nav>
      </header>

      <main>
        {/* 1. Hero + Shipped Proof — fits cleanly in the opening viewport */}
        <section className="relative isolate flex min-h-[calc(100svh-73px)] flex-col justify-between bg-white px-4 pb-8 pt-8 sm:px-6 sm:pb-10 sm:pt-12 lg:pb-10 lg:pt-12">
          <div
            className="pointer-events-none absolute right-[-12%] top-[-20%] -z-10 h-[680px] w-[820px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.10),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto my-auto w-full max-w-[1180px] py-2 sm:py-6">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
              <Database aria-hidden size={13} />
              <span>Kinic Ecosystem · Apps, AI Connectors &amp; Vault</span>
            </p>
            <h1 className="mt-6 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5rem]">
              Everything we build
              <span className="block text-muted">for user-owned AI memory.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Save sources and notes once, reuse them with citations across ChatGPT, Claude Code, and iOS — while keeping passwords and{" "}
              <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-sm text-ink ring-1 ring-line">.env</code> secrets isolated from Wiki AI connectors.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a className={primaryButton} href="#flagship">
                Explore the ecosystem
              </a>
              <a className={quietButton} href="#developers">
                AI &amp; Developer Tools
              </a>
              <Link className={`${textLink} px-3 py-2`} href="/dashboard">
                Open Dashboard <ArrowRight aria-hidden size={15} />
              </Link>
            </div>
          </div>

          {/* Shipped Proof Strip anchored to the bottom of the opening viewport */}
          <div className="mx-auto w-full max-w-[1180px] pt-6">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl bg-paper/90 px-5 py-4 ring-1 ring-line/80 sm:grid-cols-3 sm:px-6 sm:py-4 lg:grid-cols-6">
              {shippedChannels.map((channel) => (
                <div key={channel.label}>
                  <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                    {channel.label}
                  </dt>
                  <dd className="mt-1 text-xs font-semibold leading-5 text-ink">
                    {channel.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 2. Flagship Core Canisters — paper surface, single-row 2-up layout that fits one viewport */}
        <section
          className="scroll-mt-[73px] border-t border-line/70 bg-paper px-4 py-14 sm:px-6 sm:py-16 lg:flex lg:min-h-[calc(100svh-73px)] lg:items-center lg:py-10"
          id="flagship"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="01"
              eyebrowText="Two isolated workspaces"
              title="One layer for AI memory. One vault for human secrets."
              description="Two isolated workspaces with a clear boundary between what Wiki AI connectors can read and what stays encrypted in Vault."
            />
            <div className="mt-8 grid gap-5 lg:mt-9 lg:grid-cols-2">
              {flagshipProducts.map((item) => (
                <FlagshipCard item={item} key={item.id} />
              ))}
            </div>
          </div>
        </section>

        {/* 3. Apps & Surfaces — white surface, single-row 4-up layout on desktop so nothing clips */}
        <section
          className="scroll-mt-[73px] border-t border-line/70 bg-white px-4 py-14 sm:px-6 sm:py-16 lg:flex lg:min-h-[calc(100svh-73px)] lg:items-center lg:py-10"
          id="surfaces"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="02"
              eyebrowText="Apps & Surfaces"
              title="Mobile, browser, public hub, and marketplace."
              description="Everyday surfaces for capturing sources, checking official rules, and sharing curated knowledge."
            />

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:mt-9 lg:grid-cols-[1.28fr_1fr_1fr_1fr]">
              {/* iOS card with real app preview thumbnails */}
              <article className="flex min-w-0 flex-col rounded-3xl bg-paper p-5 ring-1 ring-line/80">
                <div className="flex items-center gap-3">
                  <img
                    className="h-10 w-10 shrink-0 rounded-xl ring-1 ring-line"
                    src="/ios/app-icon.webp"
                    alt="KinicWiki iOS app icon"
                    width={40}
                    height={40}
                  />
                  <div className="min-w-0">
                    <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accentText">
                      {iosProduct.badge}
                    </span>
                    <h3 className="truncate text-lg font-semibold tracking-[-0.025em] text-ink">{iosProduct.title}</h3>
                  </div>
                </div>
                <p className="mt-2.5 text-xs leading-5 text-muted">{iosProduct.summary}</p>

                <div className="mt-3.5 grid grid-cols-2 gap-2" aria-label="KinicWiki iOS app screenshots">
                  <figure className="h-28 overflow-hidden rounded-xl bg-white p-1.5 ring-1 ring-line">
                    <img
                      className="h-full w-full rounded-lg object-cover object-top"
                      src="/ios/browse-knowledge.webp"
                      alt="KinicWiki iOS Browse screen showing Sources, Knowledge, Memory, Sessions, and Skills"
                      loading="lazy"
                      width={390}
                      height={844}
                    />
                  </figure>
                  <figure className="h-28 overflow-hidden rounded-xl bg-white p-1.5 ring-1 ring-line">
                    <img
                      className="h-full w-full rounded-lg object-cover object-top"
                      src="/ios/ask-with-sources.webp"
                      alt="KinicWiki iOS Ask AI screen showing a cited answer and its source document"
                      loading="lazy"
                      width={390}
                      height={844}
                    />
                  </figure>
                </div>

                <ul className="mt-3.5 space-y-1.5 border-t border-line/80 pt-3 text-xs leading-[1.35rem] text-muted">
                  {iosProduct.highlights.map((highlight) => (
                    <li className="flex items-start gap-2" key={highlight}>
                      <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
                  <ProductLinks links={iosProduct.links} surface="white" />
                </div>
              </article>

              {otherSurfaces.map((item) => (
                <ProductCard item={item} key={item.id} surface="paper" />
              ))}
            </div>
          </div>
        </section>

        {/* 4. AI & Developer Infrastructure — paper surface (consistent light theme), single-row 4-up on desktop */}
        <section
          className="scroll-mt-[73px] border-t border-line/70 bg-paper px-4 py-14 sm:px-6 sm:py-16 lg:flex lg:min-h-[calc(100svh-73px)] lg:items-center lg:py-10"
          id="developers"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="03"
              eyebrowText="AI & Developer Infrastructure"
              title="Built for coding agents and automation."
              description={
                <>
                  On-demand AI connectors, automatic lifecycle hooks, diskless{" "}
                  <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink ring-1 ring-line">.env</code>{" "}
                  workflows, and direct canister APIs.
                </>
              }
            />
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:mt-9 lg:grid-cols-4">
              {developerTools.map((item) => (
                <ProductCard item={item} key={item.id} surface="white" />
              ))}
            </div>
          </div>
        </section>

        {/* 5. Final CTA — matches Home & Vault signature dark CTA card on a clean white section */}
        <section className="border-t border-line/70 bg-white px-4 py-14 sm:px-6 sm:py-20 lg:flex lg:min-h-[calc(100svh-158px)] lg:items-center">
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
                  Create your Wiki database and connect ChatGPT &amp; Codex, Claude Code, or iOS — and open a separate Vault for secrets you keep outside AI.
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
                  Connect your AI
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
            <Link className={textLink} href="/vault">Private Vault</Link>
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
    <div className="grid gap-2 lg:grid-cols-[175px_minmax(0,1fr)] lg:items-baseline lg:gap-8">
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

      <ul className="mt-4 space-y-1.5 text-xs leading-5 text-muted sm:text-sm">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2.5" key={highlight}>
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <ProductLinks links={item.links} />
      </div>
    </article>
  );
}

function ProductCard({ item, surface = "paper" }: { item: ProductItem; surface?: "paper" | "white" }) {
  const Icon = item.icon;
  const cardBg = surface === "white" ? "bg-white ring-line hover:shadow-card" : "bg-paper ring-line/80 hover:bg-white hover:shadow-card hover:ring-line";
  return (
    <article className={`flex min-w-0 flex-col rounded-3xl p-5 ring-1 transition-all ${cardBg}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={16} />
      </div>
      <h3 className="mt-3.5 text-lg font-semibold leading-6 tracking-[-0.025em] text-ink">{item.title}</h3>
      <p className="mt-1.5 text-xs leading-5 text-muted">{item.summary}</p>
      {item.codeSnippet ? (
        <pre
          className={`mt-3 whitespace-pre-wrap break-words rounded-xl px-3 py-2 font-mono text-[10.5px] leading-4 text-ink ring-1 ring-line ${
            surface === "white" ? "bg-paper" : "bg-white"
          }`}
        >
          <code>{item.codeSnippet}</code>
        </pre>
      ) : null}
      <ul className="mt-3.5 space-y-1.5 border-t border-line/80 pt-3 text-xs leading-[1.35rem] text-muted">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2" key={highlight}>
            <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
        <ProductLinks links={item.links} surface={surface === "paper" ? "white" : "paper"} />
      </div>
    </article>
  );
}

function ProductLinks({ links, surface = "paper" }: { links: ProductLink[]; surface?: "paper" | "white" }) {
  const secondaryClass =
    surface === "white"
      ? `inline-flex min-h-8 items-center justify-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper hover:ring-midLine ${focusRing}`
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
