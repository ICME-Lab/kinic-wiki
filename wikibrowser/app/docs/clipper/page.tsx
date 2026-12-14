import { AppLink as Link } from "@/components/app-link";
import { AdminContent } from "@/components/admin-shell";
import { AdminNotice, AdminPanel } from "@/components/admin-ui";
import { Database, ExternalLink, Globe2, KeyRound, LayoutDashboard, LockKeyhole, MessageSquareText, Puzzle, ShieldCheck, Sparkles } from "lucide-react";

const CLIPPER_STORE_URL = "https://chromewebstore.google.com/detail/kinic-wiki-clipper/moebdnadaffhlddnhifmmdoecifhcbdi";

export const metadata: Record<string, unknown> = {
  title: "Kinic Wiki Clipper",
  description: "Save ChatGPT, Claude, and Gemini conversations or active web pages into a Kinic Wiki database, and understand how Clipper and Dashboard sign-in work.",
  openGraph: {
    title: "Kinic Wiki Clipper",
    description: "Save browser context under /Sources and open it from the Kinic Wiki Dashboard."
  },
  twitter: {
    title: "Kinic Wiki Clipper",
    description: "Save browser context under /Sources and open it from the Kinic Wiki Dashboard."
  }
};

const captureSources = [
  { icon: MessageSquareText, title: "Gemini conversations", path: "/Sources/gemini", text: "Export the current rendered conversation as inspectable evidence." },
  {
    icon: MessageSquareText,
    title: "ChatGPT conversations",
    path: "/Sources/chatgpt",
    text: "Export the recent conversations you choose as inspectable evidence."
  },
  {
    icon: MessageSquareText,
    title: "Claude conversations",
    path: "/Sources/claude",
    text: "Export the recent conversations you choose as inspectable evidence."
  },
  {
    icon: Globe2,
    title: "Active web pages",
    path: "/Sources/web",
    text: "Capture the current page as an inspectable web evidence source."
  }
];

const workflow = [
  { title: "Connect Clipper", text: "Open the extension settings and sign in with Internet Identity." },
  { title: "Choose a database", text: "Select an active database where your principal has writer access." },
  { title: "Set generation folders", text: "In Clipper settings, choose folders below /Knowledge/. Web pages default to /Knowledge/web and AI conversations to /Knowledge/conversations. Changes apply to future requests." },
  { title: "Capture a source", text: "Start an export in ChatGPT, Claude, or Gemini, or use the extension action on a web page." },
  {
    title: "Check generation",
    text: "Source saved, generation queued, and page generated are separate states. If queueing fails, the source is still saved under /Sources; open the destination folder in the Dashboard to review finished pages. Optional generation uses third-party AI processing as described in the privacy policy."
  },
  { title: "Open the Dashboard", text: "Sign in to wiki.kinic.xyz with the same Internet Identity to find and manage that database." }
];

const sessions = [
  {
    label: "READ",
    title: "ChatGPT, Claude, or Gemini session",
    text: "Your existing provider session lets Clipper read conversations you choose to export — and, on ChatGPT, your submitted question when Recall searches a selected database."
  },
  {
    label: "WRITE",
    title: "Clipper Internet Identity session",
    text: "Clipper uses its own Internet Identity delegation for database writes. It can stay signed in, so you may not see a login prompt every time."
  },
  {
    label: "MANAGE",
    title: "Dashboard Internet Identity session",
    text: "wiki.kinic.xyz keeps a separate browser session, so the Dashboard may ask you to sign in even while Clipper is already connected."
  }
];

export default function ClipperPage() {
  return (
    <AdminContent>
      <div className="flex flex-col gap-6">
        <AdminPanel className="min-w-0 overflow-hidden" padding="lg">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(360px,1.1fr)] lg:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Puzzle aria-hidden className="text-accent" size={20} />
                <p className="text-sm font-semibold uppercase text-accentText">Browser capture</p>
              </div>
              <h1 className="mt-3 text-3xl font-semibold leading-tight text-ink">Save browser context with Wiki Clipper</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
                Kinic Wiki Clipper (toolbar title <strong>Kinic Wiki &amp; Vault</strong>) saves selected ChatGPT, Claude, and Gemini conversations or the active web page into a writable Kinic Wiki database, recalls related Wiki notes inside ChatGPT, and includes a built-in Kinic Vault popup. Raw captures stay under <code>/Sources</code>. Conversation exports and the toolbar action also request Wiki page generation in your configured folder. Use “Save source only” in the toolbar menu for Web evidence without generation.
              </p>
              <a
                className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                href={CLIPPER_STORE_URL}
                rel="noopener noreferrer"
                target="_blank"
              >
                Add to Chrome
                <ExternalLink aria-hidden size={16} />
              </a>
            </div>
            <div className="min-w-0 rounded-lg border border-line bg-white p-5">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-xs font-semibold text-accent">CAPTURE DESTINATION</p>
                  <h2 className="mt-2 text-base font-semibold text-ink">One extension, visible source routes</h2>
                </div>
                <code className="rounded-lg border border-accent bg-accentSoft px-2.5 py-1 text-xs font-semibold text-ink">/Sources</code>
              </div>
              <div className="mt-4 overflow-hidden rounded-lg border border-line">
                {captureSources.map((source, index) => (
                  <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 ${index > 0 ? "border-t border-line" : ""}`} key={source.path}>
                    <span className="text-sm font-semibold text-ink">{source.title.replace(" conversations", "")}</span>
                    <code className="min-w-0 break-all text-right text-xs text-accentText">{source.path}</code>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </AdminPanel>

        <AdminPanel ariaLabel="Clipper capture sources" className="min-w-0 overflow-hidden" padding="none">
          <div className="grid md:grid-cols-2 xl:grid-cols-4">
            {captureSources.map((source, index) => {
              const Icon = source.icon;
              const borderClass =
                index === 0
                  ? ""
                  : index === 1
                    ? "border-t border-line md:border-l md:border-t-0"
                    : index === 2
                      ? "border-t border-line xl:border-l xl:border-t-0"
                      : "border-t border-line md:border-l xl:border-t-0";
              return (
                <article className={`${borderClass} p-5`} key={source.title}>
                  <div className="flex items-center justify-between gap-3">
                    <Icon aria-hidden className="text-accent" size={20} />
                    <code className="min-w-0 break-all rounded bg-accentSoft px-2 py-1 text-right text-xs text-ink">{source.path}</code>
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-ink">{source.title}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted">{source.text}</p>
                </article>
              );
            })}
          </div>
        </AdminPanel>

        <section className="grid gap-4 md:grid-cols-2" aria-label="ChatGPT Recall and Vault popup">
          <AdminPanel className="min-w-0" padding="lg">
            <div className="flex items-center gap-2">
              <Sparkles aria-hidden className="text-accent" size={19} />
              <h2 className="text-lg font-semibold text-ink">Recall inside ChatGPT</h2>
            </div>
            <p className="mt-2.5 text-sm leading-6 text-muted">
              Once a database is selected, Clipper searches <code>/Knowledge</code> and <code>/Sources</code> for your submitted ChatGPT question and shows up to three matching previews. When relevance ranking is enabled, the question and up to 20 candidate paths and short previews are sent through Kinic Wiki to TypeSafe to rank those matches (or hide weak ones). Click <strong>Add context</strong> to insert the cited excerpt — you review and send it yourself.
            </p>
          </AdminPanel>

          <AdminPanel className="min-w-0" padding="lg">
            <div className="flex items-center gap-2">
              <LockKeyhole aria-hidden className="text-accent" size={19} />
              <h2 className="text-lg font-semibold text-ink">Built-in Kinic Vault popup</h2>
            </div>
            <p className="mt-2.5 text-sm leading-6 text-muted">
              Switch the toolbar popup from <strong>Wiki</strong> to <strong>Vault</strong> to unlock your encrypted{" "}
              <Link className="font-semibold text-accentText underline decoration-accentLine underline-offset-4 hover:text-ink" href="/vault">
                Private Vault
              </Link>
              — autofill logins matched to the current site, generate strong passwords, and check secure notes in a separate Vault session.
            </p>
          </AdminPanel>
        </section>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex items-center gap-2">
            <Database aria-hidden className="text-accent" size={19} />
            <h2 className="text-xl font-semibold text-ink">From capture to Dashboard</h2>
          </div>
          <ol className="mt-5 grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-2 xl:grid-cols-3">
            {workflow.map((step, index) => (
              <li className="bg-white p-4" key={step.title}>
                <span className="inline-flex size-7 items-center justify-center rounded-full bg-accentSoft font-mono text-xs font-semibold text-accentText">{index + 1}</span>
                <h3 className="mt-2 text-base font-semibold text-ink">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
            <div>
              <div className="flex items-center gap-2">
                <KeyRound aria-hidden className="text-accent" size={19} />
                <h2 className="text-xl font-semibold text-ink">Why does the Dashboard ask me to sign in again?</h2>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted">
                These are three separate sessions with different jobs, so staying signed in to Clipper does not automatically sign the Dashboard in.
              </p>
              <p className="mt-3 text-sm leading-6 text-muted">
                Use the same Internet Identity in Clipper and on wiki.kinic.xyz. Both derive the same Kinic Wiki principal, so the Dashboard can show the database that Clipper wrote to.
              </p>
            </div>
            <div className="grid gap-3">
              {sessions.map((session) => (
                <div className="grid gap-2 rounded-lg border border-line bg-white p-4 sm:grid-cols-[5rem_1fr]" key={session.label}>
                  <span className="font-mono text-xs font-semibold text-accent">{session.label}</span>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{session.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted">{session.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck aria-hidden className="text-accent" size={19} />
                <h2 className="text-xl font-semibold text-ink">Before you capture</h2>
              </div>
              <div className="mt-4">
                <AdminNotice tone="info" message="Clipper cannot save when its Internet Identity session is signed out, no destination database is selected, your principal does not have writer access, or the database does not have enough write cycles." />
              </div>
            </div>
            <Link className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-action bg-action px-4 text-sm font-bold text-onAction no-underline hover:border-actionHover hover:bg-actionHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2" href="/dashboard">
              <LayoutDashboard aria-hidden size={17} />
              Open Dashboard
            </Link>
          </div>
        </AdminPanel>
      </div>
    </AdminContent>
  );
}
