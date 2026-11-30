import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, KeyRound, RefreshCw, Wand2 } from "lucide-react";
import type { VaultClient } from "@kinic/vault-client";
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  type PasswordOptions,
} from "@kinic/vault-crypto/password";
import {
  formatTotpCode,
  generateTotp,
  type TotpCode,
} from "@kinic/vault-crypto/totp";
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

  return (
    <VaultButton
      size="sm"
      disabled={disabled || !value || status === "Copying…"}
      onClick={() => {
        void copy();
      }}
    >
      {status === "Copied" ? (
        <Check size={14} aria-hidden />
      ) : (
        <Copy size={14} aria-hidden />
      )}
      <span aria-live="polite">{status}</span>
    </VaultButton>
  );
}

export function PasswordGeneratorPanel({
  client,
  disabled,
  onUse,
}: {
  client: VaultClient;
  disabled: boolean;
  onUse: (password: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [passwordOpts, setPasswordOpts] = useState<PasswordOptions>(
    DEFAULT_PASSWORD_OPTIONS,
  );
  const [preview, setPreview] = useState("");

  const regenerate = useCallback(
    (nextPasswordOpts: PasswordOptions) => {
      setPreview(generatePassword(nextPasswordOpts));
    },
    [],
  );

  useLayoutEffect(() => {
    const detach = client.session.addLockCleanup(() => {
      setOpen(false);
      setPreview("");
    });
    return () => {
      detach();
    };
  }, [client]);

  const toggleOpen = () => {
    if (!open) {
      regenerate(passwordOpts);
    } else {
      setPreview("");
    }
    setOpen(!open);
  };

  if (disabled && !open) {
    return null;
  }

  return (
    <div className="vault-generator-wrap">
      <VaultButton
        size="sm"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <Wand2 size={14} aria-hidden />
        {open ? "Close generator" : "Generate password"}
      </VaultButton>
      {open ? (
        <section className="vault-generator" aria-label="Password generator">
          <div className="vault-generator-preview">
            <code className="vault-generator-code" data-vault-sensitive="true">
              {preview}
            </code>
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
              onClick={() => regenerate(passwordOpts)}
            >
              <RefreshCw size={14} aria-hidden />
              Regenerate
            </VaultButton>
            <VaultButton
              size="sm"
              tone="primary"
              disabled={!preview || disabled}
              onClick={() => {
                onUse(preview);
                setOpen(false);
                setPreview("");
              }}
            >
              Use password
            </VaultButton>
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function TotpLiveDisplay({
  client,
  secret,
  disabled,
}: {
  client: VaultClient;
  secret: string;
  disabled: boolean;
}) {
  const [totp, setTotp] = useState<TotpCode>();
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const detach = client.session.addLockCleanup(() => {
      setTotp(undefined);
      setError("");
    });
    return () => {
      detach();
    };
  }, [client]);

  useEffect(() => {
    const trimmed = secret.trim();
    if (!trimmed) {
      setTotp(undefined);
      setError("");
      return;
    }
    let cancelled = false;
    const ticket = client.session.capture();
    const update = async () => {
      try {
        client.session.check(ticket);
        const result = await generateTotp(trimmed);
        if (!cancelled) {
          setTotp(result);
          setError("");
        }
      } catch {
        if (!cancelled) {
          setTotp(undefined);
          setError("Enter a valid Base32 secret or otpauth://totp/ URI.");
        }
      }
    };
    void update();
    const timer = window.setInterval(() => {
      void update();
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [client, secret]);

  if (!secret.trim()) return null;
  if (error) {
    return <p className="vault-field-hint vault-totp-error">{error}</p>;
  }
  if (!totp) return null;

  return (
    <div className="vault-totp-box" aria-label="One-time verification code">
      <div className="vault-totp-left">
        <KeyRound size={15} aria-hidden />
        <code className="vault-totp-code" data-vault-sensitive="true">
          {formatTotpCode(totp.code)}
        </code>
        <span className="vault-totp-timer" aria-live="off">
          {totp.remainingSeconds}s
        </span>
      </div>
      <CopyValueButton value={totp.code} label="Copy code" disabled={disabled} />
    </div>
  );
}
