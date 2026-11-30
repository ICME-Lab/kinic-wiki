import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, RefreshCw, X } from "lucide-react";
import type { VaultClient } from "@kinic/vault-client";
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  type PasswordOptions,
} from "@kinic/vault-crypto/password";
import { VaultButton } from "./ui";

export function CopyValueButton({
  value,
  label,
  disabled,
}: {
  value: string;
  label: string;
  disabled: boolean;
}) {
  const [status, setStatus] = useState(label);
  const lifecycle = useRef<{ epoch: number; timer: number | undefined }>({
    epoch: 0,
    timer: undefined,
  });

  useLayoutEffect(() => {
    const owned = lifecycle.current;
    owned.epoch++;
    setStatus(label);
    return () => {
      owned.epoch++;
      window.clearTimeout(owned.timer);
    };
  }, [value, label]);

  const copy = async () => {
    const owned = lifecycle.current;
    const ticket = ++owned.epoch;
    window.clearTimeout(owned.timer);
    setStatus("Copying…");
    try {
      await navigator.clipboard.writeText(value);
      if (owned.epoch === ticket) setStatus("Copied");
    } catch {
      if (owned.epoch === ticket) setStatus("Copy failed");
    } finally {
      if (owned.epoch === ticket) {
        owned.timer = window.setTimeout(() => setStatus(label), 2500);
      }
    }
  };

  const Icon = status === "Copied" ? Check : status === "Copy failed" ? X : Copy;

  return (
    <VaultButton
      size="icon"
      tone="ghost"
      className="vault-icon-button"
      title={status}
      disabled={disabled || !value || status === "Copying…"}
      onClick={() => {
        void copy();
      }}
    >
      <Icon aria-hidden />
      <span className="sr-only" aria-live="polite">{status}</span>
    </VaultButton>
  );
}

export function PasswordGeneratorPanel({
  client,
  disabled,
  onUse,
  onClose,
}: {
  client: VaultClient;
  disabled: boolean;
  onUse: (password: string) => void;
  onClose: () => void;
}) {
  const [passwordOpts, setPasswordOpts] = useState<PasswordOptions>(
    DEFAULT_PASSWORD_OPTIONS,
  );
  const [preview, setPreview] = useState(() =>
    generatePassword(DEFAULT_PASSWORD_OPTIONS),
  );

  const regenerate = useCallback(
    (nextPasswordOpts: PasswordOptions) => {
      setPreview(generatePassword(nextPasswordOpts));
    },
    [],
  );

  useLayoutEffect(() => {
    const detach = client.session.addLockCleanup(() => {
      setPreview("");
      onClose();
    });
    return () => {
      detach();
    };
  }, [client, onClose]);

  return (
    <section className="vault-generator" aria-label="Password generator">
      <div className="vault-generator-preview">
        <code className="vault-generator-code" data-vault-sensitive="true">
          {preview}
        </code>
        <VaultButton
          size="icon"
          tone="ghost"
          className="vault-icon-button"
          aria-label="Regenerate"
          title="Regenerate"
          onClick={() => regenerate(passwordOpts)}
        >
          <RefreshCw aria-hidden />
        </VaultButton>
      </div>
      <div className="vault-generator-options">
        <label className="vault-generator-range">
          <span>Length: {passwordOpts.length}</span>
          <input
            type="range"
            min={8}
            max={64}
            value={passwordOpts.length}
            onChange={(e) => {
              const next = { ...passwordOpts, length: Number(e.target.value) };
              setPasswordOpts(next);
              regenerate(next);
            }}
          />
        </label>
        <div className="vault-generator-checks">
          {(
            [
              ["uppercase", "A-Z"],
              ["lowercase", "a-z"],
              ["digits", "0-9"],
              ["symbols", "!@#"],
              ["excludeAmbiguous", "No 0O1lI"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="vault-generator-check">
              <input
                type="checkbox"
                checked={passwordOpts[key]}
                onChange={(e) => {
                  const next = { ...passwordOpts, [key]: e.target.checked };
                  setPasswordOpts(next);
                  regenerate(next);
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="vault-generator-actions">
        <VaultButton
          size="sm"
          tone="primary"
          disabled={!preview || disabled}
          onClick={() => {
            onUse(preview);
            setPreview("");
            onClose();
          }}
        >
          Use password
        </VaultButton>
      </div>
    </section>
  );
}
