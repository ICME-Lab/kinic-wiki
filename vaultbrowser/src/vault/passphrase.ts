import type { Metadata } from "@kinic/vault-crypto/documents";

export const PASSPHRASE_MIME = "application/vnd.kinic.passphrase+json";

export type PassphraseRecord = {
  phrase: string;
  notes: string;
};

export function isPassphraseMetadata(metadata?: Metadata): boolean {
  return metadata?.kind === "note" && metadata?.mime === PASSPHRASE_MIME;
}

export function splitPassphraseWords(phrase: string): string[] {
  const trimmed = phrase.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

export function parsePassphrase(text: string): PassphraseRecord {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      return {
        phrase: typeof record.phrase === "string" ? record.phrase : "",
        notes: typeof record.notes === "string" ? record.notes : "",
      };
    }
  } catch {
    // Fall back to treating raw text as the passphrase.
  }
  return { phrase: text, notes: "" };
}

export function serializePassphrase(record: PassphraseRecord): string {
  return JSON.stringify({
    phrase: record.phrase,
    notes: record.notes,
  });
}

export function passphraseProblem(phrase: string): string | undefined {
  if (!phrase.trim()) return "Enter a passphrase.";
  return undefined;
}
