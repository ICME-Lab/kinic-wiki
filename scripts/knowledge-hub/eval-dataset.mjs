#!/usr/bin/env node
// Where: scripts/knowledge-hub/eval-dataset.mjs
// What: Evaluates a Knowledge Hub dataset bundle against its Golden Q&A evaluation suite.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDatasetBundle, loadCatalog, validateBundle } from "./build-dataset.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export function runDatasetEval(evalPath, { syncedDate = "2026-12-01" } = {}) {
  const suite = JSON.parse(readFileSync(evalPath, "utf8"));
  const catalog = loadCatalog();
  const ds = catalog.datasets.find((d) => d.slug === suite.dataset_slug);
  if (!ds) throw new Error(`Dataset '${suite.dataset_slug}' not found in catalog`);

  const bundle = buildDatasetBundle(ds, { syncedDate });
  const specCheck = validateBundle(bundle);
  if (!specCheck.ok) {
    return { ok: false, passed: 0, total: suite.cases.length, failures: [{ id: "SPEC", reasons: specCheck.errors }] };
  }

  const failures = [];
  for (const c of suite.cases) {
    const reasons = [];
    const nodeText = bundle.files.get(c.expected_node);
    if (!nodeText) {
      reasons.push(`Missing expected node ${c.expected_node}`);
    } else {
      for (const kw of c.must_contain) {
        if (!nodeText.includes(kw)) reasons.push(`Missing required fact '${kw}' in ${c.expected_node}`);
      }
      if (c.expected_source_prefix && !nodeText.includes(c.expected_source_prefix)) {
        reasons.push(`Missing source citation '${c.expected_source_prefix}' in ${c.expected_node}`);
      }
    }
    if (c.expected_source_prefix && !bundle.files.has(c.expected_source_prefix)) {
      reasons.push(`Source file '${c.expected_source_prefix}' does not exist in bundle`);
    }
    if (reasons.length > 0) failures.push({ id: c.id, question: c.question, reasons });
  }

  return { ok: failures.length === 0, passed: suite.cases.length - failures.length, total: suite.cases.length, failures };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evalFile = process.argv[2] ?? join(HERE, "evals", "japan-freelance-tax.eval.json");
  const report = runDatasetEval(evalFile);
  console.log(`Eval ${report.passed}/${report.total} passed (${report.ok ? "PASS" : "FAIL"})`);
  if (!report.ok) {
    for (const f of report.failures) console.error(`- ${f.id}: ${f.reasons.join("; ")}`);
    process.exit(1);
  }
}
