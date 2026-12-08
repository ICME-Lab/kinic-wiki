import { useLayoutEffect, useRef, useState } from "react";
import { Check, ClipboardPaste, Copy, Eye, EyeOff, Plus, Trash2, Upload, X } from "lucide-react";
import {
  MAX_ENV_BYTES,
  emptyEnvEntry,
  isBlankEnvEntry,
  mergeEnvEntriesWithStats,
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

function formatImportFeedback(added: number, updated: number): string {
  const total = added + updated;
  const parts: string[] = [];
  if (updated > 0) parts.push(`${updated} updated`);
  if (added > 0) parts.push(`${added} added`);
  const detail = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `Imported ${total} variable${total === 1 ? "" : "s"}${detail}.`;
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
  const [focusKeyId, setFocusKeyId] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const detach = sensitiveCleanup(() => {
      setRevealedIds(new Set());
      setPasteOpen(false);
      setPasteText("");
      setPasteFeedback(null);
      setFocusKeyId(null);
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

  const applyImportedText = (rawText: string) => {
    const parsed = parseEnvText(rawText);
    if (parsed.length === 0) {
      setPasteFeedback("No valid KEY=VALUE lines found.");
      return false;
    }
    const merged = mergeEnvEntriesWithStats(entries, parsed);
    onChange(merged.entries.map((entry) => ({ ...entry, id: nextId() })));
    setPasteFeedback(formatImportFeedback(merged.added, merged.updated));
    return true;
  };

  const handleImportPaste = () => {
    if (applyImportedText(pasteText)) {
      setPasteText("");
      setPasteOpen(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_ENV_BYTES) {
      setPasteFeedback("Selected .env file exceeds the 256 KiB limit.");
      return;
    }
    try {
      const text = await file.text();
      applyImportedText(text);
    } catch {
      setPasteFeedback("Could not read the selected .env file.");
    }
  };

  const serializedAll = serializeEnvEntries(entries);
  const variableCount = entries.filter((entry) => !isBlankEnvEntry(entry)).length;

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
                onClick={() => {
                  const id = nextId();
                  setFocusKeyId(id);
                  onChange([...entries, { ...emptyEnvEntry, id }]);
                }}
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
              <VaultButton
                size="sm"
                tone="ghost"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} aria-hidden />
                Load .env
              </VaultButton>
              <input
                ref={fileInputRef}
                type="file"
                className="sr-only"
                aria-label="Load .env file"
                accept=".env,.env.*,text/plain,text/x-dotenv"
                disabled={disabled}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = "";
                  void handleFileChange(selected);
                }}
              />
            </>
          ) : null}
          <span className="text-xs text-muted">
            {variableCount} variable{variableCount === 1 ? "" : "s"}
          </span>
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
                  ref={(node) => {
                    if (node && focusKeyId === entry.id) {
                      node.focus();
                      setFocusKeyId(null);
                    }
                  }}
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

      <p className="vault-field-hint">
        The clipboard is not cleared automatically.
      </p>
    </div>
  );
}
