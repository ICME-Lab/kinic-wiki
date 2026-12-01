import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertSafeSlug,
  assertSafeVfsPath,
  buildIngestedBundle,
  buildUploadScript,
  collectParentFolders,
  extractHeadingSummary,
  resolveContainedPath,
  shellQuote,
  validateBundle,
  writeBundleToDisk
} from "./ingest-github.mjs";

test("buildIngestedBundle produces valid bundle and upload.sh creates parent folders before write-node", () => {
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
  assert.deepEqual(extractHeadingSummary("# A\n## B\n### C\nBody"), ["A", "B", "C"]);

  const folders = collectParentFolders([...bundle.files.keys()]);
  assert.ok(folders.indexOf("/Knowledge/jurisdictions") < folders.indexOf("/Knowledge/jurisdictions/eu"));
  assert.ok(folders.includes("/Skills/global-privacy-law-lookup"));

  const script = buildUploadScript(bundle);
  const mkdirPos = script.indexOf("mkdir-node --path '/Knowledge/jurisdictions/eu'");
  const writePos = script.indexOf("write-node --path '/Knowledge/jurisdictions/eu/README.md'");
  assert.ok(mkdirPos > 0 && writePos > mkdirPos);

  const tempRoot = mkdtempSync(join(tmpdir(), "kinic-ingest-test-"));
  try {
    const outDir = writeBundleToDisk(bundle, tempRoot);
    assert.ok(readFileSync(join(outDir, "upload.sh"), "utf8").includes("mkdir-node"));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("blocks shell injection, unsafe slugs, path traversal, and symlink escapes", () => {
  assert.equal(shellQuote("a'b$(rm -rf /)"), "'a'\\''b$(rm -rf /)'");
  assert.throws(() => assertSafeSlug("../escape"));
  assert.throws(() => assertSafeSlug("bad$(cmd)"));
  assert.throws(() => assertSafeVfsPath("/Knowledge/../../etc/passwd"));
  assert.throws(() => assertSafeVfsPath("/Knowledge/a$(id).md"));

  const base = mkdtempSync(join(tmpdir(), "kinic-contain-test-"));
  const root = join(base, "repo");
  const outside = join(base, "secret.txt");
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(outside, "top-secret");
    writeFileSync(join(root, "README.md"), "# OK");
    symlinkSync(outside, join(root, "escape.md"));

    assert.ok(resolveContainedPath(root, "README.md").endsWith("README.md"));
    assert.throws(() => resolveContainedPath(root, "../secret.txt"));
    assert.throws(() => resolveContainedPath(root, "escape.md"));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("Property: collectParentFolders is always topologically sorted (parent before child) and shellQuote always wraps safely", () => {
  const segs = ["alpha", "beta", "gamma", "delta", "v1.0", "sub_dir"];
  let seed = 12345;
  const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  for (let i = 0; i < 100; i++) {
    const depth = 1 + Math.floor(next() * 4);
    const parts = Array.from({ length: depth }, () => segs[Math.floor(next() * segs.length)]);
    const filePath = `/Knowledge/${parts.join("/")}/doc.md`;
    const folders = collectParentFolders([filePath]);
    const indexByFolder = new Map(folders.map((f, idx) => [f, idx]));
    for (const f of folders) {
      const parent = f.slice(0, f.lastIndexOf("/"));
      if (parent !== "/Knowledge") {
        assert.ok(indexByFolder.get(parent) < indexByFolder.get(f), `Parent ${parent} must precede ${f}`);
      }
    }
    const hostile = `a'$(id)\`rm\`"${i}"`;
    const quoted = shellQuote(hostile);
    assert.ok(quoted.startsWith("'") && quoted.endsWith("'"));
  }
});
