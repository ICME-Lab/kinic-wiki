export interface FillActiveTabResult {
  filled: boolean;
  totp?: { code: string } | null;
}

export async function resolveFillToastMessage(
  result: FillActiveTabResult,
  writeClipboard: (text: string) => Promise<void> = (text) =>
    navigator.clipboard.writeText(text)
): Promise<string> {
  const code = result.totp?.code;
  if (!code) {
    return "Login filled";
  }
  try {
    await writeClipboard(code);
    return "Login filled • 2FA code copied";
  } catch {
    return "Login filled";
  }
}
