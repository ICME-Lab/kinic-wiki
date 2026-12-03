import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));
const installScript = join(repoRoot, "mobile", "ios", "scripts", "install-device.sh");
const testFlightScript = join(repoRoot, "mobile", "ios", "scripts", "testflight-upload.sh");
const productModel = join(repoRoot, "mobile", "ios", "KinicApp", "Models", "DatabaseCreditProduct.swift");
const sandboxWorkerConfig = join(repoRoot, "workers", "payment", "wrangler.sandbox.jsonc");
const projectSpec = join(repoRoot, "mobile", "ios", "project.yml");
const projectMarketingVersion = readFileSync(projectSpec, "utf8").match(/^\s*MARKETING_VERSION:\s*"([^"]+)"\s*$/mu)?.[1];
assert.ok(projectMarketingVersion, "project MARKETING_VERSION is missing");
const testFlightEnv = {
  ...process.env,
  KINIC_IOS_ENV_FILE: "/dev/null",
  KINIC_IOS_MARKETING_VERSION: projectMarketingVersion,
};
delete testFlightEnv.KINIC_IOS_SIGNING_STYLE;
const required = [
  "KINIC_DEPLOYMENT_ENVIRONMENT=sandbox",
  "KINIC_CANISTER_ID=3ryrw-kyaaa-aaaaf-qgxpq-cai",
  "KINIC_AUTH_ORIGIN=https://kinic-wiki-browser-staging.hude.workers.dev",
  "KINIC_PAYMENT_BASE_URL=https://kinic-payment-sandbox.hude.workers.dev",
  "KINIC_IAP_PRODUCT_IDS=xyz.kinic.dbcredits.small"
];

for (const script of [installScript, testFlightScript]) {
  const result = spawnSync("bash", [script, "--sandbox", "--print-runtime-config"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: script === testFlightScript ? testFlightEnv : process.env
  });
  assert.equal(result.status, 0, result.stderr);
  for (const setting of required) {
    assert.match(result.stdout, new RegExp(setting.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
}

const testFlight = spawnSync(
  "bash",
  [testFlightScript, "--sandbox", "--print-runtime-config"],
  { cwd: repoRoot, encoding: "utf8", env: testFlightEnv }
);
assert.match(testFlight.stdout, /distribution=internal-only/);
assert.match(testFlight.stdout, /signing_style=automatic/);
assert.match(testFlight.stdout, new RegExp(`marketing_version=${projectMarketingVersion}`));

const manualSigning = spawnSync(
  "/bin/bash",
  [testFlightScript, "--sandbox", "--manual-signing", "--print-runtime-config"],
  { cwd: repoRoot, encoding: "utf8", env: testFlightEnv }
);
assert.equal(manualSigning.status, 0, manualSigning.stderr);
assert.match(manualSigning.stdout, /distribution=internal-only/);
assert.match(manualSigning.stdout, /signing_style=manual/);

// Verify --manual-signing end-to-end under macOS /bin/bash (Bash 3.2) with stubbed xcodebuild/asc
// so empty-array expansion, isolated project patching, and plist escaping are exercised directly.
const stubDir = mkdtempSync(join(tmpdir(), "kinic-testflight-stub-"));
try {
  const logFile = join(stubDir, "xcodebuild.log");
  const exportCopy = join(stubDir, "export-options.plist");
  const stubXcodebuild = join(stubDir, "xcodebuild");
  writeFileSync(
    stubXcodebuild,
    `#!/bin/sh
set -eu
mode="\${1:-}"
if [ "$mode" != "archive" ] && [ "$mode" != "-exportArchive" ]; then
  exec /usr/bin/xcodebuild "$@"
fi
printf '%s\\n' "$*" >> "${logFile}"
if [ "$mode" = "archive" ]; then
  archive_path=""
  project_path=""
  while [ $# -gt 0 ]; do
    case "$1" in
      -archivePath) archive_path="$2"; shift 2 ;;
      -project) project_path="$2"; shift 2 ;;
      *) shift ;;
    esac
  done
  test -f "$project_path/project.pbxproj"
  /usr/bin/plutil -lint "$project_path/project.pbxproj" >/dev/null
  grep -q "container:$(basename "$project_path")" "$project_path/xcshareddata/xcschemes/Kinic.xcscheme"
  mkdir -p "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicShareExtension.appex"
  mkdir -p "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicWorkItemsWidget.appex"
  mkdir -p "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicVaultAutoFill.appex"
  touch "$archive_path/Products/Applications/KinicWiki.app/PrivacyInfo.xcprivacy"
  touch "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicShareExtension.appex/PrivacyInfo.xcprivacy"
  touch "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicWorkItemsWidget.appex/PrivacyInfo.xcprivacy"
  touch "$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicVaultAutoFill.appex/PrivacyInfo.xcprivacy"
  cat > "$archive_path/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>ApplicationProperties</key><dict>
<key>CFBundleIdentifier</key><string>xyz.kinic.ios.KinicWiki</string>
<key>CFBundleShortVersionString</key><string>${projectMarketingVersion}</string>
<key>CFBundleVersion</key><string>999999</string>
</dict></dict></plist>
EOF
elif [ "$mode" = "-exportArchive" ]; then
  export_path=""
  export_plist=""
  while [ $# -gt 0 ]; do
    case "$1" in
      -exportPath) export_path="$2"; shift 2 ;;
      -exportOptionsPlist) export_plist="$2"; shift 2 ;;
      *) shift ;;
    esac
  done
  cp "$export_plist" "${exportCopy}"
  /usr/bin/plutil -lint "$export_plist" >/dev/null
  mkdir -p "$export_path"
  touch "$export_path/KinicWiki.ipa"
fi
`
  );
  chmodSync(stubXcodebuild, 0o755);

  const stubAsc = join(stubDir, "asc");
  writeFileSync(
    stubAsc,
    `#!/bin/sh
set -eu
case "$*" in
  *"builds uploads list"*)
    printf '{"data":[{"attributes":{"state":{"state":"COMPLETE"}}}]}'
    ;;
esac
`
  );
  chmodSync(stubAsc, 0o755);

  const manualRun = spawnSync(
    "/bin/bash",
    [testFlightScript, "--manual-signing"],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: {
        ...testFlightEnv,
        PATH: `${stubDir}:${process.env.PATH ?? ""}`,
        ASC_PROFILE: "StubProfile",
        KINIC_IOS_BUILD_NUMBER: "999999",
        KINIC_IOS_ARCHIVE_PATH: join(stubDir, "KinicWiki.xcarchive"),
        KINIC_IOS_EXPORT_PATH: join(stubDir, "export"),
        KINIC_IOS_PROFILE_APP: "KinicWiki App & Store \"2026\"",
      },
    }
  );
  assert.equal(manualRun.status, 0, `${manualRun.stdout}\n${manualRun.stderr}`);
  const log = readFileSync(logFile, "utf8");
  assert.doesNotMatch(log, /-allowProvisioningUpdates/);
  assert.match(log, /Kinic-manual-.*\.xcodeproj/);
  const exportedOptions = readFileSync(exportCopy, "utf8");
  assert.match(exportedOptions, /KinicWiki App &amp; Store "2026"/);
} finally {
  rmSync(stubDir, { recursive: true, force: true });
}

const external = spawnSync(
  "bash",
  [testFlightScript, "--sandbox", "--external", "--print-runtime-config"],
  { cwd: repoRoot, encoding: "utf8", env: testFlightEnv }
);
assert.notEqual(external.status, 0);
assert.match(external.stderr, /cannot be uploaded for external TestFlight distribution/);

const staleEnvDirectory = mkdtempSync(join(tmpdir(), "kinic-testflight-env-"));
try {
  const staleEnvFile = join(staleEnvDirectory, "testflight.env");
  writeFileSync(staleEnvFile, "KINIC_IOS_MARKETING_VERSION=1.0.2\n");
  const staleEnv = { ...process.env, KINIC_IOS_ENV_FILE: staleEnvFile };
  delete staleEnv.KINIC_IOS_MARKETING_VERSION;
  const staleVersion = spawnSync(
    "bash",
    [testFlightScript, "--print-runtime-config"],
    { cwd: repoRoot, encoding: "utf8", env: staleEnv }
  );
  assert.notEqual(staleVersion.status, 0);
  assert.match(staleVersion.stderr, /does not match project\.yml/);
} finally {
  rmSync(staleEnvDirectory, { recursive: true, force: true });
}

const productSource = readFileSync(productModel, "utf8");
const displayAmountMatch = productSource.match(/smallDisplayAmountCycles: UInt64 = ([\d_]+)/);
assert.ok(displayAmountMatch, "small iOS display amount is missing");
const displayAmountCycles = displayAmountMatch[1].replaceAll("_", "");
const workerConfig = JSON.parse(readFileSync(sandboxWorkerConfig, "utf8"));
const workerCatalog = JSON.parse(workerConfig.vars.IAP_PRODUCT_CATALOG_JSON);
assert.equal(
  workerCatalog["xyz.kinic.dbcredits.small"],
  displayAmountCycles,
  "small iOS display amount must match the Sandbox Worker grant"
);

console.log("iOS Sandbox runtime wrappers and product presentation OK");
