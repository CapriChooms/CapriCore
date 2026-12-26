#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# One-file installer for Capri (CapriCore) on Linux x86-64.
#
#   curl -fsSL https://raw.githubusercontent.com/CapriChooms/CapriCore/main/scripts/install/install-capri.sh | bash
#   bash install-capri.sh                 # same, from a downloaded copy
#   bash install-capri.sh --uninstall     # remove Capri, keeping your profile
#
# What it does, without touching anything outside your home folder except the
# optional system packages and the Ubuntu AppArmor profile (both through sudo,
# both skippable with --no-system-packages):
#   1. checks the machine (x86-64 Linux, desktop session, tools);
#   2. installs missing desktop libraries and eSpeak NG with your package manager;
#   3. downloads Node.js 24 into ~/.local/share/capri/node (checksum verified);
#   4. downloads the newest Capri Linux release (checksum verified), installs its
#      npm dependencies and Electron, and the character packs;
#   5. optionally downloads llama.cpp's llama-server for local models;
#   6. keeps your profile (data, logs, models, *.local.json) across updates;
#   7. adds "Capri" to the application menu and the desktop, then starts it.
#
# Re-running it updates Capri. Options: --help.

set -Eeuo pipefail

CAPRI_REPO="${CAPRI_REPO:-CapriChooms/CapriCore}"
CAPRI_HOME="${CAPRI_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/capri}"
BIN_DIR="${CAPRI_BIN_DIR:-$HOME/.local/bin}"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
NODE_MAJOR=24
RECEIPT=.capri-linux-install
INSTALL_ID=CapriCore-linux-v1
PROFILE_FOLDERS=(data logs .runtime Characters)

TAG=""
PRERELEASE=0
ARCHIVE=""
SYSTEM_PACKAGES=1
LLAMA=1
MODELS=0
LAUNCH=1
ASSUME_YES=0
PURGE_DATA=0
MIGRATE_FROM=""
UPDATE_DIRECTORY=""
ACTION=install

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[1;31merror:\033[0m %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Install or update Capri on Linux x86-64.

  bash install-capri.sh [options]

Options:
  --version TAG            install this release tag (default: newest stable release)
  --prerelease             install the newest release including previews
  --archive FILE           install from a downloaded Capri-*-linux-x86_64.tar.gz
                           (its .sha256 file must sit next to it)
  --no-system-packages     never use sudo (skip libraries, eSpeak NG, AppArmor profile)
  --no-llama               skip downloading llama-server
  --with-models            also download the local chat and memory models (several GB)
  --no-launch              do not start Capri at the end
  --migrate-from DIRECTORY copy the profile from a previous extracted installation
  --update-directory DIRECTORY update a released Linux archive in its existing folder
  --status                 show the active version, backup and profile
  --rollback               restore the previous app with the current profile
  --uninstall              remove Capri and keep the profile and models
  --purge-data             with --uninstall, also delete the retained profile
  --yes                    confirm a requested --purge-data without prompting
  -h, --help               show this help

Environment: CAPRI_HOME (install folder, default ~/.local/share/capri),
CAPRI_REPO (default CapriChooms/CapriCore).
EOF
}

parse_args() {
  while (($#)); do
    case "$1" in
      --version) TAG="${2:?--version needs a tag}"; shift ;;
      --prerelease) PRERELEASE=1 ;;
      --archive) ARCHIVE="${2:?--archive needs a file}"; shift ;;
      --no-system-packages) SYSTEM_PACKAGES=0 ;;
      --no-llama) LLAMA=0 ;;
      --with-models) MODELS=1 ;;
      --no-launch) LAUNCH=0 ;;
      --migrate-from) MIGRATE_FROM="${2:?--migrate-from needs a directory}"; shift ;;
      --update-directory) UPDATE_DIRECTORY="${2:?--update-directory needs a directory}"; shift ;;
      --status) ACTION=status ;;
      --rollback) ACTION=rollback ;;
      --yes | -y) ASSUME_YES=1 ;;
      --uninstall) ACTION=uninstall ;;
      --purge-data) PURGE_DATA=1 ;;
      -h | --help) ACTION=help ;;
      *) die "Unknown option: $1 (see --help)" ;;
    esac
    shift
  done
}

# ---------------------------------------------------------------------------
# Pure helpers (unit tested in tests/install-capri.test.sh)

# Lowercase without bash 4 syntax, so the test suite also runs under macOS's bash 3.2.
lower() { tr '[:upper:]' '[:lower:]' <<<"$1"; }

# Map /etc/os-release ID and ID_LIKE to a package-manager family.
# Prints: debian | fedora | arch | steamos | immutable | unknown
distro_family() {
  local id like ostree="${3:-0}"
  id="$(lower "$1")"
  like=" $(lower "${2:-}") "
  [[ "$id" == steamos ]] && { echo steamos; return; }
  [[ "$ostree" == 1 ]] && { echo immutable; return; }
  case "$id" in
    ubuntu | debian | pop | linuxmint | elementary | zorin | kali | neon) echo debian; return ;;
    fedora | nobara | rhel | centos | rocky | almalinux) echo fedora; return ;;
    arch | cachyos | endeavouros | manjaro | garuda | arcolinux) echo arch; return ;;
  esac
  case "$like" in
    *" ubuntu "* | *" debian "*) echo debian ;;
    *" fedora "* | *" rhel "*) echo fedora ;;
    *" arch "*) echo arch ;;
    *) echo unknown ;;
  esac
}

# Package that provides a shared library or command, per family.
package_for() {
  local family="$1" need="$2" t64="${3:-0}"
  case "$family:$need" in
    debian:libgtk-3.so.0) [[ $t64 == 1 ]] && echo libgtk-3-0t64 || echo libgtk-3-0 ;;
    debian:libnss3.so) echo libnss3 ;;
    debian:libasound.so.2) [[ $t64 == 1 ]] && echo libasound2t64 || echo libasound2 ;;
    debian:libgbm.so.1) echo libgbm1 ;;
    debian:libXss.so.1) echo libxss1 ;;
    debian:libXtst.so.6) echo libxtst6 ;;
    debian:espeak-ng) echo espeak-ng ;;
    debian:wmctrl) echo wmctrl ;;
    debian:xprop) echo x11-utils ;;
    debian:gtk-launch) echo libgtk-3-bin ;;
    fedora:libgtk-3.so.0) echo gtk3 ;;
    fedora:libnss3.so) echo nss ;;
    fedora:libasound.so.2) echo alsa-lib ;;
    fedora:libgbm.so.1) echo mesa-libgbm ;;
    fedora:libXss.so.1) echo libXScrnSaver ;;
    fedora:libXtst.so.6) echo libXtst ;;
    fedora:espeak-ng) echo espeak-ng ;;
    fedora:wmctrl) echo wmctrl ;;
    fedora:xprop) echo xprop ;;
    fedora:gtk-launch) echo gtk3 ;;
    arch:libgtk-3.so.0) echo gtk3 ;;
    arch:libnss3.so) echo nss ;;
    arch:libasound.so.2) echo alsa-lib ;;
    arch:libgbm.so.1) echo mesa ;;
    arch:libXss.so.1) echo libxss ;;
    arch:libXtst.so.6) echo libxtst ;;
    arch:espeak-ng) echo espeak-ng ;;
    arch:wmctrl) echo wmctrl ;;
    arch:xprop) echo xorg-xprop ;;
    arch:gtk-launch) echo gtk3 ;;
    *) return 1 ;;
  esac
}

# Packages for the tools that voice window control runs on X11. Capri calls
# them by absolute path, so only /usr/bin (or the given folder) counts.
missing_window_tools() {
  local family="$1" bindir="${2:-/usr/bin}" tool pkg
  for tool in wmctrl xprop gtk-launch; do
    [[ -x "$bindir/$tool" ]] && continue
    pkg="$(package_for "$family" "$tool")" && echo "$pkg"
  done
}

# The command line that installs packages for a family (without sudo).
install_command() {
  case "$1" in
    debian) echo "apt-get install -y" ;;
    fedora) echo "dnf install -y" ;;
    arch) echo "pacman -S --needed --noconfirm" ;;
    *) return 1 ;;
  esac
}

# True when version $1 (x.y.z, optional leading v) is >= $2.
version_at_least() {
  local a="${1#v}" b="${2#v}" i
  local -a x y
  IFS=. read -r -a x <<<"$a"
  IFS=. read -r -a y <<<"$b"
  for i in 0 1 2; do
    ((10#${x[i]:-0} > 10#${y[i]:-0})) && return 0
    ((10#${x[i]:-0} < 10#${y[i]:-0})) && return 1
  done
  return 0
}

# Release version from an archive name: Capri-1.4.0-linux-x86_64.tar.gz -> 1.4.0
archive_version() {
  local name
  name="$(basename -- "$1")"
  [[ "$name" =~ ^Capri-([0-9][0-9A-Za-z.+-]*)-linux-x86_64\.tar\.gz$ ]] || return 1
  echo "${BASH_REMATCH[1]}"
}

# Expected digest from a "<sha256>  <file>" or "<sha256> *<file>" line.
sha_from_file() {
  local digest
  read -r digest _ <"$1" || true
  [[ "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || return 1
  lower "$digest"
}

copy_profile_config() {
  local old="$1" new="$2" file
  [[ -d "$old/config" && ! -L "$old/config" ]] || return 0
  (cd -- "$old/config" && find . -type f -name '*.local.json' -print0) | while IFS= read -r -d '' file; do
    mkdir -p -- "$(dirname -- "$new/config/$file")" || return 1
    cp -a --remove-destination -- "$old/config/$file" "$new/config/$file" || return 1
  done
}

transfer_profile() {
  local operation="$1" old="$2" new="$3" folder
  for folder in "${PROFILE_FOLDERS[@]}"; do
    [[ ! -L "$old/$folder" ]] || return 1
    [[ -d "$old/$folder" ]] || continue
    [[ ! -e "$new/$folder" && ! -L "$new/$folder" ]] || return 1
    if [[ "$operation" == copy ]]; then
      cp -a --reflink=auto -- "$old/$folder" "$new/$folder" || return 1
    else
      mv -T -- "$old/$folder" "$new/$folder" || return 1
    fi
  done
}

desktop_exec_path() {
  local path="$1"
  [[ "$path" != *$'\n'* && "$path" != *$'\r'* && "$path" != *=* ]] || return 1
  path="${path//\\/\\\\\\\\}"
  path="${path//\"/\\\\\"}"
  path="${path//\$/\\\\\$}"
  path="${path//\`/\\\\\`}"
  path="${path//%/%%}"
  printf '"%s"' "$path"
}

# The .desktop entry text.
desktop_entry() {
  local launcher="$1" icon="$2" executable
  executable="$(desktop_exec_path "$launcher")" || return 1
  icon="${icon//\\/\\\\}"
  cat <<EOF
[Desktop Entry]
Type=Application
Name=CapriCore
GenericName=AI desktop companion
Comment=CapriCore desktop companion
Exec=$executable
Icon=$icon
Terminal=false
Categories=Utility;
StartupWMClass=capricore
EOF
}

# ---------------------------------------------------------------------------
# Effects

need_cmd() { command -v "$1" >/dev/null 2>&1; }

# The runtime validates both the installation and the process start stamp.
stop_capri() {
  local app="$1" node="${NODE:-$CAPRI_HOME/node/bin/node}" markers=() state=0
  [[ -d "$app/data/run" ]] || return 0
  mapfile -t markers < <(find "$app/data/run" -maxdepth 1 -type f -name '*.json' -print)
  ((${#markers[@]})) || return 0
  [[ -x "$node" && -f "$app/packages/runtime/bin/capri.mjs" ]] ||
    die "Cannot verify processes for $app. Close CapriCore and repair its runtime before trying again."
  managed_process_state "$app" "$node" || state=$?
  ((state == 0)) && return 0
  ((state == 10)) || die "Could not verify the running CapriCore services in $app."
  say "Closing the running CapriCore"
  (cd -- "$app" && timeout 120 "$node" packages/runtime/bin/capri.mjs stop) ||
    die "CapriCore did not complete shutdown. Close it and retry."
  managed_process_state "$app" "$node" || die "CapriCore still has active services. Close it and retry."
}

managed_process_state() {
  (cd -- "$1" && "$2" --input-type=module -e '
    import { managedProcesses } from "./packages/runtime/src/host/processes.mjs";
    const active = await managedProcesses(["desktop", "capri", "llama", "ollama"]);
    process.exitCode = active.size ? 10 : 0;
  ')
}

check_space() {
  local dir="$1" need="$2" avail probe
  # Measure the nearest existing folder, so a failed check creates nothing.
  probe="$dir"
  while [[ ! -d "$probe" && "$probe" == */* ]]; do probe="${probe%/*}"; done
  [[ -n "$probe" ]] || probe=/
  [[ -d "$probe" ]] || probe=.
  avail="$(df -Pk -- "$probe" | awk 'NR==2 {print $4}')"
  [[ "$avail" =~ ^[0-9]+$ ]] || die "Could not determine free space for $dir."
  ((avail >= need)) || die "Not enough free space in $dir: $((avail / 1024)) MB free, about $((need / 1024)) MB needed. Free some space (or set CAPRI_HOME to another disk) and run this again."
}

confirm() {
  ((ASSUME_YES)) && return 0
  [[ -r /dev/tty ]] || return 1
  local answer
  printf '%s [y/N] ' "$1" >/dev/tty
  read -r answer </dev/tty || return 1
  [[ "$answer" =~ ^[Yy] ]]
}

download() {
  local url="$1" out="$2"
  if need_cmd curl; then
    curl -fL --retry 3 --proto '=https' --tlsv1.2 -o "$out" "$url"
  else
    wget -q --https-only -O "$out" "$url"
  fi
}

fetch_text() {
  if need_cmd curl; then
    curl -fsSL --retry 3 --proto '=https' --tlsv1.2 "$1"
  else
    wget -q --https-only -O - "$1"
  fi
}

github_latest_location() {
  local url="$1" response
  # Read the redirect target without contacting it. The caller validates the tag
  # and constructs fresh asset URLs from the configured repository.
  if need_cmd curl; then
    curl -fsSI --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 30 \
      -o /dev/null -w '%{redirect_url}' "$url"
  else
    response="$(wget --server-response --spider --max-redirect=0 --timeout=15 --tries=1 --https-only "$url" 2>&1 || true)"
    awk 'tolower($1) == "location:" { sub(/\r$/, "", $2); print $2 }' <<<"$response"
  fi
}

download_manifest() {
  local url="$1" output="$2" response status
  if need_cmd curl; then
    status="$(curl -sSL --retry 3 --proto '=https' --tlsv1.2 \
      -w '%{http_code}' -o "$output" "$url")" || return 1
  else
    response="$(wget --server-response --https-only -O "$output" "$url" 2>&1)" && return 0
    status="$(awk '$1 ~ /^HTTP\// { status = $2 } END { print status }' <<<"$response")"
  fi
  case "$status" in
    200) return 0 ;;
    404)
      rm -f -- "$output"
      say "This release does not provide a character manifest."
      return 0 ;;
    *)
      rm -f -- "$output"
      warn "Could not download the release manifest (HTTP ${status:-unknown})."
      return 1 ;;
  esac
}

verify_sha256() {
  local file="$1" expected="$2"
  checksum_matches "$file" "$expected" ||
    die "Checksum mismatch for $(basename -- "$file"). Delete it and run the installer again."
}

checksum_matches() {
  local file="$1" expected="$2" actual
  [[ "$expected" =~ ^[0-9a-fA-F]{64}$ ]] || return 1
  actual="$(sha256sum -- "$file")" || return 1
  [[ "${actual%% *}" == "$(lower "$expected")" ]]
}

check_machine() {
  [[ "$(uname -s)" == Linux ]] || die "This installer is for Linux. On a Mac use install-capri-macos.sh."
  case "$(uname -m)" in
    x86_64) ;;
    aarch64 | arm64) die "Capri's Linux build is x86-64 only for now. ARM boards (Raspberry Pi, Rock, Asahi) are not supported yet." ;;
    *) die "Unsupported processor: $(uname -m). Capri's Linux build needs x86-64." ;;
  esac
  ((EUID != 0)) || die "Run this as your normal user, not as root or with sudo. It asks for sudo itself when needed."
  local missing=() cmd
  for cmd in tar sha256sum xz realpath flock; do need_cmd "$cmd" || missing+=("$cmd"); done
  need_cmd curl || need_cmd wget || missing+=(curl)
  ((${#missing[@]} == 0)) || die "Missing tools: ${missing[*]}. Install them with your package manager and run this again."
}

normalize_home() {
  local requested="${CAPRI_HOME%/}"
  while [[ "$requested" == */ ]]; do requested="${requested%/}"; done
  [[ -n "$requested" && ! -L "$requested" && "$requested" != *$'\n'* && "$requested" != *$'\r'* ]] ||
    die "Choose a dedicated install directory that is not a symbolic link."
  CAPRI_HOME="$(realpath -m -- "$requested")" || die "Invalid installation directory."
  [[ "$CAPRI_HOME" != / && "$CAPRI_HOME" != "$(realpath -m -- "$HOME")" ]] ||
    die "Choose a dedicated install directory instead of your home or the filesystem root."
  BIN_DIR="$(realpath -m -- "$BIN_DIR")"
  APPS_DIR="$(realpath -m -- "$APPS_DIR")"
  [[ "$BIN_DIR$APPS_DIR" != *$'\n'* && "$BIN_DIR$APPS_DIR" != *$'\r'* ]] ||
    die "Application and launcher directories cannot contain line breaks."
  local key
  key="$(printf '%s' "$CAPRI_HOME" | sha256sum)"
  key="${key:0:16}"
  APPARMOR_NAME="capri-electron-$key"
  APPARMOR_PROFILE="/etc/apparmor.d/$APPARMOR_NAME"
}

owns_installation() {
  local receipt="$CAPRI_HOME/$RECEIPT"
  [[ -f "$receipt" && ! -L "$receipt" && -O "$receipt" ]] &&
    [[ "$(<"$receipt")" == "$INSTALL_ID"$'\n'"$CAPRI_HOME" ]]
}

lock_installation() {
  local mode="$1" directory="$CAPRI_HOME" child
  if [[ "$mode" == create ]]; then
    mkdir -p -- "$directory"
    if ! owns_installation; then
      child="$(find "$directory" -mindepth 1 -maxdepth 1 ! -name '.lock' -print -quit)"
      [[ -z "$child" ]] || die "Choose an empty directory for the new installation. Use --migrate-from to copy an existing profile."
    fi
  else
    owns_installation || die "No managed CapriCore installation was found at $directory."
  fi
  [[ -d "$directory" && -O "$directory" && ! -L "$directory/.lock" ]] ||
    die "The installation directory or lock is not owned by this user."
  exec 9>>"$directory/.lock"
  flock -n 9 || die "Another CapriCore installer is working in $directory."
  if ! owns_installation; then
    child="$(find "$directory" -mindepth 1 -maxdepth 1 ! -name '.lock' -print -quit)"
    [[ -z "$child" ]] || die "The selected directory contains files from another installation. Choose an empty directory or use --migrate-from."
    (umask 077; printf '%s\n%s\n' "$INSTALL_ID" "$directory" >"$directory/$RECEIPT")
  fi
  for child in app app.previous profile node llama .pending; do
    [[ ! -L "$directory/$child" ]] || die "Unexpected symbolic link at $directory/$child."
  done
  trap cleanup_installation EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  recover_installation
  for child in "$directory"/.stage.*; do
    [[ "${child##*/}" =~ ^\.stage\.[A-Za-z0-9]{6}$ && -d "$child" && ! -L "$child" && -O "$child" ]] || continue
    rm -rf -- "$child"
  done
}

recover_installation() {
  local journal="$CAPRI_HOME/.pending" name transaction
  [[ -f "$journal" ]] || return 0
  name="$(<"$journal")"
  [[ "$name" =~ ^\.stage\.[A-Za-z0-9]+$ ]] || die "The installer recovery record is invalid."
  transaction="$CAPRI_HOME/$name"
  [[ -d "$transaction" && ! -L "$transaction" && -O "$transaction" ]] ||
    die "The installer recovery directory could not be verified."
  finish_transaction "$transaction" || die "Recovery could not finish. Previous files are kept in $transaction."
  rm -f -- "$journal"
  rm -rf -- "$transaction"
}

app_directory() { printf '%s\n' "${UPDATE_DIRECTORY:-$CAPRI_HOME/app}"; }

finish_transaction() {
  local transaction="$1" app
  app="$(app_directory)"
  local old="$transaction/original" staged="$transaction/app"
  if [[ -f "$transaction/committed" ]]; then
    if [[ -d "$old" ]]; then
      mv -T -- "$old" "$CAPRI_HOME/app.previous" || return 1
    fi
    return 0
  fi
  if [[ ! -d "$staged" && -d "$app" ]]; then
    mv -T -- "$app" "$staged" || return 1
  fi
  if [[ -d "$old" ]]; then
    transfer_profile move "$staged" "$old" || return 1
    mv -T -- "$old" "$app" || return 1
  elif [[ -f "$transaction/from-retained-profile" ]]; then
    transfer_profile move "$staged" "$CAPRI_HOME/profile" || return 1
  fi
  if [[ -d "$transaction/displaced" ]]; then
    mv -T -- "$transaction/displaced" "$CAPRI_HOME/app.previous" || return 1
  fi
  warn "Restored the original installation state after an interrupted change."
}

cleanup_installation() {
  trap - EXIT INT TERM
  if [[ -f "$CAPRI_HOME/.pending" ]]; then
    recover_installation
  fi
  if [[ -n "${WORK:-}" && "$WORK" == "$CAPRI_HOME"/.stage.* && -d "$WORK" ]]; then
    rm -rf -- "$WORK"
  fi
}

begin_stage() {
  WORK="$(mktemp -d "$CAPRI_HOME/.stage.XXXXXX")"
  STAGED="$WORK/app"
  mkdir -- "$STAGED"
}

is_capri_archive_root() {
  local directory="$1" name
  [[ -f "$directory/start-capri.sh" && -f "$directory/packages/runtime/bin/capri.mjs" &&
    -f "$directory/package.json" && -f "$directory/.node-version" ]] || return 1
  name="$(sed -nE 's/^ *"name": *"(capri|capricore)".*/\1/p' "$directory/package.json")"
  [[ "$name" == capri || "$name" == capricore ]]
}

migration_source() {
  local source
  [[ ! -L "${MIGRATE_FROM%/}" ]] || die "The previous installation must be a real directory."
  source="$(realpath -e -- "$MIGRATE_FROM")" || die "The previous installation could not be found."
  [[ "$source" != "$CAPRI_HOME" && "$source" != "$CAPRI_HOME"/* && -O "$source" ]] ||
    die "Choose an extracted CapriCore installation outside the new install directory."
  is_capri_archive_root "$source" || die "Could not identify a CapriCore installation at $source."
  printf '%s\n' "$source"
}

profile_copy_kb() {
  local source="$1" total=0 folder bytes
  for folder in "${PROFILE_FOLDERS[@]}" config character-artifacts; do
    [[ ! -L "$source/$folder" ]] || die "Cannot migrate a linked profile folder: $source/$folder."
    [[ -e "$source/$folder" ]] || continue
    bytes="$(du -sk -- "$source/$folder" | cut -f1)" || die "Could not measure the previous profile."
    total=$((total + bytes))
  done
  printf '%d\n' "$total"
}

copy_profile_packs() {
  local source="$1/character-artifacts" target="$2/character-artifacts" pack
  [[ -d "$source" && ! -L "$source" ]] || return 0
  mkdir -p -- "$target" || return 1
  for pack in "$source"/*.tar.gz; do
    [[ -f "$pack" && ! -L "$pack" && ! -e "$target/${pack##*/}" ]] || continue
    cp -a --reflink=auto -- "$pack" "$target/" || return 1
  done
}

publish_app() {
  local app previous="$CAPRI_HOME/app.previous" profile="$CAPRI_HOME/profile"
  app="$(app_directory)"
  local next="$WORK/app" profile_source=""
  if [[ -d "$app" ]]; then
    profile_source="$app"
  elif [[ -d "$profile" ]]; then
    profile_source="$profile"
  fi
  if [[ -n "$profile_source" ]]; then
    copy_profile_packs "$profile_source" "$next"
  fi
  printf '%s\n' "${WORK##*/}" >"$WORK/journal"
  mv -T -- "$WORK/journal" "$CAPRI_HOME/.pending"
  if [[ -d "$previous" ]]; then mv -T -- "$previous" "$WORK/displaced"; fi
  if [[ -d "$app" ]]; then
    stop_capri "$app"
    copy_profile_config "$app" "$next"
    mv -T -- "$app" "$WORK/original"
    transfer_profile move "$WORK/original" "$next"
  elif [[ -d "$profile" ]]; then
    copy_profile_config "$profile" "$next"
    touch "$WORK/from-retained-profile"
    transfer_profile move "$profile" "$next"
  fi
  mv -T -- "$next" "$app"
  if [[ -z "$UPDATE_DIRECTORY" ]]; then write_launcher; fi
  touch "$WORK/committed"
  recover_installation
  WORK=""
}

os_release() {
  local file=/etc/os-release
  [[ -r "$file" ]] || file=/usr/lib/os-release
  ID="" ID_LIKE="" PRETTY_NAME=""
  # shellcheck disable=SC1090
  [[ -r "$file" ]] && . "$file"
  OSTREE=0
  [[ -e /run/ostree-booted ]] && OSTREE=1
  FAMILY="$(distro_family "${ID:-}" "${ID_LIKE:-}" "$OSTREE")"
  say "System: ${PRETTY_NAME:-unknown Linux} (package family: $FAMILY)"
}

can_sudo() {
  need_cmd sudo || return 1
  sudo -n true 2>/dev/null && return 0
  [[ -r /dev/tty ]] || return 1
  say "sudo may ask for your password to install system packages:"
  sudo -v </dev/tty
}

install_system_packages() {
  ((SYSTEM_PACKAGES)) || { say "Skipping system packages (--no-system-packages)."; return 0; }
  case "$FAMILY" in
    steamos | immutable)
      say "Read-only system ($FAMILY): skipping system packages. Capri installs entirely in your home folder."
      return 0 ;;
    unknown)
      warn "Unknown distribution: install GTK 3, NSS, ALSA, GBM, libXScrnSaver, libXtst and espeak-ng yourself if Capri does not start. Voice window control on X11 also needs wmctrl, xprop and gtk-launch."
      return 0 ;;
  esac
  local t64=0 need pkg missing=()
  [[ "$FAMILY" == debian ]] && need_cmd apt-cache && apt-cache show libasound2t64 >/dev/null 2>&1 && t64=1
  for need in libgtk-3.so.0 libnss3.so libasound.so.2 libgbm.so.1 libXss.so.1 libXtst.so.6; do
    ldconfig -p 2>/dev/null | grep -q "[[:space:]]$need " && continue
    [[ -e "/usr/lib/$need" || -e "/usr/lib64/$need" || -e "/usr/lib/x86_64-linux-gnu/$need" ]] && continue
    pkg="$(package_for "$FAMILY" "$need" "$t64")" && missing+=("$pkg")
  done
  need_cmd espeak-ng || missing+=("$(package_for "$FAMILY" espeak-ng)")
  for pkg in $(missing_window_tools "$FAMILY"); do
    [[ " ${missing[*]} " == *" $pkg "* ]] || missing+=("$pkg")
  done
  ((${#missing[@]})) || { say "Desktop libraries, eSpeak NG and window tools are already installed."; return 0; }
  say "Installing: ${missing[*]}"
  if ! can_sudo; then
    warn "Could not use sudo. Install these yourself: sudo $(install_command "$FAMILY") ${missing[*]}"
    return 0
  fi
  if [[ "$FAMILY" == debian ]]; then
    sudo apt-get update -qq || warn "Some package indexes could not be refreshed."
  fi
  # shellcheck disable=SC2046
  sudo $(install_command "$FAMILY") "${missing[@]}" ||
    warn "Some packages did not install. Capri may still start; spoken replies need espeak-ng and voice window control needs wmctrl."
}

# Ubuntu 24.04+ (and Pop!_OS, Mint 22 and other derivatives) block the
# unprivileged user namespaces Chromium's sandbox needs unless the binary has an
# AppArmor profile. This adds that profile for Capri's Electron only; the
# sandbox stays on.
apparmor_profile() {
  local electron="$1" knob=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
  [[ -r "$knob" && "$(<"$knob")" == 1 ]] || return 0
  case "$electron" in
    *[\"\\\*\?\[\]\{\}\^]*)
      warn "Cannot add an exact AppArmor rule for this installation path. Ask an administrator to configure it."
      return 0 ;;
  esac
  need_cmd apparmor_parser || [[ -x /sbin/apparmor_parser ]] || return 0
  if [[ -r "$APPARMOR_PROFILE" ]] && grep -qF "$electron" "$APPARMOR_PROFILE"; then return 0; fi
  if ((SYSTEM_PACKAGES == 0)) || ! can_sudo; then
    warn "This system restricts user namespaces. Without an AppArmor profile Capri's window cannot start."
    warn "Run the installer again without --no-system-packages, or ask an administrator to allow: $electron"
    return 0
  fi
  say "Adding an AppArmor profile so Capri's Chromium sandbox can run (sandbox stays enabled)."
  sudo tee "$APPARMOR_PROFILE" >/dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>

profile $APPARMOR_NAME "$electron" flags=(unconfined) {
  userns,
  include if exists <local/$APPARMOR_NAME>
}
EOF
  sudo apparmor_parser -r "$APPARMOR_PROFILE" || warn "apparmor_parser failed; Capri's window may not open."
}

install_node() {
  local current="$CAPRI_HOME/node" wanted="$1" version file sums
  if [[ -x "$current/bin/node" ]] && version_at_least "$("$current/bin/node" -p process.versions.node)" "$wanted" &&
    [[ "$("$current/bin/node" -p 'process.versions.node.split(".")[0]')" == "$NODE_MAJOR" ]]; then
    NODE="$current/bin/node"
    return 0
  fi
  version="$(fetch_text https://nodejs.org/dist/index.json |
    sed -nE "s/.*\"version\":\"(v$NODE_MAJOR\.[0-9]+\.[0-9]+)\".*/\1/p" |
    sed -n '1p')"
  [[ -n "$version" ]] || die "Could not find a Node.js $NODE_MAJOR release on nodejs.org."
  version_at_least "$version" "$wanted" || die "Capri needs Node.js $wanted; nodejs.org offers $version."
  file="node-$version-linux-x64.tar.xz"
  say "Downloading Node.js $version"
  download "https://nodejs.org/dist/$version/$file" "$WORK/$file"
  sums="$(fetch_text "https://nodejs.org/dist/$version/SHASUMS256.txt")"
  verify_sha256 "$WORK/$file" "$(grep " $file\$" <<<"$sums" | cut -d' ' -f1)"
  mkdir -- "$WORK/node"
  tar -xJf "$WORK/$file" -C "$WORK/node" --strip-components=1
  "$WORK/node/bin/node" --version >/dev/null
  if [[ -d "$current" ]]; then mv -T -- "$current" "$WORK/node.old"; fi
  if ! mv -T -- "$WORK/node" "$current"; then
    if [[ -d "$WORK/node.old" ]]; then mv -T -- "$WORK/node.old" "$current"; fi
    die "Could not activate Node.js $version."
  fi
  NODE="$current/bin/node"
}

resolve_api_release() {
  local api="https://api.github.com/repos/$CAPRI_REPO/releases"
  local url="$api/latest" response
  [[ -n "$TAG" ]] && url="$api/tags/$TAG"
  ((PRERELEASE)) && [[ -z "$TAG" ]] && url="$api?per_page=20"
  response="$(fetch_text "$url")" || return 1
  "$NODE" -e '
    let payload;
    try { payload = JSON.parse(require("node:fs").readFileSync(0, "utf8")); }
    catch { process.exit(1); }
    const [repository, wanted, includePreviews] = process.argv.slice(1);
    const tagPattern = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
    const filePattern = /^Capri-[0-9][0-9A-Za-z.+-]*-linux-x86_64\.tar\.gz$/;
    for (const release of Array.isArray(payload) ? payload : [payload]) {
      if (!release || release.draft || !Array.isArray(release.assets) ||
        typeof release.tag_name !== "string" || !tagPattern.test(release.tag_name) ||
        (wanted ? release.tag_name !== wanted : includePreviews !== "1" && release.prerelease)) continue;
      const assets = release.assets.map((asset) => asset?.name);
      const archive = assets.find((name) => typeof name === "string" && filePattern.test(name));
      if (!archive) continue;
      const base = `https://github.com/${repository}/releases/download/${encodeURIComponent(release.tag_name)}`;
      const checksum = assets.includes(archive + ".sha256") ? `${base}/${archive}.sha256` : "-";
      const manifest = assets.includes("BUILD_MANIFEST.json") ? `${base}/BUILD_MANIFEST.json` : "-";
      console.log([release.tag_name, `${base}/${archive}`, checksum, manifest].join(" "));
      process.exit(0);
    }
    process.exitCode = 1;
  ' "$CAPRI_REPO" "$TAG" "$PRERELEASE" <<<"$response"
}

is_stable_release_tag() {
  [[ "$1" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
}

resolve_stable_release() {
  local tag="$TAG" location base archive
  local prefix="https://github.com/$CAPRI_REPO/releases/tag/"
  if [[ -z "$tag" ]]; then
    ((PRERELEASE == 0)) || return 1
    location="$(github_latest_location "https://github.com/$CAPRI_REPO/releases/latest")" || return 1
    if [[ "$location" == "$prefix"* ]]; then
      tag="${location#"$prefix"}"
    elif [[ "$location" == "/$CAPRI_REPO/releases/tag/"* ]]; then
      tag="${location#"/$CAPRI_REPO/releases/tag/"}"
    else
      return 1
    fi
  fi
  is_stable_release_tag "$tag" || return 1
  base="https://github.com/$CAPRI_REPO/releases/download/$tag"
  archive="Capri-${tag#v}-linux-x86_64.tar.gz"
  warn "GitHub release API unavailable or missing Linux metadata. Trying the official release URLs for $tag."
  printf '%s %s/%s %s/%s.sha256 %s/BUILD_MANIFEST.json\n' "$tag" "$base" "$archive" "$base" "$archive" "$base"
}

# Prints "<tag> <tarball url> <sha256 url> <manifest url or ->" for the release to install.
resolve_release() {
  [[ "$CAPRI_REPO" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || return 1
  [[ -z "$TAG" || "$TAG" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$ ]] || return 1
  resolve_api_release || resolve_stable_release
}

install_characters() {
  local app="$1" manifest="$2" base="$3"
  [[ -s "$manifest" ]] || { say "No character list in this release; Capri downloads characters itself."; return 0; }
  mkdir -p -- "$app/character-artifacts"
  "$NODE" -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const a of m.characterArtifacts ?? []) console.log(a.file, a.sha256);' "$manifest" |
    while read -r file sha; do
      [[ "$file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.tar\.gz$ && "$sha" =~ ^[0-9a-f]{64}$ ]] || continue
      if [[ -f "$app/character-artifacts/$file" ]] &&
        [[ "$(sha256sum -- "$app/character-artifacts/$file" | cut -d' ' -f1)" == "$sha" ]]; then
        continue
      fi
      if [[ -n "$base" && "$base" == /* ]]; then
        [[ -f "$base/$file" ]] || { warn "Character pack $file is not next to the archive; Capri will offer to download it."; continue; }
        cp -- "$base/$file" "$WORK/$file"
      else
        say "Downloading character pack $file"
        download "$base/$file" "$WORK/$file"
      fi
      verify_sha256 "$WORK/$file" "$sha"
      mv -- "$WORK/$file" "$app/character-artifacts/$file"
    done
}

# Read GitHub releases JSON (an array) on stdin and print "<name> <url> <sha256|->"
# for the newest non-draft release with a Linux x64 build: the Vulkan build when
# $1 is "vulkan" and one exists, otherwise the CPU build.
pick_llama_asset() {
  "$NODE" -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let releases = JSON.parse(s);
      if (!Array.isArray(releases)) releases = [releases];
      const vulkan = /-bin-ubuntu-vulkan-x64\.(tar\.gz|zip)$/;
      const cpu = /-bin-ubuntu-x64\.(tar\.gz|zip)$/;
      for (const r of releases) {
        if (r.draft || !Array.isArray(r.assets)) continue;
        const find = (re) => r.assets.find((x) => re.test(x.name));
        const a = (process.argv[1] === "vulkan" && find(vulkan)) || find(cpu) || find(vulkan);
        if (!a) continue;
        console.log(a.name, a.browser_download_url, (a.digest ?? "").replace(/^sha256:/, "") || "-");
        return;
      }
      process.exit(2);
    });' "$1"
}

install_llama() {
  local dir="$CAPRI_HOME/llama" found info url sha name prefer=cpu libdir
  if [[ -x "${CAPRI_LLAMA_PATH:-}" ]] && "${CAPRI_LLAMA_PATH}" --version >/dev/null 2>&1; then
    LLAMA_SERVER="$CAPRI_LLAMA_PATH"
    return 0
  fi
  if found="$(command -v llama-server)" && "$found" --version >/dev/null 2>&1; then
    LLAMA_SERVER="$found"
    say "Using llama-server from PATH: $found"
    return 0
  fi
  if [[ -x "$dir/llama-server" ]] && LD_LIBRARY_PATH="$dir${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$dir/llama-server" --version >/dev/null 2>&1; then
    LLAMA_SERVER="$dir/llama-server"
    return 0
  fi
  ((LLAMA)) || return 0
  ldconfig -p 2>/dev/null | grep "[[:space:]]libvulkan.so.1 " >/dev/null && prefer=vulkan
  # "latest" on llama.cpp is not always a build (it has been a tag with no
  # binaries), so look through recent releases for one that has them.
  info="$(fetch_text "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15" | pick_llama_asset "$prefer")" || return 1
  read -r name url sha <<<"$info"
  [[ "$name" =~ ^llama-[A-Za-z0-9][A-Za-z0-9._-]*\.(tar\.gz|zip)$ && -n "$url" ]] || return 1
  say "Downloading llama.cpp ($name) for local models"
  download "$url" "$WORK/$name" && checksum_matches "$WORK/$name" "$sha" || return 1
  mkdir -- "$WORK/llama" || return 1
  case "$name" in
    *.zip) unzip -q "$WORK/$name" -d "$WORK/llama" || return 1 ;;
    *) tar -xzf "$WORK/$name" -C "$WORK/llama" || return 1 ;;
  esac
  found="$(find "$WORK/llama" -type f -name llama-server -print -quit)" || return 1
  [[ -n "$found" ]] || return 1
  libdir="$(dirname -- "$found")"
  LD_LIBRARY_PATH="$libdir${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$found" --version >/dev/null 2>&1 || return 1
  if [[ -d "$dir" ]]; then mv -T -- "$dir" "$WORK/llama.old" || return 1; fi
  if ! mv -T -- "$libdir" "$dir"; then
    if [[ -d "$WORK/llama.old" ]]; then mv -T -- "$WORK/llama.old" "$dir" || return 1; fi
    return 1
  fi
  LLAMA_SERVER="$dir/llama-server"
}

write_launcher() {
  local app="$CAPRI_HOME/app" launcher="$BIN_DIR/capri" icon candidate desktop menu="$APPS_DIR/capri.desktop"
  mkdir -p -- "$BIN_DIR" "$APPS_DIR"
  check_launcher_target "$launcher"
  candidate="$(mktemp "$BIN_DIR/.capri.XXXXXX")"
  {
    echo '#!/usr/bin/env bash'
    printf '# CapriCore installer: %s\n' "$CAPRI_HOME"
    printf 'export CAPRI_NODE_PATH=%q\n' "$NODE"
    printf 'export CAPRI_BIN_DIR=%q\n' "$BIN_DIR"
    printf 'export PATH=%q:"$PATH"\n' "$(dirname -- "$NODE")"
    if [[ -n "${LLAMA_SERVER:-}" ]]; then
      printf 'export CAPRI_LLAMA_PATH=%q\n' "$LLAMA_SERVER"
      printf 'export LD_LIBRARY_PATH=%q${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\n' "$(dirname -- "$LLAMA_SERVER")"
    fi
    printf 'app=%q\n' "$app"
    cat <<'EOF'
if [[ -f "${app%/*}/.pending" ]]; then
  printf '%s\n' 'CapriCore Setup is changing the installation. Retry when it finishes.' >&2
  exit 1
fi
case "${1:-}" in
  stop | status | doctor | models | setup | help | --help | -h)
    cd -- "$app" && exec "$CAPRI_NODE_PATH" packages/runtime/bin/capri.mjs "$@" ;;
  chat)
    shift
    cd -- "$app" && exec "$CAPRI_NODE_PATH" packages/runtime/bin/core.mjs chat "$@" ;;
esac
exec bash "$app/start-capri.sh" "$@"
EOF
  } >"$candidate"
  if ! chmod 755 "$candidate" || ! mv -T -- "$candidate" "$launcher"; then
    rm -f -- "$candidate"
    die "Could not install the CapriCore launcher at $launcher."
  fi
  icon="$app/assets/default/icon-source.png"
  write_desktop_entry "$menu" "$launcher" "$icon" 644 ||
    warn "Could not add the application menu entry. Run $launcher to start CapriCore."
  desktop="$(desktop_directory)"
  if [[ -d "$desktop" ]]; then
    if write_desktop_entry "$desktop/capri.desktop" "$launcher" "$icon" 755; then
      need_cmd gio && gio set "$desktop/capri.desktop" metadata::trusted true 2>/dev/null || true
    else
      warn "Could not add a CapriCore desktop shortcut."
    fi
  fi
  need_cmd update-desktop-database && update-desktop-database "$APPS_DIR" 2>/dev/null || true
  say "Added Capri to the application menu and desktop. Command: $launcher"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) if add_to_path; then
         say "Open a new terminal to use the capri command."
       else
         warn "Could not update PATH. Use $launcher to start CapriCore."
       fi ;;
  esac
}

desktop_directory() { xdg-user-dir DESKTOP 2>/dev/null || printf '%s\n' "$HOME/Desktop"; }

launcher_owned() {
  [[ -f "$1" && ! -L "$1" && -O "$1" ]] &&
    grep -Fxq -- "# CapriCore installer: $CAPRI_HOME" "$1"
}

check_launcher_target() {
  if [[ -e "$1" || -L "$1" ]]; then
    launcher_owned "$1" || die "A launcher already exists at $1. Choose a different path with CAPRI_BIN_DIR or move the existing shortcut."
  fi
}

write_desktop_entry() {
  local target="$1" launcher="$2" icon="$3" mode="$4" candidate
  if [[ -e "$target" || -L "$target" ]]; then launcher_owned "$target" || return 1; fi
  candidate="$(mktemp "$(dirname -- "$target")/.capri-desktop.XXXXXX")" || return 1
  if { printf '# CapriCore installer: %s\n' "$CAPRI_HOME"; desktop_entry "$launcher" "$icon"; } >"$candidate" &&
    chmod "$mode" "$candidate" && mv -T -- "$candidate" "$target"; then
    return 0
  fi
  rm -f -- "$candidate"
  return 1
}

path_line() {
  local quoted="${BIN_DIR//\'/\'\\\'\'}"
  printf 'export PATH=\x27%s\x27:"$PATH" # CapriCore installer: %s\n' "$quoted" "$CAPRI_HOME"
}

add_to_path() {
  local file line
  line="$(path_line)"
  for file in "$HOME/.profile" "$HOME/.bashrc"; do
    [[ "$file" == "$HOME/.bashrc" && ! -f "$file" ]] && continue
    grep -Fxq -- "$line" "$file" 2>/dev/null && continue
    printf '\n%s\n' "$line" >>"$file" || return 1
  done
}

remove_from_path() {
  local file kept line
  line="$(path_line)"
  for file in "$HOME/.profile" "$HOME/.bashrc"; do
    grep -Fxq -- "$line" "$file" 2>/dev/null || continue
    kept="$(grep -Fxv -- "$line" "$file" || true)"
    printf '%s\n' "$kept" >"$file" || return 1
  done
}

configure_extracted_update() {
  [[ -n "$ARCHIVE" && -z "$MIGRATE_FROM" && ! -L "$UPDATE_DIRECTORY" ]] ||
    die "Choose a verified local archive to update an extracted Linux release."
  local target parent key marker
  target="$(realpath -m -- "$UPDATE_DIRECTORY")"
  parent="$(dirname -- "$target")"
  [[ "$target" != / && "$target" != "$(realpath -m -- "$HOME")" && -w "$parent" &&
    "$target" != *$'\n'* && "$target" != *$'\r'* ]] || die "The extracted release directory cannot be updated."
  key="$(printf '%s' "$target" | sha256sum)"
  CAPRI_HOME="$parent/.capri-update-${key:0:16}"
  UPDATE_DIRECTORY="$target"
  marker="$target/.capri-linux-release"
  if [[ -d "$target" ]]; then
    [[ -O "$target" && ! -e "$target/.git" && ! -L "$target/.git" && -f "$marker" && ! -L "$marker" ]] &&
      is_capri_archive_root "$target" || die "The folder is not a packaged CapriCore Linux release."
  else
    owns_installation && [[ -f "$CAPRI_HOME/.pending" ]] || die "The extracted release no longer exists."
  fi
}

do_install() {
  check_machine
  if [[ -n "$UPDATE_DIRECTORY" ]]; then configure_extracted_update; fi
  normalize_home
  local source="" required_kb=$((5 * 1024 * 1024 / 2))
  if [[ -n "$MIGRATE_FROM" ]]; then
    source="$(migration_source)"
    [[ ! -e "$CAPRI_HOME/app" && ! -e "$CAPRI_HOME/profile" ]] ||
      die "Importing a previous profile is available only for a new installation."
    required_kb=$((required_kb + $(profile_copy_kb "$source")))
  fi
  check_space "$CAPRI_HOME" "$required_kb"
  lock_installation create
  if [[ -n "$source" && ( -e "$CAPRI_HOME/app" || -e "$CAPRI_HOME/profile" ) ]]; then
    die "A profile already exists in this installation."
  fi
  if [[ -z "$UPDATE_DIRECTORY" ]]; then check_launcher_target "$BIN_DIR/capri"; fi
  os_release
  begin_stage
  export NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
  export npm_config_cache="$WORK/npm-cache" ELECTRON_CACHE="$WORK/electron-cache"
  install_system_packages

  # Node first: it parses the GitHub responses below.
  install_node 24.22.3

  local tag tarball sumurl manifest_url base archive version release_info
  if [[ -n "$ARCHIVE" ]]; then
    archive="$(cd -- "$(dirname -- "$ARCHIVE")" && pwd)/$(basename -- "$ARCHIVE")"
    [[ -f "$archive" ]] || die "No such file: $ARCHIVE"
    version="$(archive_version "$archive")" || die "Not a Capri Linux archive name: $(basename -- "$archive")"
    [[ -f "$archive.sha256" ]] || die "Put $(basename -- "$archive").sha256 next to the archive."
    verify_sha256 "$archive" "$(sha_from_file "$archive.sha256")"
    base="$(dirname -- "$archive")"
    manifest_url="$base/BUILD_MANIFEST.json"
    [[ -f "$manifest_url" ]] && cp -- "$manifest_url" "$WORK/manifest.json"
    tag="v$version (local archive)"
  else
    release_info="$(resolve_release)" || die "Could not read CapriCore releases from GitHub. Try again or use --archive."
    read -r tag tarball sumurl manifest_url <<<"$release_info"
    [[ -n "$tag" && -n "$tarball" && -n "$sumurl" ]] || die "No matching Linux release was found."
    [[ "$sumurl" != - ]] || die "Release $tag has no checksum file; refusing to install it."
    archive="$WORK/$(basename -- "$tarball")"
    version="$(archive_version "$archive")" || die "Unexpected archive name in $tag."
    say "Downloading Capri $version ($tag)"
    download "$tarball" "$archive"
    download "$sumurl" "$archive.sha256"
    verify_sha256 "$archive" "$(sha_from_file "$archive.sha256")"
    base="${tarball%/*}"
    if [[ "$manifest_url" != - ]]; then
      download_manifest "$manifest_url" "$WORK/manifest.json" || die "Could not prepare release metadata. Try again."
    fi
  fi

  local app staged="$STAGED" folder
  app="$(app_directory)"
  tar -xzf "$archive" -C "$staged" --strip-components=1
  is_capri_archive_root "$staged" || die "The archive does not look like a CapriCore Linux build."
  if [[ -n "$UPDATE_DIRECTORY" && ! -f "$staged/.capri-linux-release" ]]; then
    die "The update archive has no Linux release marker."
  fi
  for folder in "${PROFILE_FOLDERS[@]}"; do
    [[ ! -e "$staged/$folder" && ! -L "$staged/$folder" ]] ||
      die "The archive contains an installation profile directory: $folder."
  done
  local required
  required="$(<"$staged/.node-version")"
  install_node "$required"

  say "Installing Capri's dependencies (this takes a few minutes)"
  (cd -- "$staged" && PATH="$(dirname -- "$NODE"):$PATH" "$NODE" "$(dirname -- "$NODE")/../lib/node_modules/npm/bin/npm-cli.js" ci --no-audit --no-fund --loglevel=error) ||
    die "npm ci failed. Review the npm error above and run the installer again."
  (cd -- "$staged" && "$NODE" node_modules/electron/install.js) || die "Electron download failed. Check your connection and run the installer again."

  install_characters "$staged" "$WORK/manifest.json" "$base"
  if ! install_llama; then
    warn "Could not prepare llama.cpp. Configure an API model or install a compatible llama-server later."
  fi
  if [[ -n "$source" ]]; then
    check_space "$CAPRI_HOME" "$(profile_copy_kb "$source")"
    stop_capri "$source"
    transfer_profile copy "$source" "$staged" || die "Could not copy the previous profile."
    copy_profile_config "$source" "$staged"
    copy_profile_packs "$source" "$staged"
    say "Copied the previous profile from $source."
  fi
  publish_app
  apparmor_profile "$app/node_modules/electron/dist/electron" ||
    warn "Could not configure AppArmor. Check desktop startup output if the window does not open."

  if ((MODELS)); then
    if [[ -n "${LLAMA_SERVER:-}" ]]; then
      say "Downloading local models (several GB)"
      (cd -- "$app" && CAPRI_LLAMA_PATH="$LLAMA_SERVER" LD_LIBRARY_PATH="$(dirname -- "$LLAMA_SERVER")" \
        "$NODE" packages/runtime/bin/capri.mjs models) || warn "Model download failed; Capri can retry from Settings."
    else
      warn "No llama-server, so local models were not downloaded."
    fi
  fi

  say "CapriCore $version is installed in $app."
  if [[ -z "$UPDATE_DIRECTORY" && -d "$CAPRI_HOME/app.previous" ]]; then
    say "Use --rollback to restore the previous app with your current profile."
  fi
  if ((LAUNCH)); then launch_capri; fi
}

launch_capri() {
  if [[ -z "${DISPLAY:-}" ]]; then
    warn "CapriCore needs an X11 or XWayland desktop session. Start it from the application menu after opening one."
    return 0
  fi
  if [[ -L "$CAPRI_HOME/launcher.log" ]]; then
    warn "Refusing to overwrite a linked launcher log. Run $BIN_DIR/capri to start CapriCore."
    return 0
  fi
  say "Starting CapriCore. Startup output: $CAPRI_HOME/launcher.log"
  local launch=("$BIN_DIR/capri")
  if [[ -n "$UPDATE_DIRECTORY" ]]; then
    launch=(env "CAPRI_NODE_PATH=$NODE" bash "$UPDATE_DIRECTORY/start-capri.sh")
  fi
  (umask 077; exec setsid "${launch[@]}" >"$CAPRI_HOME/launcher.log" 2>&1 </dev/null 9>&-) &
}

app_version() {
  sed -nE 's/^ *"version": *"([^"]+)".*/\1/p' "$1/package.json" | sed -n '1p'
}

do_status() {
  normalize_home
  owns_installation || die "No managed CapriCore installation was found at $CAPRI_HOME."
  local app="$CAPRI_HOME/app" previous="$CAPRI_HOME/app.previous" profile="$CAPRI_HOME/profile"
  if [[ -f "$CAPRI_HOME/.pending" ]]; then say "An installation change is pending. Re-run Setup to continue recovery."; fi
  if [[ -f "$app/package.json" ]]; then
    say "Installed version: $(app_version "$app")"
    profile="$app"
  else
    say "CapriCore is not installed."
  fi
  if [[ -f "$previous/package.json" ]]; then say "Previous version: $(app_version "$previous")"; fi
  if [[ -d "$profile" ]]; then say "Profile: $profile"; fi
}

do_rollback() {
  check_machine
  normalize_home
  lock_installation existing
  local previous="$CAPRI_HOME/app.previous"
  is_capri_archive_root "$previous" || die "There is no previous CapriCore version to restore."
  NODE="$CAPRI_HOME/node/bin/node"
  [[ -x "$NODE" ]] || die "The installed Node.js runtime is unavailable."
  local llama="$CAPRI_HOME/llama/llama-server"
  if [[ -x "$llama" ]]; then LLAMA_SERVER="$llama"; else LLAMA_SERVER="$(command -v llama-server || true)"; fi
  begin_stage
  cp -al -- "$previous/." "$STAGED/"
  publish_app
  say "Restored CapriCore $(app_version "$CAPRI_HOME/app") with your current profile."
  if ((LAUNCH)); then launch_capri; fi
}

do_uninstall() {
  check_machine
  normalize_home
  lock_installation existing
  local app="$CAPRI_HOME/app" profile="$CAPRI_HOME/profile" desktop file
  if ((PURGE_DATA)) && ! confirm "Permanently delete the CapriCore profile and all downloaded models?"; then
    die "Uninstall cancelled. Run --uninstall to keep the profile."
  fi
  stop_capri "$app"
  if [[ -d "$app" ]]; then
    mkdir -p -- "$profile"
    copy_profile_config "$app" "$profile"
    copy_profile_packs "$app" "$profile"
    transfer_profile move "$app" "$profile" || die "Could not retain all profile directories. The application was not removed."
  fi
  desktop="$(desktop_directory)"
  for file in "$BIN_DIR/capri" "$APPS_DIR/capri.desktop" "$desktop/capri.desktop"; do
    if launcher_owned "$file"; then rm -f -- "$file"; fi
  done
  remove_from_path || warn "Could not remove CapriCore's PATH entry."
  if ((SYSTEM_PACKAGES)) && [[ -f "$APPARMOR_PROFILE" ]] && can_sudo; then
    sudo apparmor_parser -R "$APPARMOR_PROFILE" 2>/dev/null || true
    sudo rm -f -- "$APPARMOR_PROFILE"
  fi
  rm -rf -- "$app" "$CAPRI_HOME/app.previous" "$CAPRI_HOME/node" "$CAPRI_HOME/llama"
  rm -f -- "$CAPRI_HOME/launcher.log"
  if ((PURGE_DATA)); then
    rm -rf -- "$profile"
    say "CapriCore and its profile were removed."
  else
    say "CapriCore was removed. Its profile and models are kept in $profile."
  fi
}

main() {
  parse_args "$@"
  if ((PURGE_DATA)) && [[ "$ACTION" != uninstall ]]; then die "--purge-data requires --uninstall."; fi
  case "$ACTION" in
    help) usage ;;
    status) do_status ;;
    rollback) do_rollback ;;
    uninstall) do_uninstall ;;
    install) do_install ;;
  esac
}

if [[ "${BASH_SOURCE[0]:-$0}" == "$0" || -z "${BASH_SOURCE[0]:-}" ]]; then
  main "$@"
fi
