import test from "node:test";
import assert from "node:assert/strict";
import { buildIngestedBundle, extractHeadingSummary } from "./ingest-github.mjs";
import { validateBundle } from "./build-dataset.mjs";

test("buildIngestedBundle converts repo docs into a valid Knowledge Hub bundle", () => {
  const bundle = buildIngestedBundle(
    {
      repo: "cool-japan/legalis",
      slug: "global-privacy-law",
      name: "Global Privacy Pack",
      description: "Cross-border statutory references from Legalis-RS.",
      domain: "privacy",
      jurisdictions: ["jp", "eu"],
      plainTags: ["GDPR", "APPI"],
      whenToUse: "Privacy compliance checks across JP and EU.",
      whenNotToUse: "Tax filing."
    },
    [
      {
        relPath: "jurisdictions/eu/README.md",
        url: "https://github.com/cool-japan/legalis/blob/master/jurisdictions/eu/README.md",
        content: "# EU GDPR\n\n## Article 33 Breach Notification\n\nNotify within 72 hours.\n"
      }
    ],
    { syncedDate: "2026-12-01" }
  );

  const check = validateBundle(bundle);
  assert.equal(check.ok, true, check.errors.join("; "));
  assert.ok(bundle.files.has("/Sources/cool-japan-legalis/jurisdictions/eu/README.md"));
  assert.ok(bundle.files.has("/Knowledge/jurisdictions/eu/README.md"));
  assert.ok(bundle.files.has("/Skills/global-privacy-law-lookup/SKILL.md"));
  assert.deepEqual(extractHeadingSummary("# A\n## B\n### C\nBody"), ["A", "B", "C"]);
});
