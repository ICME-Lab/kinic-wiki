// Where: wikibrowser/app/page.tsx
// What: Lightweight public landing page putting the verified Law, Tax & Compliance Knowledge Hub front and center alongside personal AI memory.
// Why: Cloudflare cold renders of the full marketing page can exceed Worker CPU on browser document requests.
import { AppLink as Link } from "@/components/app-link";
import { PublicHubShowcase } from "@/components/public-hub-showcase";
import type { ReactNode } from "react";

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";

const linkPreviewImage = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Kinic Wiki Verified AI Memory & Knowledge Hub"
};

export const metadata: Record<string, unknown> = {
  title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
  description:
    "Check official legal, tax, and platform rules with primary sources attached — and keep your own notes, chats, and preferences in one memory for Claude, ChatGPT, or your phone.",
  openGraph: {
    title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
    description:
      "Check official legal, tax, and platform rules with primary sources attached — and keep your own notes, chats, and preferences in one memory for Claude, ChatGPT, or your phone.",
    images: [linkPreviewImage]
  },
  twitter: {
    card: "summary_large_image",
    title: "Kinic Wiki — Verified Law, Tax & Personal AI Memory",
    description:
      "Check official legal, tax, and platform rules with primary sources attached — and keep your own notes, chats, and preferences in one memory for Claude, ChatGPT, or your phone.",
    images: [
      {
        url: "/twitter-image.png",
        alt: linkPreviewImage.alt
      }
    ]
  }
};

const supportingBenefits = [
  {
    title: "Save official rules straight into your own memory",
    text: "Spot a Japan invoice rule, EU deadline, or App Store guideline in the Knowledge Hub? Click Save to My Memory to keep it alongside your own project notes."
  },
  {
    title: "See and fix what your AI remembers",
    text: "Unlike black-box chat memory, every fact and note is readable Markdown with its source attached. If your AI recalls something outdated, fix the note in one click."
  }
];

const memoryStages = [
  {
    number: "01",
    label: "Check or Save",
    title: "Start from official packs or your own notes.",
    text: "Search 19 verified law, tax, and platform packs for free, or drop your own URLs, AI chats, and preferences into your personal Inbox.",
    tag: "Primary sources"
  },
  {
    number: "02",
    label: "Organize",
    title: "Keep notes clean, linked, and editable.",
    text: "Your clips and notes become structured Markdown with the original source always attached — easy to review, update, and keep fresh.",
    tag: "Living notes"
  },
  {
    number: "03",
    label: "Reuse",
    title: "Bring your memory into any AI you use.",
    text: "Connect Claude, ChatGPT, Cursor, or your phone so every answer is grounded in verified rules and your own context.",
    tag: "Cited answers"
  }
];

const trustPoints = [
  {
    label: "Owned by you, never locked in",
    text: "Your memory lives in your own private database — not trapped inside one AI vendor. Export anytime or switch models without losing what you built."
  },
  {
    label: "Visible sources, no black box",
    text: "Official regulations, web pages, and chat captures stay inspectable alongside your summarized notes instead of disappearing into an opaque retrieval index."
  },
  {
    label: "Answers you can verify & fix",
    text: "Every grounded answer cites the exact notes used to produce it, so you can open and correct a memory the moment something changes."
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
      <section className="relative isolate border-b border-line bg-white px-4 pb-12 pt-12 sm:px-6 sm:pb-16 sm:pt-16">
        <div
          className="absolute left-1/2 top-0 -z-10 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgb(var(--brand-accent)/0.14)_0%,transparent_70%)]"
          aria-hidden="true"
        />
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[820px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">
              Check official rules · Save to your personal AI memory
            </p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-6xl lg:text-7xl">
              One verified memory across every AI you use.
            </h1>
            <p className="mt-5 max-w-[650px] text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Start by checking official legal, tax, and platform rules with primary sources attached — then save the rules that apply to you alongside your own notes for Claude, ChatGPT, or your phone.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <a className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-action bg-action px-6 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="#knowledge-hub">
                Try Legal &amp; Tax Hub Free
              </a>
              <Link className={`inline-flex min-h-11 items-center text-sm font-semibold text-ink underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/dashboard">
                Start Free Personal Memory →
              </Link>
              <a className={`inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="#memory-flow">
                See how it works
              </a>
            </div>
            <p className="mt-3 text-xs text-muted">
              19 public law, tax &amp; platform packs free with zero login · Free starter personal memory included.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Flagship: Live Verified Knowledge Hub (paper) */}
      <PublicHubShowcase />

      {/* 3. Personal Memory: Before / After + Benefits (white) */}
      <section className="border-b border-line bg-white px-4 py-16 sm:px-6 sm:py-20" id="use-cases">
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[740px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Personal AI memory</p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
              Combine official rules with your own context — without repeating yourself.
            </h2>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-line bg-paper/70 p-6">
              <span className="inline-flex rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-muted">
                Before Kinic
              </span>
              <h3 className="mt-4 text-lg font-semibold text-muted">AI guesses on laws and forgets your business every session</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Every new ChatGPT or Claude thread forces you to re-explain your business setup, double-check outdated tax or store rules from scratch, and dig through bookmarks for past decisions.
              </p>
            </article>
            <article className="rounded-2xl border-2 border-accentLine bg-white p-6 shadow-card">
              <span className="inline-flex rounded-full border border-accentLine bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText">
                With Kinic
              </span>
              <h3 className="mt-4 text-xl font-semibold text-ink">Official rules + your personal memory in every AI</h3>
              <p className="mt-2.5 text-sm leading-6 text-muted">
                Save the legal or platform rules that apply to you alongside your own 3-line profile and notes. Next time you open Claude or ChatGPT, ask in plain language and get answers with exact sources attached.
              </p>
            </article>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {supportingBenefits.map((item) => (
              <article className="rounded-2xl border border-line bg-paper p-6" key={item.title}>
                <h3 className="text-base font-semibold tracking-[-0.015em] text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 4. How it works (paper) */}
      <section className="border-b border-line bg-paper px-4 py-16 sm:px-6 sm:py-20" id="memory-flow">
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[720px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">How it works</p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
              Save the context. Let it organize. Reuse it anywhere.
            </h2>
          </div>
          <ol className="mt-10 grid overflow-hidden rounded-2xl border border-line bg-white lg:grid-cols-3">
            {memoryStages.map((stage, index) => (
              <li className={`p-6 sm:p-7 ${index > 0 ? "border-t border-line lg:border-l lg:border-t-0" : ""}`} key={stage.label}>
                <div className="flex items-center justify-between gap-4">
                  <span className="font-mono text-xs font-semibold text-accentText">{stage.number} · {stage.label.toUpperCase()}</span>
                  <span className="rounded-lg border border-accentLine bg-paper px-2.5 py-1 text-xs font-semibold text-ink">{stage.tag}</span>
                </div>
                <h3 className="mt-6 text-xl font-semibold tracking-[-0.015em] text-ink">{stage.title}</h3>
                <p className="mt-3 text-sm leading-6 text-muted">{stage.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 5. Start with zero installs (white) */}
      <section className="border-b border-line bg-white px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-[1180px]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-[700px]">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Start with zero installs</p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
                Use it in your browser today. Add shortcuts only if you want them.
              </h2>
            </div>
            <p className="max-w-[400px] text-sm leading-6 text-muted">No app or extension required to get started. Everything syncs to the same inspectable memory.</p>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            <SurfaceCard
              subtitle="No install · Ready in 30 seconds"
              title="Web Memory"
              description="Create your free memory right in the browser, save clipped rules or a 3-line profile, and ask grounded questions immediately."
              marker="WEB"
            >
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                Start Free Memory
              </Link>
              <a className={`inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="#knowledge-hub">
                Try Law &amp; Tax Hub →
              </a>
            </SurfaceCard>

            <SurfaceCard
              subtitle="No install · Claude & ChatGPT"
              title="Connect your AI"
              description="Paste one URL into Claude or ChatGPT settings and sign in once — your everyday AI starts reading and updating your memory automatically."
              marker="AI"
            >
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/dashboard">
                Connect in Dashboard
              </Link>
              <Link className={`inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="/docs">
                Connection guide →
              </Link>
            </SurfaceCard>

            <SurfaceCard
              subtitle="Optional shortcuts"
              title="Chrome Clipper & iOS"
              description="Once you use Kinic daily, add one-tap capture from Chrome (ChatGPT, Claude, Gemini, web pages) or Safari Share Sheet on iPhone and iPad."
              marker="APP"
            >
              <a className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href={CLIPPER_STORE_URL} rel="noopener noreferrer" target="_blank">
                Install Clipper
              </a>
              <a className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href={APP_STORE_URL} rel="noopener noreferrer" target="_blank">
                Get the iOS app
              </a>
              <div className="flex w-full flex-wrap gap-x-4 gap-y-1 pt-1 text-xs font-semibold text-muted">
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
      <section className="border-b border-line bg-paper px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto grid max-w-[1180px] gap-10 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:items-start">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Built to stay inspectable</p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">Memory is useful when you can correct it.</h2>
            <p className="mt-5 max-w-[490px] text-base leading-7 text-muted">Kinic Wiki keeps official sources, organized notes, and AI answers visibly connected — never hidden inside a vendor black box.</p>
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {trustPoints.map((point) => (
              <article className="grid gap-2 px-5 py-5 sm:grid-cols-[210px_minmax(0,1fr)] sm:gap-8 sm:px-6" key={point.label}>
                <h3 className="text-sm font-semibold text-ink">{point.label}</h3>
                <p className="text-sm leading-6 text-muted">{point.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Final CTA (white) */}
      <section className="border-b border-line bg-white px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-[1180px] rounded-2xl border border-accentLine bg-paper px-6 py-10 shadow-card sm:px-10 sm:py-12">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-[640px]">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Free starter memory included</p>
              <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.02em] text-ink sm:text-4xl">
                Create your personal AI memory in 3 steps.
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted sm:text-base">
                Sign in with a passkey, create your free workspace in one click, and save rules from the Knowledge Hub or your own 3-line profile — no credit card or token setup needed.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
              <Link className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-action bg-action px-6 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                Start Free Memory
              </Link>
              <a className={`text-xs font-semibold text-muted underline-offset-4 hover:text-accentText hover:underline ${focusRing}`} href="#knowledge-hub">
                Or explore the 19 free public packs →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Developers & CLI (paper) */}
      <section className="border-b border-line bg-paper px-4 py-12 sm:px-6 sm:py-14" id="developers">
        <div className="mx-auto max-w-[1180px]">
          <div className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="max-w-[680px]">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">For developers &amp; coding agents</p>
              <h2 className="mt-2 text-xl font-semibold text-ink sm:text-2xl">
                Automate memory, Skill Store, and direct canister queries.
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Use <code className="rounded bg-paper px-1.5 py-0.5 text-xs font-semibold text-ink">kinic-vfs-cli</code> for scripted workflows and continual learning, or connect directly to canister APIs.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-paper px-4 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/cli">
                Install the CLI
              </Link>
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-paper px-4 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/canister-api">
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
    <article className="group flex min-h-[250px] flex-col rounded-2xl border border-line bg-paper p-5 hover:border-accentLine hover:bg-white sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-accentText">{subtitle}</p>
          <h3 className="mt-1.5 text-xl font-semibold tracking-[-0.018em] text-ink sm:text-2xl">{title}</h3>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-white font-mono text-xs font-bold text-ink group-hover:border-accentLine group-hover:text-accentText" aria-hidden="true">{marker}</span>
      </div>
      <p className="mt-4 text-sm leading-6 text-muted">{description}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-6">{children}</div>
    </article>
  );
}
