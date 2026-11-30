import { useLayoutEffect, useRef, useState } from "react";
import { Check, Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import { CopyPasswordButton } from "../copy-button";
import { useConfirm } from "./confirm";
import { isBlankLogin, type CredentialLogin } from "./credential";
import { CopyValueButton } from "./credential-tools";
import { VaultButton, VaultField } from "./ui";

/**
 * One login set: read-only URL header on top with an edit toggle (and optional
 * remove button), followed by username and password fields. Existing logins
 * open in compact view mode and enter edit mode per set on demand.
 */
export function CredentialLoginFields({
  login, number, focusUsername, readOnly, disabled, onChange, onRemove,
}: {
  login: CredentialLogin;
  number: number;
  focusUsername?: boolean;
  readOnly: boolean;
  disabled: boolean;
  onChange: (login: CredentialLogin) => void;
  onRemove?: () => void;
}) {
  const [reveal, setReveal] = useState(false);
  const [editing, setEditing] = useState(() => !readOnly && (Boolean(focusUsername) || isBlankLogin(login)));
  const [confirm, confirmDialog] = useConfirm();
  const usernameInput = useRef<HTMLInputElement>(null);
  // The dialog can outlive the click: re-check edit access when it is answered.
  const editable = useRef(!readOnly);
  useLayoutEffect(() => {
    editable.current = !readOnly;
  }, [readOnly]);
  useLayoutEffect(() => {
    if (focusUsername) usernameInput.current?.focus();
  }, [focusUsername]);
  const isEditing = !readOnly && editing;
  const revealLabel = reveal ? "Hide password" : "Show password";
  const headerText = login.url.trim() || "No URL";
  return (
    <fieldset className={isEditing ? "vault-credential-login vault-credential-login--editing" : "vault-credential-login"}>
      <legend className="sr-only">Login {number}</legend>
      <div className="vault-credential-login-head">
        {isEditing ? (
          <VaultField
            fieldClassName="vault-credential-url"
            label="URL (stored as text)"
            labelHidden
            placeholder="URL"
            value={login.url}
            disabled={readOnly}
            onChange={(e) => onChange({ ...login, url: e.target.value })}
          />
        ) : (
          <span className="vault-credential-url-text" title={headerText}>
            {headerText}
          </span>
        )}
        <div className="vault-credential-login-actions">
          {!readOnly ? (
            <VaultButton
              size="icon"
              tone={isEditing ? "primary" : "ghost"}
              className={isEditing ? "vault-icon-button vault-credential-edit-done" : "vault-icon-button"}
              aria-label={isEditing ? "Done editing login" : "Edit login"}
              title={isEditing ? "Done" : "Edit login"}
              aria-pressed={isEditing}
              disabled={disabled}
              onClick={() => {
                const next = !isEditing;
                setEditing(next);
                if (next) {
                  requestAnimationFrame(() => usernameInput.current?.focus());
                }
              }}
            >
              {isEditing ? <Check aria-hidden /> : <Pencil aria-hidden />}
            </VaultButton>
          ) : null}
          {onRemove ? (
            <VaultButton
              size="icon"
              tone="ghost"
              className="vault-icon-button vault-credential-remove"
              aria-label="Remove login"
              title="Remove login"
              disabled={readOnly}
              onClick={() => {
                void confirm({
                  title: "Remove this login?",
                  description: login.username
                    ? `Login ${number} (${login.username}) is removed from this credential when you save.`
                    : `Login ${number} is removed from this credential when you save.`,
                  confirmLabel: "Remove",
                }).then((confirmed) => {
                  if (confirmed && editable.current) onRemove();
                });
              }}
            >
              <Trash2 aria-hidden />
            </VaultButton>
          ) : null}
        </div>
      </div>
      <div className="vault-credential-login-fields">
        <div className="vault-input-with-action">
          <VaultField
            ref={usernameInput}
            label="Username"
            labelHidden
            placeholder="Username"
            value={login.username}
            disabled={readOnly}
            readOnly={!isEditing}
            onChange={(e) => onChange({ ...login, username: e.target.value })}
          />
          <div className="vault-input-actions">
            <CopyValueButton
              value={login.username}
              label="Copy username"
              disabled={disabled}
            />
          </div>
        </div>
        <div className="vault-password">
          <VaultField
            label="Password"
            labelHidden
            placeholder="Password"
            type={reveal ? "text" : "password"}
            value={login.password}
            disabled={readOnly}
            readOnly={!isEditing}
            onChange={(e) => onChange({ ...login, password: e.target.value })}
          />
          <div className="vault-password-actions">
            <VaultButton
              size="icon"
              tone="ghost"
              className="vault-icon-button"
              aria-label={revealLabel}
              title={revealLabel}
              aria-pressed={reveal}
              disabled={disabled}
              onClick={() => setReveal(!reveal)}
            >
              {reveal ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </VaultButton>
            <CopyPasswordButton value={login.password} disabled={disabled} />
          </div>
        </div>
      </div>
      {confirmDialog}
    </fieldset>
  );
}
