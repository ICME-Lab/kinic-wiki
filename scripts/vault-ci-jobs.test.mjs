import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const yaml=readFileSync(new URL("../.github/workflows/ci.yml",import.meta.url),"utf8");

test("Wiki CI selects a payments-only change and skips unrelated documentation", () => {
  const run = yaml.match(/^      - id: paths\n(?:        [^\n]*\n)*?        run: \|\n((?:^          .*\n|^\n)+)/m)?.[1];
  assert.ok(run, "changed-area workflow step has an executable run block");
  const selector = run.replace(/^ {10}/gm, "")
    .replaceAll("${{ github.event_name }}", "pull_request")
    .replaceAll("${{ github.event.pull_request.base.sha }}", "base")
    .replaceAll("${{ github.event.pull_request.head.sha }}", "head");
  const temp = mkdtempSync(join(tmpdir(), "wiki-ci-paths-"));
  try {
    for (const [changedPath, selected] of [
      ["packages/payments/src/index.ts", true],
      ["docs/vault/team-access.md", false],
    ]) {
      const output = join(temp, String(selected));
      const result = spawnSync("bash", ["-c", 'git() { [[ "$*" == "diff --name-only base head" ]] && printf "%s\\n" "$CHANGED_PATH"; }\n' + selector], {
        cwd: new URL("../", import.meta.url),
        env: { ...process.env, GITHUB_OUTPUT: output, CHANGED_PATH: changedPath },
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.error?.message ?? result.stderr);
      const wiki = readFileSync(output, "utf8").split("\n").find((line) => line.startsWith("wikibrowser="));
      assert.equal(wiki, `wikibrowser=${selected}`, changedPath);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
test("Vault fast checks cover the shared payment package",()=>{
const job=yaml.split("  vault-fast-check:")[1]?.split("  vault-wasm-acceptance:")[0];
assert.match(job,/pnpm .*--filter (?:'@kinic\/payments'|@kinic\/payments).* -r test/);
assert.ok(job.includes("pnpm --dir packages/payments typecheck"));
assert.ok(job.includes('"$GITHUB_WORKSPACE/packages/payments/src"'));
});
test("Wasm ledger acceptance provisions its own Candid compiler",()=>{
const job=yaml.split("  vault-wasm-acceptance:")[1]?.split("  vault-browser-acceptance:")[0];
assert.ok(job?.includes("didc --version"),"isolated Wasm job needs pinned didc, not the fast job installation");
assert.ok(job.includes("sha256sum -c"));
});

test("browser job pins launcher path without an unauthenticated latest lookup",()=>{
const job=yaml.split("  vault-browser-acceptance:")[1];
assert.ok(job.includes("ICP_CLI_NETWORK_LAUNCHER_PATH"),"fresh icp home otherwise calls GitHub latest API and can hit shared runner rate limits");
assert.ok(job.includes("c843d039fbcada6d4ef5fa5dbfcff772c938a8b5e5d0e034fce52dc44f2bd001"));
});

test("CI cancels only superseded PR runs, supports run-e2e label, and scopes main push diffs safely", () => {
  assert.match(yaml, /types: \[opened, synchronize, reopened, labeled\]/);
  assert.match(yaml, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  assert.match(yaml, /format\('\{0\}-\{1\}', github\.event_name, github\.run_id\)/);
  assert.match(yaml, /^\s*schedule:\n(?:\s*#.*\n)*\s*- cron:/m);

  const run = yaml.match(/^      - id: paths\n(?:        [^\n]*\n)*?        run: \|\n((?:^          .*\n|^\n)+)/m)?.[1];
  assert.ok(run);
  const baseSelector = run.replace(/^ {10}/gm, "");
  const temp = mkdtempSync(join(tmpdir(), "ci-opt-paths-"));
  try {
    // 1. pull_request with run-e2e label forces vault=true even on docs-only PRs
    const labelScript = baseSelector
      .replaceAll("${{ github.event_name }}", "pull_request")
      .replaceAll("${{ github.event.pull_request.base.sha }}", "base")
      .replaceAll("${{ github.event.pull_request.head.sha }}", "head");
    const labelOut = join(temp, "label");
    const labelRes = spawnSync("bash", ["-c", 'git() { [[ "$*" == "diff --name-only base head" ]] && printf "docs/README.md\\n"; }\n' + labelScript], {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, GITHUB_OUTPUT: labelOut, FORCE_VAULT_E2E: "true" },
      encoding: "utf8",
    });
    assert.equal(labelRes.status, 0, labelRes.stderr);
    const labelLines = new Map(readFileSync(labelOut, "utf8").trim().split("\n").map((l) => l.split("=")));
    assert.equal(labelLines.get("vault"), "true");
    assert.equal(labelLines.get("vault_acceptance"), "true");

    // 2. push to main: diff-scoped (wiki-mcp-only push skips macOS ios-check; rust-toolchain.toml triggers rust_all & canister)
    const pushScript = baseSelector
      .replaceAll("${{ github.event_name }}", "push")
      .replaceAll("${{ github.event.before }}", "before_sha")
      .replaceAll("${{ github.sha }}", "after_sha");
    for (const [changedPath, checks] of [
      ["workers/wiki-mcp/src/hub-router.ts", { wiki_mcp: "true", ios: "false", vault: "false", vault_acceptance: "false" }],
      ["wikibrowser/lib/public-hub.ts", { wikibrowser: "true", ios: "false", vault: "true", vault_acceptance: "false" }],
      ["wikibrowser/lib/auth-client.ts", { wikibrowser: "true", ios: "false", vault: "true", vault_acceptance: "true" }],
      ["rust-toolchain.toml", { rust_all: "true", canister: "true", vault: "true", vault_acceptance: "true", ios: "false" }],
    ]) {
      const pushOut = join(temp, `push_${changedPath.replaceAll("/", "_")}`);
      const pushRes = spawnSync("bash", ["-c", 'git() { if [[ "$1" == "cat-file" ]]; then return 0; fi; [[ "$*" == "diff --name-only before_sha after_sha" ]] && printf "%s\\n" "$CHANGED_PATH"; }\n' + pushScript], {
        cwd: new URL("../", import.meta.url),
        env: { ...process.env, GITHUB_OUTPUT: pushOut, CHANGED_PATH: changedPath },
        encoding: "utf8",
      });
      assert.equal(pushRes.status, 0, pushRes.stderr);
      const pushLines = new Map(readFileSync(pushOut, "utf8").trim().split("\n").map((l) => l.split("=")));
      for (const [k, v] of Object.entries(checks)) {
        assert.equal(pushLines.get(k), v, `${k} for ${changedPath}`);
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
