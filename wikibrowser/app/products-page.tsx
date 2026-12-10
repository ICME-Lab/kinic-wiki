// Where: wikibrowser/app/products-page.tsx
// What: Public overview page listing every product, surface, and developer interface in the Kinic Wiki & Vault ecosystem.
// Why: Give visitors, teammates, and partners one shareable catalog showing how our apps, MCP servers, CLI, and canisters fit together.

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
type ProductSection = "surfaces" | "developers";

type ProductDetail = {
  section: ProductSection;
  icon: LucideIcon;
  badge: string;
  summary: string;
  highlights: string[];
  links: ProductLink[];
};

type ProductItem = ProductDetail & {
  id: ProductCatalogId;
  title: string;
};

const architectureLayers = [
  {
    number: "01",
    label: "Capture",
    title: "Collect evidence anywhere.",
    text: "Clip web pages and AI chats from Chrome, share URLs from iPhone Safari, ingest GitHub repos with the CLI, or write directly in the browser."
  },
  {
    number: "02",
    label: "Store",
    title: "Two isolated on-chain layers.",
    text: "Kinic Wiki organizes AI-readable Memory, Knowledge, Skills, Sessions, and Sources on-chain. Kinic Vault keeps human-only secrets E2E encrypted on a separate canister."
  },
  {
    number: "03",
    label: "Reuse",
    title: "Query from every AI & device.",
    text: "Connect ChatGPT, Codex, Claude, Cursor, CLI scripts, or iOS Ask AI — with cited primary sources, etag-guarded edits, and marketplace publishing."
  }
];

// Record<ProductCatalogId, ProductDetail> enforces an exact 1:1 mapping with PRODUCT_CATALOG_ITEMS at compile time.
const productDetailsById: Record<ProductCatalogId, ProductDetail> = {
  wiki: {
    section: "surfaces",
    icon: BookOpen,
    badge: "Live · Web",
    summary: "Canister-backed four-store workspace for browsing, searching, and editing Markdown knowledge graphs with member roles, cycles billing, and public node publishing.",
    highlights: ["Four stores: Memory, Knowledge, Skills, Sessions", "Public node links at /p/<public-id>", "Owner, Writer, and Reader access control"],
    links: [
      { kind: "internal", label: "Open Dashboard", href: "/dashboard", primary: true },
      { kind: "internal", label: "Docs", href: "/docs" }
    ]
  },
  hub: {
    section: "surfaces",
    icon: Globe2,
    badge: "Live · Free",
    summary: "19 curated, primary-source packs across Law & Tax, Payments & Stores, Security & Cloud, and AI & Web3 — inspectable in the browser or queried free via zero-auth MCP.",
    highlights: ["Cited primary-source articles", "Zero-login MCP & llms.txt discovery", "One-click clip into personal memory"],
    links: [
      { kind: "document", label: "Explore Hub", href: "/#knowledge-hub", primary: true },
      { kind: "document", label: "llms.txt", href: "/llms.txt" }
    ]
  },
  vault: {
    section: "surfaces",
    icon: LockKeyhole,
    badge: "Live · Isolated",
    summary: "Standalone, browser-encrypted vault for passwords, .env developer secrets, private notes, and file attachments on its own origin and Internet Computer canister.",
    highlights: [
      "Client-side vetKD + AES-GCM encryption",
      "iOS AutoFill, Chrome extension & .env editor",
      "Dedicated vault.kinic.xyz canister & Wiki embeds"
    ],
    links: [
      { kind: "internal", label: "Overview", href: "/vault", primary: true },
      { kind: "external", label: "Open Vault", href: VAULT_ORIGIN }
    ]
  },
  ios: {
    section: "surfaces",
    icon: Smartphone,
    badge: "App Store · iOS 18+",
    summary: "Native iPhone and iPad app with Share Sheet URL capture, database browsing and editing, citation-checked Ask AI, widgets, and Vault password AutoFill.",
    highlights: ["One-tap Share Extension from Safari & X", "Citation-checked Ask AI over your databases", "App Store database credits"],
    links: [
      { kind: "internal", label: "Overview", href: "/ios", primary: true },
      { kind: "external", label: "App Store", href: APP_STORE_URL },
      { kind: "internal", label: "Guide", href: "/docs/ios" }
    ]
  },
  clipper: {
    section: "surfaces",
    icon: Chrome,
    badge: "Chrome Web Store",
    summary: "Browser extension that captures ChatGPT, Claude, and Gemini conversations plus active-tab snapshots as /Sources evidence and generates review-ready wiki pages.",
    highlights: ["AI chat & web page evidence capture", "DeepSeek-assisted wiki page synthesis", "Direct save to authorized databases"],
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
    highlights: ["KINIC-powered reader entitlements", "Versioned draft → promoted skill lifecycle", "Public /skills/<database-id> catalog"],
    links: [
      { kind: "internal", label: "Marketplace", href: "/marketplace", primary: true },
      { kind: "internal", label: "Skill Docs", href: "/docs/skills" }
    ]
  },
  mcp: {
    section: "developers",
    icon: Plug,
    badge: "Live · OAuth & Free",
    summary: "Official Kinic Wiki app in ChatGPT (shared with Codex), Private Remote MCP with Internet Identity OAuth for Claude & Claude Code, and the free Public Hub MCP.",
    highlights: ["Official ChatGPT & Codex connector", "7 read + 8 atomic write MCP tools", "Free zero-auth Hub MCP endpoint"],
    links: [
      { kind: "internal", label: "Connect Guide", href: "/docs/connect", primary: true },
      { kind: "internal", label: "Docs", href: "/docs" }
    ]
  },
  cli: {
    section: "developers",
    icon: TerminalSquare,
    badge: "npm · macOS arm64 & Linux x64",
    summary: "Scriptable operator CLI for etag-guarded node edits, atomic batch writes, Skill Store workflows, OKF Context Pack exports, GitHub ingest, and continual learning.",
    highlights: ["npm install -g kinic-vfs-cli", "SHA-256 verified release binaries", "JSON output for automation & CI"],
    links: [{ kind: "internal", label: "CLI Guide", href: "/docs/cli", primary: true }]
  },
  plugins: {
    section: "developers",
    icon: Blocks,
    badge: "Coding Agents",
    summary: "Adapters for Codex, Claude Code, and DeepSeek Harness (recall, run evidence, continual learning), skill-run capture for Hermes, plus reusable workflow skills.",
    highlights: ["Continual learning & guarded lesson revision", "Query, ingest, edit, lint & MCP skills", "Portable project-level setup via CLI"],
    links: [
      { kind: "internal", label: "Skill Guides", href: "/docs/skills", primary: true },
      { kind: "internal", label: "CLI Setup", href: "/docs/cli" }
    ]
  },
  "store-api": {
    section: "developers",
    icon: Cpu,
    badge: "On-chain · IC",
    summary: "Direct read-only Internet Computer canister queries (memory_manifest, query_context, source_evidence, export_snapshot) and OpenAI/Anthropic-compatible Rust tool schemas.",
    highlights: ["Direct IC canister integration", "Embedded OpenAI & Anthropic schemas", "Verifiable on-chain storage"],
    links: [{ kind: "internal", label: "Canister API", href: "/docs/canister-api", primary: true }]
  }
};

const allProducts: ProductItem[] = PRODUCT_CATALOG_ITEMS.map((item) => ({
  id: item.id,
  title: item.name,
  ...productDetailsById[item.id]
}));

const appSurfaces = allProducts.filter((item) => item.section === "surfaces");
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
        {/* 1. Hero */}
        <section className="relative isolate bg-white px-4 pb-14 pt-12 sm:px-6 sm:pb-24 sm:pt-20">
          <div
            className="pointer-events-none absolute right-[-12%] top-[-30%] -z-10 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.11),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto max-w-[1180px]">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
              <Database aria-hidden size={13} />
              <span>Kinic Ecosystem · {totalProductsCount} shipped surfaces &amp; tools</span>
            </p>
            <h1 className="mt-7 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5rem]">
              Everything we build
              <span className="block text-muted">for verified AI memory.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              One canister-backed knowledge system, an isolated end-to-end encrypted Vault, native apps, and agent-ready interfaces — built so your memory stays inspectable, portable, and yours.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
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
          </div>
        </section>

        {/* 2. How it fits together */}
        <section className="bg-paper px-4 py-14 sm:px-6 sm:py-24">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>How it fits together</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Capture once. Store on-chain. Reuse everywhere.
            </h2>
            <ol className="mt-12 grid gap-10 lg:grid-cols-3 lg:gap-8">
              {architectureLayers.map((layer) => (
                <li className="border-t border-midLine pt-6" key={layer.label}>
                  <span className="font-mono text-xs font-semibold tracking-[0.12em] text-accentText">
                    {layer.number} — {layer.label.toUpperCase()}
                  </span>
                  <h3 className="mt-3 text-xl font-semibold leading-7 tracking-[-0.02em] text-ink">{layer.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{layer.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 3. Apps & Surfaces */}
        <section className="bg-white scroll-mt-16 px-4 py-14 sm:px-6 sm:py-24" id="surfaces">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>Apps &amp; Surfaces</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Web, mobile, browser, and encrypted vault.
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              Direct surfaces for capturing sources, editing structured notes, browsing verified packs, and isolating private secrets.
            </p>
            <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {appSurfaces.map((item) => (
                <ProductCard item={item} key={item.id} />
              ))}
            </div>
          </div>
        </section>

        {/* 4. AI & Developer Infrastructure */}
        <section className="bg-paper scroll-mt-16 px-4 py-14 sm:px-6 sm:py-24" id="developers">
          <div className="mx-auto max-w-[1180px]">
            <p className={eyebrow}>AI &amp; Developer Infrastructure</p>
            <h2 className={`mt-3 ${sectionHeading}`}>
              Built for coding agents and automation.
            </h2>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted">
              Connect any AI assistant over MCP or official apps, automate with the CLI, or call the Internet Computer canister directly.
            </p>
            <div className="mt-12 grid gap-4 md:grid-cols-2">
              {developerTools.map((item) => (
                <ProductCard item={item} key={item.id} surface="white" />
              ))}
            </div>
          </div>
        </section>

        {/* 5. Final CTA */}
        <section className="bg-white px-4 py-14 sm:px-6 sm:py-24">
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
                  Create a database in your browser, then add ChatGPT, Claude, iOS, or Vault whenever you need them.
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

function ProductCard({ item, surface = "paper" }: { item: ProductItem; surface?: "paper" | "white" }) {
  const Icon = item.icon;
  const cardBg = surface === "white" ? "bg-white ring-line hover:shadow-card" : "bg-paper ring-transparent hover:bg-white hover:shadow-card hover:ring-line";
  return (
    <article className={`flex flex-col rounded-3xl p-6 ring-1 transition-shadow sm:p-7 ${cardBg}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
          {item.badge}
        </span>
        <Icon aria-hidden className="shrink-0 text-muted" size={17} />
      </div>
      <h3 className="mt-5 text-xl font-semibold tracking-[-0.025em] text-ink">{item.title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{item.summary}</p>
      <ul className="mt-5 space-y-1.5 border-t border-line/80 pt-4 text-xs leading-5 text-muted">
        {item.highlights.map((highlight) => (
          <li className="flex items-start gap-2" key={highlight}>
            <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        {item.links.map((link) => {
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
      </div>
    </article>
  );
}
