import { useLayoutEffect, useRef, useState } from "react";
import { Check, ClipboardPaste, Copy, Eye, EyeOff, Plus, Trash2, X } from "lucide-react";
import {
  emptyEnvEntry,
  mergeEnvEntries,
  parseEnvText,
  serializeEnvEntries,
  type EnvEntry,
} from "./env-secrets";
import { VaultButton } from "./ui";

export type EditableEnvEntry = EnvEntry & { id: number };

function CopyValueButton({
  value,
  label,
  disabled,
  size = "icon",
  showLabel = false,
}: {
  value: string;
  label: string;
  disabled: boolean;
  size?: "icon" | "sm";
  showLabel?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const lifecycle = useRef<{ epoch: number; timer: number | undefined }>({ epoch: 0, timer: undefined });
  useLayoutEffect(() => {
    const owned = lifecycle.current;
    owned.epoch += 1;
    setStatus("idle");
    return () => {
      owned.epoch += 1;
      window.clearTimeout(owned.timer);
    };
  }, [value]);

  const copy = async () => {
    const owned = lifecycle.current;
    const ticket = ++owned.epoch;
    window.clearTimeout(owned.timer);
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(value);
      if (owned.epoch === ticket) setStatus("copied");
    } catch {
      if (owned.epoch === ticket) setStatus("failed");
    } finally {
      if (owned.epoch === ticket) {
        owned.timer = window.setTimeout(() => setStatus("idle"), 2500);
      }
    }
  };

  const text =
    status === "copied"
      ? "Copied"
      : status === "failed"
        ? "Copy failed"
        : status === "copying"
          ? "Copying…"
          : label;
  const Icon = status === "copied" ? Check : status === "failed" ? X : Copy;

  return (
    <VaultButton
      size={size}
      tone="ghost"
      className={size === "icon" ? "vault-icon-button" : undefined}
      title={text}
      aria-label={showLabel ? undefined : text}
      disabled={disabled || status === "copying" || !value}
      onClick={() => {
        void copy();
      }}
    >
      <Icon size={14} aria-hidden />
      {showLabel ? (
        <span aria-live="polite">{text}</span>
      ) : (
        <span className="sr-only" aria-live="polite">{text}</span>
      )}
    </VaultButton>
  );
}

export function EnvSecretsEditor({
  entries,
  readOnly,
  disabled,
  sensitiveCleanup,
  onChange,
  nextId,
}: {
  entries: EditableEnvEntry[];
  readOnly: boolean;
  disabled: boolean;
  sensitiveCleanup: (wipe: () => void) => () => void;
  onChange: (next: EditableEnvEntry[]) => void;
  nextId: () => number;
}) {
  const [revealedIds, setRevealedIds] = useState<Set<number>>(() => new Set());
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);

  useLayoutEffect(() => {
    const detach = sensitiveCleanup(() => {
      setRevealedIds(new Set());
      setPasteOpen(false);
      setPasteText("");
      setPasteFeedback(null);
    });
    return () => {
      detach();
    };
  }, [sensitiveCleanup]);

  const toggleReveal = (id: number) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleImportPaste = () => {
    const parsed = parseEnvText(pasteText);
    if (parsed.length === 0) {
      setPasteFeedback("No valid KEY=VALUE lines found.");
      return;
    }
    const merged = mergeEnvEntries(entries, parsed);
    onChange(merged.map((entry) => ({ ...entry, id: nextId() })));
    setPasteText("");
    setPasteOpen(false);
    setPasteFeedback(`Imported ${parsed.length} variable${parsed.length === 1 ? "" : "s"}.`);
  };

  const serializedAll = serializeEnvEntries(entries);

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly ? (
            <>
              <VaultButton
                size="sm"
                tone="ghost"
                disabled={disabled}
                onClick={() => onChange([...entries, { ...emptyEnvEntry, id: nextId() }])}
              >
                <Plus size={14} aria-hidden />
                Add variable
              </VaultButton>
              <VaultButton
                size="sm"
                tone="ghost"
                aria-expanded={pasteOpen}
                disabled={disabled}
                onClick={() => {
                  setPasteOpen((open) => !open);
                  setPasteFeedback(null);
                }}
              >
                <ClipboardPaste size={14} aria-hidden />
                Paste .env
              </VaultButton>
            </>
          ) : null}
        </div>
        <CopyValueButton
          value={serializedAll}
          label="Copy as .env"
          disabled={disabled}
          size="sm"
          showLabel
        />
      </div>

      {pasteFeedback ? (
        <output className="text-xs text-muted" aria-live="polite">
          {pasteFeedback}
        </output>
      ) : null}

      {pasteOpen && !readOnly ? (
        <div className="grid gap-2 rounded-xl border border-line bg-paper p-3">
          <label className="text-xs font-medium text-muted" htmlFor="vault-env-paste">
            Paste .env lines (existing keys are updated, new keys are added)
          </label>
          <textarea
            id="vault-env-paste"
            className="min-h-[110px] w-full rounded-lg border border-line bg-white p-2.5 font-mono text-xs text-ink"
            placeholder={"OPENAI_API_KEY=sk-...\nSTRIPE_SECRET_KEY=rk_live_..."}
            value={pasteText}
            disabled={disabled}
            onChange={(event) => setPasteText(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <VaultButton size="sm" tone="primary" disabled={disabled || !pasteText.trim()} onClick={handleImportPaste}>
              Import variables
            </VaultButton>
            <VaultButton
              size="sm"
              tone="ghost"
              disabled={disabled}
              onClick={() => {
                setPasteOpen(false);
                setPasteText("");
                setPasteFeedback(null);
              }}
            >
              Cancel
            </VaultButton>
          </div>
        </div>
      ) : null}

      <div className="grid min-w-0 gap-2.5">
        {entries.map((entry, index) => {
          const revealed = revealedIds.has(entry.id);
          return (
            <div
              key={entry.id}
              className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-line bg-paper p-3 sm:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)_auto] sm:items-center"
            >
              <label className="min-w-0">
                <span className="sr-only">Variable key {index + 1}</span>
                <input
                  className="w-full rounded-lg border border-line bg-white px-2.5 py-2 font-mono text-xs text-ink"
                  type="text"
                  placeholder="KEY_NAME"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={readOnly}
                  value={entry.key}
                  onChange={(event) =>
                    onChange(
                      entries.map((item) =>
                        item.id === entry.id ? { ...item, key: event.target.value } : item,
                      ),
                    )
                  }
                />
              </label>
              <label className="min-w-0">
                <span className="sr-only">Variable value {index + 1}</span>
                <input
                  className="w-full rounded-lg border border-line bg-white px-2.5 py-2 font-mono text-xs text-ink"
                  type={revealed ? "text" : "password"}
                  placeholder="secret value"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={readOnly}
                  value={entry.value}
                  onChange={(event) =>
                    onChange(
                      entries.map((item) =>
                        item.id === entry.id ? { ...item, value: event.target.value } : item,
                      ),
                    )
                  }
                />
              </label>
              <div className="flex items-center gap-1">
                <VaultButton
                  size="icon"
                  tone="ghost"
                  className="vault-icon-button"
                  aria-label={revealed ? `Hide ${entry.key || `variable ${index + 1}`}` : `Show ${entry.key || `variable ${index + 1}`}`}
                  aria-pressed={revealed}
                  title={revealed ? "Hide value" : "Show value"}
                  disabled={disabled}
                  onClick={() => toggleReveal(entry.id)}
                >
                  {revealed ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                </VaultButton>
                <CopyValueButton
                  value={entry.value}
                  label={`Copy ${entry.key || `variable ${index + 1}`}`}
                  disabled={disabled}
                />
                {!readOnly && entries.length > 1 ? (
                  <VaultButton
                    size="icon"
                    tone="ghost"
                    className="vault-icon-button"
                    aria-label={`Remove ${entry.key || `variable ${index + 1}`}`}
                    title="Remove variable"
                    disabled={disabled}
                    onClick={() => onChange(entries.filter((item) => item.id !== entry.id))}
                  >
                    <Trash2 size={14} aria-hidden />
                  </VaultButton>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
