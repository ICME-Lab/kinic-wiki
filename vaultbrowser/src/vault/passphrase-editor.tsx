import { useEffect, useState } from "react";
import { Eye, EyeOff, Plus, Star } from "lucide-react";
import { CopyPasswordButton } from "../copy-button";
import { splitPassphraseWords } from "./passphrase";
import { VaultButton } from "./ui";

export function PassphraseEditor({
  phrase,
  notes,
  editing,
  readOnly,
  disabled,
  favorite,
  dirty,
  saveProblem,
  onPhraseChange,
  onNotesChange,
  onToggleFavorite,
}: {
  phrase: string;
  notes: string;
  editing: boolean;
  readOnly: boolean;
  disabled: boolean;
  favorite: boolean;
  dirty: boolean;
  saveProblem?: string;
  onPhraseChange: (phrase: string) => void;
  onNotesChange: (notes: string) => void;
  onToggleFavorite: () => void;
}) {
  const [reveal, setReveal] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const isEditing = !readOnly && editing;
  useEffect(() => {
    if (isEditing) setReveal(false);
  }, [isEditing]);
  const words = splitPassphraseWords(phrase);
  const isStandardSeed = words.length === 12 || words.length === 24;
  const wordCountLabel = `${words.length} ${words.length === 1 ? "word" : "words"}`;
  const revealLabel = reveal ? "Hide passphrase" : "Show passphrase";
  const showNotes = notesOpen || notes !== "";

  return (
    <div className="vault-passphrase">
      <div className="vault-passphrase-toolbar">
        <span
          className={isStandardSeed ? "vault-passphrase-count vault-passphrase-count--valid" : "vault-passphrase-count"}
          aria-live="polite"
        >
          {wordCountLabel}
        </span>
        <div className="vault-passphrase-actions">
          {!isEditing ? (
            <VaultButton
              size="icon"
              tone="ghost"
              className="vault-icon-button"
              aria-label={revealLabel}
              title={revealLabel}
              aria-pressed={reveal}
              disabled={disabled}
              onClick={() => setReveal((prev) => !prev)}
            >
              {reveal ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </VaultButton>
          ) : null}
          <CopyPasswordButton value={phrase} label="Copy passphrase" disabled={disabled || !phrase} />
          <VaultButton
            size="icon"
            tone="ghost"
            className={favorite ? "vault-icon-button vault-meta-star" : "vault-icon-button"}
            aria-label={favorite ? "Favorited" : "Favorite"}
            title={favorite ? "Favorited" : "Favorite"}
            aria-pressed={favorite}
            disabled={!isEditing}
            onClick={onToggleFavorite}
          >
            <Star size={14} fill={favorite ? "currentColor" : "none"} aria-hidden />
          </VaultButton>
        </div>
      </div>

      {isEditing ? (
        <label className="vault-field">
          <span>Passphrase</span>
          <textarea
            className="vault-textarea vault-passphrase-input"
            placeholder="Enter or paste 12 / 24 words or a passphrase"
            value={phrase}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            disabled={readOnly}
            onChange={(e) => onPhraseChange(e.target.value)}
          />
        </label>
      ) : words.length > 1 ? (
        <ol className="vault-passphrase-grid" aria-label="Passphrase words">
          {words.map((word, index) => (
            <li key={`${index}:${word.length}`} className="vault-passphrase-word">
              <span className="vault-passphrase-index">{index + 1}.</span>
              <span className="vault-passphrase-text">{reveal ? word : "••••"}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="vault-passphrase-single" aria-label="Passphrase value">
          {words.length === 1 ? (reveal ? phrase : "••••••••••••") : "Empty passphrase"}
        </div>
      )}

      {dirty && saveProblem ? <output className="vault-field-hint">{saveProblem}</output> : null}
      <p className="vault-field-hint">
        The clipboard is not cleared automatically.
      </p>

      {!showNotes && isEditing ? (
        <div className="vault-inline-actions">
          <VaultButton
            size="sm"
            tone="ghost"
            onClick={() => setNotesOpen(true)}
          >
            <Plus size={14} aria-hidden />
            Add notes
          </VaultButton>
        </div>
      ) : null}

      {showNotes ? (
        <label className="vault-field">
          <span>Passphrase notes</span>
          <textarea
            className="vault-textarea"
            value={notes}
            disabled={!isEditing}
            onChange={(e) => onNotesChange(e.target.value)}
          />
        </label>
      ) : null}
    </div>
  );
}
