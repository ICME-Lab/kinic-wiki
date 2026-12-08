// Where: wikibrowser/app/page.tsx
// What: Concise, scannable public landing page putting the verified Law & Tax Knowledge Hub first, followed by personal AI memory.
// Why: Keep Worker CPU light and minimize copy so visitors immediately see what to click without reading paragraphs.
import { AppLink as Link } from "@/components/app-link";
import { PublicHubShowcase } from "@/components/public-hub-showcase";
import type { ReactNode } from "react";

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";

const linkPreviewImage = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Kinic Wiki — Verified AI Memory"
};

export const metadata: Record<string, unknown> = {
  title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
  description: "Official law & tax rule packs + your own notes. One editable memory for Claude, ChatGPT, and your phone.",
  openGraph: {
    title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
    description: "Official law & tax rule packs + your own notes. One editable memory for Claude, ChatGPT, and your phone.",
    images: [linkPreviewImage]
  },
  twitter: {
    card: "summary_large_image",
    title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
    description: "Official law & tax rule packs + your own notes. One editable memory for Claude, ChatGPT, and your phone.",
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
    title: "Search 19 official packs or drop your own notes.",
    tag: "Sources"
  },
  {
    number: "02",
    label: "Organize",
    title: "Auto-sorted into clean, editable Markdown.",
    tag: "Notes"
  },
  {
    number: "03",
    label: "Reuse",
    title: "Use in Claude, ChatGPT, or on your phone.",
    tag: "Cited"
  }
];

const trustPoints = [
  {
    label: "Owned by you",
    text: "Private database you control — switch AI models anytime."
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

export default function HomePage() {
  return (
    <main className="min-h-screen overflow-hidden bg-white text-ink">
      <header className="border-b border-line bg-white px-4 py-3.5 sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className={`flex shrink-0 items-center gap-2.5 rounded-lg text-sm font-semibold text-ink no-underline ${focusRing}`} href="/">
            <img className="h-9 w-9 rounded-lg sm:h-10 sm:w-10" src="/kinic-mark.png" alt="" width={40} height={40} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <a className={`hidden min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText sm:inline-flex ${focusRing}`} href="#knowledge-hub">
              Law &amp; Tax Hub
            </a>
            <a className={`hidden min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText sm:inline-flex ${focusRing}`} href="#use-cases">
              Personal Memory
            </a>
            <Link className={`hidden min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText md:inline-flex ${focusRing}`} href="/ios">
              iOS
            </Link>
            <Link className={`hidden min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText md:inline-flex ${focusRing}`} href="/docs">
              Docs
            </Link>
            <Link className={`inline-flex min-h-10 items-center rounded-lg border border-action bg-action px-3.5 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover sm:min-h-11 sm:px-4 ${focusRing}`} href="/dashboard">
              Open Dashboard
            </Link>
          </div>
        </nav>
      </header>

      {/* 1. Hero (white) */}
      <section className="relative isolate border-b border-line bg-white px-4 pb-10 pt-10 sm:px-6 sm:pb-14 sm:pt-14">
        <div
          className="absolute left-1/2 top-0 -z-10 h-[360px] w-[680px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgb(var(--brand-accent)/0.14)_0%,transparent_70%)]"
          aria-hidden="true"
        />
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[740px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Verified AI memory</p>
            <h1 className="mt-3 text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-6xl">
              One verified memory for every AI.
            </h1>
            <p className="mt-4 max-w-[540px] text-base leading-7 text-muted sm:text-lg">
              Official law &amp; tax packs plus your own notes — cited, editable, and ready in Claude or ChatGPT.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <a className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-action bg-action px-6 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="#knowledge-hub">
                Try Law &amp; Tax Hub Free
              </a>
              <Link className={`inline-flex min-h-11 items-center text-sm font-semibold text-ink underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/dashboard">
                Start Free Memory →
              </Link>
              <a className={`inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="#memory-flow">
                See how it works
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Flagship: Live Verified Knowledge Hub (paper) */}
      <PublicHubShowcase />

      {/* 3. Personal Memory: Before / After (white) */}
      <section className="border-b border-line bg-white px-4 py-14 sm:px-6 sm:py-16" id="use-cases">
        <div className="mx-auto max-w-[1180px]">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Personal memory</p>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Stop repeating yourself to every AI.
          </h2>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-line bg-paper/70 p-6">
              <span className="inline-flex rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-muted">
                Before
              </span>
              <p className="mt-3 text-base font-medium text-muted">
                AI guesses on laws and forgets your context every new chat.
              </p>
            </article>
            <article className="rounded-2xl border-2 border-accentLine bg-white p-6 shadow-card">
              <span className="inline-flex rounded-full border border-accentLine bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText">
                With Kinic
              </span>
              <p className="mt-3 text-base font-semibold text-ink">
                Save official rules and your notes once — reuse them in any AI with citations.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* 4. How it works (paper) */}
      <section className="border-b border-line bg-paper px-4 py-14 sm:px-6 sm:py-16" id="memory-flow">
        <div className="mx-auto max-w-[1180px]">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">How it works</p>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Save once. Reuse everywhere.
          </h2>
          <ol className="mt-6 grid overflow-hidden rounded-2xl border border-line bg-white lg:grid-cols-3">
            {memoryStages.map((stage, index) => (
              <li className={`p-5 sm:p-6 ${index > 0 ? "border-t border-line lg:border-l lg:border-t-0" : ""}`} key={stage.label}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs font-semibold text-accentText">{stage.number} · {stage.label.toUpperCase()}</span>
                  <span className="rounded-md border border-accentLine bg-paper px-2 py-0.5 text-xs font-semibold text-ink">{stage.tag}</span>
                </div>
                <p className="mt-4 text-base font-semibold leading-6 text-ink">{stage.title}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 5. Start with zero installs (white) */}
      <section className="border-b border-line bg-white px-4 py-14 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-[1180px]">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Zero installs required</p>
          <h2 className="mt-2.5 text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Start in your browser. Add shortcuts later.
          </h2>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <SurfaceCard subtitle="No install" title="Web Memory" description="Create a free memory, save notes, and ask with citations." marker="WEB">
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                Start Free Memory
              </Link>
            </SurfaceCard>

            <SurfaceCard subtitle="No install" title="Connect your AI" description="Paste one URL into Claude or ChatGPT settings." marker="AI">
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/dashboard">
                Connect in Dashboard
              </Link>
              <Link className={`inline-flex min-h-10 items-center text-xs font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/docs">
                Guide →
              </Link>
            </SurfaceCard>

            <SurfaceCard subtitle="Optional" title="Clipper & iOS" description="One-tap capture from Chrome or iPhone Safari." marker="APP">
              <a className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href={CLIPPER_STORE_URL} rel="noopener noreferrer" target="_blank">
                Install Clipper
              </a>
              <a className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href={APP_STORE_URL} rel="noopener noreferrer" target="_blank">
                Get the iOS app
              </a>
              <div className="flex w-full flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-muted">
                <Link className={`underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/docs/clipper">
                  Read the Clipper guide →
                </Link>
                <Link className={`underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/docs/ios">
                  iOS setup &amp; troubleshooting →
                </Link>
              </div>
            </SurfaceCard>
          </div>
        </div>
      </section>

      {/* 6. Trust (paper) */}
      <section className="border-b border-line bg-paper px-4 py-14 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-[1180px]">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Memory you can inspect and fix.
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {trustPoints.map((point) => (
              <article className="rounded-2xl border border-line bg-white p-5" key={point.label}>
                <h3 className="text-sm font-semibold text-ink">{point.label}</h3>
                <p className="mt-1.5 text-sm leading-6 text-muted">{point.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Final CTA + Developers (white) */}
      <section className="border-b border-line bg-white px-4 py-14 sm:px-6 sm:py-16" id="developers">
        <div className="mx-auto grid max-w-[1180px] gap-4">
          <div className="flex flex-col gap-5 rounded-2xl border border-accentLine bg-paper px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
                Start your free memory today.
              </h2>
              <p className="mt-1 text-sm text-muted">Free starter memory · No credit card needed.</p>
            </div>
            <Link className={`inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl border border-action bg-action px-6 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
              Start Free Memory
            </Link>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-semibold text-muted">
              For developers: <code className="rounded bg-paper px-1.5 py-0.5 text-ink">kinic-vfs-cli</code> &amp; direct canister APIs
            </p>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link className={`inline-flex min-h-9 items-center justify-center rounded-lg border border-line bg-paper px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/cli">
                Install the CLI
              </Link>
              <Link className={`inline-flex min-h-9 items-center justify-center rounded-lg border border-line bg-paper px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/canister-api">
                Canister API
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line bg-white px-4 py-6 text-sm text-muted sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Footer navigation">
          <span>Kinic Wiki</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/docs">Docs</Link>
            <Link className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/ios">iOS App</Link>
            <Link className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/support">Support</Link>
            {/* Metrics is a public read-only page, so it is reachable from the marketing footer rather than the console sidebar. */}
            <Link className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/metrics">Metrics</Link>
            <a className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/llms.txt">llms.txt</a>
            <Link className={`text-muted underline-offset-4 hover:text-accent hover:underline ${focusRing}`} href="/privacy-policy">Privacy Policy</Link>
          </div>
        </nav>
      </footer>
    </main>
  );
}

function SurfaceCard({ children, description, marker, subtitle, title }: { children: ReactNode; description: string; marker: string; subtitle: string; title: string }) {
  return (
    <article className="group flex flex-col rounded-2xl border border-line bg-paper p-5 hover:border-accentLine hover:bg-white">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-accentText">{subtitle}</p>
          <h3 className="mt-1 text-xl font-semibold tracking-[-0.018em] text-ink">{title}</h3>
        </div>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white font-mono text-xs font-bold text-ink group-hover:border-accentLine group-hover:text-accentText" aria-hidden="true">{marker}</span>
      </div>
      <p className="mt-2.5 text-sm leading-6 text-muted">{description}</p>
      <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">{children}</div>
    </article>
  );
}
