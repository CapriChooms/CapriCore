#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Exercise the installer's real transaction with fake Apple system commands.
set -euo pipefail

INSTALLER="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)/install-capri-macos.sh"
SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/capricore-macos-installer.XXXXXXXX")"
SCRATCH="$(cd "$SCRATCH" && pwd -P)"
trap 'rm -rf "$SCRATCH"' EXIT
PASS=0

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
pass() { printf 'PASS: %s\n' "$*"; PASS=$((PASS+1)); }
content() { [[ -f "$1" && "$(cat "$1")" == "$2" ]] || fail "unexpected contents of $1"; }
app_content() { content "$1" "$(printf '#!/bin/sh\n# %s' "$2")"; }
absent() { [[ ! -e "$1" && ! -L "$1" ]] || fail "unexpected file $1"; }
test_hash() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1"
  else sha256sum "$1"
  fi | cut -d' ' -f1
}

fixture() {
  FIXTURE="$SCRATCH/$1"
  APPLICATIONS="$FIXTURE/Applications with spaces"
  mkdir -p "$APPLICATIONS" "$FIXTURE/profile"
  printf 'keep saved preferences\n' >"$FIXTURE/profile/settings"
}

create_bundle() {
  local app="$1" identity="$2" arch="${3:-arm64}"
  mkdir -p "$app/Contents/MacOS"
  printf '#!/bin/sh\n# %s\n' "$identity" >"$app/Contents/MacOS/Capri"
  chmod +x "$app/Contents/MacOS/Capri"
  printf 'CFBundleIdentifier org.caprichooms.capri\nCFBundleExecutable Capri\nLSMinimumSystemVersion 13.5\nFixtureArchitecture %s\n' "$arch" >"$app/Contents/Info.plist"
}

archive_fixture() {
  local version="$1" name="$2" identity="$3" file_arch="${4:-arm64}"
  local bundle_arch="${5:-$file_arch}"
  DROP="$FIXTURE/$version"
  mkdir -p "$DROP"
  ZIP="$DROP/Capri-$version-macOS-$file_arch.zip"
  printf '%s %s %s\n' "$name" "$identity" "$bundle_arch" >"$ZIP"
  printf '%s  %s\n' "$(test_hash "$ZIP")" "$(basename "$ZIP")" >"$ZIP.sha256"
}

pack_fixture() {
  local file="$1" payload="$2"
  printf '%s\n' "$payload" >"$DROP/$file"
  printf '%s %s\n' "$file" "$(test_hash "$DROP/$file")" >>"$DROP/BUILD_MANIFEST.json"
}

run() (
  export CAPRI_APPLICATIONS="$APPLICATIONS" HOME="$FIXTURE/profile"
  export EXPECTED_FAULT="${EXPECTED_FAULT:-}" TEST_OS="${TEST_OS:-15.8.2}"
  source "$INSTALLER"
  uname() {
    case "$1" in
      -s) printf '%s\n' Darwin ;;
      -m) printf '%s\n' "${TEST_MAC_ARCH:-arm64}" ;;
      *) fail "unexpected uname argument: $1" ;;
    esac
  }
  translated_mac() { [[ "${TEST_ROSETTA:-0}" == 1 ]]; }
  hash_file() { test_hash "$1"; }
  system_version() { printf '%s\n' "$TEST_OS"; }
  copy_local_archive() { cp "$1" "$2"; }
  archive_members() {
    local name
    read -r name _ <"$1"
    printf '%s/\n%s/Contents/Info.plist\n' "$name" "$name"
  }
  extract_bundle() {
    local name identity arch
    read -r name identity arch <"$1"
    create_bundle "$2/$name" "$identity" "$arch"
  }
  preserve_archive_quarantine() { :; }
  bundle_property() { awk -v key="$2" '$1 == key { print $2 }' "$1/Contents/Info.plist"; }
  describe_executable() {
    case "$(bundle_property "${1%/Contents/MacOS/Capri}" FixtureArchitecture)" in
      arm64) printf '%s\n' 'Mach-O 64-bit executable arm64, flags:<|PIE>' ;;
      x64) printf '%s\n' 'Mach-O 64-bit executable x86_64' ;;
    esac
  }
  verify_bundle_signature() { [[ "$EXPECTED_FAULT" != signature ]]; }
  signature_details() { printf 'CDHash=%s\n' "$(test_hash "$1/Contents/MacOS/Capri" | cut -c1-40)"; }
  character_list() { [[ "$EXPECTED_FAULT" != manifest ]] && cat "$1"; }
  release_curl() {
    local url="" target="" format="" file
    while (($#)); do
      case "$1" in
        --fail|--head) ;;
        --output) target="$2"; shift ;;
        --write-out) format="$2"; shift ;;
        https://*) url="$1" ;;
        *) fail "unexpected curl argument: $1" ;;
      esac
      shift
    done
    printf '%s\n' "$url" >>"$FIXTURE/requests.log"
    case "$url" in
      https://api.github.com/repos/CapriChooms/CapriCore/releases/*|https://api.github.com/repos/CapriChooms/CapriCore/releases\?*)
        return 22 ;;
      https://github.com/CapriChooms/CapriCore/releases/latest)
        [[ "$format" == '%{url_effective}' ]] || fail 'expected the effective URL of the latest release'
        printf '%s' "${FAKE_LATEST:-https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.0}" ;;
      "https://github.com/CapriChooms/CapriCore/releases/download/v${DROP##*/}/"*)
        file="${url##*/}"
        if [[ "$file" == BUILD_MANIFEST.json && -n "${MANIFEST_STATUS:-}" ]]; then
          printf 'manifest unavailable' >"$target"
          printf '%s' "$MANIFEST_STATUS"
        elif [[ -f "$DROP/$file" ]]; then
          cp "$DROP/$file" "$target"
          if [[ "$format" == '%{http_code}' ]]; then printf 200; fi
        elif [[ "$file" == BUILD_MANIFEST.json && "$format" == '%{http_code}' ]]; then
          printf 'manifest not found' >"$target"
          printf 404
        else
          return 22
        fi ;;
      *) fail "unexpected release request: $url" ;;
    esac
  }
  running_app_state() {
    printf '%s\n' "$2 $1" >>"$FIXTURE/quit.log"
    if [[ "$EXPECTED_FAULT" == quit ]]; then printf '%s\n' running
    elif [[ "$EXPECTED_FAULT" == other ]]; then printf '%s\n' other
    else printf '%s\n' stopped
    fi
  }
  sleep() { :; }
  move_item() {
    case "$EXPECTED_FAULT:$1" in
      swap:"$WORK/new/CapriCore.app"|receipt:"$WORK/new/$RECEIPT"|uninstall:"$APPS/$APP_NAME") return 1 ;;
    esac
    command mv "$1" "$2"
  }
  main "$@"
)

expect_failure() {
  local expected="$1"
  shift
  if run "$@" >"$FIXTURE/error.log" 2>&1; then fail "expected installer failure: $expected"; fi
  grep -Fq "$expected" "$FIXTURE/error.log" || { cat "$FIXTURE/error.log" >&2; fail "unexpected installer failure"; }
}

fixture first
archive_fixture 1.4.0 CapriCore.app stable
pack_fixture capri-1.0.0.tar.gz installed-art
pack_fixture capri-en-v1-1.0.0.tar.gz existing-voice
cp "$DROP/capri-en-v1-1.0.0.tar.gz" "$APPLICATIONS/"
printf 'pre-existing private pack\n' >"$APPLICATIONS/johnny-3d-1.0.12.tar.gz"
run --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" stable
content "$APPLICATIONS/capri-1.0.0.tar.gz" installed-art
absent "$APPLICATIONS/.capricore-install-lock"
pass 'clean install accepts a valid bundle and verifies its character packs'

EXPECTED_FAULT=uninstall expect_failure 'Could not back up CapriCore.app' --uninstall
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" stable
content "$APPLICATIONS/capri-1.0.0.tar.gz" installed-art
run --uninstall
absent "$APPLICATIONS/CapriCore.app"
absent "$APPLICATIONS/capri-1.0.0.tar.gz"
content "$APPLICATIONS/capri-en-v1-1.0.0.tar.gz" existing-voice
content "$APPLICATIONS/johnny-3d-1.0.12.tar.gz" 'pre-existing private pack'
content "$FIXTURE/profile/settings" 'keep saved preferences'
pass 'uninstall rolls back a failed removal and preserves unowned files and the profile'

fixture desktop_update
archive_fixture 1.4.3 CapriCore.app old
run --archive "$ZIP" --no-launch
fingerprint="$(test_hash "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" | cut -c1-40)"
archive_fixture 1.4.4 CapriCore.app updated
export CAPRI_UPDATE_APP=CapriCore.app CAPRI_UPDATE_HASH="$fingerprint"
EXPECTED_FAULT=quit expect_failure 'reopened during update' --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" old
run --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" updated
expect_failure 'application changed during update' --archive "$ZIP" --no-launch
content "$FIXTURE/profile/settings" 'keep saved preferences'
unset CAPRI_UPDATE_APP CAPRI_UPDATE_HASH
pass 'desktop handoff checks the original bundle and never quits a reopened app'

fixture upgrade
archive_fixture 1.3.1 Capri.app legacy
run --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" legacy
archive_fixture 1.4.0 CapriCore.app newer
pack_fixture capri-1.0.0.tar.gz fresh-art
for fault in manifest signature quit other swap receipt; do
  case "$fault" in
    manifest) message='Could not parse the character pack manifest' ;;
    signature) message='bundle identity, executable or signature is invalid' ;;
    quit) message='still running' ;;
    other) message='running from another location' ;;
    swap) message='Could not install CapriCore.app' ;;
    receipt) message='Could not install .capricore-install-receipt' ;;
  esac
  EXPECTED_FAULT="$fault" expect_failure "$message" --archive "$ZIP" --no-launch
  app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" legacy
  absent "$APPLICATIONS/CapriCore.app"
  absent "$APPLICATIONS/capri-1.0.0.tar.gz"
  absent "$APPLICATIONS/.capricore-install-lock"
done
TEST_OS=13.4.1 expect_failure 'needs macOS 13.5 or later' --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" legacy
printf 'corrupt art\n' >"$DROP/capri-1.0.0.tar.gz"
expect_failure 'Checksum mismatch for capri-1.0.0.tar.gz' --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" legacy
printf 'fresh-art\n' >"$DROP/capri-1.0.0.tar.gz"
pass 'preflight and swap failures leave a working legacy installation untouched or restored'

mkdir "$APPLICATIONS/.capricore-install-lock"
expect_failure 'Another CapriCore install may be active' --archive "$ZIP" --no-launch
rmdir "$APPLICATIONS/.capricore-install-lock"
create_bundle "$APPLICATIONS/CapriCore.app" 'separate current copy'
expect_failure 'Both CapriCore.app and Capri.app exist here' --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" 'separate current copy'
mv "$APPLICATIONS/CapriCore.app" "$FIXTURE/separate-copy.app"
run --archive "$ZIP" --no-launch
absent "$APPLICATIONS/Capri.app"
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" newer
grep -Fq "quit $APPLICATIONS/Capri.app" "$FIXTURE/quit.log" || fail 'legacy bundle was not selected for managed quit'
pass 'concurrent operations stop, ambiguous bundles stay unchanged, and an identified legacy bundle migrates'

printf '#!/bin/sh\n# manually replaced app\n' >"$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri"
expect_failure 'installed app has changed' --uninstall
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" 'manually replaced app'
content "$APPLICATIONS/capri-1.0.0.tar.gz" fresh-art
pass 'uninstall refuses to delete a manually replaced bundle'

fixture recovery
lock="$APPLICATIONS/.capricore-install-lock"
mkdir -p "$lock/new" "$lock/old"
printf '2147483647\n' >"$lock/owner"
printf 'swapping\n' >"$lock/phase"
printf 'Capri.app\n' >"$lock/old-list"
printf 'CapriCore.app\n.capricore-install-receipt\n' >"$lock/new-list"
printf 'pending receipt\n' >"$lock/new/.capricore-install-receipt"
create_bundle "$lock/old/Capri.app" 'known good'
create_bundle "$APPLICATIONS/CapriCore.app" 'interrupted install'
run --recover
app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" 'known good'
absent "$APPLICATIONS/CapriCore.app"
absent "$APPLICATIONS/.capricore-install-lock"
pass 'explicit recovery restores a known-good bundle after an interrupted swap'

fixture stable-pinned
archive_fixture 1.4.0 CapriCore.app pinned
pack_fixture capri-1.0.0.tar.gz verified-pack
run --version v1.4.0 --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" pinned
content "$APPLICATIONS/capri-1.0.0.tar.gz" verified-pack
if grep -Fxq 'https://github.com/CapriChooms/CapriCore/releases/latest' "$FIXTURE/requests.log"; then
  fail 'an exact stable version queried the latest release'
fi
printf '%064d\n' 0 >"$ZIP.sha256"
expect_failure 'Checksum mismatch for archive.zip' --version v1.4.0 --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" pinned
pass 'an exact stable tag falls back to trusted asset URLs without skipping checksums'

fixture stable-latest
archive_fixture 1.4.0 CapriCore.app latest
pack_fixture capri-1.0.0.tar.gz latest-pack
for FAKE_LATEST in \
  'https://other.invalid/CapriChooms/CapriCore/releases/tag/v1.4.0' \
  'https://github.com/AnotherOwner/CapriCore/releases/tag/v1.4.0' \
  'https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.0-experimental.7'; do
  FAKE_LATEST="$FAKE_LATEST" expect_failure 'Could not read the GitHub release' --no-launch
done
unset FAKE_LATEST
expect_failure 'Could not read the GitHub release' --prerelease --no-launch
expect_failure 'Could not read the GitHub release' --version v1.4.0-experimental.7 --no-launch
absent "$APPLICATIONS/CapriCore.app"
run --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" latest
pass 'default stable resolves the exact repository and ignores off-scope and preview redirects'

fixture old-stable
archive_fixture 1.3.1 Capri.app legacy-without-manifest
MANIFEST_STATUS=403 expect_failure 'Could not download the build manifest' --version v1.3.1 --no-launch
absent "$APPLICATIONS/Capri.app"
run --version v1.3.1 --no-launch
app_content "$APPLICATIONS/Capri.app/Contents/MacOS/Capri" legacy-without-manifest
pass 'an older release can omit its manifest but other manifest download failures abort'

fixture intel
archive_fixture 1.4.4 CapriCore.app intel x64
TEST_MAC_ARCH=x86_64 run --version v1.4.4 --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" intel
grep -Fq '/Capri-1.4.4-macOS-x64.zip' "$FIXTURE/requests.log" || fail 'Intel selected the wrong archive URL'
TEST_MAC_ARCH=x86_64 TEST_ROSETTA=1 expect_failure 'This Mac needs the arm64 package' --archive "$ZIP" --no-launch
expect_failure 'This Mac needs the arm64 package' --archive "$ZIP" --no-launch
# Even a matching filename and checksum cannot authorize a different executable architecture.
archive_fixture 1.4.4 CapriCore.app foreign x64 arm64
TEST_MAC_ARCH=x86_64 expect_failure 'This Mac needs the x64 package' --archive "$ZIP" --no-launch
app_content "$APPLICATIONS/CapriCore.app/Contents/MacOS/Capri" intel
content "$FIXTURE/profile/settings" 'keep saved preferences'
pass 'Intel selects x64, Rosetta selects arm64, and both reject incompatible bundles without replacing files'

printf '\n%d passed, 0 failed\n' "$PASS"
