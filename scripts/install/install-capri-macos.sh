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
# app, so updating keeps your settings and memory. It asks whether Capri should
# update itself automatically (once a day, only while Capri is closed) and keeps
# a copy of itself so Capri's "Install update" button can run it.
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
SUPPORT="${CAPRI_SUPPORT_DIR:-$HOME/Library/Application Support/CapriCore}"
INSTALLER_DIR="$SUPPORT/installer"
AGENTS_DIR="${CAPRI_LAUNCH_AGENTS:-$HOME/Library/LaunchAgents}"
AGENT_LABEL=org.caprichooms.capri-update
SCRIPT_URL_BASE="https://raw.githubusercontent.com/$CAPRI_REPO"
AUTO=""         # 1 or 0 from --auto-update / --no-auto-update; empty = ask
ASSUME_YES=0
UPDATE_MODE=""  # "", background (daily agent) or app (Capri's Install button)
UPDATE_ONLY=0
SET_AUTO=""
TTY="${CAPRI_TTY:-/dev/tty}"  # where the auto-update question is asked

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
  --yes             do not ask questions (automatic updates stay off unless --auto-update)
  --auto-update     keep Capri up to date automatically (daily, only while it is closed)
  --no-auto-update  do not update automatically
  --uninstall       remove CapriCore.app and the character packs (keeps your profile)
  -h, --help        show this help

After installing, Capri's Updates panel installs new versions. From a terminal:
  "$HOME/Library/Application Support/CapriCore/installer/capri-update" update
  "$HOME/Library/Application Support/CapriCore/installer/capri-update" auto-update on|off|status
EOF
}

parse_args() {
  while (($#)); do
    case "$1" in
      --version) TAG="${2:?--version needs a tag}"; shift ;;
      --prerelease) PRERELEASE=1 ;;
      --archive) ARCHIVE="${2:?--archive needs a file}"; shift ;;
      --no-launch) LAUNCH=0 ;;
      --yes | -y) ASSUME_YES=1 ;;
      --auto-update) AUTO=1 ;;
      --no-auto-update) AUTO=0 ;;
      --update) ACTION=update ;;
      --background) UPDATE_MODE=background ;;
      --from-app) UPDATE_MODE=app ;;
      --set-auto-update) ACTION=set-auto; SET_AUTO="${2:?--set-auto-update needs on, off or status}"; shift ;;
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

# Read KEY from a key=value settings file; prints nothing when it is absent.
conf_get() {
  [[ -f "$1" ]] || return 0
  sed -n "s/^$2=//p" "$1" | tail -n 1
}

# Set KEY=VALUE in a key=value settings file, keeping the other keys.
conf_set() {
  local file="$1" key="$2" value="$3" tmp
  tmp="$(mktemp "$file.XXXXXX")"
  {
    [[ -f "$file" ]] && grep -v "^$key=" "$file" || true
    printf '%s=%s\n' "$key" "$value"
  } >"$tmp"
  mv -f "$tmp" "$file"
}

json_str() {
  local v="${1//\\/\\\\}"
  v="${v//\"/\\\"}"
  printf '"%s"' "$v"
}

# Not ${v//&/&amp;}: bash 5.2 replaces an unquoted & with the matched text.
xml_str() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

# The file Capri reads to install updates from its Updates panel.
updater_json() {
  local launcher automatic=false
  launcher="$(json_str "$1")"
  [[ "$2" == 1 ]] && automatic=true
  printf '{\n  "version": 1,\n  "update": [%s, "update", "--from-app"],\n  "autoUpdate": [%s, "auto-update"],\n  "automatic": %s\n}\n' \
    "$launcher" "$launcher" "$automatic"
}

# The command updater.json and the daily agent run.
update_wrapper() {
  echo '#!/bin/bash'
  echo "# Generated by install-capri-macos.sh: runs the saved installer for Capri's updates."
  # launchd starts it with a bare environment, so keep the folders this install used.
  printf 'export CAPRI_APPLICATIONS=%q CAPRI_SUPPORT_DIR=%q\n' "$APPS" "$SUPPORT"
  cat <<'EOF'
here="$(cd "$(dirname "$0")" && pwd)"
case "${1:-}" in
  update) shift; exec /bin/bash "$here/install-capri-macos.sh" --update "$@" ;;
  auto-update) exec /bin/bash "$here/install-capri-macos.sh" --set-auto-update "${2:-status}" ;;
  *) echo "Use: capri-update update | auto-update on|off|status" >&2; exit 2 ;;
esac
EOF
}

# A per-user launchd agent: once a day, low priority, log next to the installer.
update_agent_plist() {
  local wrapper log
  wrapper="$(xml_str "$1")"
  log="$(xml_str "$2")"
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$AGENT_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$wrapper</string>
    <string>update</string>
    <string>--background</string>
  </array>
  <key>StartInterval</key>
  <integer>86400</integer>
  <key>RunAtLoad</key>
  <false/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>LowPriorityIO</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$log</string>
  <key>StandardErrorPath</key>
  <string>$log</string>
</dict>
</plist>
EOF
}

abs_path() { (cd "$(dirname "$1")" 2>/dev/null && printf '%s/%s\n' "$(pwd -P)" "$(basename "$1")"); }

capri_running() { pgrep -qf "$APPS/$APP_NAME/Contents/MacOS/" 2>/dev/null; }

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

write_updater_json() {
  mkdir -p "$SUPPORT"
  updater_json "$INSTALLER_DIR/capri-update" "$(conf_get "$INSTALLER_DIR/update.conf" auto)" >"$SUPPORT/updater.json"
  chmod 644 "$SUPPORT/updater.json"
}

# Keep a copy of this installer and the capri-update command for updates. A
# copy that is already the saved one refreshes itself only from the release
# tag it just installed.
save_installer() {
  local tag="$1" dest="$INSTALLER_DIR/install-capri-macos.sh" src="${BASH_SOURCE[0]:-}" tmp
  mkdir -p "$INSTALLER_DIR"
  update_wrapper >"$INSTALLER_DIR/capri-update"
  chmod 755 "$INSTALLER_DIR/capri-update"
  tmp="$dest.new"
  rm -f "$tmp"
  if [[ -n "$src" && -f "$src" && "$(abs_path "$src")" != "$(abs_path "$dest")" ]]; then
    cp "$src" "$tmp"
  elif [[ -n "$tag" ]] && curl -fsSL "$SCRIPT_URL_BASE/$tag/scripts/install/install-capri-macos.sh" -o "$tmp" 2>/dev/null; then
    :
  elif [[ -f "$dest" ]]; then
    rm -f "$tmp"
    return 0
  elif ! curl -fsSL "$SCRIPT_URL_BASE/main/scripts/install/install-capri-macos.sh" -o "$tmp" 2>/dev/null; then
    rm -f "$tmp"
    warn "Could not save a copy of the installer; updating needs the install command again."
    return 0
  fi
  if /bin/bash -n "$tmp" 2>/dev/null; then
    mv -f "$tmp" "$dest"
    chmod 755 "$dest"
  else
    rm -f "$tmp"
  fi
}

set_auto_update() {
  local conf="$INSTALLER_DIR/update.conf" plist="$AGENTS_DIR/$AGENT_LABEL.plist"
  case "$1" in
    status)
      if [[ "$(conf_get "$conf" auto)" == 1 ]]; then echo on; else echo off; fi
      ;;
    on)
      [[ -d "$APPS/$APP_NAME" && -x "$INSTALLER_DIR/capri-update" ]] || die "Capri is not installed in $APPS."
      mkdir -p "$AGENTS_DIR"
      update_agent_plist "$INSTALLER_DIR/capri-update" "$INSTALLER_DIR/update.log" >"$plist"
      launchctl bootout "gui/$(id -u)/$AGENT_LABEL" >/dev/null 2>&1 || true
      launchctl bootstrap "gui/$(id -u)" "$plist" >/dev/null 2>&1 ||
        die "Could not start the daily update agent (launchctl bootstrap gui/$(id -u) $plist)."
      conf_set "$conf" auto 1
      write_updater_json
      echo "Automatic updates are on: Capri checks once a day and updates only while it is closed."
      ;;
    off)
      launchctl bootout "gui/$(id -u)/$AGENT_LABEL" >/dev/null 2>&1 || true
      rm -f "$plist"
      if [[ -d "$INSTALLER_DIR" ]]; then
        conf_set "$conf" auto 0
        write_updater_json
      fi
      echo "Automatic updates are off."
      ;;
    *) die "Use: capri-update auto-update on|off|status" ;;
  esac
}

# Ask once at install time (or use --auto-update / --no-auto-update); updates keep the answer.
choose_auto_update() {
  local want="$AUTO" answer=""
  [[ -n "$want" ]] || want="$(conf_get "$INSTALLER_DIR/update.conf" auto)"
  if [[ -z "$want" ]]; then
    want=0
    if ((!ASSUME_YES)) && [[ -r "$TTY" ]]; then
      printf '%s [y/N] ' "Keep Capri up to date automatically? It checks once a day and updates only while Capri is closed." >>"$TTY" 2>/dev/null || true
      read -r answer <"$TTY" 2>/dev/null || answer=""
      [[ "$answer" =~ ^[Yy] ]] && want=1
    fi
  fi
  if [[ "$want" == 1 ]]; then
    if ! (set_auto_update on); then
      warn "Automatic updates could not be turned on; use Capri's Updates panel to update."
      (set_auto_update off) >/dev/null
    fi
  else
    (set_auto_update off) >/dev/null
    say "Automatic updates are off. Turn them on in Capri's Updates panel or with: \"$INSTALLER_DIR/capri-update\" auto-update on"
  fi
}

do_update() {
  local conf="$INSTALLER_DIR/update.conf" self="${BASH_SOURCE[0]:-}"
  [[ -f "$conf" && -d "$APPS/$APP_NAME" ]] || die "Capri is not installed in $APPS. Run the install command first."
  if [[ "$UPDATE_MODE" == app && -z "${CAPRI_UPDATE_DETACHED:-}" ]]; then
    # Capri started this and is about to be quit by it, so carry on without it.
    [[ -f "$self" ]] || die "The update needs the saved installer in $INSTALLER_DIR."
    (cd / && CAPRI_UPDATE_DETACHED=1 nohup /bin/bash "$self" --update --from-app >>"$INSTALLER_DIR/update.log" 2>&1 </dev/null &)
    say "Updating in the background; Capri will quit and reopen. Log: $INSTALLER_DIR/update.log"
    return 0
  fi
  if [[ "$UPDATE_MODE" == background ]] && capri_running; then
    say "Capri is running; the update will be tried again later."
    return 0
  fi
  [[ "$(conf_get "$conf" channel)" == prerelease ]] && PRERELEASE=1
  [[ -n "$AUTO" ]] || AUTO="$(conf_get "$conf" auto)"
  ASSUME_YES=1
  UPDATE_ONLY=1
  [[ "$UPDATE_MODE" == background ]] && LAUNCH=0
  cd "$HOME"
  do_install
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
    if ((UPDATE_ONLY)) && [[ "$tag" == "$(conf_get "$INSTALLER_DIR/update.conf" installed)" ]]; then
      say "Capri $tag is already the newest release."
      return 0
    fi
    zip="$work/$(basename "$zip_url")"
    say "Downloading Capri ($tag)"
    download "$zip_url" "$zip"
    download "$sum_url" "$zip.sha256"
    verify_sha256 "$zip" "$(sha_from_file "$zip.sha256")"
    base="${zip_url%/*}"
    [[ "$manifest_url" != - ]] && download "$manifest_url" "$work/manifest.json"
  fi

  if capri_running; then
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
  mkdir -p "$INSTALLER_DIR"
  local installed="$tag"
  [[ -n "$ARCHIVE" ]] && installed=""
  conf_set "$INSTALLER_DIR/update.conf" installed "$installed"
  if ((PRERELEASE)); then conf_set "$INSTALLER_DIR/update.conf" channel prerelease; else conf_set "$INSTALLER_DIR/update.conf" channel stable; fi
  save_installer "$installed"
  choose_auto_update
  write_updater_json
  if ((LAUNCH)); then
    say "Opening Capri"
    open "$APPS/$APP_NAME"
  fi
}

do_uninstall() {
  (set_auto_update off) >/dev/null 2>&1 || true
  rm -rf "${APPS:?}/$APP_NAME"
  rm -f "$APPS"/capri-*.tar.gz "$APPS"/johnny-*.tar.gz
  rm -rf "${INSTALLER_DIR:?}"
  rm -f "$SUPPORT/updater.json"
  say "Removed CapriCore.app. Your profile is kept in ~/Library/Application Support/CapriCore."
}

main() {
  parse_args "$@"
  case "$ACTION" in
    help) usage ;;
    uninstall) do_uninstall ;;
    install) do_install ;;
    update) do_update ;;
    set-auto) set_auto_update "$SET_AUTO" ;;
  esac
}

if [[ "${BASH_SOURCE[0]:-$0}" == "$0" || -z "${BASH_SOURCE[0]:-}" ]]; then
  main "$@"
fi
