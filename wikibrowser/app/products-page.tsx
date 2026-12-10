// Where: wikibrowser/app/products-page.tsx
// What: Public overview page showcasing the entire Kinic Wiki & Vault ecosystem — shipped channels, flagship canisters, architecture flow, apps, and developer tools.
// Why: Give visitors, teammates, and partners one shareable, visual catalog that proves what is live today and how every surface connects.

import { AppLink as Link } from "@/components/app-link";
import { PRODUCT_CATALOG_ITEMS } from "@/lib/public-hub";
import type { LucideIcon } from "lucide-react";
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
const eyebrow = "font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accentText";
const sectionHeading = "text-3xl font-semibold leading-[1.12] tracking-[-0.035em] text-ink sm:text-[2.5rem]";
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
  { label: "Web Apps", value: "wiki.kinic.xyz & vault.kinic.xyz" },
  { label: "iOS App Store", value: "KinicWiki · iOS 18+" },
  { label: "Chrome Web Store", value: "Clipper (Wiki & Vault)" },
  { label: "ChatGPT & Codex", value: "Official App + Remote MCP" },
  { label: "npm Package", value: "kinic-vfs-cli (Wiki & .env)" },
  { label: "On-Chain", value: "2 Isolated IC Canisters" }
];

const architectureColumns = [
  {
    step: "01",
    label: "Capture",
    title: "Bring context from anywhere",
    nodes: [
      { name: "Chrome Clipper (Wiki & Vault)", detail: "AI chats, web tabs, ChatGPT Recall & Vault popup" },
      { name: "iOS Share Sheet & Work Items", detail: "Safari & X URLs, offline queue & Home Screen widget" },
      { name: "Web & CLI Ingest", detail: "Markdown edits, GitHub repos & encrypted .env push" }
    ]
  },
  {
    step: "02",
    label: "Store On-Chain",
    title: "Two strictly isolated canisters",
    nodes: [
      { name: "Kinic Wiki Canister", detail: "/Memory · /Knowledge · /Skills · /Sessions · /Sources" },
      { name: "Kinic Vault Canister", detail: "vetKD + AES-256-GCM v3 · Separate origin & II (never AI)" }
    ]
  },
  {
    step: "03",
    label: "Reuse & Share",
    title: "Every AI, device & local runtime",
    nodes: [
      { name: "On-Demand AI Connectors", detail: "ChatGPT/Codex official app + Claude Code OAuth MCP" },
      { name: "Local Hooks & Diskless .env", detail: "Lifecycle agent plugins & in-memory CLI env run" },
      { name: "Public Hub, iOS & Marketplace", detail: "19 free packs, cited Ask AI & paid reader access" }
    ]
  }
];

// Record<ProductCatalogId, ProductDetail> enforces an exact 1:1 mapping with PRODUCT_CATALOG_ITEMS at compile time.
const productDetailsById: Record<ProductCatalogId, ProductDetail> = {
  wiki: {
    section: "flagship",
    icon: BookOpen,
    badge: "Flagship · AI-Readable Memory",
    tagline: "Structured, cited knowledge your AI can search and update.",
    summary: "Canister-backed four-store workspace for browsing, searching, and editing Markdown knowledge graphs with member roles, cycles billing, and public node publishing.",
    highlights: [
      "etag-guarded edits & atomic batch writes for safe agent workflows",
      "Owner, Writer, and Reader roles with anonymous public reads",
      "Publish individual notes at /p/<public-id> or sell access"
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
    tagline: "Client-encrypted passwords, .env secrets, notes, and files — off-limits to every AI.",
    summary: "Standalone canister and workspace (vault.kinic.xyz) with its own Internet Identity derivation origin. Derives root keys via IC vetKD and encrypts client-side with AES-256-GCM v3, with revision history and irreversible purge.",
    highlights: [
      "Structured .env secret editor on Web & iOS, plus diskless CLI injection (env run)",
      "Logins with iOS AutoFill & Clipper Vault popup, 256 KiB notes, and 10 MiB files (100 MiB/Vault)",
      "Owner, Editor & Viewer sharing, KINIC funding (10B cycle starter grant), and /embed Wiki frames"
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
    summary: "Native iPhone and iPad app combining Wiki capture, Work Items, citation-checked Ask AI, and an isolated Kinic Vault tab (separate II session & Keychain) with Face ID unlock and iOS AutoFill.",
    highlights: [
      "Share Sheet URL capture (with offline queue) plus Work Items & Home Screen widget",
      "Browse all 5 roots, edit Markdown with etag guards, and run citation-checked Ask AI",
      "Dedicated Vault tab: logins, password generator, auto-remasking .env editor, Face ID & AutoFill"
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
    summary: "19 curated, primary-source packs across Law & Tax, Payments & Stores, Security & Cloud, and AI & Web3 — inspectable in the browser or queried free via zero-auth MCP.",
    highlights: [
      "Cited primary-source articles",
      "Zero-login MCP & llms.txt discovery",
      "One-click clip into personal memory"
    ],
    links: [
      { kind: "document", label: "Explore Hub", href: "/#knowledge-hub", primary: true },
      { kind: "document", label: "llms.txt", href: "/llms.txt" }
    ]
  },
  clipper: {
    section: "surfaces",
    icon: Chrome,
    badge: "Chrome Web Store · Wiki & Vault",
    summary: "Single Chrome extension (Kinic Wiki & Vault) for capturing AI chats and web tabs into Wiki, injecting Recall context into ChatGPT, and accessing Kinic Vault from its toolbar popup.",
    highlights: [
      "Export ChatGPT, Claude & Gemini chats or active tabs to /Sources + generate Wiki pages",
      "In-chat Recall: Jev-reranked /Knowledge & /Sources citations inserted via Add context",
      "Integrated Kinic Vault popup & independent Vault auth flow"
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
    summary: "Publish curated databases for paid reader access on the Marketplace, and browse versioned SKILL.md agent packages with run evidence in the Skill Registry.",
    highlights: [
      "KINIC-powered reader entitlements",
      "Versioned draft → reviewed → promoted skill lifecycle",
      "Public /skills/<database-id> catalog"
    ],
    links: [
      { kind: "internal", label: "Marketplace", href: "/marketplace", primary: true },
      { kind: "internal", label: "Skill Docs", href: "/docs/skills" }
    ]
  },
  mcp: {
    section: "developers",
    icon: Plug,
    badge: "On-Demand AI Tools · OAuth & Free",
    summary: "Remote tool interfaces models call on demand during chat: the official Kinic Wiki app in ChatGPT (shared with Codex), Private Remote MCP for Claude Code & local OAuth clients, and the free Public Hub MCP.",
    highlights: [
      "ChatGPT & Codex: official Apps & Connectors app (no custom MCP URL needed)",
      "Private OAuth MCP (7 read + 8 mutation tools) for Claude Code & loopback-OAuth clients",
      "Zero-auth Public Hub MCP (ask_hub) for Claude Web/Desktop, Claude Code, Codex & Cursor"
    ],
    links: [
      { kind: "internal", label: "Connect Guide", href: "/docs/connect", primary: true },
      { kind: "internal", label: "Docs", href: "/docs" }
    ]
  },
  cli: {
    section: "developers",
    icon: TerminalSquare,
    badge: "npm · macOS arm64 & Linux x64",
    summary: "Operator CLI for etag-guarded Wiki VFS edits, Skill Store workflows, OKF Context Packs, GitHub ingest, agent learning setup, and client-decrypted Kinic Vault .env secrets.",
    highlights: [
      "Diskless Vault .env injection in memory (env run) plus atomic 0600 pull, push & list",
      "Execution-variable blocklist & shared-Vault trust guards keep secrets out of AI reach",
      "SHA-256 verified release binaries with JSON output for automation & CI"
    ],
    codeSnippet: "npm install -g kinic-vfs-cli\nkinic-vfs-cli env run \"my-app/.env\" -- npm run dev",
    links: [{ kind: "internal", label: "CLI Guide", href: "/docs/cli", primary: true }]
  },
  plugins: {
    section: "developers",
    icon: Blocks,
    badge: "Lifecycle Hooks & Skills",
    summary: "Unlike on-demand MCP tools, local agent plugins hook directly into coding-harness lifecycles via kinic-vfs-cli — paired with reusable SKILL.md workflow guides.",
    highlights: [
      "Lifecycle hooks (Prompt / Tool / Stop): automatic recall injection & run-evidence capture",
      "Guarded continual learning on Codex, Claude Code & DeepSeek Harness; skill-run capture on Hermes",
      "Workflow skills (query, ingest, edit, lint, MCP) + agent setup / doctor diagnostics"
    ],
    links: [
      { kind: "internal", label: "CLI & Agent Setup", href: "/docs/cli", primary: true },
      { kind: "internal", label: "Workflow Skills", href: "/docs/skills" }
    ]
  },
  "store-api": {
    section: "developers",
    icon: Cpu,
    badge: "On-chain · IC",
    summary: "Direct read-only Internet Computer canister queries (memory_manifest, query_context, source_evidence, export_snapshot, fetch_updates) and OpenAI/Anthropic-compatible Rust tool schemas.",
    highlights: [
      "Direct IC canister query integration",
      "Embedded OpenAI & Anthropic tool schemas",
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
        {/* 1. Hero + Shipped Proof */}
        <section className="relative isolate bg-white px-4 pb-12 pt-12 sm:px-6 sm:pb-20 sm:pt-20">
          <div
            className="pointer-events-none absolute right-[-12%] top-[-30%] -z-10 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.11),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto max-w-[1180px]">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
              <Database aria-hidden size={13} />
              <span>Kinic Ecosystem · {totalProductsCount} shipped products &amp; interfaces</span>
            </p>
            <h1 className="mt-7 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5rem]">
              Everything we build
              <span className="block text-muted">for verified AI memory.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Not a single app or prototype — a full production stack spanning two Internet Computer canisters, native iOS, Chrome, ChatGPT &amp; Codex, Remote MCP, local agent hooks, and CLI tools.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a className={primaryButton} href="#surfaces">
                Apps &amp; Surfaces
              </a>
              <a className={quietButton} href="#developers">
                AI &amp; Developer Tools
              </a>
              <Link className={`${textLink} px-3 py-2`} href="/dashboard">
                Open Dashboard <ArrowRight aria-hidden size={15} />
              </Link>
            </div>

            {/* Shipped Proof Strip */}
            <dl className="mt-12 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-7 sm:grid-cols-3 lg:grid-cols-6">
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

        {/* 2. Flagship Core Products */}
        <section className="bg-paper scroll-mt-16 px-4 py-14 sm:px-6 sm:py-24" id="flagship">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>Two core canisters</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              One layer for AI memory. One vault for human secrets.
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              Everything in the Kinic ecosystem builds on two strictly separated Internet Computer canisters with clear trust boundaries.
            </p>
            <div className="mt-12 grid gap-5 lg:grid-cols-2">
              {flagshipProducts.map((item) => (
                <FlagshipCard item={item} key={item.id} />
              ))}
            </div>
          </div>
        </section>

        {/* 3. Architecture Map */}
        <section className="bg-white px-4 py-14 sm:px-6 sm:py-24">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>How it fits together</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Capture once. Store on-chain. Reuse everywhere.
            </h2>
            <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-start lg:gap-4">
              {architectureColumns.map((column, index) => (
                <div className="contents" key={column.step}>
                  <div className="border-t border-midLine pt-5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
                      {column.step} — {column.label}
                    </span>
                    <h3 className="mt-2.5 text-lg font-semibold tracking-[-0.02em] text-ink">{column.title}</h3>
                    <ul className="mt-4 divide-y divide-line">
                      {column.nodes.map((node) => (
                        <li className="py-3 first:pt-0 last:pb-0" key={node.name}>
                          <p className="text-sm font-semibold text-ink">{node.name}</p>
                          <p className="mt-0.5 text-xs leading-5 text-muted">{node.detail}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {index < architectureColumns.length - 1 ? (
                    <div className="hidden items-center justify-center pt-5 text-muted lg:flex lg:px-1" aria-hidden="true">
                      <ArrowRight size={18} />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Apps & Surfaces */}
        <section className="bg-paper scroll-mt-16 px-4 py-14 sm:px-6 sm:py-24" id="surfaces">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>Apps &amp; Surfaces</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Mobile, browser, public hub, and marketplace.
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              Direct surfaces for capturing sources on the go, browsing 19 verified packs, and publishing databases or skills.
            </p>

            {/* Featured iOS Showcase with real app screenshots */}
            <article className="mt-12 grid gap-8 overflow-hidden rounded-3xl bg-white p-6 ring-1 ring-line sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,420px)] lg:items-center">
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
                  <ProductLinks links={iosProduct.links} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3" aria-label="KinicWiki iOS app screenshots">
                <figure className="overflow-hidden rounded-2xl bg-paper p-2 ring-1 ring-line">
                  <img
                    className="h-auto w-full rounded-xl"
                    src="/ios/browse-knowledge.webp"
                    alt="KinicWiki iOS Browse screen showing Sources, Knowledge, Memory, Sessions, and Skills"
                    loading="lazy"
                    width={390}
                    height={844}
                  />
                </figure>
                <figure className="overflow-hidden rounded-2xl bg-paper p-2 ring-1 ring-line">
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
                <ProductCard item={item} key={item.id} surface="white" />
              ))}
            </div>
          </div>
        </section>

        {/* 5. AI & Developer Infrastructure */}
        <section className="bg-white scroll-mt-16 px-4 py-14 sm:px-6 sm:py-24" id="developers">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>AI &amp; Developer Infrastructure</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Built for coding agents and automation.
            </h2>
              <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
                Connect AI assistants on demand over official apps and Remote MCP, hook into local coding-agent lifecycles, inject encrypted Vault <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-sm text-ink">.env</code> secrets in memory, or query the canister directly.
              </p>
            <div className="mt-12 grid gap-4 md:grid-cols-2">
              {developerTools.map((item) => (
                <ProductCard item={item} key={item.id} surface="paper" />
              ))}
            </div>
          </div>
        </section>

        {/* 6. Final CTA */}
        <section className="bg-paper px-4 py-14 sm:px-6 sm:py-24">
          <div className="mx-auto max-w-[1180px]">
            <div className="relative isolate flex flex-col gap-8 overflow-hidden rounded-3xl bg-action px-7 py-12 text-onAction sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:py-16">
              <div
                className="pointer-events-none absolute -right-24 -top-32 -z-10 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.35),transparent)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.035em] sm:text-5xl">
                  Start with one free memory.
                </h2>
                <p className="mt-3 text-sm text-onAction/70">
                  Create a database in your browser, then connect ChatGPT &amp; Codex, Claude Code, iOS, or Vault whenever you need them.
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

      {/* Compact visual boundary preview */}
      <div className="mt-5 rounded-2xl bg-paper p-4 ring-1 ring-line">
        {isVault ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 ring-1 ring-line">
              <ShieldCheck aria-hidden className="text-accentText" size={12} />
              vault.kinic.xyz
            </span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">vetKD + AES-256-GCM v3</span>
            <span className="rounded-full bg-white px-2.5 py-1 text-muted ring-1 ring-line">No MCP / AI access</span>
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

function ProductCard({ item, surface = "paper" }: { item: ProductItem; surface?: "paper" | "white" }) {
  const Icon = item.icon;
  const cardBg = surface === "white" ? "bg-white ring-line hover:shadow-card" : "bg-paper ring-transparent hover:bg-white hover:shadow-card hover:ring-line";
  return (
    <article className={`flex min-w-0 flex-col rounded-3xl p-6 ring-1 transition-shadow sm:p-7 ${cardBg}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={17} />
      </div>
      <h3 className="mt-5 text-xl font-semibold tracking-[-0.025em] text-ink">{item.title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{item.summary}</p>
      {item.codeSnippet ? (
        <pre className="mt-4 overflow-x-auto rounded-xl bg-white px-3.5 py-2.5 font-mono text-[11px] leading-5 text-ink ring-1 ring-line">
          <code>{item.codeSnippet}</code>
        </pre>
      ) : null}
      <ul className="mt-5 space-y-1.5 border-t border-line/80 pt-4 text-xs leading-5 text-muted">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2" key={highlight}>
            <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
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

function ProductLinks({ links }: { links: ProductLink[] }) {
  return (
    <>
      {links.map((link) => {
        const className = link.primary ? cardPrimaryAction : cardAction;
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
