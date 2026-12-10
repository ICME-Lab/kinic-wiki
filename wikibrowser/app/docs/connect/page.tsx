// Where: wikibrowser/app/docs/connect/page.tsx
// What: Single source of truth for connecting Kinic Wiki to ChatGPT & Codex, Claude Code (Private Remote MCP), Public Hub MCP, and CLI workflows.
// Why: Keep official ChatGPT app onboarding, private OAuth MCP, public no-auth Hub MCP, and developer CLI cleanly separated without cluttering the Dashboard.
import { AppLink as Link } from "@/components/app-link";
import { AdminContent } from "@/components/admin-shell";
import { AdminNotice, AdminPanel } from "@/components/admin-ui";
import { CodeBlock } from "@/components/ui/code-block";
import { PRIVATE_MCP_ENDPOINT } from "@/lib/memory-activation";
import {
  buildCursorMcpInstallUrl,
  CLAUDE_MCP_ADD_COMMAND,
  CODEX_MCP_ADD_COMMAND,
  CURATED_HUB_DATABASE_IDS,
  PUBLIC_HUB_MCP_URL
} from "@/lib/public-hub";
import { ArrowRight, BookOpen, Globe2, Plug, ShieldCheck, Sparkles, TerminalSquare } from "lucide-react";

const CURSOR_INSTALL_URL = buildCursorMcpInstallUrl();
const CLAUDE_PRIVATE_MCP_COMMAND = `claude mcp add --transport http kinic-wiki ${PRIVATE_MCP_ENDPOINT}`;
const HUB_PACK_COUNT = CURATED_HUB_DATABASE_IDS.size;
const inlineCodeClass = "rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-ink";

export const metadata: Record<string, unknown> = {
  title: "Connect Kinic Wiki to AI",
  description: "Connect your private Kinic Wiki memory via ChatGPT & Codex (official app) or Claude Code (Private Remote MCP), or use the free Public Knowledge Hub.",
  openGraph: {
    title: "Connect Kinic Wiki to AI",
    description: "Official ChatGPT & Codex app, Claude Code Private Remote MCP, Public Knowledge Hub MCP, and CLI setup."
  },
  twitter: {
    title: "Connect Kinic Wiki to AI",
    description: "Official ChatGPT & Codex app, Claude Code Private Remote MCP, Public Knowledge Hub MCP, and CLI setup."
  }
};

const chatgptSteps = [
  "Open ChatGPT Settings → Apps & Connectors and find Kinic Wiki.",
  "Connect and sign in once with Internet Identity (choose Questions only for read-only, or Actions & questions to allow edits).",
  "Use your authorized notes across both ChatGPT and Codex — no custom MCP URL or Developer Mode needed."
];

const claudeCodeSteps = [
  "Run the command below to register the Private Remote MCP server in Claude Code.",
  "Complete the Internet Identity OAuth sign-in in your browser on first use.",
  "Ask Claude Code to search, read, or update your private Kinic Wiki notes."
];

export default function ConnectAiDocsPage() {
  return (
    <AdminContent>
      <div className="flex flex-col gap-6">
        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex items-center gap-2">
            <Plug aria-hidden className="text-accent" size={20} />
            <p className="text-sm font-semibold uppercase text-accentText">AI Connections</p>
          </div>
          <h1 className="mt-3 text-3xl font-semibold leading-tight text-ink">Connect Kinic Wiki to your AI</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
            Connect your private Kinic Wiki databases to ChatGPT, Codex, and Claude Code with Internet Identity OAuth, or attach the free no-login Public Knowledge Hub for verified law, tax, and technical reference packs.
          </p>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles aria-hidden className="text-accent" size={18} />
              <h2 className="text-xl font-semibold text-ink">ChatGPT &amp; Codex</h2>
            </div>
            <span className="rounded-full bg-accentSoft px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-accentText">
              Official App · Shared with Codex
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Kinic Wiki connects through ChatGPT&apos;s official Apps &amp; Connectors. Once connected in ChatGPT, your authorized databases are also available in Codex.
          </p>
          <ol className="mt-4 grid gap-3 md:grid-cols-3">
            {chatgptSteps.map((step, index) => (
              <li className="rounded-lg border border-line bg-paper p-4" key={step}>
                <span
                  aria-hidden="true"
                  className="inline-flex size-6 items-center justify-center rounded-full bg-accentSoft font-mono text-xs font-semibold text-accentText"
                >
                  {index + 1}
                </span>
                <p className="mt-2.5 text-sm leading-6 text-ink">{step}</p>
              </li>
            ))}
          </ol>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="text-accent" size={18} />
              <h2 className="text-xl font-semibold text-ink">Claude Code &amp; Local MCP Clients</h2>
            </div>
            <span className="rounded-full bg-paper px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted ring-1 ring-line">
              Private Remote MCP · OAuth
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Register the Private Remote MCP endpoint in Claude Code or any loopback-OAuth MCP client to access your personal databases. Access follows your Internet Identity permissions and database roles.
          </p>

          <CodeBlock className="mt-4" code={PRIVATE_MCP_ENDPOINT} label="Private Remote MCP URL" />

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Claude Code CLI</p>
            <CodeBlock className="mt-2" code={CLAUDE_PRIVATE_MCP_COMMAND} label="Claude Code (Private MCP)" />
          </div>

          <ol className="mt-4 grid gap-3 md:grid-cols-3">
            {claudeCodeSteps.map((step, index) => (
              <li className="rounded-lg border border-line bg-paper p-4" key={step}>
                <span
                  aria-hidden="true"
                  className="inline-flex size-6 items-center justify-center rounded-full bg-accentSoft font-mono text-xs font-semibold text-accentText"
                >
                  {index + 1}
                </span>
                <p className="mt-2.5 text-sm leading-6 text-ink">{step}</p>
              </li>
            ))}
          </ol>

          <div className="mt-4">
            <AdminNotice
              message="Read-only consent (Questions only) exposes search and read tools only. Writing or editing notes requires Actions & questions consent and a writable database role. Claude Web/Desktop private OAuth connector support is coming soon — use the free Public Knowledge Hub below in Claude Settings → Connectors today."
              tone="info"
            />
          </div>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe2 aria-hidden className="text-accent" size={18} />
              <h2 className="text-xl font-semibold text-ink">Public Knowledge Hub (Free, No Login)</h2>
            </div>
            <span className="rounded-full bg-paper px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted ring-1 ring-line">
              {HUB_PACK_COUNT} Verified Packs · Read-only
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Want only the {HUB_PACK_COUNT} public law, tax, security, and cloud reference packs without signing in? Connect the anonymous read-only Hub MCP endpoint in Claude (Settings → Connectors), Cursor, or your terminal CLI.
          </p>

          <CodeBlock className="mt-4" code={PUBLIC_HUB_MCP_URL} label="Public Knowledge Hub MCP URL" />

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-line bg-paper p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Cursor (1-click)</p>
              <p className="mt-1.5 text-sm leading-6 text-muted">
                Install <code className={inlineCodeClass}>kinic-hub</code> directly in Cursor without editing JSON config files.
              </p>
              <a
                className="mt-3 inline-flex min-h-9 items-center justify-center rounded-lg border border-action bg-action px-3.5 text-xs font-semibold text-onAction no-underline hover:border-actionHover hover:bg-actionHover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                href={CURSOR_INSTALL_URL}
              >
                Add to Cursor
              </a>
            </div>
            <div className="rounded-lg border border-line bg-paper p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Claude Code &amp; Codex CLI</p>
              <CodeBlock
                className="mt-2"
                code={`${CLAUDE_MCP_ADD_COMMAND}\n${CODEX_MCP_ADD_COMMAND}`}
                label="Claude Code & Codex CLI (Public Hub)"
              />
            </div>
          </div>
        </AdminPanel>

        <AdminPanel className="min-w-0" padding="lg">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <TerminalSquare aria-hidden className="text-accent" size={18} />
                <h2 className="text-lg font-semibold text-ink">CLI &amp; Local Agent Plugins</h2>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
                For scripted automation, Skill Registry workflows, or local hook plugins for Claude Code and Codex (
                <code className={inlineCodeClass}>kinic-vfs-cli claude setup</code> /{" "}
                <code className={inlineCodeClass}>codex setup</code>), use the CLI guide.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink no-underline hover:border-accent hover:text-accentText focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                href="/docs/cli"
              >
                <span>CLI Guide</span>
                <ArrowRight aria-hidden size={14} />
              </Link>
              <Link
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink no-underline hover:border-accent hover:text-accentText focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                href="/docs"
              >
                <BookOpen aria-hidden size={14} />
                <span>All Docs</span>
              </Link>
            </div>
          </div>
        </AdminPanel>
      </div>
    </AdminContent>
  );
}
