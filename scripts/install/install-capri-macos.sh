#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# One-file installer for Capri (CapriCore) on a Mac with Apple Silicon.
#
#   curl -fsSL https://raw.githubusercontent.com/CapriChooms/CapriCore/main/scripts/install/install-capri-macos.sh | bash
#
# Saved as "Install Capri.command" it can also be double-clicked (the first
# time: Control-click > Open, because it is not notarized).
#
# It downloads the newest Capri macOS build and its checksum, verifies it,
# installs CapriCore.app into ~/Applications (no administrator password), puts
# the character packs next to it, and opens it. Your profile lives outside the
# app, so updating keeps your settings and memory. Re-run it to update.
# Options: --help.

set -Eeuo pipefail

CAPRI_REPO="${CAPRI_REPO:-CapriChooms/CapriCore}"
APPS="${CAPRI_APPLICATIONS:-$HOME/Applications}"
APP_NAME=CapriCore.app
TAG=""
PRERELEASE=0
ARCHIVE=""
LAUNCH=1
ACTION=install

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[1;31merror:\033[0m %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Install or update Capri on a Mac with Apple Silicon.

  bash install-capri-macos.sh [options]

Options:
  --version TAG     install this release tag (default: newest stable release)
  --prerelease      install the newest release including previews
  --archive FILE    install from a downloaded Capri-*-macOS-arm64.zip
                    (its .sha256 file must sit next to it)
  --no-launch       do not open Capri at the end
  --uninstall       remove CapriCore.app and the character packs (keeps your profile)
  -h, --help        show this help
EOF
}

parse_args() {
  while (($#)); do
    case "$1" in
      --version) TAG="${2:?--version needs a tag}"; shift ;;
      --prerelease) PRERELEASE=1 ;;
      --archive) ARCHIVE="${2:?--archive needs a file}"; shift ;;
      --no-launch) LAUNCH=0 ;;
      --uninstall) ACTION=uninstall ;;
      -h | --help) ACTION=help ;;
      *) die "Unknown option: $1 (see --help)" ;;
    esac
    shift
  done
}

# Expected digest from a "<sha256>  <file>" line.
sha_from_file() {
  local digest
  read -r digest _ <"$1" || true
  [[ "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || return 1
  printf '%s\n' "$digest" | tr 'A-F' 'a-f'
}

# Pick "<tag> <zip url> <sha url> <manifest url>" from GitHub release JSON on stdin.
# Uses only the system's plutil-free tools: the JSON is read with osascript's
# JavaScript, which every macOS has.
pick_release() {
  /usr/bin/osascript -l JavaScript -e '
    function run(argv) {
      const text = $.NSString.alloc.initWithDataEncoding(
        $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile, $.NSUTF8StringEncoding).js;
      let releases = JSON.parse(text);
      if (!Array.isArray(releases)) releases = [releases];
      const zip = (r) => r.assets.find((a) => /^Capri-.+-macOS-arm64\.zip$/.test(a.name));
      const r = releases.find((x) => !x.draft && zip(x));
      if (!r) return "";
      const z = zip(r);
      const s = r.assets.find((a) => a.name === z.name + ".sha256");
      const m = r.assets.find((a) => a.name === "BUILD_MANIFEST.json");
      return [r.tag_name, z.browser_download_url, s ? s.browser_download_url : "-",
        m ? m.browser_download_url : "-"].join(" ");
    }'
}

# "<file> <sha256>" lines for the character packs in BUILD_MANIFEST.json.
character_list() {
  /usr/bin/osascript -l JavaScript -e '
    function run(argv) {
      const m = JSON.parse($.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null).js);
      return (m.characterArtifacts || []).map((a) => a.file + " " + a.sha256).join("\n");
    }' "$1"
}

download() { curl -fL --retry 3 --proto '=https' --tlsv1.2 -o "$2" "$1"; }

verify_sha256() {
  local actual
  actual="$(shasum -a 256 "$1" | cut -d' ' -f1)"
  [[ "$actual" == "$2" ]] || die "Checksum mismatch for $(basename "$1"). Delete it and run the installer again."
}

check_machine() {
  [[ "$(uname -s)" == Darwin ]] || die "This installer is for macOS. On Linux use install-capri.sh."
  [[ "$(uname -m)" == arm64 ]] || die "Capri's Mac build needs Apple Silicon (M1 or newer). Intel Macs are not supported."
  ((EUID != 0)) || die "Run this as your normal user, not with sudo."
  local major
  major="$(sw_vers -productVersion | cut -d. -f1)"
  ((major >= 13)) || warn "Capri is tested on recent macOS; version $(sw_vers -productVersion) may not work."
}

do_install() {
  check_machine
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  local work="$WORK"
  local tag zip_url sum_url manifest_url zip base
  if [[ -n "$ARCHIVE" ]]; then
    zip="$(cd "$(dirname "$ARCHIVE")" && pwd)/$(basename "$ARCHIVE")"
    [[ -f "$zip" && -f "$zip.sha256" ]] || die "Need $ARCHIVE and $ARCHIVE.sha256."
    verify_sha256 "$zip" "$(sha_from_file "$zip.sha256")"
    base="$(dirname "$zip")"
    [[ -f "$base/BUILD_MANIFEST.json" ]] && cp "$base/BUILD_MANIFEST.json" "$work/manifest.json"
    tag="(local archive)"
  else
    local api="https://api.github.com/repos/$CAPRI_REPO/releases" url
    url="$api/latest"
    [[ -n "$TAG" ]] && url="$api/tags/$TAG"
    ((PRERELEASE)) && [[ -z "$TAG" ]] && url="$api?per_page=20"
    read -r tag zip_url sum_url manifest_url <<<"$(curl -fsSL "$url" | pick_release)" ||
      die "Could not find a macOS build on GitHub ($CAPRI_REPO)."
    [[ "$sum_url" != - ]] || die "Release $tag has no checksum file; refusing to install it."
    zip="$work/$(basename "$zip_url")"
    say "Downloading Capri ($tag)"
    download "$zip_url" "$zip"
    download "$sum_url" "$zip.sha256"
    verify_sha256 "$zip" "$(sha_from_file "$zip.sha256")"
    base="${zip_url%/*}"
    [[ "$manifest_url" != - ]] && download "$manifest_url" "$work/manifest.json"
  fi

  if pgrep -qf "$APPS/$APP_NAME/Contents/MacOS/" 2>/dev/null; then
    say "Quitting the running Capri"
    osascript -e 'tell application id "org.caprichooms.capri" to quit' 2>/dev/null || true
    sleep 5
  fi

  mkdir -p "$APPS"
  rm -rf "$work/unpacked"
  /usr/bin/ditto -x -k "$zip" "$work/unpacked"
  [[ -d "$work/unpacked/$APP_NAME" ]] || die "The download does not contain $APP_NAME."
  # A file fetched with curl is not quarantined; clear it anyway in case the
  # archive came from a browser download (--archive).
  /usr/bin/xattr -dr com.apple.quarantine "$work/unpacked/$APP_NAME" 2>/dev/null || true
  rm -rf "$APPS/$APP_NAME.previous"
  [[ -d "$APPS/$APP_NAME" ]] && mv "$APPS/$APP_NAME" "$APPS/$APP_NAME.previous"
  mv "$work/unpacked/$APP_NAME" "$APPS/$APP_NAME"
  rm -rf "$APPS/$APP_NAME.previous"

  if [[ -s "$work/manifest.json" ]]; then
    local file sha
    while read -r file sha; do
      [[ "$file" =~ ^[A-Za-z0-9._-]+$ && "$sha" =~ ^[0-9a-f]{64}$ ]] || continue
      if [[ -f "$APPS/$file" && "$(shasum -a 256 "$APPS/$file" | cut -d' ' -f1)" == "$sha" ]]; then continue; fi
      if [[ "$base" == /* ]]; then
        [[ -f "$base/$file" ]] || { warn "Character pack $file is not next to the archive; Capri will offer to download it."; continue; }
        cp "$base/$file" "$work/$file"
      else
        say "Downloading character pack $file"
        download "$base/$file" "$work/$file"
      fi
      verify_sha256 "$work/$file" "$sha"
      mv "$work/$file" "$APPS/$file"
    done < <(character_list "$work/manifest.json")
  fi

  say "Capri is installed: $APPS/$APP_NAME"
  if ((LAUNCH)); then
    say "Opening Capri"
    open "$APPS/$APP_NAME"
  fi
}

do_uninstall() {
  rm -rf "${APPS:?}/$APP_NAME"
  rm -f "$APPS"/capri-*.tar.gz "$APPS"/johnny-*.tar.gz
  say "Removed CapriCore.app. Your profile is kept in ~/Library/Application Support/CapriCore."
}

main() {
  parse_args "$@"
  case "$ACTION" in
    help) usage ;;
    uninstall) do_uninstall ;;
    install) do_install ;;
  esac
}

if [[ "${BASH_SOURCE[0]:-$0}" == "$0" || -z "${BASH_SOURCE[0]:-}" ]]; then
  main "$@"
fi
