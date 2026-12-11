// Where: wikibrowser/app/vault-page.tsx
// What: Public introduction page for Kinic Vault (https://vault.kinic.xyz), aligned visually and structurally with the main Kinic Wiki landing page.
// Why: vault.kinic.xyz is intentionally noindex and isolated; visitors need a clear, trustworthy, discoverable overview of what belongs in Private Vault vs Kinic Wiki.

import { AppLink as Link } from "@/components/app-link";
import { ArrowUpRight, FileLock2, KeyRound, LockKeyhole, ShieldCheck, Users } from "lucide-react";

const VAULT_ORIGIN = "https://vault.kinic.xyz";

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";
const navLink = `hidden min-h-10 items-center rounded-full px-3.5 text-sm font-medium text-muted no-underline transition-colors hover:bg-paper hover:text-ink ${focusRing}`;
const primaryButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-sm font-semibold text-onAction no-underline transition-colors hover:bg-actionHover ${focusRing}`;
const quietButton = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-midLine bg-white px-6 text-sm font-medium text-ink no-underline transition-colors hover:border-ink hover:bg-paper ${focusRing}`;
const textLink = `inline-flex items-center gap-1 rounded-md text-sm font-medium text-muted no-underline transition-colors hover:text-ink ${focusRing}`;
const sectionHeading = "text-3xl font-semibold leading-[1.12] tracking-[-0.035em] text-ink sm:text-[2.5rem]";

const vaultCapabilities = [
  {
    icon: KeyRound,
    eyebrow: "Credentials",
    title: "Passwords & Logins",
    text: "Store site credentials encrypted on your device, with native iOS AutoFill and the built-in Chrome Vault popup."
  },
  {
    icon: FileLock2,
    eyebrow: "Developer Secrets",
    title: "Encrypted .env & CLI Run",
    text: "Edit API keys in the structured Web & iOS .env editor, and inject them in memory with kinic-vfs-cli env run — zero plaintext on disk."
  },
  {
    icon: LockKeyhole,
    eyebrow: "Documents",
    title: "Private Notes & Files",
    text: "Keep sensitive notes and encrypted file attachments in one private workspace that only you and invited members can unlock."
  },
  {
    icon: Users,
    eyebrow: "Controlled Sharing",
    title: "Team Grants & Wiki Embeds",
    text: "Share a Vault with teammates or embed private documents inside Wiki notes — decrypted only inside an isolated Vault frame."
  }
];

const comparisonRows = [
  {
    aspect: "Best for",
    wiki: "Notes, docs, and verified Law & Tax packs you want AI to read",
    vault: "Passwords, .env keys, private files, and records AI should never see"
  },
  {
    aspect: "AI / MCP access",
    wiki: "Yes — ChatGPT, Codex, Claude Code, Cursor, CLI, and iOS",
    vault: "Never — human-only decryption across Web, iOS, Chrome, and CLI"
  },
  {
    aspect: "Encryption",
    wiki: "Role-based access control (Owner, Writer, Reader)",
    vault: "End-to-end client-side encryption — unlocked only on your devices"
  },
  {
    aspect: "Workspace",
    wiki: "wiki.kinic.xyz",
    vault: "vault.kinic.xyz (separate sign-in, isolated from Wiki)"
  }
];

const securityBoundaries = [
  {
    label: "Isolated domain & sign-in",
    text: "Vault runs on its own domain, storage, and sign-in session. Connecting AI tools to Kinic Wiki never grants access to Vault."
  },
  {
    label: "Client-side encryption",
    text: "Plaintext, raw keys, and document encryption keys stay on your device. Web sessions automatically lock after 30 minutes of inactivity, and iOS supports Face ID unlock."
  },
  {
    label: "No backdoor recovery",
    text: "Access is protected solely by your Internet Identity. There is no server-side reset, so keep your Internet Identity recovery phrase safe."
  }
];

export default function VaultPage() {
  return (
    <main className="min-h-screen overflow-hidden bg-white text-ink">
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
            <Link className={`${navLink} sm:inline-flex`} href="/products">
              Products
            </Link>
            <Link className={`${navLink} sm:inline-flex bg-paper text-ink`} href="/vault" aria-current="page">
              Vault
            </Link>
            <Link className={`${navLink} md:inline-flex`} href="/ios">
              iOS
            </Link>
            <Link className={`${navLink} md:inline-flex`} href="/docs">
              Docs
            </Link>
            <a className={`${primaryButton} ml-1.5 min-h-10 px-4 text-sm`} href={VAULT_ORIGIN} rel="noopener noreferrer" target="_blank">
              <span>Open Vault</span>
              <ArrowUpRight aria-hidden size={15} />
            </a>
          </div>
        </nav>
      </header>

      {/* 1. Hero */}
      <section className="relative isolate bg-white px-4 pb-14 pt-12 sm:px-6 sm:pb-24 sm:pt-20">
        <div
          className="pointer-events-none absolute right-[-12%] top-[-30%] -z-10 h-[620px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgb(var(--brand-accent)/0.10),transparent)]"
          aria-hidden="true"
        />
        <div className="mx-auto max-w-[1180px]">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText ring-1 ring-line">
            <ShieldCheck aria-hidden size={13} />
            <span>End-to-end encrypted · Private Vault</span>
          </p>
          <h1 className="mt-7 text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.045em] text-ink sm:text-6xl lg:text-[5rem]">
            Keep secrets private
            <span className="block text-muted">from every AI.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
            Client-encrypted passwords, <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-sm text-ink">.env</code> secrets, notes, and files on Web and iOS, plus Chrome login autofill and CLI <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-sm text-ink">.env</code> injection — isolated from Kinic Wiki in its own private workspace.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <a className={primaryButton} href={VAULT_ORIGIN} rel="noopener noreferrer" target="_blank">
              <span>Open Private Vault</span>
              <ArrowUpRight aria-hidden size={16} />
            </a>
            <a className={quietButton} href="#compare">
              Wiki vs Vault
            </a>
            <Link className={`${textLink} px-3 py-2`} href="/dashboard">
              Open Wiki Dashboard →
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Capabilities */}
      <section className="bg-paper px-4 py-14 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-[1180px]">
          <h2 className={sectionHeading}>
            What belongs in Private Vault.
          </h2>
          <p className="mt-3 max-w-xl text-base leading-7 text-muted">
            Everything encrypted client-side before it ever reaches the canister.
          </p>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {vaultCapabilities.map((item) => {
              const Icon = item.icon;
              return (
                <article className="flex flex-col rounded-3xl bg-white p-6 ring-1 ring-line" key={item.title}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accentText">
                      {item.eyebrow}
                    </span>
                    <Icon aria-hidden className="text-muted" size={16} />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold tracking-[-0.02em] text-ink">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{item.text}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Wiki vs Vault */}
      <section className="bg-white px-4 py-14 sm:px-6 sm:py-24" id="compare">
        <div className="mx-auto max-w-[1180px]">
          <h2 className={sectionHeading}>
            Kinic Wiki vs Kinic Vault.
          </h2>
          <p className="mt-3 max-w-xl text-base leading-7 text-muted">
            Two separate canisters with a clear line between AI-readable knowledge and human-only secrets.
          </p>
          <div className="mt-10 grid gap-3 sm:hidden">
            {comparisonRows.map((row) => (
              <article className="rounded-2xl bg-paper p-4 ring-1 ring-line" key={row.aspect}>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{row.aspect}</p>
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div>
                    <dt className="text-xs font-semibold text-muted">Kinic Wiki</dt>
                    <dd className="mt-0.5 leading-5 text-muted">{row.wiki}</dd>
                  </div>
                  <div className="border-t border-line pt-2.5">
                    <dt className="text-xs font-semibold text-accentText">Kinic Vault</dt>
                    <dd className="mt-0.5 font-medium leading-5 text-ink">{row.vault}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
          <div className="mt-10 hidden overflow-hidden rounded-3xl ring-1 ring-line sm:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-paper text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                  <th className="px-5 py-4 font-mono">Area</th>
                  <th className="px-5 py-4 text-ink">Kinic Wiki</th>
                  <th className="px-5 py-4 text-accentText">Kinic Vault</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-white">
                {comparisonRows.map((row) => (
                  <tr key={row.aspect}>
                    <th className="whitespace-nowrap px-5 py-4 font-mono text-xs font-semibold text-muted" scope="row">
                      {row.aspect}
                    </th>
                    <td className="px-5 py-4 leading-6 text-muted">{row.wiki}</td>
                    <td className="px-5 py-4 font-medium leading-6 text-ink">{row.vault}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 4. Security & Trust Boundaries */}
      <section className="bg-paper px-4 py-14 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-[1180px]">
          <h2 className={sectionHeading}>
            Built for strict isolation.
          </h2>
          <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {securityBoundaries.map((point) => (
              <article className="border-t border-midLine pt-6" key={point.label}>
                <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">{point.label}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{point.text}</p>
              </article>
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
                Open your Private Vault.
              </h2>
              <p className="mt-3 text-sm text-onAction/70">
                Sign in with Internet Identity · Encrypted in your browser on vault.kinic.xyz.
              </p>
            </div>
            <a
              className={`inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-onAction px-7 text-sm font-semibold text-action no-underline transition-opacity hover:opacity-90 ${focusRing}`}
              href={VAULT_ORIGIN}
              rel="noopener noreferrer"
              target="_blank"
            >
              <span>Open Private Vault</span>
              <ArrowUpRight aria-hidden size={16} />
            </a>
          </div>
        </div>
      </section>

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
            <Link className={textLink} href="/privacy-policy">Privacy Policy</Link>
          </div>
        </nav>
      </footer>
    </main>
  );
}
