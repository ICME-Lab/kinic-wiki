// Where: wikibrowser/app/page.tsx
// What: Lightweight public landing page for the production Worker root route.
// Why: Cloudflare cold renders of the full marketing page can exceed Worker CPU on browser document requests.
import { AppLink as Link } from "@/components/app-link";
import { PublicHubShowcase } from "@/components/public-hub-showcase";
import type { ReactNode } from "react";

const APP_STORE_URL = "https://apps.apple.com/us/app/kinicwiki-ai-memory/id6785718977";
const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";
const PRIVATE_MCP_URL = "https://wiki-private-mcp.kinic.xyz/mcp";

const linkPreviewImage = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Kinic Wiki AI Memory"
};

export const metadata: Record<string, unknown> = {
  title: "Kinic Wiki — One Memory Across Every AI You Use",
  description:
    "Save articles, notes, and AI chats in one click. Kinic turns them into organized, inspectable memory you can fix and reuse in Claude, ChatGPT, or on your phone.",
  openGraph: {
    title: "Kinic Wiki — One Memory Across Every AI You Use",
    description:
      "Save articles, notes, and AI chats in one click. Kinic turns them into organized, inspectable memory you can fix and reuse in Claude, ChatGPT, or on your phone.",
    images: [linkPreviewImage]
  },
  twitter: {
    card: "summary_large_image",
    title: "Kinic Wiki — One Memory Across Every AI You Use",
    description:
      "Save articles, notes, and AI chats in one click. Kinic turns them into organized, inspectable memory you can fix and reuse in Claude, ChatGPT, or on your phone.",
    images: [
      {
        url: "/twitter-image.png",
        alt: linkPreviewImage.alt
      }
    ]
  }
};

const everydayUseCases = [
  {
    eyebrow: "No more re-explaining",
    title: "Switch AI tools without starting from zero.",
    text: "Keep your background, project context, and preferences in one place. Brainstorm in ChatGPT, draft in Claude, or check on your phone — every AI already knows the context."
  },
  {
    eyebrow: "Zero-effort filing",
    title: "Turn “read later” into a living personal wiki.",
    text: "Drop a Safari page, a Chrome tab, or an AI conversation in one tap. Kinic saves the original source and distills it into clean, linked notes you can actually find again."
  },
  {
    eyebrow: "Editable by design",
    title: "See and fix what your AI remembers.",
    text: "Unlike black-box chat memory, every fact and note is readable Markdown with its source attached. If your AI recalls something outdated, fix the note in one click."
  }
];

const memoryStages = [
  {
    number: "01",
    label: "Drop it in",
    title: "Save pages, chats, and quick thoughts.",
    text: "Send a Safari article, clip a ChatGPT or Claude thread, or jot down your preferences before useful details get buried in chat history.",
    path: "Saved sources · /Sources"
  },
  {
    number: "02",
    label: "Auto-organize",
    title: "Keep notes clean, linked, and editable.",
    text: "Your captures become structured notes, preferences, and reusable workflows — with the original source always attached so nothing is lost.",
    path: "Living notes · /Knowledge"
  },
  {
    number: "03",
    label: "Reuse anywhere",
    title: "Bring your memory into any AI you use.",
    text: "Connect Claude, ChatGPT, or the iOS app to ask questions and get answers that link straight back to the exact notes behind them.",
    path: "Cited answers · MCP"
  }
];

const trustPoints = [
  {
    label: "Owned by you, never locked in",
    text: "Your memory lives in your own canister-backed database, not trapped inside one AI vendor. Switch models or apps anytime without losing what you built."
  },
  {
    label: "Visible sources, no black box",
    text: "Original web pages and chat captures stay inspectable alongside your summarized notes instead of disappearing into an opaque vector index."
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
      <header className="border-b border-line bg-white px-4 py-4 sm:px-6">
        <nav className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3" aria-label="Primary navigation">
          <Link className={`flex items-center gap-3 rounded-lg text-sm font-semibold text-ink no-underline ${focusRing}`} href="/">
            <img className="h-10 w-10 rounded-lg" src="/kinic-mark.png" alt="" width={40} height={40} />
            <span>Kinic Wiki</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <a className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText ${focusRing}`} href="#use-cases">
              What it does
            </a>
            <a className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText ${focusRing}`} href="#knowledge-hub">
              Knowledge Hub
            </a>
            <Link className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText ${focusRing}`} href="/docs">
              Docs
            </Link>
            <Link className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-muted no-underline hover:bg-paper hover:text-accentText ${focusRing}`} href="/ios">
              iOS
            </Link>
            <Link className={`inline-flex min-h-11 items-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
              Open Dashboard
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative isolate border-b border-line px-4 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-20">
        <div className="absolute left-1/2 top-0 -z-10 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,129,190,0.16)_0%,transparent_70%)]" aria-hidden="true" />
        <div className="mx-auto max-w-[1180px]">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.58fr)] lg:items-end">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Portable AI memory</p>
              <h1 className="mt-4 max-w-[820px] text-5xl font-semibold leading-[1.05] tracking-[-0.032em] text-ink sm:text-7xl">
                One memory across every AI you use.
              </h1>
            </div>
            <div className="lg:pb-1">
              <p className="max-w-[520px] text-base leading-7 text-muted sm:text-lg sm:leading-8">
                Save articles, notes, and AI chats in one click. Kinic turns them into organized memory you can inspect, fix, and reuse in Claude, ChatGPT, or on your phone.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-action bg-action px-5 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                  Start Free Memory
                </Link>
                <a className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-accentLine bg-accentSoft px-5 text-sm font-bold text-accentText no-underline hover:border-accent ${focusRing}`} href="#knowledge-hub">
                  Try Free MCP Hub
                </a>
                <a className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-line bg-white px-5 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="#memory-flow">
                  See how it works
                </a>
              </div>
            </div>
          </div>

          <MemoryMap />
        </div>
      </section>

      <section className="border-b border-line bg-white px-4 py-16 sm:px-6 sm:py-20" id="use-cases">
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[740px]">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Everyday memory</p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
              Stop repeating yourself to every new chat.
            </h2>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-line bg-paper p-6">
              <span className="inline-flex rounded-full border border-line bg-white px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Before Kinic
              </span>
              <h3 className="mt-4 text-lg font-semibold text-ink">Context disappears between apps and sessions</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Every time you open a new ChatGPT or Claude thread, you copy-paste your role, re-explain last week’s research, and dig through old bookmarks to remember why you made a decision.
              </p>
            </article>
            <article className="rounded-2xl border border-accentLine bg-accentSoft/40 p-6">
              <span className="inline-flex rounded-full border border-accentLine bg-white px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accentText">
                With Kinic
              </span>
              <h3 className="mt-4 text-lg font-semibold text-ink">Save once, then ask any AI in plain language</h3>
              <p className="mt-2 text-sm leading-6 text-muted">
                Clip a page or chat in one click. Later, open Claude, ChatGPT, or the iOS app and ask “Summarize what I saved on this topic in my usual format” — and get an answer with the exact source notes attached.
              </p>
            </article>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {everydayUseCases.map((item) => (
              <article className="rounded-2xl border border-line bg-white p-6" key={item.title}>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">{item.eyebrow}</p>
                <h3 className="mt-3 text-lg font-semibold tracking-[-0.015em] text-ink">{item.title}</h3>
                <p className="mt-2.5 text-sm leading-6 text-muted">{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <PublicHubShowcase />

      <section className="bg-paper px-4 py-16 sm:px-6 sm:py-20" id="memory-flow">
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
                  <code className="rounded-lg border border-accentLine bg-accentSoft px-2.5 py-1 text-[11px] font-semibold text-ink">{stage.path}</code>
                </div>
                <h3 className="mt-7 text-xl font-semibold tracking-[-0.015em] text-ink">{stage.title}</h3>
                <p className="mt-3 text-sm leading-6 text-muted">{stage.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-y border-line bg-white px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-[1180px]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-[700px]">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Works where you already work</p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">
                One personal memory, four everyday ways to use it.
              </h2>
            </div>
            <p className="max-w-[400px] text-sm leading-6 text-muted">Start with the tool you use most today. Everything syncs to the same inspectable memory.</p>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            <SurfaceCard
              eyebrow="Claude, ChatGPT & AI Apps"
              title="Connect your AI"
              description={`Plug your personal memory directly into Claude, ChatGPT, or any MCP-compatible assistant via ${PRIVATE_MCP_URL} with OAuth sign-in.`}
              marker="MCP"
            >
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                Connect in Dashboard
              </Link>
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs">
                Read connection guide
              </Link>
            </SurfaceCard>

            <SurfaceCard
              eyebrow="Browser capture"
              title="Wiki Clipper"
              description="Save ChatGPT, Claude, and Gemini conversations or any open web page in one click, with the source preserved."
              marker="WEB"
            >
              <a className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href={CLIPPER_STORE_URL} rel="noopener noreferrer" target="_blank">
                Install Clipper
              </a>
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/clipper">
                Read the Clipper guide
              </Link>
            </SurfaceCard>

            <SurfaceCard
              eyebrow="iPhone + iPad"
              title="KinicWiki for iOS"
              description="Save links from Safari via the Share Sheet, browse your notes offline-friendly, and ask questions with cited sources."
              marker="IOS"
            >
              <a className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href={APP_STORE_URL} rel="noopener noreferrer" target="_blank">
                Get the iOS app
              </a>
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-white px-4 text-sm font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/ios">
                iOS setup &amp; troubleshooting
              </Link>
            </SurfaceCard>

            <SurfaceCard
              eyebrow="Web workspace"
              title="Web Memory & Dashboard"
              description="Create your first free memory, drop in notes or URLs, generate weekly digests, and review or fix anything your AI remembers."
              marker="APP"
            >
              <Link className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
                Open Dashboard
              </Link>
            </SurfaceCard>
          </div>

          <div className="mt-8 flex flex-col gap-4 rounded-2xl border border-line bg-paper p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">For developers &amp; coding agents</p>
              <p className="mt-1 text-sm text-muted">
                Automate memory, continual learning, and Skill Store workflows from the terminal with <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-ink">kinic-vfs-cli</code> or direct canister APIs.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/cli">
                Install the CLI
              </Link>
              <Link className={`inline-flex min-h-10 items-center justify-center rounded-lg border border-line bg-white px-3.5 text-xs font-bold text-ink no-underline hover:border-accent hover:bg-accentSoft ${focusRing}`} href="/docs/canister-api">
                Canister API
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-paper px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto grid max-w-[1180px] gap-10 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:items-start">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Built to stay inspectable</p>
            <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-[-0.022em] text-ink sm:text-4xl">Memory is useful when you can correct it.</h2>
            <p className="mt-5 max-w-[490px] text-base leading-7 text-muted">Kinic Wiki keeps your original sources, organized notes, and AI answers visibly connected — never hidden inside a vendor black box.</p>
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

      <section className="border-t border-line bg-white px-4 py-14 sm:px-6 sm:py-16">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6 rounded-2xl border border-line bg-paper px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-accentText">Start free in under 5 minutes</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.015em] text-ink">Create your first personal AI memory.</h2>
          </div>
          <Link className={`inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl border border-action bg-action px-5 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover ${focusRing}`} href="/dashboard">
            Start Free Memory
          </Link>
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

function MemoryMap() {
  return (
    <figure className="relative mt-14 overflow-hidden rounded-[1.75rem] border border-line bg-paper p-4 shadow-card sm:p-6 lg:mt-16 lg:p-8" aria-labelledby="memory-map-title">
      <div className="absolute -right-20 -top-24 size-64 rounded-full border border-accentLine bg-accentSoft" aria-hidden="true" />
      <figcaption className="relative flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">Live memory map</p>
          <h2 className="mt-1 text-base font-semibold text-ink" id="memory-map-title">Every answer has a route back to evidence.</h2>
        </div>
        <span className="rounded-full border border-accentLine bg-white px-3 py-1 font-mono text-[10px] font-semibold text-accentText">PORTABLE &amp; EDITABLE</span>
      </figcaption>

      <div className="relative mt-6 grid items-center gap-0 lg:grid-cols-[minmax(150px,0.92fr)_44px_minmax(150px,1fr)_44px_minmax(150px,1fr)_44px_minmax(170px,1.08fr)]">
        <div className="grid gap-2" aria-label="Capture inputs">
          <MapInput label="iOS" marker="IOS" detail="Safari &amp; share sheet" />
          <MapInput label="Clipper" marker="WEB" detail="ChatGPT, Claude &amp; pages" />
          <MapInput label="Notes" marker="APP" detail="Quick thoughts &amp; preferences" />
        </div>
        <MapConnector />
        <MapNode eyebrow="01 · SAVE" path="Original sources" subPath="/Sources" text="Raw pages and chats stay intact." />
        <MapConnector />
        <MapNode eyebrow="02 · ORGANIZE" path="Living notes" subPath="/Knowledge" text="Linked, searchable, and easy to edit." badge="Auto-sorted" />
        <MapConnector />
        <MapNode eyebrow="03 · REUSE" path="Any AI + citations" subPath="Claude · ChatGPT · iOS" text="Supporting notes stay one click away." citation />
      </div>
    </figure>
  );
}

function MapInput({ detail, label, marker }: { detail: string; label: string; marker: string }) {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3 rounded-xl border border-line bg-white p-3">
      <span className="grid size-11 place-items-center rounded-lg bg-black font-mono text-[10px] font-bold text-white" aria-hidden="true">{marker}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{detail}</span>
      </span>
    </div>
  );
}

function MapConnector() {
  return (
    <div className="grid h-12 place-items-center lg:h-auto" aria-hidden="true">
      <span className="relative block h-8 w-px bg-accentLine lg:h-px lg:w-full">
        <span className="absolute -bottom-0.5 -right-[3px] size-2 rounded-full bg-accent lg:-right-0.5 lg:-top-[3px]" />
      </span>
    </div>
  );
}

function MapNode({ badge, citation = false, eyebrow, path, subPath, text }: { badge?: string; citation?: boolean; eyebrow: string; path: string; subPath?: string; text: string }) {
  return (
    <div className={`min-h-[148px] rounded-2xl border bg-white p-5 text-ink ${citation ? "border-kinicCyan" : "border-accentLine"}`}>
      <div className="flex items-center justify-between gap-3">
        <span className={`font-mono text-[10px] font-semibold tracking-[0.14em] ${citation ? "text-kinicCyan" : "text-accentText"}`}>{eyebrow}</span>
        {badge ? <span className="rounded-full border border-line bg-paper px-2 py-1 font-mono text-[9px] font-semibold text-muted">{badge}</span> : null}
      </div>
      <p className={`mt-5 text-base font-semibold ${citation ? "text-kinicCyan" : "text-ink"}`}>{path}</p>
      {subPath ? <code className="mt-1 block text-[11px] font-medium text-muted">{subPath}</code> : null}
      <p className="mt-2 text-xs leading-5 text-muted">{text}</p>
    </div>
  );
}

function SurfaceCard({ children, description, eyebrow, marker, title }: { children: ReactNode; description: string; eyebrow: string; marker: string; title: string }) {
  return (
    <article className="group flex min-h-[280px] flex-col rounded-2xl border border-line bg-paper p-5 hover:border-accentLine hover:bg-white sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accentText">{eyebrow}</p>
          <h3 className="mt-2 text-2xl font-semibold tracking-[-0.018em] text-ink">{title}</h3>
        </div>
        <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-white font-mono text-[10px] font-bold text-ink group-hover:border-accentLine group-hover:text-accentText" aria-hidden="true">{marker}</span>
      </div>
      <p className="mt-5 max-w-[520px] text-sm leading-6 text-muted">{description}</p>
      <div className="mt-auto flex flex-wrap gap-3 pt-7">{children}</div>
    </article>
  );
}
