import { describe, expect, it } from "vitest";
import { generatePassword } from "../src/password-generator.ts";

describe("password generator", () => {
  it("generates passwords honoring length, character sets, and ambiguous exclusion", () => {
    const pw = generatePassword({
      length: 24,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(pw).toHaveLength(24);
    expect(/[A-Z]/.test(pw)).toBe(true);
    expect(/[a-z]/.test(pw)).toBe(true);
    expect(/[0-9]/.test(pw)).toBe(true);
    expect(/[^A-Za-z0-9]/.test(pw)).toBe(true);
    expect(/[0Oo1lI]/.test(pw)).toBe(false);
  });
});
