import { useEffect, useRef, useState } from "react";
import type { CredentialLogin } from "./credential";
import { serializeEnvEntries, type EnvEntry } from "./env-secrets";
import { VaultButton } from "./ui";
import { VaultPreview } from "./preview";

export type ReadOnlyContent =
  | { kind: "note"; body: string }
  | { kind: "env"; entries: EnvEntry[] }
  | {
      kind: "credential";
      logins: CredentialLogin[];
      notes: string;
    }
  | { kind: "attachment" };

export function VaultReadOnly({ content }: { content: ReadOnlyContent }) {
  const [revealedLogin, setRevealedLogin] = useState<number>();
  const [revealedEnv, setRevealedEnv] = useState<number>();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(copyTimer.current);
    };
  }, []);

  const copySecret = async (id: string, value: string) => {
    window.clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(value);
      if (!mounted.current) return;
      setCopiedKey(id);
      copyTimer.current = window.setTimeout(() => {
        if (mounted.current) setCopiedKey((current) => (current === id ? null : current));
      }, 2500);
    } catch {
      if (mounted.current) setCopiedKey(null);
    }
  };

  if (content.kind === "note") return <VaultPreview content={content.body} />;
  if (content.kind === "attachment") return null;
  if (content.kind === "env") {
    const allEnv = serializeEnvEntries(content.entries);
    if (content.entries.length === 0) {
      return <p className="text-sm text-muted">No environment variables stored.</p>;
    }
    return (
      <div className="grid min-w-0 gap-3 break-words">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            {content.entries.length} environment variable{content.entries.length === 1 ? "" : "s"} (values hidden by default)
          </p>
          {allEnv ? (
            <VaultButton size="sm" tone="ghost" onClick={() => { void copySecret("__all__", allEnv); }}>
              {copiedKey === "__all__" ? "Copied .env" : "Copy as .env"}
            </VaultButton>
          ) : null}
        </div>
        {content.entries.map((entry, index) => {
          const reveal = revealedEnv === index;
          const copyId = `env-${index}`;
          return (
            <div key={`${entry.key}-${index}`} className="grid min-w-0 gap-2 rounded-xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono text-xs font-semibold text-ink">{entry.key}</code>
                <div className="flex items-center gap-2">
                  <VaultButton
                    size="sm"
                    tone="ghost"
                    aria-pressed={reveal}
                    onClick={() => setRevealedEnv(reveal ? undefined : index)}
                  >
                    {reveal ? "Hide value" : "Show value"}
                  </VaultButton>
                  <VaultButton
                    size="sm"
                    tone="ghost"
                    disabled={!entry.value}
                    onClick={() => { void copySecret(copyId, entry.value); }}
                  >
                    {copiedKey === copyId ? "Copied" : "Copy"}
                  </VaultButton>
                </div>
              </div>
              {reveal ? (
                <code className="block break-all rounded-lg border border-line bg-white px-2.5 py-1.5 font-mono text-xs text-ink">
                  {entry.value || "(empty)"}
                </code>
              ) : (
                <p className="font-mono text-xs text-muted">••••••••••••</p>
              )}
            </div>
          );
        })}
        <p className="vault-field-hint">
          The clipboard is not cleared automatically.
        </p>
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-3 break-words">
      {content.logins.map((login, index) => {
        const reveal = revealedLogin === index;
        return (
          <fieldset key={index} className="grid min-w-0 gap-2">
            {content.logins.length > 1 ? <legend>Login {index + 1}</legend> : null}
            {reveal ? (
              <dl className="grid gap-2">
                {login.username ? (
                  <div>
                    <dt className="font-medium">Username</dt>
                    <dd>{login.username}</dd>
                  </div>
                ) : null}
                {login.url ? (
                  <div>
                    <dt className="font-medium">URL</dt>
                    <dd>{login.url}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="font-medium">Password</dt>
                  <dd>{login.password}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm text-muted">Credential details are hidden.</p>
            )}
            <VaultButton
              aria-pressed={reveal}
              onClick={() => setRevealedLogin(reveal ? undefined : index)}
            >
              {reveal ? "Hide credential" : "Show credential"}
            </VaultButton>
          </fieldset>
        );
      })}
      {revealedLogin !== undefined && content.notes ? (
        <dl>
          <dt className="font-medium">Notes</dt>
          <dd className="whitespace-pre-wrap">{content.notes}</dd>
        </dl>
      ) : null}
    </div>
  );
}
