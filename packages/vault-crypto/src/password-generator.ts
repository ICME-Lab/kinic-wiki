export type PasswordOptions = {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
};

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";
const SYMBOLS = "!@#$%^&*()-_=+[]{}|;:,.<>?";
const AMBIGUOUS = new Set(["0", "O", "o", "1", "l", "I"]);

function randomInt(maxExclusive: number): number {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error("InvalidRange");
  }
  if (maxExclusive === 1) return 0;
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
}

function filterChars(charset: string, excludeAmbiguous: boolean): string {
  if (!excludeAmbiguous) return charset;
  return [...charset].filter((ch) => !AMBIGUOUS.has(ch)).join("");
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: false,
};

export function generatePassword(
  partial: Partial<PasswordOptions> = {},
): string {
  const opts: PasswordOptions = { ...DEFAULT_PASSWORD_OPTIONS, ...partial };
  const length = Math.max(8, Math.min(128, Math.floor(opts.length)));

  const pools: string[] = [];
  if (opts.uppercase) pools.push(filterChars(UPPER, opts.excludeAmbiguous));
  if (opts.lowercase) pools.push(filterChars(LOWER, opts.excludeAmbiguous));
  if (opts.digits) pools.push(filterChars(DIGITS, opts.excludeAmbiguous));
  if (opts.symbols) pools.push(filterChars(SYMBOLS, opts.excludeAmbiguous));

  if (pools.length === 0) {
    pools.push(filterChars(LOWER, opts.excludeAmbiguous));
  }

  const combined = pools.join("");
  const chars: string[] = [];

  // Guarantee at least one character from each enabled pool.
  for (const pool of pools) {
    if (chars.length < length) {
      chars.push(pool[randomInt(pool.length)]);
    }
  }
  while (chars.length < length) {
    chars.push(combined[randomInt(combined.length)]);
  }

  // Fisher-Yates shuffle using unbiased crypto randomness.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join("");
}
