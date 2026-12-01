import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runDatasetEval } from "./eval-dataset.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

test("japan-freelance-tax passes all 10 Golden Q&A evaluation cases with citations", () => {
  const report = runDatasetEval(join(HERE, "evals", "japan-freelance-tax.eval.json"));
  assert.equal(report.ok, true, JSON.stringify(report.failures, null, 2));
  assert.equal(report.passed, 10);
  assert.equal(report.total, 10);
});
