import { useLayoutEffect, useRef, useState } from "react";
import { Check, ClipboardPaste, Copy, Eye, EyeOff, Plus, Trash2, Upload, X } from "lucide-react";
import {
  MAX_ENV_BYTES,
  MAX_ENV_ENTRIES,
  emptyEnvEntry,
  envByteLength,
  isBlankEnvEntry,
  mergeEnvEntriesWithStats,
  parseEnvTextStrict,
  serializeEnvEntries,
  utf8ByteLength,
  type EnvEntry,
} from "./env-secrets";
import { VaultButton, VaultField } from "./ui";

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
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const pasteToggleRef = useRef<HTMLButtonElement>(null);
  const aliveRef = useRef(true);
  const epochRef = useRef(0);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      epochRef.current += 1;
    };
  }, []);

  useLayoutEffect(() => {
    const detach = sensitiveCleanup(() => {
      epochRef.current += 1;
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

  useLayoutEffect(() => {
    if (pasteOpen) pasteInputRef.current?.focus();
  }, [pasteOpen]);

  const closePaste = () => {
    setPasteOpen(false);
    setPasteText("");
    setPasteFeedback(null);
    pasteToggleRef.current?.focus();
  };

  const toggleReveal = (id: number) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyImportedText = (rawText: string) => {
    if (utf8ByteLength(rawText) > MAX_ENV_BYTES) {
      setPasteFeedback("Imported .env text exceeds the 256 KiB limit.");
      return false;
    }
    const { entries: parsed, error } = parseEnvTextStrict(rawText);
    if (error) {
      setPasteFeedback(error);
      return false;
    }
    if (parsed.length === 0) {
      setPasteFeedback("No valid KEY=VALUE lines found.");
      return false;
    }
    const merged = mergeEnvEntriesWithStats(entriesRef.current, parsed);
    const mergedCount = merged.entries.filter((entry) => !isBlankEnvEntry(entry)).length;
    if (mergedCount > MAX_ENV_ENTRIES) {
      setPasteFeedback(`Imported variables would exceed the ${MAX_ENV_ENTRIES}-variable limit.`);
      return false;
    }
    if (envByteLength(merged.entries) > MAX_ENV_BYTES) {
      setPasteFeedback("Imported variables would exceed the 256 KiB limit.");
      return false;
    }
    onChange(merged.entries.map((entry) => ({ ...entry, id: nextId() })));
    setPasteFeedback(formatImportFeedback(merged.added, merged.updated));
    return true;
  };

  const handleImportPaste = () => {
    if (applyImportedText(pasteText)) {
      setPasteText("");
      setPasteOpen(false);
      pasteToggleRef.current?.focus();
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_ENV_BYTES) {
      setPasteFeedback("Selected .env file exceeds the 256 KiB limit.");
      return;
    }
    const ticket = epochRef.current;
    try {
      const text = await file.text();
      if (!aliveRef.current || epochRef.current !== ticket) return;
      applyImportedText(text);
    } catch {
      if (!aliveRef.current || epochRef.current !== ticket) return;
      setPasteFeedback("Could not read the selected .env file.");
    }
  };

  const serializedAll = serializeEnvEntries(entries);
  const variableCount = entries.filter((entry) => !isBlankEnvEntry(entry)).length;

  const entryName = (entry: EditableEnvEntry, index: number) => entry.key.trim() || `variable ${index + 1}`;
  const updateEntry = (id: number, patch: Partial<EnvEntry>) =>
    onChange(entries.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  return (
    <div className="vault-env">
      <div className="vault-env-toolbar">
        {!readOnly ? (
          <div className="vault-env-toolbar-actions">
            <VaultButton
              size="sm"
              tone="ghost"
              disabled={disabled || entries.length >= MAX_ENV_ENTRIES}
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
              ref={pasteToggleRef}
              aria-expanded={pasteOpen}
              aria-controls={pasteOpen ? "vault-env-paste-panel" : undefined}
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
              tabIndex={-1}
              aria-label="Load .env file"
              accept=".env,.env.*,text/plain,text/x-dotenv"
              disabled={disabled}
              onChange={(event) => {
                const selected = event.target.files?.[0];
                event.target.value = "";
                void handleFileChange(selected);
              }}
            />
          </div>
        ) : null}
        <div className="vault-env-toolbar-end">
          <span className="vault-env-count">
            {variableCount} variable{variableCount === 1 ? "" : "s"}
          </span>
          <CopyValueButton
            value={serializedAll}
            label="Copy as .env"
            disabled={disabled}
            size="sm"
            showLabel
          />
        </div>
      </div>

      {pasteFeedback ? (
        <output className="vault-env-feedback" aria-live="polite">
          {pasteFeedback}
        </output>
      ) : null}

      {pasteOpen && !readOnly ? (
        <div id="vault-env-paste-panel" className="vault-env-paste">
          <label className="vault-field">
            <span>Paste .env lines (existing keys are updated, new keys are added)</span>
            <textarea
              id="vault-env-paste"
              className="vault-textarea vault-textarea--compact vault-env-mono"
              placeholder={"OPENAI_API_KEY=sk-...\nSTRIPE_SECRET_KEY=rk_live_..."}
              autoComplete="off"
              spellCheck={false}
              ref={pasteInputRef}
              value={pasteText}
              disabled={disabled}
              onChange={(event) => setPasteText(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  if (pasteText.trim()) handleImportPaste();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closePaste();
                }
              }}
            />
          </label>
          <div className="vault-inline-actions">
            <VaultButton size="sm" tone="primary" disabled={disabled || !pasteText.trim()} onClick={handleImportPaste}>
              Import variables
            </VaultButton>
            <VaultButton
              size="sm"
              tone="ghost"
              disabled={disabled}
              onClick={closePaste}
            >
              Cancel
            </VaultButton>
          </div>
        </div>
      ) : null}

      <div className="vault-env-columns" aria-hidden>
        <span>Key</span>
        <span>Value</span>
      </div>
      <ul className="vault-env-rows" aria-label="Environment variables">
        {entries.map((entry, index) => {
          const revealed = revealedIds.has(entry.id);
          const multiline = /[\r\n]/u.test(entry.value);
          const name = entryName(entry, index);
          return (
            <li key={entry.id} className="vault-env-row">
              <VaultField
                ref={(node) => {
                  if (node && focusKeyId === entry.id) {
                    node.focus();
                    setFocusKeyId(null);
                  }
                }}
                fieldClassName="vault-env-key"
                className="vault-input min-w-0 vault-env-mono"
                label={`Variable key ${index + 1}`}
                labelHidden
                type="text"
                placeholder="KEY_NAME"
                spellCheck={false}
                autoCapitalize="off"
                disabled={readOnly}
                value={entry.key}
                onChange={(event) => updateEntry(entry.id, { key: event.target.value })}
              />
              {multiline && revealed ? (
                <label className="vault-field vault-env-value">
                  <span className="sr-only">Variable value {index + 1}</span>
                  <textarea
                    className="vault-textarea vault-textarea--compact vault-env-mono"
                    rows={Math.min(6, Math.max(2, entry.value.split("\n").length))}
                    placeholder="secret value"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={readOnly}
                    value={entry.value}
                    onChange={(event) => updateEntry(entry.id, { value: event.target.value })}
                  />
                </label>
              ) : (
                <VaultField
                  fieldClassName="vault-env-value"
                  className={revealed ? "vault-input min-w-0 vault-env-mono" : "vault-input min-w-0 vault-env-mono vault-env-masked"}
                  label={`Variable value ${index + 1}`}
                  labelHidden
                  type={revealed ? "text" : "password"}
                  placeholder="secret value"
                  title={multiline ? "Multiline secret — reveal to edit" : undefined}
                  spellCheck={false}
                  autoCapitalize="off"
                  disabled={readOnly}
                  readOnly={multiline}
                  value={multiline ? "••••••••••••" : entry.value}
                  onChange={
                    multiline
                      ? undefined
                      : (event) => updateEntry(entry.id, { value: event.target.value })
                  }
                />
              )}
              <div className="vault-env-row-actions">
                <VaultButton
                  size="icon"
                  tone="ghost"
                  className="vault-icon-button"
                  aria-label={revealed ? `Hide ${name}` : `Show ${name}`}
                  aria-pressed={revealed}
                  title={revealed ? "Hide value" : "Show value"}
                  disabled={disabled}
                  onClick={() => toggleReveal(entry.id)}
                >
                  {revealed ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                </VaultButton>
                <CopyValueButton value={entry.value} label={`Copy ${name}`} disabled={disabled} />
                {!readOnly && entries.length > 1 ? (
                  <VaultButton
                    size="icon"
                    tone="ghost"
                    className="vault-icon-button vault-env-remove"
                    aria-label={`Remove ${name}`}
                    title="Remove variable"
                    disabled={disabled}
                    onClick={() => {
                      // Keep keyboard focus in the list instead of dropping it on <body>.
                      const neighbor = entries[index + 1] ?? entries[index - 1];
                      if (neighbor) setFocusKeyId(neighbor.id);
                      onChange(entries.filter((item) => item.id !== entry.id));
                    }}
                  >
                    <Trash2 size={14} aria-hidden />
                  </VaultButton>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="vault-field-hint">
        Values stay masked until shown. The clipboard is not cleared automatically.
      </p>
    </div>
  );
}
