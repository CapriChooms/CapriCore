#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Install the official macOS bundle without changing the user profile.

set -Eeuo pipefail

CAPRI_REPO="${CAPRI_REPO:-CapriChooms/CapriCore}"
APPS="${CAPRI_APPLICATIONS:-$HOME/Applications}"
BUNDLE_ID=org.caprichooms.capri
APP_NAME=CapriCore.app
LEGACY_APP=Capri.app
RECEIPT=.capricore-install-receipt
RECEIPT_HEADER=capricore-macos-install-v1
TAG=""
PRERELEASE=0
ARCHIVE=""
MACOS_ARCH=""
LAUNCH=1
ACTION=install
WORK=""
SWAPPING=0

say() { printf '==> %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Install or update CapriCore on an Apple Silicon or Intel Mac.

  bash install-capri-macos.sh [options]

Options:
  --version TAG     install this release tag (default: latest stable)
  --prerelease      include previews when selecting a release
  --archive FILE    install a local macOS ZIP with its matching .sha256 sidecar
  --no-launch       install without opening the app
  --uninstall       remove this installer's application and owned packs, keeping your profile
  --recover         restore the previous installation after an interrupted swap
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
      --recover) ACTION=recover ;;
      -h|--help) ACTION=help ;;
      *) die "Unknown option: $1 (see --help)" ;;
    esac
    shift
  done
}

sha_from_file() {
  local digest
  read -r digest _ <"$1" || true
  [[ "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || return 1
  printf '%s\n' "$digest" | tr 'A-F' 'a-f'
}

hash_file() { shasum -a 256 "$1" | cut -d' ' -f1; }

verify_sha256() {
  local digest
  digest="$(hash_file "$1")" || die "Could not read $(basename "$1")."
  [[ "$digest" == "$2" ]] || die "Checksum mismatch for $(basename "$1")."
}

pick_release() {
  /usr/bin/osascript -l JavaScript -e '
    function run(argv) {
      const text = $.NSString.alloc.initWithDataEncoding(
        $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile, $.NSUTF8StringEncoding).js;
      const result = JSON.parse(text);
      const releases = Array.isArray(result) ? result : [result];
      const name = new RegExp("^Capri-[0-9A-Za-z._-]+-macOS-" + argv[0] + "\\.zip$");
      const zip = (r) => r.assets.find((a) => name.test(a.name));
      const release = releases.find((r) => !r.draft && zip(r));
      if (!release) throw Error("No release with a macOS " + argv[0] + " package");
      const app = zip(release);
      const checksum = release.assets.find((a) => a.name === app.name + ".sha256");
      const manifest = release.assets.find((a) => a.name === "BUILD_MANIFEST.json");
      if (!checksum) throw Error("The macOS package has no published checksum");
      return [release.tag_name, app.browser_download_url, checksum.browser_download_url,
        manifest ? manifest.browser_download_url : "-"].join(" ");
    }' "$MACOS_ARCH"
}

character_list() {
  /usr/bin/osascript -l JavaScript -e '
    function run(argv) {
      const source = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null).js;
      const manifest = JSON.parse(source);
      if (manifest === null || Array.isArray(manifest) || typeof manifest !== "object")
        throw Error("Invalid build manifest");
      const packs = "characterArtifacts" in manifest ? manifest.characterArtifacts : [];
      if (!Array.isArray(packs)) throw Error("Invalid character pack list");
      return packs.map((pack) => {
        if (!pack || typeof pack.file !== "string" || !/^(?:capri|johnny)-[A-Za-z0-9._-]+\.tar\.gz$/.test(pack.file) ||
            typeof pack.sha256 !== "string" || !/^[0-9a-fA-F]{64}$/.test(pack.sha256))
          throw Error("Invalid character pack entry");
        return pack.file + " " + pack.sha256.toLowerCase();
      }).join("\n");
    }' "$1"
}

release_curl() { curl -sSL --retry 3 --connect-timeout 20 --proto '=https' --proto-redir '=https' --tlsv1.2 "$@"; }
download() { release_curl --fail --output "$2" "$1"; }

stable_release_links() {
  local tag="$TAG" latest prefix base file
  if [[ -z "$tag" ]]; then
    ((PRERELEASE == 0)) || return 1
    prefix="https://github.com/$CAPRI_REPO/releases/tag/"
    latest="$(release_curl --fail --head --output /dev/null --write-out '%{url_effective}' \
      "https://github.com/$CAPRI_REPO/releases/latest")" || return 1
    [[ "$latest" == "$prefix"* ]] || return 1
    tag="${latest#"$prefix"}"
  fi
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
  base="https://github.com/$CAPRI_REPO/releases/download/$tag"
  file="Capri-${tag#v}-macOS-$MACOS_ARCH.zip"
  printf '%s %s/%s %s/%s.sha256 %s/BUILD_MANIFEST.json\n' "$tag" "$base" "$file" "$base" "$file" "$base"
}

download_fallback_manifest() {
  local status
  status="$(release_curl --output "$2.pending" --write-out '%{http_code}' "$1")" || return 1
  case "$status" in
    200) mv "$2.pending" "$2" ;;
    404) return 0 ;; # Some older releases did not publish this optional asset.
    *) return 1 ;;
  esac
}

check_machine() {
  [[ "$(uname -s)" == Darwin ]] || die "This installer is for macOS. On Linux use install-capri.sh."
  case "$(uname -m)" in
    arm64) MACOS_ARCH=arm64 ;;
    x86_64)
      MACOS_ARCH=x64
      if translated_mac; then MACOS_ARCH=arm64; fi ;;
    *) die "CapriCore needs an Apple Silicon or 64-bit Intel Mac." ;;
  esac
  ((EUID != 0)) || die "Run this as your normal user."
}

translated_mac() { [[ "$(/usr/sbin/sysctl -in sysctl.proc_translated 2>/dev/null)" == 1 ]]; }

version_supported() {
  local major minor patch need_major need_minor need_patch
  local pattern='^[0-9]{1,4}(\.[0-9]{1,4}){0,2}$'
  [[ "$1" =~ $pattern && "$2" =~ $pattern ]] || return 1
  IFS=. read -r major minor patch <<<"$1"
  IFS=. read -r need_major need_minor need_patch <<<"$2"
  ((10#$major * 100000000 + 10#${minor:-0} * 10000 + 10#${patch:-0} >=
    10#$need_major * 100000000 + 10#${need_minor:-0} * 10000 + 10#${need_patch:-0}))
}

system_version() { /usr/bin/sw_vers -productVersion; }
bundle_property() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"; }
verify_bundle_signature() { /usr/bin/codesign --verify --deep --strict "$1"; }
signature_details() { /usr/bin/codesign --display --verbose=4 "$1" 2>&1; }
describe_executable() { LC_ALL=C /usr/bin/file -b "$1"; }

bundle_architecture() {
  case "$(describe_executable "$1/Contents/MacOS/Capri")" in
    "Mach-O 64-bit executable arm64"|"Mach-O 64-bit executable arm64,"*) printf '%s\n' arm64 ;;
    "Mach-O 64-bit executable x86_64"|"Mach-O 64-bit executable x86_64,"*) printf '%s\n' x64 ;;
    *) return 1 ;;
  esac
}

installed_bundle() {
  [[ -d "$1" && ! -L "$1" && -f "$1/Contents/Info.plist" && ! -L "$1/Contents/Info.plist" ]] &&
    [[ "$(bundle_property "$1" CFBundleIdentifier 2>/dev/null)" == "$BUNDLE_ID" ]]
}

bundle_fingerprint() {
  local fingerprint
  installed_bundle "$1" || return 1
  [[ "$(bundle_property "$1" CFBundleExecutable)" == Capri ]] || return 1
  [[ -f "$1/Contents/MacOS/Capri" && -x "$1/Contents/MacOS/Capri" && ! -L "$1/Contents/MacOS/Capri" ]] || return 1
  verify_bundle_signature "$1" || return 1
  fingerprint="$(signature_details "$1")" || return 1
  fingerprint="$(printf '%s\n' "$fingerprint" | awk -F= '/^CDHash=/{print $2; exit}')"
  [[ "$fingerprint" =~ ^[0-9a-f]{40,64}$ ]] || return 1
  printf '%s\n' "$fingerprint"
}

copy_local_archive() { /usr/bin/ditto --qtn "$1" "$2"; }
extract_bundle() { /usr/bin/ditto --qtn -x -k "$1" "$2"; }
archive_members() { /usr/bin/unzip -Z1 "$1"; }

preserve_archive_quarantine() {
  local quarantine
  if quarantine="$(/usr/bin/xattr -p com.apple.quarantine "$1" 2>/dev/null)"; then
    /usr/bin/xattr -w com.apple.quarantine "$quarantine" "$2"
  fi
}

archive_root() {
  local entry name root=""
  archive_members "$1" >"$WORK/archive-members" || return 1
  while IFS= read -r entry; do
    case "/$entry/" in //*|*/../*|*\\*) return 1 ;; esac
    name="${entry%%/*}"
    case "$name" in
      "$APP_NAME"|"$LEGACY_APP")
        [[ -z "$root" || "$root" == "$name" ]] || return 1
        root="$name" ;;
      __MACOSX) ;;
      *) return 1 ;;
    esac
  done <"$WORK/archive-members"
  [[ -n "$root" ]] || return 1
  printf '%s\n' "$root"
}

# Resolve by both bundle ID and physical path. Do not send quit to another installation.
running_app_state() {
  /usr/bin/osascript -l JavaScript -e '
    ObjC.import("AppKit");
    function run(argv) {
      const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(argv[0]);
      let state = "stopped";
      for (let i = 0; i < apps.count; i++) {
        const app = apps.objectAtIndex(i);
        if (app.isTerminated) continue;
        const url = app.bundleURL;
        if (!url || url.isNil() || url.URLByResolvingSymlinksInPath.path.js !== argv[1]) return "other";
        state = "running";
      }
      if (state === "running" && argv[2] === "quit") {
        for (let i = 0; i < apps.count; i++) {
          const app = apps.objectAtIndex(i);
          if (!app.isTerminated && !app.terminate && !app.isTerminated) return "denied";
        }
      }
      return state;
    }' "$BUNDLE_ID" "$1" "$2"
}

stop_managed_app() {
  local state attempt
  state="$(running_app_state "$1" quit)" || die "Could not check the running CapriCore application."
  for ((attempt=0; attempt<12; attempt++)); do
    case "$state" in
      stopped) return 0 ;;
      running) ;;
      other) die "Close the CapriCore application running from another location and try again." ;;
      *) die "CapriCore could not be closed. Quit it normally and try again." ;;
    esac
    sleep 1
    state="$(running_app_state "$1" status)" || die "Could not confirm that CapriCore closed."
  done
  [[ "$state" == stopped ]] || die "CapriCore is still running. Quit it normally and try again."
}

exists() { [[ -e "$1" || -L "$1" ]]; }
valid_pack() { [[ "$1" =~ ^(capri|johnny)-[A-Za-z0-9._-]+\.tar\.gz$ ]]; }
move_item() { mv "$1" "$2"; }

rollback() {
  local name failed=0
  while IFS= read -r name; do
    if ! exists "$WORK/new/$name" && exists "$APPS/$name"; then
      move_item "$APPS/$name" "$WORK/new/$name" || failed=1
    fi
  done <"$WORK/new-list"
  while IFS= read -r name; do
    if exists "$WORK/old/$name"; then
      if exists "$APPS/$name"; then failed=1
      else move_item "$WORK/old/$name" "$APPS/$name" || failed=1
      fi
    fi
  done <"$WORK/old-list"
  return "$failed"
}

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if ((SWAPPING)) && [[ "$(cat "$WORK/phase")" != committed ]] && ! rollback; then
    warn "Could not fully restore the previous installation. The files are preserved at $WORK."
    exit 1
  fi
  if [[ -n "$WORK" && "$WORK" == "$APPS/.capricore-install-lock" && ! -L "$WORK" ]]; then
    rm -rf "$WORK"
  fi
  exit "$status"
}

resolve_app_directory() {
  APPS="$(cd "$APPS" && pwd -P)" || die "Could not access the Applications directory."
  [[ "$APPS" != / ]] || die "Choose an Applications directory, not the filesystem root."
}

install_traps() {
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

mark_phase() {
  printf '%s\n' "$1" >"$WORK/phase.next" && command mv "$WORK/phase.next" "$WORK/phase"
}

lock_install() {
  resolve_app_directory
  local lock="$APPS/.capricore-install-lock"
  (umask 077; mkdir "$lock") || die "Another CapriCore install may be active. If it was interrupted, run this script with --recover."
  WORK="$lock"
  install_traps
  printf '%s\n' "$$" >"$WORK/owner"
  mark_phase preparing
  mkdir "$WORK/new" "$WORK/old"
  : >"$WORK/new-list"
  : >"$WORK/old-list"
  : >"$WORK/previous-receipt"
}

read_receipt() {
  exists "$APPS/$RECEIPT" || return 0
  [[ -f "$APPS/$RECEIPT" && ! -L "$APPS/$RECEIPT" ]] || die "The installation receipt is not a regular file."
  cp "$APPS/$RECEIPT" "$WORK/previous-receipt"
  local header kind name digest extra apps=0
  {
    IFS= read -r header && [[ "$header" == "$RECEIPT_HEADER" ]] || die "The installation receipt is invalid."
    while IFS=$'\t' read -r kind name digest extra || [[ -n "$kind" ]]; do
      [[ -z "$extra" ]] || die "The installation receipt is invalid."
      case "$kind" in
        app)
          [[ "$name" == "$APP_NAME" || "$name" == "$LEGACY_APP" ]] || die "The receipt names an unknown application."
          [[ "$digest" =~ ^[0-9a-f]{40,64}$ ]] || die "The receipt has an invalid bundle signature."
          apps=$((apps+1)) ;;
        pack)
          valid_pack "$name" && [[ "$digest" =~ ^[0-9a-f]{64}$ ]] || die "The receipt has an invalid character pack." ;;
        *) die "The installation receipt is invalid." ;;
      esac
    done
  } <"$WORK/previous-receipt"
  ((apps == 1)) || die "The receipt must identify exactly one app."
  awk -F '\t' 'NR > 1 && seen[$2]++ { exit 1 }' "$WORK/previous-receipt" || die "The receipt contains duplicate files."
}

record_file() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >>"$WORK/new/$RECEIPT"; }

owned_pack() { grep -Fxq "$(printf 'pack\t%s\t%s' "$1" "$2")" "$WORK/previous-receipt"; }

queue_replacement() {
  if exists "$APPS/$1"; then printf '%s\n' "$1" >>"$WORK/old-list"; fi
  printf '%s\n' "$1" >>"$WORK/new-list"
}

commit_files() {
  local name
  mark_phase swapping || die "Could not save an installation recovery record."
  SWAPPING=1
  while IFS= read -r name; do
    move_item "$APPS/$name" "$WORK/old/$name" || die "Could not back up $name."
  done <"$WORK/old-list"
  while IFS= read -r name; do
    ! exists "$APPS/$name" || die "A new file appeared at $APPS/$name during installation."
    move_item "$WORK/new/$name" "$APPS/$name" || die "Could not install $name."
  done <"$WORK/new-list"
  mark_phase committed || die "Could not complete the installation recovery record."
  SWAPPING=0
}

validate_recovery_list() {
  local file="$1" name
  [[ -f "$file" && ! -L "$file" ]] || return 1
  while IFS= read -r name; do
    case "$name" in
      "$APP_NAME"|"$LEGACY_APP"|"$RECEIPT") ;;
      *) valid_pack "$name" || return 1 ;;
    esac
  done <"$file"
  awk 'seen[$0]++ { exit 1 }' "$file"
}

do_recover() {
  check_machine
  [[ -d "$APPS" ]] || { say "No interrupted CapriCore installation was found."; return; }
  resolve_app_directory
  local lock="$APPS/.capricore-install-lock" owner phase
  exists "$lock" || { say "No interrupted CapriCore installation was found."; return; }
  [[ -d "$lock" && ! -L "$lock" && -O "$lock" && -f "$lock/owner" && ! -L "$lock/owner" &&
    -f "$lock/phase" && ! -L "$lock/phase" ]] || die "Recovery could not verify the staging directory at $lock. Its files were preserved."
  IFS= read -r owner <"$lock/owner" && [[ "$owner" =~ ^[1-9][0-9]{0,9}$ ]] || die "The installation owner is invalid. The staging files were preserved."
  if kill -0 "$owner" 2>/dev/null; then die "The CapriCore installer is still running."; fi
  IFS= read -r phase <"$lock/phase" || die "The installation recovery state could not be read."
  case "$phase" in
    preparing|committed) ;;
    swapping)
      [[ -d "$lock/new" && ! -L "$lock/new" && -d "$lock/old" && ! -L "$lock/old" ]] &&
        validate_recovery_list "$lock/old-list" && validate_recovery_list "$lock/new-list" ||
        die "The installation recovery record is invalid. The staging files were preserved."
      ;;
    *) die "The installation recovery state is invalid. The staging files were preserved." ;;
  esac
  mkdir "$lock/recovering" || die "Another recovery may be active. The staging files were preserved."
  WORK="$lock"
  if [[ "$phase" == swapping ]] && ! rollback; then
    rmdir "$WORK/recovering"
    die "Could not fully restore the previous installation. The files are preserved at $WORK."
  fi
  install_traps
  say "Recovered the CapriCore installation. Your profile was preserved."
}

prepare_archive() {
  local source selection tag zip_url sum_url manifest_url extra base url fallback=0
  if [[ -n "$ARCHIVE" ]]; then
    base="$(cd "$(dirname "$ARCHIVE")" && pwd -P)" || die "Could not open the archive directory."
    source="$base/$(basename "$ARCHIVE")"
    [[ -f "$source" && -f "$source.sha256" ]] || die "Need the macOS ZIP and its matching .sha256 file."
    copy_local_archive "$source" "$WORK/archive.zip" || die "Could not stage the local ZIP."
    cp "$source.sha256" "$WORK/archive.sha256"
    if exists "$base/BUILD_MANIFEST.json"; then cp "$base/BUILD_MANIFEST.json" "$WORK/manifest.json"; fi
  else
    [[ "$CAPRI_REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ && ( -z "$TAG" || "$TAG" =~ ^[A-Za-z0-9._-]+$ ) ]] ||
      die "Invalid GitHub repository or release tag."
    url="https://api.github.com/repos/$CAPRI_REPO/releases"
    if [[ -n "$TAG" ]]; then url="$url/tags/$TAG"
    elif ((PRERELEASE)); then url="$url?per_page=20"
    else url="$url/latest"
    fi
    if download "$url" "$WORK/release.json" 2>"$WORK/release-api-error"; then
      selection="$(pick_release <"$WORK/release.json")" || die "Could not resolve a macOS $MACOS_ARCH release and its published checksum."
    else
      selection="$(stable_release_links)" || die "Could not read the GitHub release. Try again or use --archive."
      fallback=1
      warn "GitHub's release API is unavailable. Using the published assets for ${selection%% *}."
    fi
    read -r tag zip_url sum_url manifest_url extra <<<"$selection"
    base="https://github.com/$CAPRI_REPO/releases/download/$tag"
    [[ "$tag" =~ ^[A-Za-z0-9._-]+$ && ( -z "$TAG" || "$tag" == "$TAG" ) && -z "$extra" ]] &&
      [[ "$zip_url" == "$base/${zip_url##*/}" &&
        "${zip_url##*/}" =~ ^Capri-[0-9A-Za-z._-]+-macOS-$MACOS_ARCH\.zip$ &&
        "$sum_url" == "$zip_url.sha256" &&
        ( "$manifest_url" == - || "$manifest_url" == "$base/BUILD_MANIFEST.json" ) ]] ||
      die "The release contains invalid macOS download links."
    say "Downloading CapriCore ($tag)"
    download "$zip_url" "$WORK/archive.zip" || die "Could not download the macOS $MACOS_ARCH ZIP."
    download "$sum_url" "$WORK/archive.sha256" || die "Could not download the macOS checksum."
    if ((fallback)); then
      download_fallback_manifest "$manifest_url" "$WORK/manifest.json" || die "Could not download the build manifest."
    elif [[ "$manifest_url" != - ]]; then
      download "$manifest_url" "$WORK/manifest.json" || die "Could not download the build manifest."
    fi
  fi
  local digest
  digest="$(sha_from_file "$WORK/archive.sha256")" || die "The ZIP checksum is invalid."
  verify_sha256 "$WORK/archive.zip" "$digest"
  PACK_SOURCE="$base"
}

prepare_packs() {
  local file digest actual extra kind
  : >"$WORK/pack-list"
  if exists "$WORK/manifest.json"; then
    character_list "$WORK/manifest.json" >"$WORK/pack-list" || die "Could not parse the character pack manifest."
  fi
  awk 'NF != 0 && (NF != 2 || seen[$1]++) { exit 1 }' "$WORK/pack-list" || die "The character pack manifest contains duplicate or invalid entries."

  while IFS=$'\t' read -r kind file digest; do
    if [[ "$kind" == pack && -f "$APPS/$file" && ! -L "$APPS/$file" ]] &&
      ! awk -v file="$file" '$1 == file { found=1 }; END { exit !found }' "$WORK/pack-list" &&
      [[ "$(hash_file "$APPS/$file")" == "$digest" ]]; then
      record_file pack "$file" "$digest"
    fi
  done <"$WORK/previous-receipt"

  while read -r file digest extra || [[ -n "$file" ]]; do
    [[ -n "$file" ]] || continue
    valid_pack "$file" && [[ "$digest" =~ ^[0-9a-f]{64}$ && -z "$extra" ]] || die "Invalid character pack manifest entry."
    if exists "$APPS/$file"; then
      [[ -f "$APPS/$file" && ! -L "$APPS/$file" ]] || die "Keep or move the existing $file before installing."
      actual="$(hash_file "$APPS/$file")" || die "Could not check the existing $file."
      if [[ "$actual" == "$digest" ]]; then
        if owned_pack "$file" "$digest"; then record_file pack "$file" "$digest"; fi
        continue
      fi
      owned_pack "$file" "$actual" || die "Keep or move the existing $file before installing."
    fi
    if [[ "$PACK_SOURCE" == /* ]]; then
      [[ -f "$PACK_SOURCE/$file" ]] || die "Place $file beside the ZIP or choose a ZIP without a local pack manifest."
      cp "$PACK_SOURCE/$file" "$WORK/new/$file" || die "Could not stage $file."
    else
      download "$PACK_SOURCE/$file" "$WORK/new/$file" || die "Could not download $file."
    fi
    verify_sha256 "$WORK/new/$file" "$digest"
    record_file pack "$file" "$digest"
    queue_replacement "$file"
  done <"$WORK/pack-list"
}

do_install() {
  check_machine
  mkdir -p "$APPS"
  lock_install
  read_receipt
  prepare_archive
  local name app fingerprint bundle_arch minimum current existing="" candidate
  name="$(archive_root "$WORK/archive.zip")" || die "The ZIP must contain a single CapriCore.app or Capri.app bundle."
  extract_bundle "$WORK/archive.zip" "$WORK/new" || die "Could not extract the macOS bundle."
  app="$WORK/new/$name"
  fingerprint="$(bundle_fingerprint "$app")" || die "The bundle identity, executable or signature is invalid."
  bundle_arch="$(bundle_architecture "$app")" || die "Could not identify the macOS bundle architecture."
  [[ "$bundle_arch" == "$MACOS_ARCH" ]] ||
    die "This CapriCore package is for macOS $bundle_arch. This Mac needs the $MACOS_ARCH package."
  preserve_archive_quarantine "$WORK/archive.zip" "$app" || die "Could not preserve the archive's download quarantine."
  minimum="$(bundle_property "$app" LSMinimumSystemVersion)" || die "The app does not state its minimum macOS version."
  current="$(system_version)" || die "Could not check the macOS version."
  version_supported "$current" "$minimum" || die "This CapriCore build needs macOS $minimum or later. This Mac runs $current."

  for candidate in "$APP_NAME" "$LEGACY_APP"; do
    if exists "$APPS/$candidate"; then
      [[ -z "$existing" ]] || die "Both CapriCore.app and Capri.app exist here. Set aside the copy you want to keep and try again."
      installed_bundle "$APPS/$candidate" || die "The existing $candidate is not a recognized CapriCore bundle."
      existing="$candidate"
    fi
  done

  printf '%s\n' "$RECEIPT_HEADER" >"$WORK/new/$RECEIPT"
  record_file app "$name" "$fingerprint"
  prepare_packs
  if [[ -n "$existing" && "$existing" != "$name" ]]; then printf '%s\n' "$existing" >>"$WORK/old-list"; fi
  queue_replacement "$name"
  queue_replacement "$RECEIPT"
  if [[ -n "${CAPRI_UPDATE_HASH:-}" ]]; then
    [[ -n "$existing" && "$existing" == "$CAPRI_UPDATE_APP" &&
      "$(bundle_fingerprint "$APPS/$existing")" == "$CAPRI_UPDATE_HASH" ]] ||
      die "The installed application changed during update."
    grep -Fxq "$(printf 'app\t%s\t%s' "$existing" "$CAPRI_UPDATE_HASH")" "$WORK/previous-receipt" ||
      die "The installation receipt changed during update."
    [[ "$(running_app_state "$APPS/$existing" status)" == stopped ]] ||
      die "CapriCore was reopened during update."
  else
    stop_managed_app "$APPS/${existing:-$name}"
  fi
  commit_files

  say "CapriCore is installed at $APPS/$name."
  if ((LAUNCH)); then
    /usr/bin/open "$APPS/$name" || warn "Open the installed app in Finder. macOS may require approval in Privacy & Security."
  fi
}

do_uninstall() {
  check_machine
  [[ -d "$APPS" ]] || { say "No installer-owned copy of CapriCore was found."; return; }
  lock_install
  read_receipt
  [[ -s "$WORK/previous-receipt" ]] || { say "No installer-owned copy of CapriCore was found."; return; }
  local kind name digest actual owned_app=""
  while IFS=$'\t' read -r kind name digest; do
    case "$kind" in
      app)
        if exists "$APPS/$name"; then
          actual="$(bundle_fingerprint "$APPS/$name")" || die "The installed app cannot be verified. No files were removed."
          [[ "$actual" == "$digest" ]] || die "The installed app has changed since this installer set it up. No files were removed."
          owned_app="$name"
        fi ;;
      pack)
        if [[ -f "$APPS/$name" && ! -L "$APPS/$name" && "$(hash_file "$APPS/$name")" == "$digest" ]]; then
          printf '%s\n' "$name" >>"$WORK/old-list"
        elif exists "$APPS/$name"; then
          warn "Keeping the changed character pack $name."
        fi ;;
    esac
  done <"$WORK/previous-receipt"

  if [[ -n "$owned_app" ]]; then
    stop_managed_app "$APPS/$owned_app"
    printf '%s\n' "$owned_app" >>"$WORK/old-list"
  fi
  printf '%s\n' "$RECEIPT" >>"$WORK/old-list"
  commit_files
  say "Removed the installer-owned files. Your profile remains in ~/Library/Application Support/CapriCore."
}

main() {
  parse_args "$@"
  case "$ACTION" in
    help) usage ;;
    uninstall) do_uninstall ;;
    recover) do_recover ;;
    install) do_install ;;
  esac
}

if [[ "${BASH_SOURCE[0]:-$0}" == "$0" || -z "${BASH_SOURCE[0]:-}" ]]; then
  main "$@"
fi
