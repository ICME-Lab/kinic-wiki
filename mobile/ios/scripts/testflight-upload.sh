#!/usr/bin/env bash
# Where: mobile/ios/scripts/testflight-upload.sh
# What: Archive, export, and upload KinicWiki to TestFlight from CLI.
# Why: Signing and API upload must remain separate and must not require exporting Keychain API keys.

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

# Shell values are explicit invocation inputs and take precedence over local defaults.
caller_asc_app_id_set="${ASC_APP_ID+x}"
caller_asc_app_id="${ASC_APP_ID-}"
caller_asc_profile_set="${ASC_PROFILE+x}"
caller_asc_profile="${ASC_PROFILE-}"
caller_build_number_set="${KINIC_IOS_BUILD_NUMBER+x}"
caller_build_number="${KINIC_IOS_BUILD_NUMBER-}"
caller_marketing_version_set="${KINIC_IOS_MARKETING_VERSION+x}"
caller_marketing_version="${KINIC_IOS_MARKETING_VERSION-}"
caller_archive_path_set="${KINIC_IOS_ARCHIVE_PATH+x}"
caller_archive_path="${KINIC_IOS_ARCHIVE_PATH-}"
caller_export_path_set="${KINIC_IOS_EXPORT_PATH+x}"
caller_export_path="${KINIC_IOS_EXPORT_PATH-}"
caller_scheme_set="${KINIC_IOS_SCHEME+x}"
caller_scheme="${KINIC_IOS_SCHEME-}"
caller_configuration_set="${KINIC_IOS_CONFIGURATION+x}"
caller_configuration="${KINIC_IOS_CONFIGURATION-}"
caller_signing_style_set="${KINIC_IOS_SIGNING_STYLE+x}"
caller_signing_style="${KINIC_IOS_SIGNING_STYLE-}"
caller_signing_identity_set="${KINIC_IOS_SIGNING_IDENTITY+x}"
caller_signing_identity="${KINIC_IOS_SIGNING_IDENTITY-}"
caller_profile_app_set="${KINIC_IOS_PROFILE_APP+x}"
caller_profile_app="${KINIC_IOS_PROFILE_APP-}"
caller_profile_share_set="${KINIC_IOS_PROFILE_SHARE+x}"
caller_profile_share="${KINIC_IOS_PROFILE_SHARE-}"
caller_profile_widget_set="${KINIC_IOS_PROFILE_WIDGET+x}"
caller_profile_widget="${KINIC_IOS_PROFILE_WIDGET-}"
caller_profile_autofill_set="${KINIC_IOS_PROFILE_AUTOFILL+x}"
caller_profile_autofill="${KINIC_IOS_PROFILE_AUTOFILL-}"

env_files=("$repo_root/mobile/ios/.env.local" "$repo_root/mobile/ios/.env.testflight.local")
if [[ -n "${KINIC_IOS_ENV_FILE:-}" ]]; then
  env_files=("$KINIC_IOS_ENV_FILE")
fi
for env_file in "${env_files[@]}"; do
  if [[ -f "$env_file" ]]; then
    set -a
    # shellcheck source=/dev/null
    source "$env_file"
    set +a
  fi
done

[[ -z "$caller_asc_app_id_set" ]] || ASC_APP_ID="$caller_asc_app_id"
[[ -z "$caller_asc_profile_set" ]] || ASC_PROFILE="$caller_asc_profile"
[[ -z "$caller_build_number_set" ]] || KINIC_IOS_BUILD_NUMBER="$caller_build_number"
[[ -z "$caller_marketing_version_set" ]] || KINIC_IOS_MARKETING_VERSION="$caller_marketing_version"
[[ -z "$caller_archive_path_set" ]] || KINIC_IOS_ARCHIVE_PATH="$caller_archive_path"
[[ -z "$caller_export_path_set" ]] || KINIC_IOS_EXPORT_PATH="$caller_export_path"
[[ -z "$caller_scheme_set" ]] || KINIC_IOS_SCHEME="$caller_scheme"
[[ -z "$caller_configuration_set" ]] || KINIC_IOS_CONFIGURATION="$caller_configuration"
[[ -z "$caller_signing_style_set" ]] || KINIC_IOS_SIGNING_STYLE="$caller_signing_style"
[[ -z "$caller_signing_identity_set" ]] || KINIC_IOS_SIGNING_IDENTITY="$caller_signing_identity"
[[ -z "$caller_profile_app_set" ]] || KINIC_IOS_PROFILE_APP="$caller_profile_app"
[[ -z "$caller_profile_share_set" ]] || KINIC_IOS_PROFILE_SHARE="$caller_profile_share"
[[ -z "$caller_profile_widget_set" ]] || KINIC_IOS_PROFILE_WIDGET="$caller_profile_widget"
[[ -z "$caller_profile_autofill_set" ]] || KINIC_IOS_PROFILE_AUTOFILL="$caller_profile_autofill"

project="$repo_root/mobile/ios/Kinic.xcodeproj"
project_spec="$repo_root/mobile/ios/project.yml"
scheme="${KINIC_IOS_SCHEME:-Kinic}"
configuration="${KINIC_IOS_CONFIGURATION:-Release}"
team_id="AKN976G7AK"
bundle_id="xyz.kinic.ios.KinicWiki"
asc_app_id="${ASC_APP_ID:-6785718977}"
build_number="${KINIC_IOS_BUILD_NUMBER:-}"
marketing_version="${KINIC_IOS_MARKETING_VERSION:-}"
archive_path_override="${KINIC_IOS_ARCHIVE_PATH:-}"
export_path_override="${KINIC_IOS_EXPORT_PATH:-}"
asc_profile="${ASC_PROFILE:-}"
signing_style="${KINIC_IOS_SIGNING_STYLE:-automatic}"
signing_identity="${KINIC_IOS_SIGNING_IDENTITY:-iPhone Distribution}"
profile_app="${KINIC_IOS_PROFILE_APP:-KinicWiki App Store 20261130}"
profile_share="${KINIC_IOS_PROFILE_SHARE:-KinicWiki Share App Store 20260930}"
profile_widget="${KINIC_IOS_PROFILE_WIDGET:-KinicWiki Widget App Store 20260930}"
profile_autofill="${KINIC_IOS_PROFILE_AUTOFILL:-KinicWiki Vault AutoFill App Store 20261130}"
mode="upload"
distribution="external"
sandbox_mode=0
external_requested=0
print_runtime_config=0

fail() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

project_marketing_version="$(sed -nE 's/^[[:space:]]*MARKETING_VERSION:[[:space:]]*"([^"]+)"[[:space:]]*$/\1/p' "$project_spec")"
[[ -n "$project_marketing_version" && "$project_marketing_version" != *$'\n'* ]] \
  || fail "Could not resolve one MARKETING_VERSION from $project_spec"
if [[ -z "$marketing_version" ]]; then
  marketing_version="$project_marketing_version"
elif [[ -z "$caller_marketing_version_set" && "$marketing_version" != "$project_marketing_version" ]]; then
  fail "KINIC_IOS_MARKETING_VERSION from an env file ($marketing_version) does not match project.yml ($project_marketing_version); update the env file or pass an explicit shell override"
fi

usage() {
  cat <<'EOF'
Usage:
  ASC_PROFILE=<profile> mobile/ios/scripts/testflight-upload.sh
  ASC_PROFILE=<profile> mobile/ios/scripts/testflight-upload.sh --internal-only
  ASC_PROFILE=<profile> mobile/ios/scripts/testflight-upload.sh --sandbox
  ASC_PROFILE=<profile> mobile/ios/scripts/testflight-upload.sh --validate-only

Environment:
  Required:
    ASC_PROFILE                 Named asc API-key profile stored in macOS Keychain.

  Optional:
    ASC_APP_ID                  App Store Connect app ID. Defaults to Kinic 6785718977.
    KINIC_IOS_BUILD_NUMBER      Explicit build number. Otherwise ASC latest + 1 is used.
    KINIC_IOS_MARKETING_VERSION Defaults to MARKETING_VERSION in project.yml. Shell values override env files.
    KINIC_IOS_ARCHIVE_PATH      Defaults under mobile/ios/build/TestFlight.
    KINIC_IOS_EXPORT_PATH       Defaults under mobile/ios/build/TestFlight.
    KINIC_IOS_SCHEME            Defaults to Kinic.
    KINIC_IOS_CONFIGURATION     Defaults to Release.
    KINIC_IOS_ENV_FILE          Overrides the default env file loading.

Options:
    --external                  Upload a build that can be assigned to external TestFlight groups. This is the default.
    --internal-only             Upload an internal-only TestFlight build.
    --sandbox                   Use staging services and force an internal-only build.
    --manual-signing            Sign archive and export with local App Store provisioning profiles instead of Xcode automatic signing.
    --print-runtime-config      Print the selected runtime settings without building.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --validate-only)
      mode="validate-only"
      shift
      ;;
    --external)
      distribution="external"
      external_requested=1
      shift
      ;;
    --internal-only)
      distribution="internal-only"
      shift
      ;;
    --sandbox)
      sandbox_mode=1
      distribution="internal-only"
      shift
      ;;
    --manual-signing)
      signing_style="manual"
      shift
      ;;
    --print-runtime-config)
      print_runtime_config=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      fail "unknown argument: $1"
      ;;
  esac
done

if [[ "$sandbox_mode" == "1" && "$external_requested" == "1" ]]; then
  fail "Sandbox builds cannot be uploaded for external TestFlight distribution"
fi

runtime_build_settings=(
  KINIC_DEPLOYMENT_ENVIRONMENT=production
  KINIC_CANISTER_ID=6emaw-iyaaa-aaaay-aacka-cai
  KINIC_API_BASE_URL=https://icp0.io
  KINIC_IDENTITY_PROVIDER=https://id.ai/authorize
  KINIC_DERIVATION_ORIGIN=https://6emaw-iyaaa-aaaay-aacka-cai.icp0.io
  KINIC_AUTH_ORIGIN=https://wiki.kinic.xyz
  KINIC_CALLBACK_DOMAIN=wiki.kinic.xyz
  KINIC_ASSOCIATED_DOMAIN=wiki.kinic.xyz
  KINIC_PAYMENT_BASE_URL=https://payment.kinic.xyz
  KINIC_IAP_PRODUCT_IDS=xyz.kinic.dbcredits.small
)
if [[ "$sandbox_mode" == "1" ]]; then
  runtime_build_settings=(
    KINIC_DEPLOYMENT_ENVIRONMENT=sandbox
    KINIC_CANISTER_ID=3ryrw-kyaaa-aaaaf-qgxpq-cai
    KINIC_API_BASE_URL=https://icp0.io
    KINIC_IDENTITY_PROVIDER=https://id.ai/authorize
    KINIC_DERIVATION_ORIGIN=https://3ryrw-kyaaa-aaaaf-qgxpq-cai.icp0.io
    KINIC_AUTH_ORIGIN=https://kinic-wiki-browser-staging.hude.workers.dev
    KINIC_CALLBACK_DOMAIN=kinic-wiki-browser-staging.hude.workers.dev
    KINIC_ASSOCIATED_DOMAIN=kinic-wiki-browser-staging.hude.workers.dev
    KINIC_PAYMENT_BASE_URL=https://kinic-payment-sandbox.hude.workers.dev
    KINIC_IAP_PRODUCT_IDS=xyz.kinic.dbcredits.small
  )
fi

if [[ "$signing_style" != "automatic" && "$signing_style" != "manual" ]]; then
  fail "KINIC_IOS_SIGNING_STYLE must be 'automatic' or 'manual' (got: $signing_style)"
fi

if [[ "$print_runtime_config" == "1" ]]; then
  printf 'distribution=%s\n' "$distribution"
  printf 'signing_style=%s\n' "$signing_style"
  printf 'marketing_version=%s\n' "$marketing_version"
  printf 'build_number=%s\n' "${build_number:-auto}"
  printf '%s\n' "${runtime_build_settings[@]}"
  exit 0
fi

[[ -n "$asc_profile" ]] || fail "ASC_PROFILE is required"

resolve_next_build_number() {
  local build_json upload_json latest_build latest_upload
  if ! build_json="$(asc --profile "$asc_profile" builds info \
      --app "$asc_app_id" --latest --platform IOS --output json)"; then
    fail "Could not read the latest App Store Connect build with profile $asc_profile"
  fi
  latest_build="$(printf '%s' "$build_json" | node -e '
    let input = "";
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      const value = JSON.parse(input);
      const candidate = value?.data?.attributes?.version
        ?? value?.data?.attributes?.buildNumber
        ?? value?.attributes?.version
        ?? value?.version
        ?? value?.buildNumber;
      if (!/^\d+$/.test(String(candidate ?? ""))) process.exit(2);
      process.stdout.write(String(candidate));
    });
  ')" || fail "Could not parse the latest App Store Connect build number"
  if ! upload_json="$(asc --profile "$asc_profile" builds uploads list \
      --app "$asc_app_id" --platform IOS --sort=-cfBundleVersion --limit 1 --output json)"; then
    fail "Could not read the latest App Store Connect upload with profile $asc_profile"
  fi
  latest_upload="$(printf '%s' "$upload_json" | node -e '
    let input = "";
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      const value = JSON.parse(input);
      const candidate = value?.data?.[0]?.attributes?.cfBundleVersion ?? "0";
      if (!/^\d+$/.test(String(candidate))) process.exit(2);
      process.stdout.write(String(candidate));
    });
  ')" || fail "Could not parse the latest App Store Connect upload number"
  if (( latest_upload > latest_build )); then
    printf '%s\n' "$((latest_upload + 1))"
  else
    printf '%s\n' "$((latest_build + 1))"
  fi
}

if [[ "$sandbox_mode" == "1" || -z "$build_number" ]]; then
  build_number="$(resolve_next_build_number)"
fi

archive_path="${archive_path_override:-$repo_root/mobile/ios/build/TestFlight/KinicWiki-$marketing_version-$build_number.xcarchive}"
export_path="${export_path_override:-$repo_root/mobile/ios/build/TestFlight/export-$marketing_version-$build_number}"

[[ "$build_number" =~ ^[0-9]+$ ]] || fail "KINIC_IOS_BUILD_NUMBER must be numeric"
(( build_number > 1 )) || fail "KINIC_IOS_BUILD_NUMBER must be greater than 1 for TestFlight"
[[ -n "$marketing_version" ]] || fail "KINIC_IOS_MARKETING_VERSION must not be empty"
[[ "$asc_app_id" =~ ^[0-9]+$ ]] || fail "ASC_APP_ID must be numeric"

if [[ "$mode" == "validate-only" ]]; then
  printf 'TestFlight upload inputs validated for %s build %s (%s, %s).\n' \
    "$marketing_version" "$build_number" \
    "$([[ "$sandbox_mode" == "1" ]] && printf sandbox || printf production)" "$distribution"
  exit 0
fi

"$repo_root/mobile/ios/scripts/ensure-xcodegen-project.sh"

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/kinic-testflight.XXXXXX")"
export_options="$tmp_dir/ExportOptions.plist"
archive_project="$project"
manual_project=""
cleanup() {
  rm -rf "$tmp_dir"
  if [[ -n "$manual_project" ]]; then
    rm -rf "$manual_project"
  fi
}
trap cleanup EXIT

if [[ "$signing_style" == "manual" ]]; then
  manual_project="$(python3 - "$project" "$configuration" "$signing_identity" "$profile_app" "$profile_share" "$profile_widget" "$profile_autofill" <<'PY'
import json
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

src_project, config_name, signing_identity, p_app, p_share, p_widget, p_autofill = sys.argv[1:8]
src = Path(src_project)
dst = Path(tempfile.mkdtemp(prefix="Kinic-manual-", suffix=".xcodeproj", dir=src.parent))
try:
    shutil.copytree(src, dst, dirs_exist_ok=True)
    pbx_path = dst / "project.pbxproj"
    raw_json = subprocess.check_output(["plutil", "-convert", "json", "-o", "-", str(pbx_path)])
    pbx = json.loads(raw_json)
    objects = pbx.get("objects", {})

    profiles = {
        "$(KINIC_APP_BUNDLE_ID)": p_app,
        "$(KINIC_SHARE_EXTENSION_BUNDLE_ID)": p_share,
        "$(KINIC_WIDGET_BUNDLE_ID)": p_widget,
        "$(KINIC_AUTOFILL_EXTENSION_BUNDLE_ID)": p_autofill,
    }

    updated = set()
    for obj in objects.values():
        if not isinstance(obj, dict) or obj.get("isa") != "XCBuildConfiguration":
            continue
        if obj.get("name") != config_name:
            continue
        settings = obj.get("buildSettings")
        if not isinstance(settings, dict):
            continue
        bundle_var = settings.get("PRODUCT_BUNDLE_IDENTIFIER")
        if bundle_var in profiles:
            settings["CODE_SIGN_STYLE"] = "Manual"
            settings["CODE_SIGN_IDENTITY"] = signing_identity
            settings["PROVISIONING_PROFILE_SPECIFIER"] = profiles[bundle_var]
            updated.add(bundle_var)

    missing = sorted(set(profiles.keys()) - updated)
    if missing:
        raise SystemExit(f"Failed to patch manual signing for {config_name} targets: {', '.join(missing)}")

    with open(pbx_path, "wb") as f:
        plistlib.dump(pbx, f, fmt=plistlib.FMT_XML)

    schemes_dir = dst / "xcshareddata" / "xcschemes"
    if schemes_dir.is_dir():
        for scheme_file in schemes_dir.glob("*.xcscheme"):
            scheme_file.write_text(
                scheme_file.read_text().replace(f"container:{src.name}", f"container:{dst.name}")
            )
except Exception:
    shutil.rmtree(dst, ignore_errors=True)
    raise

print(dst)
PY
)"
  archive_project="$manual_project"
fi

mkdir -p "$(dirname "$archive_path")" "$export_path"

python3 - "$export_options" "$signing_style" "$team_id" "$distribution" "$signing_identity" "$profile_app" "$profile_share" "$profile_widget" "$profile_autofill" <<'PY'
import plistlib
import sys

(
    out_path,
    signing_style,
    team_id,
    distribution,
    signing_identity,
    p_app,
    p_share,
    p_widget,
    p_autofill,
) = sys.argv[1:10]

options = {
    "destination": "export",
    "manageAppVersionAndBuildNumber": False,
    "method": "app-store-connect",
    "signingStyle": signing_style,
    "teamID": team_id,
    "uploadSymbols": True,
}
if signing_style == "manual":
    options["signingCertificate"] = signing_identity
    options["provisioningProfiles"] = {
        "xyz.kinic.ios.KinicWiki": p_app,
        "xyz.kinic.ios.KinicWiki.ShareExtension": p_share,
        "xyz.kinic.ios.KinicWiki.WorkItemsWidget": p_widget,
        "xyz.kinic.ios.KinicWiki.VaultAutoFill": p_autofill,
    }
if distribution == "internal-only":
    options["testFlightInternalTestingOnly"] = True

with open(out_path, "wb") as f:
    plistlib.dump(options, f, fmt=plistlib.FMT_XML)
PY

archive_cmd=(
  xcodebuild archive
  -quiet
  -project "$archive_project"
  -scheme "$scheme"
  -configuration "$configuration"
  -destination "generic/platform=iOS"
  -archivePath "$archive_path"
)
if [[ "$signing_style" == "automatic" ]]; then
  archive_cmd+=(-allowProvisioningUpdates)
fi
archive_cmd+=(
  "CURRENT_PROJECT_VERSION=$build_number"
  "MARKETING_VERSION=$marketing_version"
  "${runtime_build_settings[@]}"
)

printf 'Archiving %s %s (%s) for App Store Connect (%s, %s signing)...\n' "$bundle_id" "$marketing_version" "$build_number" "$distribution" "$signing_style"
"${archive_cmd[@]}"

archive_bundle_id="$(plutil -extract ApplicationProperties.CFBundleIdentifier raw -o - "$archive_path/Info.plist")"
archive_version="$(plutil -extract ApplicationProperties.CFBundleShortVersionString raw -o - "$archive_path/Info.plist")"
archive_build="$(plutil -extract ApplicationProperties.CFBundleVersion raw -o - "$archive_path/Info.plist")"
[[ "$archive_bundle_id" == "$bundle_id" ]] || fail "Archive Bundle ID mismatch: $archive_bundle_id"
[[ "$archive_version" == "$marketing_version" ]] || fail "Archive version mismatch: $archive_version"
[[ "$archive_build" == "$build_number" ]] || fail "Archive build mismatch: $archive_build"

app_privacy="$archive_path/Products/Applications/KinicWiki.app/PrivacyInfo.xcprivacy"
extension_privacy="$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicShareExtension.appex/PrivacyInfo.xcprivacy"
widget_privacy="$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicWorkItemsWidget.appex/PrivacyInfo.xcprivacy"
autofill_privacy="$archive_path/Products/Applications/KinicWiki.app/PlugIns/KinicVaultAutoFill.appex/PrivacyInfo.xcprivacy"
[[ -f "$app_privacy" ]] || fail "PrivacyInfo.xcprivacy missing from app archive"
[[ -f "$extension_privacy" ]] || fail "PrivacyInfo.xcprivacy missing from Share Extension archive"
[[ -f "$widget_privacy" ]] || fail "PrivacyInfo.xcprivacy missing from work items widget archive"
[[ -f "$autofill_privacy" ]] || fail "PrivacyInfo.xcprivacy missing from Vault AutoFill Extension archive"

export_cmd=(
  xcodebuild -exportArchive
  -quiet
  -archivePath "$archive_path"
  -exportPath "$export_path"
  -exportOptionsPlist "$export_options"
)
if [[ "$signing_style" == "automatic" ]]; then
  export_cmd+=(-allowProvisioningUpdates)
fi

printf 'Exporting signed IPA...\n'
"${export_cmd[@]}"

ipa_path="$export_path/KinicWiki.ipa"
[[ -f "$ipa_path" ]] || fail "Exported IPA not found: $ipa_path"

printf 'Uploading verified IPA with asc profile %s...\n' "$asc_profile"
asc --profile "$asc_profile" builds upload \
  --app "$asc_app_id" \
  --ipa "$ipa_path" \
  --version "$marketing_version" \
  --build-number "$build_number" \
  --wait

upload_json="$(asc --profile "$asc_profile" builds uploads list \
  --app "$asc_app_id" \
  --cf-bundle-short-version "$marketing_version" \
  --cf-bundle-version "$build_number" \
  --platform IOS \
  --output json)" || fail "Could not verify the App Store Connect upload"
upload_state="$(printf '%s' "$upload_json" | node -e '
  let input = "";
  process.stdin.on("data", (chunk) => { input += chunk; });
  process.stdin.on("end", () => {
    const value = JSON.parse(input);
    const records = value?.data ?? [];
    if (records.length !== 1) process.exit(2);
    const state = records[0]?.attributes?.state?.state;
    if (typeof state !== "string") process.exit(2);
    process.stdout.write(state);
  });
')" || fail "Could not resolve the App Store Connect upload state"
[[ "$upload_state" == "COMPLETE" ]] \
  || fail "App Store Connect rejected or has not completed the upload (state: $upload_state)"

printf 'Uploaded KinicWiki %s (%s) to TestFlight (%s).\n' "$marketing_version" "$build_number" "$distribution"
