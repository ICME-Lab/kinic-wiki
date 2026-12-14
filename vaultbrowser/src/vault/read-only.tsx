import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import type { CredentialLogin } from "./credential";
import { serializeEnvEntries, type EnvEntry } from "./env-secrets";
import { splitPassphraseWords } from "./passphrase";
import { VaultButton } from "./ui";
import { VaultPreview } from "./preview";

export type ReadOnlyContent =
  | { kind: "note"; body: string }
  | { kind: "env"; entries: EnvEntry[]; error?: string }
  | {
      kind: "credential";
      logins: CredentialLogin[];
      notes: string;
    }
  | { kind: "passphrase"; phrase: string; notes: string }
  | { kind: "attachment" };

export function VaultReadOnly({ content }: { content: ReadOnlyContent }) {
  const [revealedLogin, setRevealedLogin] = useState<number>();
  const [revealedEnv, setRevealedEnv] = useState<number>();
  const [revealedPassphrase, setRevealedPassphrase] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);
  const idPrefix = useId();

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
  if (content.kind === "passphrase") {
    const words = splitPassphraseWords(content.phrase);
    return (
      <div className="vault-passphrase">
        <div className="vault-passphrase-toolbar">
          <span className="vault-passphrase-count">
            {words.length} {words.length === 1 ? "word" : "words"}
          </span>
          <div className="vault-passphrase-actions">
            <VaultButton
              size="icon"
              tone="ghost"
              className="vault-icon-button"
              aria-label={revealedPassphrase ? "Hide passphrase" : "Show passphrase"}
              aria-pressed={revealedPassphrase}
              onClick={() => setRevealedPassphrase((prev) => !prev)}
            >
              {revealedPassphrase ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
            </VaultButton>
            <VaultButton
              size="icon"
              tone="ghost"
              className="vault-icon-button"
              aria-label="Copy passphrase"
              disabled={!content.phrase}
              onClick={() => { void copySecret("__passphrase__", content.phrase); }}
            >
              {copiedKey === "__passphrase__" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            </VaultButton>
          </div>
        </div>
        {words.length > 1 ? (
          <ol className="vault-passphrase-grid" aria-label="Passphrase words">
            {words.map((word, index) => (
              <li key={`${index}:${word.length}`} className="vault-passphrase-word">
                <span className="vault-passphrase-index">{index + 1}.</span>
                <span className="vault-passphrase-text">{revealedPassphrase ? word : "••••"}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="vault-passphrase-single">
            {words.length === 1 ? (revealedPassphrase ? content.phrase : "••••••••••••") : "Empty passphrase"}
          </div>
        )}
        {content.notes ? (
          <p className="vault-field-hint" style={{ whiteSpace: "pre-wrap" }}>
            {content.notes}
          </p>
        ) : null}
      </div>
    );
  }
  if (content.kind === "env") {
    if (content.error) {
      return (
        <p className="vault-field-hint" role="alert">
          This .env document could not be parsed safely.
        </p>
      );
    }
    const allEnv = serializeEnvEntries(content.entries);
    if (content.entries.length === 0) {
      return <p className="vault-field-hint">No environment variables stored.</p>;
    }
    const count = content.entries.length;
    return (
      <div className="vault-env">
        <div className="vault-env-toolbar">
          <span className="vault-env-count">
            {count} variable{count === 1 ? "" : "s"} · values hidden
          </span>
          {allEnv ? (
            <div className="vault-env-toolbar-end">
              <VaultButton size="sm" tone="ghost" onClick={() => { void copySecret("__all__", allEnv); }}>
                {copiedKey === "__all__" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                {copiedKey === "__all__" ? "Copied .env" : "Copy as .env"}
              </VaultButton>
            </div>
          ) : null}
        </div>
        <ul className="vault-env-rows" aria-label="Environment variables">
          {content.entries.map((entry, index) => {
            const reveal = revealedEnv === index;
            const copyId = `env-${index}`;
            const keyId = `${idPrefix}-key-${index}`;
            return (
              <li key={`${entry.key}-${index}`} className="vault-env-row vault-env-row--readonly">
                <code id={keyId} className="vault-env-key vault-env-key-text" title={entry.key}>
                  {entry.key}
                </code>
                <div className="vault-env-value">
                  {reveal ? (
                    <code className="vault-env-value-text">{entry.value || "(empty)"}</code>
                  ) : (
                    <span className="vault-env-value-text vault-env-dots">
                      <span aria-hidden>••••••••••••</span>
                      <span className="sr-only">Hidden value</span>
                    </span>
                  )}
                </div>
                <div className="vault-env-row-actions">
                  <VaultButton
                    size="sm"
                    tone="ghost"
                    className="vault-env-action"
                    aria-pressed={reveal}
                    aria-describedby={keyId}
                    onClick={() => setRevealedEnv(reveal ? undefined : index)}
                  >
                    {reveal ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                    <span className="vault-env-action-label">{reveal ? "Hide value" : "Show value"}</span>
                  </VaultButton>
                  <VaultButton
                    size="sm"
                    tone="ghost"
                    className="vault-env-action"
                    aria-describedby={keyId}
                    disabled={!entry.value}
                    onClick={() => { void copySecret(copyId, entry.value); }}
                  >
                    {copiedKey === copyId ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                    <span className="vault-env-action-label">{copiedKey === copyId ? "Copied" : "Copy"}</span>
                  </VaultButton>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="sr-only" aria-live="polite">
          {copiedKey === "__all__" ? "Copied .env to clipboard." : copiedKey ? "Copied value to clipboard." : ""}
        </p>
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
