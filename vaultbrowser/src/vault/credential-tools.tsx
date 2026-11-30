import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, RefreshCw, X } from "lucide-react";
import type { VaultClient } from "@kinic/vault-client";
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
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
  const [preview, setPreview] = useState(() =>
    generatePassword(DEFAULT_PASSWORD_OPTIONS),
  );

  const regenerate = useCallback(() => {
    setPreview(generatePassword(DEFAULT_PASSWORD_OPTIONS));
  }, []);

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
      <code className="vault-generator-code" data-vault-sensitive="true">
        {preview}
      </code>
      <div className="vault-generator-actions">
        <VaultButton
          size="icon"
          tone="ghost"
          className="vault-icon-button"
          aria-label="Regenerate"
          title="Regenerate"
          onClick={regenerate}
        >
          <RefreshCw aria-hidden />
        </VaultButton>
        <VaultButton
          size="icon"
          tone="primary"
          className="vault-generator-use"
          aria-label="Use password"
          title="Use password"
          disabled={!preview || disabled}
          onClick={() => {
            onUse(preview);
            setPreview("");
            onClose();
          }}
        >
          <Check aria-hidden />
        </VaultButton>
      </div>
    </section>
  );
}
