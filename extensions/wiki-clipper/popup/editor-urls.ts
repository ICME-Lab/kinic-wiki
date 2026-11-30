// Where: extensions/wiki-clipper/popup/editor-urls.ts
// What: Computes the saved URLs list when creating or editing a Vault login in the popup.
// Why: Excluding the previous primary URL prevents a replaced or cleared site from remaining as an autofill candidate.

export function buildSavedUrls(
  nextPrimaryUrl: string,
  previousPrimaryUrl?: string,
  existingUrls: readonly string[] = []
): string[] {
  const normalizedNext = nextPrimaryUrl.trim();
  const normalizedPrevious = previousPrimaryUrl?.trim() ?? "";

  const additionalUrls = existingUrls
    .map((u) => u.trim())
    .filter((u) => u.length > 0 && u !== normalizedPrevious);

  const combined = normalizedNext
    ? [normalizedNext, ...additionalUrls]
    : additionalUrls;

  return Array.from(new Set(combined));
}
