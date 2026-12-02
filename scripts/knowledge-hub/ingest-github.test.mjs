import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  MAX_INDEX_MD_CHARS,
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

test("generated upload scripts order all shared prefixes before their descendants", () => {
  const segments = ["alpha", "beta", "gamma", "delta", "v1.0", "sub_dir", "..prefix"];
  let seed = 12345;
  const next = (size) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % size;
  for (let i = 0; i < 100; i++) {
    const paths = Array.from({ length: 10 }, (_, j) => {
      const parts = Array.from({ length: 1 + next(8) }, () => segments[next(segments.length)]);
      return `/${j % 2 === 0 ? "Knowledge" : "Sources"}/${parts.join("/")}/doc-${j}.md`;
    });
    const folders = collectParentFolders(paths);
    const script = buildUploadScript({ files: new Map(paths.map((path) => [path, ""])) });
    const seen = new Set(["/Knowledge", "/Sources"]);
    for (const line of script.split("\n")) {
      const match = line.match(/(mkdir-node|write-node) --path '([^']+)'/u);
      if (!match) continue;
      const [, method, path] = match;
      assert.ok(seen.has(path.slice(0, path.lastIndexOf("/"))), line);
      assert.ok(!seen.has(path), line);
      if (method === "mkdir-node") seen.add(path);
    }
    assert.equal(seen.size, folders.length + 2);
  }
});

test("generated hostile characters cannot become path segments and shell arguments round-trip", () => {
  let seed = 456789;
  const next = (size) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % size;
  const chars = [..." '$`\\!()[]%:;&<>?*|\n\r\t😀"];
  const hostile = Array.from({ length: 100 }, () =>
    `prefix${Array.from({ length: 1 + next(17) }, () => chars[next(chars.length)]).join("")}suffix`
  );
  for (const name of [...hostile, "..", ".", "a/b", "x\0y"]) {
    assert.throws(() => assertSafeSlug(name));
    assert.throws(() => assertSafeVfsPath(`/Knowledge/${name}`.replace("/a/b", "/a//b")));
  }
  const script = "printf '%s\\0' " + hostile.map(shellQuote).join(" ");
  const result = spawnSync("bash", ["-c", script], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.split("\0").slice(0, -1), hostile);
});

test("bundle writes reject existing symlinks at each output level before writing files", () => {
  const base = mkdtempSync(join(tmpdir(), "kinic-output-test-"));
  try {
    const outside = join(base, "outside");
    mkdirSync(outside);
    const sentinel = join(outside, "sentinel");
    writeFileSync(sentinel, "original");
    const bundle = { metadata: { slug: "test" }, files: new Map([["/Knowledge/nested/doc.md", "updated"]]) };
    for (const [i, target] of ["test", "test/vfs", "test/vfs/Knowledge/nested", "test/vfs/Knowledge/nested/doc.md", "test/upload.sh"].entries()) {
      const root = join(base, `case-${i}`);
      const link = join(root, target);
      mkdirSync(join(link, ".."), { recursive: true });
      symlinkSync(target.endsWith(".md") || target.endsWith(".sh") ? sentinel : outside, link);
      assert.throws(() => writeBundleToDisk(bundle, root), /Unsafe output/u);
      assert.equal(readFileSync(sentinel, "utf8"), "original");
      assert.throws(() => readFileSync(join(root, "test/database-metadata.json")), { code: "ENOENT" });
    }
    mkdirSync(join(base, "input"));
    symlinkSync(outside, join(base, "input/nested"));
    assert.throws(() => resolveContainedPath(join(base, "input"), "nested/sentinel"), /escapes/u);
    writeFileSync(join(base, "input/..valid"), "valid");
    assert.equal(readFileSync(resolveContainedPath(join(base, "input"), "..valid"), "utf8"), "valid");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("malformed tags, aliased documents and Unicode clipping have explicit outcomes", () => {
  for (const tags_json of ["{", "null", "42", "{}", '"hub:dataset"']) {
    assert.equal(validateBundle({ metadata: { tags_json } }).ok, false);
  }
  const spec = { slug: "test", repo: "owner/repo", name: "Test", domain: "dev" };
  const doc = (relPath, content = "# Document heading") => ({ relPath, url: "https://example.com/doc", content });
  const bundle = buildIngestedBundle(spec, [doc("index.md", "x".repeat(31_999) + "😀!")]);
  assert.ok(bundle.files.has("/Knowledge/documents/index.md"));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u.test(bundle.files.get("/Sources/owner-repo/index.md")));
  assert.throws(() => buildIngestedBundle(spec, [doc("a b.md"), doc("a-b.md")]), /Duplicate document path/u);
  assert.throws(() => buildUploadScript(buildIngestedBundle(spec, [doc("readme.md"), doc("README.md")])), /Duplicate file path/u);
  assert.throws(() => buildUploadScript({ files: new Map([["/Knowledge/a", ""], ["/Knowledge/a/b", ""]]) }), /File conflicts/u);
});

test("keeps /Knowledge/index.md within MAX_INDEX_MD_CHARS by spilling to catalog.md and rejects bloated index.md", () => {
  const spec = { slug: "big-docs", repo: "owner/big-docs", name: "Big Docs", domain: "dev" };
  const docs = Array.from({ length: 40 }, (_, i) => ({
    relPath: `guides/section-${i}/topic-${i}.md`,
    url: `https://github.com/owner/big-docs/blob/main/guides/section-${i}/topic-${i}.md`,
    content: `# Topic ${i} Detailed Guide\n\n## Overview\nDetails for topic ${i}.`
  }));
  const bundle = buildIngestedBundle(spec, docs, { syncedDate: "2026-12-02" });
  const indexContent = bundle.files.get("/Knowledge/index.md");
  assert.ok(indexContent.length <= MAX_INDEX_MD_CHARS, `index.md length ${indexContent.length} > ${MAX_INDEX_MD_CHARS}`);
  assert.ok(bundle.files.has("/Knowledge/catalog.md"));
  assert.match(indexContent, /\/Knowledge\/catalog\.md/);
  assert.equal(validateBundle(bundle).ok, true);

  const bloated = { ...bundle, files: new Map(bundle.files) };
  bloated.files.set("/Knowledge/index.md", "x".repeat(MAX_INDEX_MD_CHARS + 1));
  const check = validateBundle(bloated);
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => e.includes("/Knowledge/index.md exceeds")));
});
