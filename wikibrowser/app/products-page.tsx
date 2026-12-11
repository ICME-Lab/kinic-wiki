// Where: wikibrowser/app/products-page.tsx
// What: Public overview page showcasing the Kinic Wiki & Vault ecosystem — shipped channels, flagship canisters, apps, and developer tools.
// Why: Give visitors, teammates, and partners one scannable, accurate catalog showing what is live today and how each piece fits.

import { AppLink as Link } from "@/components/app-link";
import { PRODUCT_CATALOG_ITEMS } from "@/lib/public-hub";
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

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const navLinkBase = `hidden min-h-10 items-center rounded-full px-3.5 text-sm font-medium no-underline transition-colors ${focusRing}`;
const navLink = `${navLinkBase} text-muted hover:bg-paper hover:text-ink`;
const activeNavLink = `${navLinkBase} bg-paper text-ink`;
const primaryButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-sm font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const quietButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-midLine bg-white px-6 text-sm font-medium text-ink no-underline transition-colors hover:border-ink hover:bg-paper ${focusRing}`;
const cardAction = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-paper px-3.5 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-white hover:ring-midLine ${focusRing}`;
const cardPrimaryAction = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-action px-3.5 text-xs font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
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
  { label: "iOS App Store", value: "KinicWiki · iOS 18+" },
  { label: "Chrome Web Store", value: "Wiki & Vault Clipper" },
  { label: "ChatGPT & Codex", value: "Official Connector App" },
  { label: "MCP & CLI", value: "OAuth MCP & npm CLI" },
  { label: "On-Chain", value: "2 Isolated Canisters" }
];

// Record<ProductCatalogId, ProductDetail> enforces an exact 1:1 mapping with PRODUCT_CATALOG_ITEMS at compile time.
const productDetailsById: Record<ProductCatalogId, ProductDetail> = {
  wiki: {
    section: "flagship",
    icon: BookOpen,
    badge: "Flagship · AI-Readable Memory",
    tagline: "Structured, cited notes your AI can search and update.",
    summary: "Four-store Markdown workspace on the Internet Computer with link graphs, member roles, cycles billing, and public publishing.",
    highlights: [
      "Safe agent edits with etag guards & atomic batch writes",
      "Owner, Writer, and Reader roles plus anonymous public reads",
      "Publish single notes at /p/<id> or sell database access"
    ],
    links: [
      { kind: "internal", label: "Open Dashboard", href: "/dashboard", primary: true },
      { kind: "internal", label: "Read Docs", href: "/docs" }
    ]
  },
  vault: {
    section: "flagship",
    icon: LockKeyhole,
    badge: "Flagship · Human-Only Secrets",
    tagline: "Client-encrypted secrets off-limits to every AI.",
    summary: "Standalone vault on its own origin and canister — encrypted client-side with IC vetKD and AES-256-GCM before upload.",
    highlights: [
      "Passwords, .env secrets, private notes, and encrypted files",
      "Web & iOS .env editor plus diskless CLI injection (env run)",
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
    summary: "Native iPhone and iPad app combining Wiki capture, citation-checked Ask AI, and an isolated Kinic Vault tab with Face ID and AutoFill.",
    highlights: [
      "Safari & X Share Sheet capture, Work Items & Home Screen widget",
      "Browse all 5 roots, edit Markdown, and ask with cited sources",
      "Dedicated Vault tab: logins, .env secrets, Face ID & iOS AutoFill"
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
    summary: "19 primary-source packs across Law & Tax, Payments & Stores, Security & Cloud, and AI & Web3.",
    highlights: [
      "Cited official rules browsable on the web",
      "Free zero-login MCP & llms.txt discovery",
      "One-click clip into your own memory"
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
    summary: "One Chrome extension for saving AI chats and web tabs to Wiki, recalling notes in ChatGPT, and opening Vault.",
    highlights: [
      "Save ChatGPT, Claude & Gemini chats or web pages",
      "Insert related Wiki citations directly into ChatGPT",
      "Built-in Kinic Vault toolbar popup"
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
    summary: "Monetize read access to curated databases and publish versioned SKILL.md packages for coding agents.",
    highlights: [
      "Paid reader access settled in KINIC",
      "Draft → reviewed → promoted skill lifecycle",
      "Public skill catalog at /skills/<database-id>"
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
    summary: "Official ChatGPT app (shared with Codex), Private OAuth MCP for Claude Code, and the free Public Hub MCP.",
    highlights: [
      "ChatGPT & Codex via official Apps & Connectors",
      "Private OAuth MCP (7 read + 8 mutation tools) for Claude Code",
      "Free zero-auth Hub MCP for Claude, Codex & Cursor"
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
    summary: "Scriptable CLI for guarded Wiki edits, Skill Store workflows, GitHub ingest, and encrypted Vault .env secrets.",
    highlights: [
      "Inject Vault .env secrets in memory — no plaintext on disk",
      "Guarded node writes, Context Packs & JSON output for CI",
      "SHA-256 verified macOS arm64 & Linux x64 binaries"
    ],
    codeSnippet: "kinic-vfs-cli env run \"my-app/.env\" -- npm run dev",
    links: [{ kind: "internal", label: "CLI Guide", href: "/docs/cli", primary: true }]
  },
  plugins: {
    section: "developers",
    icon: Blocks,
    badge: "Lifecycle Hooks & Skills",
    summary: "Local harness hooks that run automatically around prompts and turns — paired with reusable SKILL.md guides.",
    highlights: [
      "Auto-recall on prompt & run-evidence capture on completion",
      "Guarded continual learning (Codex, Claude Code, DSH) & Hermes capture",
      "Workflow skills for query, ingest, edit, lint & MCP"
    ],
    links: [
      { kind: "internal", label: "CLI & Agent Setup", href: "/docs/cli", primary: true },
      { kind: "internal", label: "Workflow Skills", href: "/docs/skills" }
    ]
  },
  "store-api": {
    section: "developers",
    icon: Cpu,
    badge: "On-Chain · IC",
    summary: "Read-only Internet Computer canister queries and embedded tool schemas for custom agent runtimes.",
    highlights: [
      "Direct memory_manifest, query_context & snapshot queries",
      "OpenAI- and Anthropic-compatible Rust tool schemas",
      "Verifiable on-chain VFS storage"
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
const totalProductsCount = PRODUCT_CATALOG_ITEMS.length;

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
        {/* 1. Hero + Shipped Proof — framed to fill the initial viewport cleanly */}
        <section className="relative isolate flex min-h-[calc(100svh-4.25rem)] flex-col justify-between bg-white px-4 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-20 lg:pb-14 lg:pt-24">
          <div
            className="pointer-events-none absolute right-[-12%] top-[-20%] -z-10 h-[680px] w-[820px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.10),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto my-auto w-full max-w-[1180px] py-2 sm:py-10">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
              <Database aria-hidden size={13} />
              <span>Kinic Ecosystem · {totalProductsCount} shipped products &amp; interfaces</span>
            </p>
            <h1 className="mt-7 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5.25rem]">
              Everything we build
              <span className="block text-muted">for verified AI memory.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Two Internet Computer canisters, native iOS, Chrome, ChatGPT &amp; Codex, Remote MCP, local agent hooks, and CLI tools — all live in production.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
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
          <div className="mx-auto w-full max-w-[1180px] pt-8">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl bg-paper/90 px-5 py-4 ring-1 ring-line/80 sm:grid-cols-3 sm:px-6 sm:py-5 lg:grid-cols-6">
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

        {/* 2. Flagship Core Canisters — paper surface, generous viewport breathing room */}
        <section
          className="flex min-h-[calc(100svh-4.25rem)] scroll-mt-16 items-center border-t border-line/70 bg-paper px-4 py-24 sm:px-6 sm:py-32"
          id="flagship"
        >
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="01"
              eyebrowText="Two core canisters"
              title="One layer for AI memory. One vault for human secrets."
              description="Two separate canisters with a strict boundary between what AI can read and what stays human-only."
            />
            <div className="mt-12 grid gap-6 sm:mt-14 lg:grid-cols-2">
              {flagshipProducts.map((item) => (
                <FlagshipCard item={item} key={item.id} />
              ))}
            </div>
          </div>
        </section>

        {/* 3. Apps & Surfaces — crisp white surface */}
        <section className="scroll-mt-16 border-t border-line/70 bg-white px-4 py-24 sm:px-6 sm:py-32" id="surfaces">
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="02"
              eyebrowText="Apps & Surfaces"
              title="Mobile, browser, public hub, and marketplace."
              description="Everyday surfaces for capturing sources, checking official rules, and sharing curated knowledge."
            />

            {/* Featured iOS Showcase with real app screenshots */}
            <article className="mt-12 grid gap-8 overflow-hidden rounded-3xl bg-paper p-6 ring-1 ring-line/80 sm:mt-14 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,420px)] lg:items-center">
              <div className="flex flex-col">
                <div className="flex items-center gap-3">
                  <img
                    className="h-11 w-11 rounded-xl ring-1 ring-line"
                    src="/ios/app-icon.webp"
                    alt="KinicWiki iOS app icon"
                    width={44}
                    height={44}
                  />
                  <div>
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
                      {iosProduct.badge}
                    </span>
                    <h3 className="text-2xl font-semibold tracking-[-0.03em] text-ink">{iosProduct.title}</h3>
                  </div>
                </div>
                <p className="mt-4 text-sm leading-6 text-muted sm:text-base sm:leading-7">{iosProduct.summary}</p>
                <ul className="mt-5 space-y-2 border-t border-line pt-4 text-xs leading-5 text-muted sm:text-sm">
                  {iosProduct.highlights.map((highlight) => (
                    <li className="flex items-start gap-2.5" key={highlight}>
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap items-center gap-2">
                  <ProductLinks links={iosProduct.links} surface="white" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3" aria-label="KinicWiki iOS app screenshots">
                <figure className="overflow-hidden rounded-2xl bg-white p-2 ring-1 ring-line">
                  <img
                    className="h-auto w-full rounded-xl"
                    src="/ios/browse-knowledge.webp"
                    alt="KinicWiki iOS Browse screen showing Sources, Knowledge, Memory, Sessions, and Skills"
                    loading="lazy"
                    width={390}
                    height={844}
                  />
                </figure>
                <figure className="overflow-hidden rounded-2xl bg-white p-2 ring-1 ring-line">
                  <img
                    className="h-auto w-full rounded-xl"
                    src="/ios/ask-with-sources.webp"
                    alt="KinicWiki iOS Ask AI screen showing a cited answer and its source document"
                    loading="lazy"
                    width={390}
                    height={844}
                  />
                </figure>
              </div>
            </article>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {otherSurfaces.map((item) => (
                <ProductCard item={item} key={item.id} surface="paper" />
              ))}
            </div>
          </div>
        </section>

        {/* 4. AI & Developer Infrastructure — high-contrast dark band for developer & agent tooling */}
        <section
          className="relative isolate scroll-mt-16 overflow-hidden bg-action px-4 py-24 text-onAction sm:px-6 sm:py-32"
          id="developers"
        >
          <div
            className="pointer-events-none absolute -right-32 -top-40 -z-10 h-[560px] w-[680px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.22),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto w-full max-w-[1180px]">
            <SectionHeader
              index="03"
              eyebrowText="AI & Developer Infrastructure"
              title="Built for coding agents and automation."
              tone="dark"
              description={
                <>
                  On-demand AI connectors, automatic lifecycle hooks, diskless{" "}
                  <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-sm text-onAction ring-1 ring-white/15">.env</code>{" "}
                  workflows, and direct canister APIs.
                </>
              }
            />
            <div className="mt-12 grid gap-5 sm:mt-14 md:grid-cols-2">
              {developerTools.map((item) => (
                <ProductCard item={item} key={item.id} surface="dark" />
              ))}
            </div>
          </div>
        </section>

        {/* 5. Final CTA — returns to clean light surface after the dark developer band */}
        <section className="bg-white px-4 py-20 sm:px-6 sm:py-28">
          <div className="mx-auto max-w-[1180px]">
            <div className="relative isolate flex flex-col gap-8 overflow-hidden rounded-3xl bg-paper px-7 py-12 text-ink ring-1 ring-line sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:py-16">
              <div
                className="pointer-events-none absolute -right-24 -top-32 -z-10 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.12),transparent)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.035em] text-ink sm:text-5xl">
                  Start with one free memory.
                </h2>
                <p className="mt-3 max-w-xl text-sm leading-6 text-muted sm:text-base">
                  Create a database in your browser, then connect ChatGPT &amp; Codex, Claude Code, iOS, or Vault whenever you need them.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                <Link className={primaryButton} href="/dashboard">
                  Open Dashboard
                </Link>
                <Link className={quietButton} href="/docs/connect">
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
  description,
  tone = "light"
}: {
  index: string;
  eyebrowText: string;
  title: string;
  description: ReactNode;
  tone?: "light" | "dark";
}) {
  const isDark = tone === "dark";
  return (
    <div className="grid gap-3 lg:grid-cols-[180px_minmax(0,1fr)] lg:items-baseline lg:gap-8">
      <p className={`font-mono text-[11px] font-semibold uppercase tracking-[0.18em] ${isDark ? "text-onAction/80" : "text-accentText"}`}>
        <span className={isDark ? "text-onAction/45" : "text-muted"}>{index} /</span> {eyebrowText}
      </p>
      <div>
        <h2
          className={`text-3xl font-semibold leading-[1.12] tracking-[-0.035em] sm:text-[2.5rem] ${
            isDark ? "text-onAction" : "text-ink"
          }`}
        >
          {title}
        </h2>
        <p className={`mt-3 max-w-2xl text-base leading-7 ${isDark ? "text-onAction/70" : "text-muted"}`}>{description}</p>
      </div>
    </div>
  );
}

function FlagshipCard({ item }: { item: ProductItem }) {
  const Icon = item.icon;
  const isVault = item.id === "vault";
  return (
    <article className={`flex flex-col rounded-3xl bg-white p-7 shadow-card ring-1 sm:p-8 ${isVault ? "ring-line" : "ring-accentLine"}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={18} />
      </div>
      <h3 className="mt-5 text-2xl font-semibold tracking-[-0.03em] text-ink sm:text-[1.75rem]">{item.title}</h3>
      {item.tagline ? <p className="mt-1.5 text-sm font-medium text-ink">{item.tagline}</p> : null}
      <p className="mt-2.5 text-sm leading-6 text-muted">{item.summary}</p>

      <div className="mt-5 rounded-2xl bg-paper p-4 ring-1 ring-line">
        {isVault ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 ring-1 ring-line">
              <ShieldCheck aria-hidden className="text-accentText" size={12} />
              vault.kinic.xyz
            </span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">vetKD + AES-256-GCM</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">No AI / MCP access</span>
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

      <ul className="mt-5 space-y-2 text-xs leading-5 text-muted sm:text-sm">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2.5" key={highlight}>
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-7">
        <ProductLinks links={item.links} />
      </div>
    </article>
  );
}

function ProductCard({ item, surface = "paper" }: { item: ProductItem; surface?: "paper" | "white" | "dark" }) {
  const Icon = item.icon;
  const isDark = surface === "dark";
  const cardBg = isDark
    ? "bg-white/[0.05] ring-white/12 hover:bg-white/[0.08] hover:ring-white/25"
    : surface === "white"
      ? "bg-white ring-line hover:shadow-card"
      : "bg-paper ring-transparent hover:bg-white hover:shadow-card hover:ring-line";
  return (
    <article className={`flex min-w-0 flex-col rounded-3xl p-6 ring-1 transition-all sm:p-7 ${cardBg}`}>
      <div className="flex items-center justify-between gap-3">
        <span
          className={`font-mono text-[11px] font-semibold uppercase tracking-[0.16em] ${
            isDark ? "text-onAction/75" : "text-accentText"
          }`}
        >
          {item.badge}
        </span>
        <Icon aria-hidden className={`shrink-0 ${isDark ? "text-onAction/55" : "text-muted"}`} size={17} />
      </div>
      <h3 className={`mt-5 text-xl font-semibold tracking-[-0.025em] ${isDark ? "text-onAction" : "text-ink"}`}>{item.title}</h3>
      <p className={`mt-2 text-sm leading-6 ${isDark ? "text-onAction/70" : "text-muted"}`}>{item.summary}</p>
      {item.codeSnippet ? (
        <pre
          className={`mt-4 overflow-x-auto rounded-xl px-3.5 py-2.5 font-mono text-[11px] leading-5 ring-1 ${
            isDark
              ? "bg-black/40 text-onAction/90 ring-white/12"
              : surface === "white"
                ? "bg-paper text-ink ring-line"
                : "bg-white text-ink ring-line"
          }`}
        >
          <code>{item.codeSnippet}</code>
        </pre>
      ) : null}
      <ul
        className={`mt-5 space-y-1.5 border-t pt-4 text-xs leading-5 ${
          isDark ? "border-white/12 text-onAction/75" : "border-line/80 text-muted"
        }`}
      >
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2" key={highlight}>
            <span
              className={`mt-2 size-1 shrink-0 rounded-full ${isDark ? "bg-onAction/60" : "bg-accent"}`}
              aria-hidden="true"
            />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        <ProductLinks links={item.links} surface={isDark ? "dark" : surface === "paper" ? "white" : "paper"} />
      </div>
    </article>
  );
}

function ProductLinks({ links, surface = "paper" }: { links: ProductLink[]; surface?: "paper" | "white" | "dark" }) {
  const primaryClass =
    surface === "dark"
      ? `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-onAction px-3.5 text-xs font-semibold text-action no-underline transition-opacity hover:opacity-90 ${focusRing}`
      : cardPrimaryAction;
  const secondaryClass =
    surface === "dark"
      ? `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-onAction no-underline ring-1 ring-white/20 transition-colors hover:bg-white/15 ${focusRing}`
      : surface === "white"
        ? `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper hover:ring-midLine ${focusRing}`
        : cardAction;
  return (
    <>
      {links.map((link) => {
        const className = link.primary ? primaryClass : secondaryClass;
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
