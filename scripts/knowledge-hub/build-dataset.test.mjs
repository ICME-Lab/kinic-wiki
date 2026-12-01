import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildDatasetBundle,
  loadCatalog,
  validateBundle,
  writeBundleToDisk
} from "./build-dataset.mjs";

test("catalog defines all four Phase 1 starter datasets and validates cleanly", () => {
  const catalog = loadCatalog();
  assert.equal(catalog.datasets.length, 4);

  for (const ds of catalog.datasets) {
    const bundle = buildDatasetBundle(ds, { syncedDate: "2026-12-01" });
    const result = validateBundle(bundle);
    assert.equal(result.ok, true, `Validation errors for ${ds.slug}: ${result.errors.join("; ")}`);
    assert.ok(bundle.files.has("/Knowledge/index.md"));
    assert.ok(bundle.metadata.tags.includes("hub:dataset"));
    assert.ok(bundle.metadata.tags.includes(`domain:${ds.domain}`));
    assert.ok(bundle.metadata.tags.includes("synced:2026-12-01"));
  }
});

test("validateBundle catches missing required metadata and VFS roots", () => {
  const broken = {
    metadata: {
      tags_json: JSON.stringify(["plain-only"]),
      llm_summary: "Just a summary without routing cues"
    },
    files: new Map([["/Knowledge/only-note.md", "# Note"]])
  };

  const result = validateBundle(broken);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("hub:dataset")));
  assert.ok(result.errors.some((e) => e.includes("domain:")));
  assert.ok(result.errors.some((e) => e.includes("When to use:")));
  assert.ok(result.errors.some((e) => e.includes("/Knowledge/index.md")));
  assert.ok(result.errors.some((e) => e.includes("/Sources/")));
  assert.ok(result.errors.some((e) => e.includes("/Skills/")));
});

test("writeBundleToDisk outputs database-metadata.json and VFS hierarchy", () => {
  const catalog = loadCatalog();
  const privacy = catalog.datasets.find((d) => d.slug === "global-privacy-law");
  assert.ok(privacy);

  const bundle = buildDatasetBundle(privacy, { syncedDate: "2026-12-01" });
  const tempRoot = mkdtempSync(join(tmpdir(), "kinic-hub-test-"));
  try {
    const outDir = writeBundleToDisk(bundle, tempRoot);
    const meta = JSON.parse(readFileSync(join(outDir, "database-metadata.json"), "utf8"));
    assert.equal(meta.slug, "global-privacy-law");
    assert.ok(meta.tags.includes("source:github:cool-japan/legalis"));

    const rules = readFileSync(join(outDir, "vfs/Knowledge/eu/gdpr-breach/rules.md"), "utf8");
    assert.ok(rules.includes("72 hours"));
    const skill = readFileSync(join(outDir, "vfs/Skills/cross-border-privacy-check/SKILL.md"), "utf8");
    assert.ok(skill.includes("cross-border-privacy-check"));
    const uploadSh = readFileSync(join(outDir, "upload.sh"), "utf8");
    assert.ok(uploadSh.includes("write-node --path \"/Knowledge/index.md\""));
    assert.ok(uploadSh.includes("--kind source"));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
