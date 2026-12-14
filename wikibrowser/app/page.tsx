// Where: wikibrowser/app/page.tsx
// What: Editorial, low-clutter public landing page putting the cited Law & Tax Knowledge Hub first, followed by user-owned personal AI memory.
// Why: Keep Worker CPU light and let typography, whitespace, and a few clear focal points do the work instead of nested boxes and paragraphs.
import { AppLink as Link } from "@/components/app-link";
import { PublicHubShowcase } from "@/components/public-hub-showcase";
import { CURATED_HUB_DATABASE_IDS } from "@/lib/public-hub";
import type { ReactNode } from "react";

const HUB_PACK_COUNT = CURATED_HUB_DATABASE_IDS.size;

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";

const linkPreviewImage = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Kinic Wiki — Portable, User-Owned AI Memory"
};

export const metadata: Record<string, unknown> = {
  title: "Kinic Wiki — Portable, User-Owned AI Memory & Cited Rule Packs",
  description: "Law & tax references grounded in official sources + your own editable Markdown notes. One memory you own across AI tools.",
  openGraph: {
    title: "Kinic Wiki — Portable, User-Owned AI Memory & Cited Rule Packs",
    description: "Law & tax references grounded in official sources + your own editable Markdown notes. One memory you own across AI tools.",
    images: [linkPreviewImage]
  },
  twitter: {
    card: "summary_large_image",
    title: "Kinic Wiki — Portable, User-Owned AI Memory & Cited Rule Packs",
    description: "Law & tax references grounded in official sources + your own editable Markdown notes. One memory you own across AI tools.",
    images: [
      {
        url: "/twitter-image.png",
        alt: linkPreviewImage.alt
      }
    ]
  }
};

const memoryStages = [
  {
    number: "01",
    label: "Check or Save",
    title: `Search ${HUB_PACK_COUNT} cited rule packs or drop your own notes.`
  },
  {
    number: "02",
    label: "Organize",
    title: "Auto-sorted into clean, editable Markdown."
  },
  {
    number: "03",
    label: "Reuse",
    title: "Use in Claude, ChatGPT, or on your phone — or export Markdown anytime."
  }
];

const trustPoints = [
  {
    label: "Owned by you",
    text: "Editable Markdown in a database you control — export portable Markdown bundles and switch AI models anytime."
  },
  {
    label: "Visible sources",
    text: "Original laws, pages, and chats stay attached."
  },
  {
    label: "One-click fixes",
    text: "Edit any cited note the moment something changes."
  }
];

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const eyebrow = "font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accentText";
const sectionHeading = "text-3xl font-semibold leading-[1.1] tracking-[-0.035em] text-ink sm:text-[2.5rem]";
const navLink = `hidden min-h-10 items-center rounded-full px-3 text-sm font-medium text-muted no-underline transition-colors hover:bg-paper hover:text-ink ${focusRing}`;
const primaryButton = `inline-flex items-center justify-center rounded-full bg-action font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const quietButton = `inline-flex items-center justify-center rounded-full bg-white font-semibold text-ink no-underline ring-1 ring-line transition-colors hover:bg-paper hover:ring-midLine ${focusRing}`;
const textLink = `font-medium text-muted underline-offset-4 transition-colors hover:text-ink hover:underline ${focusRing}`;

export default function HomePage() {
  return (
    <main className="min-h-screen overflow-hidden bg-white text-ink">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-white/80 px-4 py-3 backdrop-blur-md sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className={`flex shrink-0 items-center gap-2.5 rounded-lg text-sm font-semibold tracking-[-0.01em] text-ink no-underline ${focusRing}`} href="/">
            <img className="h-8 w-8 rounded-lg sm:h-9 sm:w-9" src="/kinic-mark.png" alt="" width={36} height={36} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex items-center gap-1">
            <a className={`${navLink} sm:inline-flex`} href="#knowledge-hub">
              Law &amp; Tax Hub
            </a>
            <a className={`${navLink} sm:inline-flex`} href="#use-cases">
              Personal Memory
            </a>
            <Link className={`${navLink} lg:inline-flex`} href="/products">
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

      {/* 1. Hero */}
      <section className="relative isolate bg-white px-4 pb-20 pt-16 sm:px-6 sm:pb-28 sm:pt-24">
        <div
          className="pointer-events-none absolute right-[-12%] top-[-30%] -z-10 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.12),transparent)]"
          aria-hidden="true"
        />
        <div className="mx-auto max-w-[1180px]">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span>Portable · User-owned AI memory</span>
          </p>
          <h1 className="mt-7 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5.25rem]">
            One memory you own <span className="block text-muted">for every AI.</span>
          </h1>
          <p className="mt-6 max-w-[520px] text-base leading-7 text-muted sm:text-lg sm:leading-8">
            Law &amp; tax references grounded in official sources plus your own Markdown notes — cited, editable, and ready in Claude or ChatGPT.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <a className={`${primaryButton} min-h-12 px-6 text-sm`} href="#knowledge-hub">
              Try Law &amp; Tax Hub Free
            </a>
            <Link className={`${quietButton} min-h-12 px-6 text-sm`} href="/dashboard">
              Start Free Memory →
            </Link>
            <a className={`inline-flex min-h-12 items-center px-2 text-sm ${textLink}`} href="#memory-flow">
              See how it works
            </a>
          </div>
        </div>
      </section>

      {/* 2. Flagship: Live Public Knowledge Hub */}
      <PublicHubShowcase />

      {/* 3. Personal Memory: Before / After */}
      <section className="bg-white scroll-mt-16 px-4 py-20 sm:px-6 sm:py-28" id="use-cases">
        <div className="mx-auto max-w-[1180px]">
          <p className={eyebrow}>Personal memory</p>
          <h2 className={`mt-3 ${sectionHeading}`}>
            Stop repeating yourself to every AI.
          </h2>

          <div className="mt-12 grid gap-4 lg:grid-cols-2">
            <article className="rounded-3xl bg-paper p-7 sm:p-9">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Before</p>
              <p className="mt-4 text-lg font-medium leading-7 tracking-[-0.01em] text-muted">
                AI guesses on laws and forgets your context every new chat.
              </p>
            </article>
            <article className="rounded-3xl bg-white p-7 shadow-card ring-1 ring-accentLine sm:p-9">
              <p className={eyebrow}>With Kinic</p>
              <p className="mt-4 text-lg font-semibold leading-7 tracking-[-0.01em] text-ink">
                Save cited rules and your Markdown notes once — reuse them across your AI tools with sources attached.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* 4. How it works */}
      <section className="bg-paper scroll-mt-16 px-4 py-20 sm:px-6 sm:py-28" id="memory-flow">
        <div className="mx-auto max-w-[1180px]">
          <p className={eyebrow}>How it works</p>
          <h2 className={`mt-3 ${sectionHeading}`}>
            Save once. Reuse everywhere.
          </h2>
          <ol className="mt-12 grid gap-10 lg:grid-cols-3 lg:gap-8">
            {memoryStages.map((stage) => (
              <li className="border-t border-midLine pt-6" key={stage.label}>
                <span className="font-mono text-xs font-semibold tracking-[0.12em] text-accentText">
                  {stage.number} — {stage.label.toUpperCase()}
                </span>
                <p className="mt-3 text-xl font-semibold leading-7 tracking-[-0.02em] text-ink">{stage.title}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 5. Start with zero installs */}
      <section className="bg-white px-4 py-20 sm:px-6 sm:py-28">
        <div className="mx-auto max-w-[1180px]">
          <p className={eyebrow}>Zero installs required</p>
          <h2 className={`mt-3 ${sectionHeading}`}>
            Start in your browser. Add shortcuts later.
          </h2>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            <SurfaceCard subtitle="No install" title="Web Memory" description="Create a free memory, save notes, and ask with citations." marker="WEB">
              <Link className={`${primaryButton} min-h-10 px-4 text-sm`} href="/dashboard">
                Start Free Memory
              </Link>
            </SurfaceCard>

            <SurfaceCard subtitle="No install" title="Connect your AI" description="Use the Kinic Wiki app in ChatGPT (shared with Codex), or connect Claude Code via remote MCP." marker="AI">
              <Link className={`${quietButton} min-h-10 px-4 text-sm`} href="/docs/connect">
                Connect AI Guide
              </Link>
            </SurfaceCard>

            <SurfaceCard subtitle="Optional" title="Clipper & iOS" description="One-tap capture from Chrome or iPhone Safari." marker="APP">
              <a className={`${quietButton} min-h-10 px-3.5 text-xs`} href={CLIPPER_STORE_URL} rel="noopener noreferrer" target="_blank">
                Install Clipper
              </a>
              <a className={`${quietButton} min-h-10 px-3.5 text-xs`} href={APP_STORE_URL} rel="noopener noreferrer" target="_blank">
                Get the iOS app
              </a>
              <div className="flex w-full flex-wrap gap-x-4 gap-y-1 text-xs">
                <Link className={textLink} href="/docs/clipper">
                  Read the Clipper guide →
                </Link>
                <Link className={textLink} href="/docs/ios">
                  iOS setup &amp; troubleshooting →
                </Link>
              </div>
            </SurfaceCard>
          </div>
        </div>
      </section>

      {/* 6. Trust */}
      <section className="bg-paper px-4 py-20 sm:px-6 sm:py-28">
        <div className="mx-auto max-w-[1180px]">
          <h2 className={sectionHeading}>
            Memory you can inspect and fix.
          </h2>
          <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {trustPoints.map((point) => (
              <article className="border-t border-midLine pt-6" key={point.label}>
                <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">{point.label}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{point.text}</p>
              </article>
            ))}
          </div>
          <p className="mt-10 text-sm text-muted">
            Need client-encrypted storage for passwords, <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-ink">.env</code> secrets, or private files outside Wiki AI connectors?{" "}
            <Link className="font-semibold text-accentText underline underline-offset-4 hover:text-ink" href="/vault">
              Explore Private Vault →
            </Link>
          </p>
        </div>
      </section>

      {/* 7. Final CTA + Developers */}
      <section className="bg-white px-4 py-20 sm:px-6 sm:py-28" id="developers">
        <div className="mx-auto max-w-[1180px]">
          <div className="relative isolate flex flex-col gap-8 overflow-hidden rounded-3xl bg-action px-7 py-12 text-onAction sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:py-16">
            <div
              className="pointer-events-none absolute -right-24 -top-32 -z-10 h-[420px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.35),transparent)]"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.035em] sm:text-5xl">
                Start your free memory today.
              </h2>
              <p className="mt-3 text-sm text-onAction/70">Free starter memory · No credit card needed.</p>
            </div>
            <Link className={`inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-onAction px-7 text-sm font-semibold text-action no-underline transition-opacity hover:opacity-90 ${focusRing}`} href="/dashboard">
              Start Free Memory
            </Link>
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">
              For developers: <code className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-xs text-ink">kinic-vfs-cli</code> &amp; direct canister APIs
            </p>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link className={`${quietButton} min-h-9 px-4 text-xs`} href="/docs/cli">
                Install the CLI
              </Link>
              <Link className={`${quietButton} min-h-9 px-4 text-xs`} href="/docs/canister-api">
                Canister API
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line bg-white px-4 py-8 text-sm text-muted sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Footer navigation">
          <span className="font-medium text-ink">Kinic Wiki</span>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Link className={textLink} href="/products">Products</Link>
            <Link className={textLink} href="/vault">Private Vault</Link>
            <Link className={textLink} href="/docs">Docs</Link>
            <Link className={textLink} href="/ios">iOS App</Link>
            <Link className={textLink} href="/support">Support</Link>
            {/* Metrics is a public read-only page, so it is reachable from the marketing footer rather than the console sidebar. */}
            <Link className={textLink} href="/metrics">Metrics</Link>
            <a className={textLink} href="/llms.txt">llms.txt</a>
            <Link className={textLink} href="/privacy-policy">Privacy Policy</Link>
          </div>
        </nav>
      </footer>
    </main>
  );
}

function SurfaceCard({ children, description, marker, subtitle, title }: { children: ReactNode; description: string; marker: string; subtitle: string; title: string }) {
  return (
    <article className="group flex flex-col rounded-3xl bg-paper p-7 ring-1 ring-transparent transition-shadow hover:bg-white hover:shadow-card hover:ring-line">
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-accentText">{subtitle}</p>
        <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-muted" aria-hidden="true">{marker}</span>
      </div>
      <h3 className="mt-5 text-2xl font-semibold tracking-[-0.03em] text-ink">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-7">{children}</div>
    </article>
  );
}
