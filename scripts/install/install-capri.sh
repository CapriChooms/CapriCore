#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# One-file installer for Capri (CapriCore) on Linux x86-64.
#
#   curl -fsSL https://raw.githubusercontent.com/CapriChooms/CapriCore/main/scripts/install/install-capri.sh | bash
#   bash install-capri.sh                 # same, from a downloaded copy
#   bash install-capri.sh --uninstall     # remove Capri (asks before deleting your profile)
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
APPARMOR_PROFILE=/etc/apparmor.d/capri-electron

TAG=""
PRERELEASE=0
ARCHIVE=""
SYSTEM_PACKAGES=1
LLAMA=1
MODELS=0
LAUNCH=1
ASSUME_YES=0
ACTION=install
AUTO=""         # 1 or 0 from --auto-update / --no-auto-update; empty = ask
UPDATE_MODE=""  # "", background (timer) or app (Capri's Install button)
UPDATE_ONLY=0
SET_AUTO=""
TTY="${CAPRI_TTY:-/dev/tty}"  # where the auto-update question is asked
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SCRIPT_URL_BASE="https://raw.githubusercontent.com/$CAPRI_REPO"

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
  --no-llama               do not download llama-server (use an API model instead)
  --with-models            also download the local chat and memory models (several GB)
  --no-launch              do not start Capri at the end
  --yes                    answer yes to questions (for scripts)
  --auto-update            keep Capri up to date automatically (daily, only while it is closed)
  --no-auto-update         do not update automatically (the default without a terminal)
  --uninstall              remove Capri

After installing:
  capri update             update now (also what Capri's "Install update" button runs)
  capri auto-update on|off|status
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

# ---------------------------------------------------------------------------
# Pure helpers (unit tested in tests/install-capri.test.sh)

# Lowercase without bash 4 syntax, so the test suite also runs under macOS's bash 3.2.
lower() { tr '[:upper:]' '[:lower:]' <<<"$1"; }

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
  mv -f -- "$tmp" "$file"
}

json_str() {
  local v="${1//\\/\\\\}"
  v="${v//\"/\\\"}"
  printf '"%s"' "$v"
}

# The file Capri reads to install updates from its Updates panel.
updater_json() {
  local launcher automatic=false
  launcher="$(json_str "$1")"
  [[ "$2" == 1 ]] && automatic=true
  printf '{\n  "version": 1,\n  "update": [%s, "update", "--from-app"],\n  "autoUpdate": [%s, "auto-update"],\n  "automatic": %s\n}\n' \
    "$launcher" "$launcher" "$automatic"
}

update_service() {
  cat <<EOF
[Unit]
Description=Update Capri while it is closed

[Service]
Type=oneshot
ExecStart="$1" update --background
Nice=10
EOF
}

update_timer() {
  cat <<'EOF'
[Unit]
Description=Check for Capri updates once a day

[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
EOF
}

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
    fedora:libgtk-3.so.0) echo gtk3 ;;
    fedora:libnss3.so) echo nss ;;
    fedora:libasound.so.2) echo alsa-lib ;;
    fedora:libgbm.so.1) echo mesa-libgbm ;;
    fedora:libXss.so.1) echo libXScrnSaver ;;
    fedora:libXtst.so.6) echo libXtst ;;
    fedora:espeak-ng) echo espeak-ng ;;
    arch:libgtk-3.so.0) echo gtk3 ;;
    arch:libnss3.so) echo nss ;;
    arch:libasound.so.2) echo alsa-lib ;;
    arch:libgbm.so.1) echo mesa ;;
    arch:libXss.so.1) echo libxss ;;
    arch:libXtst.so.6) echo libxtst ;;
    arch:espeak-ng) echo espeak-ng ;;
    *) return 1 ;;
  esac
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

# Copy the user's own files from an old install into a new one: every
# top-level entry the release does not ship (data, logs, .runtime, character
# packs installed later...) and every file under config/ the release does not
# ship (core.local.json and friends). node_modules always comes from the new
# release. Existing files in the new tree are never overwritten.
preserve_profile() {
  local old="$1" new="$2" entry name
  [[ -d "$old" && -d "$new" ]] || return 0
  shopt -s dotglob nullglob
  for entry in "$old"/*; do
    name="$(basename -- "$entry")"
    [[ "$name" == node_modules ]] && continue
    if [[ ! -e "$new/$name" ]]; then
      cp -a -- "$entry" "$new/$name"
    elif [[ "$name" == config && -d "$entry" ]]; then
      (cd -- "$entry" && find . -type f -print0) | while IFS= read -r -d '' file; do
        [[ -e "$new/config/$file" ]] && continue
        mkdir -p -- "$(dirname -- "$new/config/$file")"
        cp -a -- "$entry/$file" "$new/config/$file"
      done
    fi
  done
  shopt -u dotglob nullglob
}

# The .desktop entry text.
desktop_entry() {
  local launcher="$1" icon="$2"
  cat <<EOF
[Desktop Entry]
Type=Application
Name=Capri
GenericName=AI desktop companion
Comment=Capri desktop companion
Exec=$launcher
Icon=$icon
Terminal=false
Categories=Utility;
StartupWMClass=electron
EOF
}

# Free space (KiB) the install needs: the unpacked app with node_modules is
# about 1.6 GB, plus Node and llama.cpp; an update also keeps the previous
# version until the next one.
space_needed_kb() {
  if [[ "$1" == update ]]; then echo $((4 * 1024 * 1024)); else echo $((5 * 1024 * 1024 / 2)); fi
}

# PIDs of this user's processes running from an install folder: their
# executable, command line or working directory is inside it.
pids_under() {
  local dir="$1" proc pid exe cwd args
  dir="${dir%/}"
  [[ -r /proc/self/cwd && "$(uname -s)" == Linux ]] || return 0
  for proc in /proc/[0-9]*; do
    pid="${proc#/proc/}"
    [[ "$pid" == "$$" || "$pid" == "$BASHPID" ]] && continue
    [[ -O "$proc" ]] || continue
    exe="$(readlink "$proc/exe" 2>/dev/null || true)"
    cwd="$(readlink "$proc/cwd" 2>/dev/null || true)"
    # Only the program and the script it runs count, so `tail -f <dir>/logs/x` is left alone.
    args=()
    mapfile -d '' -n 2 args <"$proc/cmdline" 2>/dev/null || true
    if [[ "$exe" == "$dir"/* || "$cwd" == "$dir" || "$cwd" == "$dir"/* ||
      "${args[0]:-}" == "$dir"/* || "${args[1]:-}" == "$dir"/* ]]; then
      echo "$pid"
    fi
  done
}

# ---------------------------------------------------------------------------
# Effects

need_cmd() { command -v "$1" >/dev/null 2>&1; }

# Stop a running Capri from this install: Capri's own managed shutdown first,
# then any of its processes still running (TERM, then KILL after 30 s).
stop_capri() {
  local app="$1" node="${NODE:-$CAPRI_HOME/node/bin/node}" pids waited=0
  [[ -d "$app" ]] || return 0
  pids="$(pids_under "$app")"
  [[ -n "$pids" ]] || return 0
  say "Closing the running Capri"
  if [[ -x "$node" && -f "$app/packages/runtime/bin/capri.mjs" ]]; then
    (cd -- "$app" && timeout 120 "$node" packages/runtime/bin/capri.mjs stop >/dev/null 2>&1) || true
  fi
  pids="$(pids_under "$app")"
  [[ -n "$pids" ]] || return 0
  # shellcheck disable=SC2086
  kill -TERM $pids 2>/dev/null || true
  while [[ -n "$(pids_under "$app")" ]] && ((waited < 30)); do
    sleep 1
    waited=$((waited + 1))
  done
  pids="$(pids_under "$app")"
  if [[ -n "$pids" ]]; then
    warn "Capri did not close within 30 s; stopping it."
    # shellcheck disable=SC2086
    kill -KILL $pids 2>/dev/null || true
    sleep 1
  fi
}

check_space() {
  local dir="$1" mode="$2" avail need probe
  # Measure the nearest existing folder, so a failed check creates nothing.
  probe="$dir"
  while [[ ! -d "$probe" && "$probe" == */* ]]; do probe="${probe%/*}"; done
  [[ -n "$probe" ]] || probe=/
  [[ -d "$probe" ]] || probe=.
  avail="$(df -Pk -- "$probe" | awk 'NR==2 {print $4}')"
  need="$(space_needed_kb "$mode")"
  [[ "$avail" =~ ^[0-9]+$ ]] || return 0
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

verify_sha256() {
  local file="$1" expected="$2" actual
  actual="$(sha256sum -- "$file" | cut -d' ' -f1)"
  [[ "$actual" == "$(lower "$expected")" ]] || die "Checksum mismatch for $(basename -- "$file") (expected $expected, got $actual). Delete it and run the installer again."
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
  for cmd in tar sha256sum xz; do need_cmd "$cmd" || missing+=("$cmd"); done
  need_cmd curl || need_cmd wget || missing+=(curl)
  ((${#missing[@]} == 0)) || die "Missing tools: ${missing[*]}. Install them with your package manager and run this again."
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
      warn "Unknown distribution: install GTK 3, NSS, ALSA, GBM, libXScrnSaver, libXtst and espeak-ng yourself if Capri does not start."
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
  ((${#missing[@]})) || { say "Desktop libraries and eSpeak NG are already installed."; return 0; }
  say "Installing: ${missing[*]}"
  if ! can_sudo; then
    warn "Could not use sudo. Install these yourself: sudo $(install_command "$FAMILY") ${missing[*]}"
    return 0
  fi
  [[ "$FAMILY" == debian ]] && sudo apt-get update -qq
  # shellcheck disable=SC2046
  sudo $(install_command "$FAMILY") "${missing[@]}" ||
    warn "Some packages did not install. Capri may still start; spoken replies need espeak-ng."
}

# Ubuntu 24.04+ (and Pop!_OS, Mint 22 and other derivatives) block the
# unprivileged user namespaces Chromium's sandbox needs unless the binary has an
# AppArmor profile. This adds that profile for Capri's Electron only; the
# sandbox stays on.
apparmor_profile() {
  local electron="$1" knob=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
  [[ -r "$knob" && "$(<"$knob")" == 1 ]] || return 0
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

profile capri-electron "$electron" flags=(unconfined) {
  userns,
  include if exists <local/capri-electron>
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
  version="$(fetch_text https://nodejs.org/dist/index.json | grep -o "\"version\":\"v$NODE_MAJOR\.[0-9]*\.[0-9]*\"" | head -1 | cut -d'"' -f4)"
  [[ -n "$version" ]] || die "Could not find a Node.js $NODE_MAJOR release on nodejs.org."
  version_at_least "$version" "$wanted" || die "Capri needs Node.js $wanted; nodejs.org offers $version."
  file="node-$version-linux-x64.tar.xz"
  say "Downloading Node.js $version"
  download "https://nodejs.org/dist/$version/$file" "$WORK/$file"
  sums="$(fetch_text "https://nodejs.org/dist/$version/SHASUMS256.txt")"
  verify_sha256 "$WORK/$file" "$(grep " $file\$" <<<"$sums" | cut -d' ' -f1)"
  rm -rf -- "$current.new"
  mkdir -p -- "$current.new"
  tar -xJf "$WORK/$file" -C "$current.new" --strip-components=1
  rm -rf -- "$current"
  mv -- "$current.new" "$current"
  NODE="$current/bin/node"
}

# Prints "<tag> <tarball url> <sha256 url> <manifest url or ->" for the release to install.
resolve_release() {
  local api="https://api.github.com/repos/$CAPRI_REPO/releases"
  local url="$api/latest"
  [[ -n "$TAG" ]] && url="$api/tags/$TAG"
  ((PRERELEASE)) && [[ -z "$TAG" ]] && url="$api?per_page=20"
  fetch_text "$url" | "$NODE" -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let releases = JSON.parse(s);
      if (!Array.isArray(releases)) releases = [releases];
      const pick = (r) => r.assets.find((a) => /^Capri-.+-linux-x86_64\.tar\.gz$/.test(a.name));
      const release = releases.find((r) => !r.draft && pick(r));
      if (!release) { console.error("No Linux x86-64 build in that release."); process.exit(2); }
      const tarball = pick(release);
      const sum = release.assets.find((a) => a.name === tarball.name + ".sha256");
      const manifest = release.assets.find((a) => a.name === "BUILD_MANIFEST.json");
      console.log([release.tag_name, tarball.browser_download_url,
        sum ? sum.browser_download_url : "-", manifest ? manifest.browser_download_url : "-"].join(" "));
    });'
}

install_characters() {
  local app="$1" manifest="$2" base="$3"
  [[ -s "$manifest" ]] || { say "No character list in this release; Capri downloads characters itself."; return 0; }
  mkdir -p -- "$app/character-artifacts"
  "$NODE" -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const a of m.characterArtifacts ?? []) console.log(a.file, a.sha256);' "$manifest" |
    while read -r file sha; do
      [[ "$file" =~ ^[A-Za-z0-9._-]+$ && "$sha" =~ ^[0-9a-f]{64}$ ]] || continue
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
  ((LLAMA)) || return 0
  local dir="$CAPRI_HOME/llama" found
  if found="$(command -v llama-server)"; then
    LLAMA_SERVER="$found"
    say "Using llama-server from PATH: $found"
    return 0
  fi
  if [[ -x "$dir/llama-server" ]] && "$dir/llama-server" --version >/dev/null 2>&1; then
    LLAMA_SERVER="$dir/llama-server"
    return 0
  fi
  local info url sha name prefer=cpu
  ldconfig -p 2>/dev/null | grep -q "[[:space:]]libvulkan.so.1 " && prefer=vulkan
  # "latest" on llama.cpp is not always a build (it has been a tag with no
  # binaries), so look through recent releases for one that has them.
  info="$(fetch_text "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15" | pick_llama_asset "$prefer")" ||
    { warn "Could not find a llama.cpp Linux build; local models stay off (API models still work)."; return 0; }
  read -r name url sha <<<"$info"
  say "Downloading llama.cpp ($name) for local models"
  download "$url" "$WORK/$name"
  [[ "$sha" != - ]] && verify_sha256 "$WORK/$name" "$sha"
  rm -rf -- "$dir.new"
  mkdir -p -- "$dir.new"
  case "$name" in
    *.zip) need_cmd unzip || { warn "unzip is missing; skipping llama.cpp."; return 0; }
      unzip -q "$WORK/$name" -d "$dir.new" ;;
    *) tar -xzf "$WORK/$name" -C "$dir.new" ;;
  esac
  found="$(find "$dir.new" -type f -name llama-server | head -1)"
  [[ -n "$found" ]] || { warn "llama.cpp archive has no llama-server; skipping."; return 0; }
  # Keep the binary next to its shared libraries.
  local libdir
  libdir="$(dirname -- "$found")"
  rm -rf -- "$dir"
  mv -- "$libdir" "$dir"
  rm -rf -- "$dir.new"
  if LD_LIBRARY_PATH="$dir" "$dir/llama-server" --version >/dev/null 2>&1; then
    LLAMA_SERVER="$dir/llama-server"
  else
    warn "The downloaded llama-server does not run on this system (often a GLIBC mismatch). Use an API model, or install llama.cpp from your distribution and run this again."
    rm -rf -- "$dir"
  fi
}

write_launcher() {
  local app="$CAPRI_HOME/app" launcher="$BIN_DIR/capri" icon
  mkdir -p -- "$BIN_DIR" "$APPS_DIR"
  {
    echo '#!/usr/bin/env bash'
    echo '# Generated by install-capri.sh. Re-run the installer to update Capri.'
    printf 'export CAPRI_NODE_PATH=%q\n' "$NODE"
    printf 'export PATH=%q:"$PATH"\n' "$(dirname -- "$NODE")"
    if [[ -n "${LLAMA_SERVER:-}" ]]; then
      printf 'export CAPRI_LLAMA_PATH=%q\n' "$LLAMA_SERVER"
      printf 'export LD_LIBRARY_PATH=%q${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\n' "$(dirname -- "$LLAMA_SERVER")"
    fi
    printf 'app=%q\n' "$app"
    printf 'home=%q\n' "$CAPRI_HOME"
    printf 'bin=%q\n' "$BIN_DIR"
    cat <<'EOF'
case "${1:-}" in
  update)
    shift
    CAPRI_HOME="$home" CAPRI_BIN_DIR="$bin" exec bash "$home/installer/install-capri.sh" --update "$@" ;;
  auto-update)
    CAPRI_HOME="$home" CAPRI_BIN_DIR="$bin" exec bash "$home/installer/install-capri.sh" --set-auto-update "${2:-status}" ;;
  stop | status | doctor | models | setup)
    cd -- "$app" && exec "$CAPRI_NODE_PATH" packages/runtime/bin/capri.mjs "$@" ;;
  chat)
    shift
    cd -- "$app" && exec "$CAPRI_NODE_PATH" packages/runtime/bin/core.mjs chat "$@" ;;
esac
exec bash "$app/start-capri.sh" "$@"
EOF
  } >"$launcher"
  chmod 755 "$launcher"
  icon="$app/assets/default/icon-source.png"
  desktop_entry "$launcher" "$icon" >"$APPS_DIR/capri.desktop"
  chmod 644 "$APPS_DIR/capri.desktop"
  local desktop
  desktop="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  if [[ -d "$desktop" ]]; then
    install -m 755 "$APPS_DIR/capri.desktop" "$desktop/capri.desktop"
    need_cmd gio && gio set "$desktop/capri.desktop" metadata::trusted true 2>/dev/null || true
  fi
  need_cmd update-desktop-database && update-desktop-database "$APPS_DIR" 2>/dev/null || true
  say "Added Capri to the application menu and desktop. Command: $launcher"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) add_to_path && say "Added $BIN_DIR to PATH in your shell profile; open a new terminal to use the capri command." ;;
  esac
}

# Append BIN_DIR to PATH in ~/.profile and ~/.bashrc (once, marked).
add_to_path() {
  local file line marker='# added by install-capri.sh'
  line="export PATH=\"$BIN_DIR:\$PATH\" $marker"
  for file in "$HOME/.profile" "$HOME/.bashrc"; do
    [[ "$file" == "$HOME/.bashrc" && ! -f "$file" ]] && continue
    grep -qF "$marker" "$file" 2>/dev/null && continue
    printf '\n%s\n' "$line" >>"$file"
  done
}

# Remove the lines add_to_path wrote; everything else in the files stays.
remove_from_path() {
  local file kept marker='# added by install-capri.sh'
  for file in "$HOME/.profile" "$HOME/.bashrc"; do
    grep -qF "$marker" "$file" 2>/dev/null || continue
    kept="$(grep -vF "$marker" "$file")"
    # Write through the original file so its permissions and any symlink stay.
    printf '%s\n' "$kept" >"$file"
  done
}

write_updater_json() {
  updater_json "$BIN_DIR/capri" "$(conf_get "$CAPRI_HOME/update.conf" auto)" >"$CAPRI_HOME/updater.json"
  chmod 644 "$CAPRI_HOME/updater.json"
}

# Keep a copy of this installer for `capri update`. A copy that is already the
# saved one refreshes itself only from the release tag it just installed.
save_installer() {
  local tag="$1" dest="$CAPRI_HOME/installer/install-capri.sh" src="${BASH_SOURCE[0]:-}" tmp
  mkdir -p -- "$CAPRI_HOME/installer"
  tmp="$dest.new"
  rm -f -- "$tmp"
  if [[ -n "$src" && -f "$src" && "$(readlink -f -- "$src")" != "$(readlink -f -- "$dest" 2>/dev/null)" ]]; then
    cp -- "$src" "$tmp"
  elif fetch_text "$SCRIPT_URL_BASE/$tag/scripts/install/install-capri.sh" >"$tmp" 2>/dev/null; then
    :
  elif [[ -f "$dest" ]]; then
    rm -f -- "$tmp"
    return 0
  elif ! fetch_text "$SCRIPT_URL_BASE/main/scripts/install/install-capri.sh" >"$tmp" 2>/dev/null; then
    rm -f -- "$tmp"
    warn "Could not save a copy of the installer; 'capri update' needs the install command again."
    return 0
  fi
  if bash -n "$tmp" 2>/dev/null; then
    mv -f -- "$tmp" "$dest"
    chmod 755 "$dest"
  else
    rm -f -- "$tmp"
  fi
}

set_auto_update() {
  local conf="$CAPRI_HOME/update.conf"
  case "$1" in
    status)
      if [[ "$(conf_get "$conf" auto)" == 1 ]]; then echo on; else echo off; fi
      ;;
    on)
      [[ -x "$BIN_DIR/capri" && -d "$CAPRI_HOME/app" ]] || die "Capri is not installed in $CAPRI_HOME."
      { need_cmd systemctl && systemctl --user show-environment >/dev/null 2>&1; } ||
        die "Automatic updates need a systemd user session. Run 'capri update' to update instead."
      mkdir -p -- "$UNIT_DIR"
      update_service "$BIN_DIR/capri" >"$UNIT_DIR/capri-update.service"
      update_timer >"$UNIT_DIR/capri-update.timer"
      { systemctl --user daemon-reload && systemctl --user enable --now capri-update.timer; } >/dev/null 2>&1 ||
        die "Could not start the update timer (systemctl --user enable capri-update.timer)."
      conf_set "$conf" auto 1
      write_updater_json
      echo "Automatic updates are on: Capri checks once a day and updates only while it is closed."
      ;;
    off)
      if need_cmd systemctl; then
        systemctl --user disable --now capri-update.timer >/dev/null 2>&1 || true
      fi
      rm -f -- "$UNIT_DIR/capri-update.service" "$UNIT_DIR/capri-update.timer"
      if need_cmd systemctl; then systemctl --user daemon-reload >/dev/null 2>&1 || true; fi
      if [[ -d "$CAPRI_HOME/app" ]]; then
        conf_set "$conf" auto 0
        write_updater_json
      fi
      echo "Automatic updates are off."
      ;;
    *) die "Use: capri auto-update on|off|status" ;;
  esac
}

# Ask once at install time (or use --auto-update / --no-auto-update); updates keep the answer.
choose_auto_update() {
  local want="$AUTO" answer=""
  [[ -n "$want" ]] || want="$(conf_get "$CAPRI_HOME/update.conf" auto)"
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
      warn "Automatic updates could not be turned on; use 'capri update' to update."
      (set_auto_update off) >/dev/null
    fi
  else
    (set_auto_update off) >/dev/null
    say "Automatic updates are off. Turn them on any time with: capri auto-update on"
  fi
}

do_update() {
  local conf="$CAPRI_HOME/update.conf" self="${BASH_SOURCE[0]:-}"
  [[ -f "$conf" && -d "$CAPRI_HOME/app" ]] || die "Capri is not installed in $CAPRI_HOME. Run the install command first."
  if [[ "$UPDATE_MODE" == app && -z "${CAPRI_UPDATE_DETACHED:-}" ]]; then
    # Capri started this and is about to be closed by it, so continue in a session of our own.
    [[ -f "$self" ]] || die "The update needs the saved installer in $CAPRI_HOME/installer."
    (cd / && CAPRI_UPDATE_DETACHED=1 setsid bash "$self" --update --from-app >>"$CAPRI_HOME/update.log" 2>&1 </dev/null &)
    say "Updating in the background; Capri will close and reopen. Log: $CAPRI_HOME/update.log"
    return 0
  fi
  if [[ "$UPDATE_MODE" == background && -n "$(pids_under "$CAPRI_HOME/app")" ]]; then
    say "Capri is running; the update will be tried again later."
    return 0
  fi
  [[ "$(conf_get "$conf" channel)" == prerelease ]] && PRERELEASE=1
  [[ "$(conf_get "$conf" llama)" == 0 ]] && LLAMA=0
  [[ -n "$AUTO" ]] || AUTO="$(conf_get "$conf" auto)"
  ASSUME_YES=1
  SYSTEM_PACKAGES=0
  UPDATE_ONLY=1
  [[ "$UPDATE_MODE" == background ]] && LAUNCH=0
  cd -- "$HOME"
  do_install
}

do_install() {
  check_machine
  os_release
  WORK="$(mktemp -d)"
  STAGED="$CAPRI_HOME/app.new"
  trap 'rm -rf -- "$WORK" "$STAGED"' EXIT
  export NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
  if [[ -d "$CAPRI_HOME/app" ]]; then check_space "$CAPRI_HOME" update; else check_space "$CAPRI_HOME" install; fi
  install_system_packages

  # Node first: it parses the GitHub responses below.
  install_node 24.22.3

  local tag tarball sumurl manifest_url base archive version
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
    read -r tag tarball sumurl manifest_url <<<"$(resolve_release)" || die "Could not read Capri releases from GitHub."
    [[ "$sumurl" != - ]] || die "Release $tag has no checksum file; refusing to install it."
    if ((UPDATE_ONLY)) && [[ "$tag" == "$(conf_get "$CAPRI_HOME/update.conf" installed)" ]]; then
      say "Capri $tag is already the newest release."
      return 0
    fi
    archive="$WORK/$(basename -- "$tarball")"
    version="$(archive_version "$archive")" || die "Unexpected archive name in $tag."
    say "Downloading Capri $version ($tag)"
    download "$tarball" "$archive"
    download "$sumurl" "$archive.sha256"
    verify_sha256 "$archive" "$(sha_from_file "$archive.sha256")"
    base="${tarball%/*}"
    [[ "$manifest_url" != - ]] && download "$manifest_url" "$WORK/manifest.json"
  fi

  local app="$CAPRI_HOME/app" staged="$STAGED"
  rm -rf -- "$staged"
  mkdir -p -- "$staged"
  tar -xzf "$archive" -C "$staged" --strip-components=1
  [[ -f "$staged/package.json" && -f "$staged/start-capri.sh" ]] || die "The archive does not look like a Capri Linux build."
  local required
  required="$(<"$staged/.node-version")"
  install_node "$required"

  say "Installing Capri's dependencies (this takes a few minutes)"
  (cd -- "$staged" && PATH="$(dirname -- "$NODE"):$PATH" "$NODE" "$(dirname -- "$NODE")/../lib/node_modules/npm/bin/npm-cli.js" ci --no-audit --no-fund --loglevel=error) ||
    die "npm ci failed. Re-run with: cd $staged && npm ci --foreground-scripts --loglevel verbose"
  (cd -- "$staged" && "$NODE" node_modules/electron/install.js) || die "Electron download failed. Check your connection and run the installer again."

  # Close Capri only now, so it stays usable while the update downloads.
  stop_capri "$app"
  preserve_profile "$app" "$staged"
  install_characters "$staged" "$WORK/manifest.json" "$base"
  if [[ -d "$app" ]]; then
    rm -rf -- "$CAPRI_HOME/app.previous"
    mv -- "$app" "$CAPRI_HOME/app.previous"
  fi
  mv -- "$staged" "$app"
  apparmor_profile "$app/node_modules/electron/dist/electron"
  install_llama
  write_launcher
  local installed="$tag"
  [[ -n "$ARCHIVE" ]] && installed="v$version"
  conf_set "$CAPRI_HOME/update.conf" installed "$installed"
  if ((PRERELEASE)); then conf_set "$CAPRI_HOME/update.conf" channel prerelease; else conf_set "$CAPRI_HOME/update.conf" channel stable; fi
  conf_set "$CAPRI_HOME/update.conf" llama "$LLAMA"
  save_installer "$installed"
  choose_auto_update
  write_updater_json

  if ((MODELS)); then
    if [[ -n "${LLAMA_SERVER:-}" ]]; then
      say "Downloading local models (several GB)"
      (cd -- "$app" && CAPRI_LLAMA_PATH="$LLAMA_SERVER" LD_LIBRARY_PATH="$(dirname -- "$LLAMA_SERVER")" \
        "$NODE" packages/runtime/bin/capri.mjs models) || warn "Model download failed; Capri can retry from Settings."
    else
      warn "No llama-server, so local models were not downloaded."
    fi
  fi

  say "Capri $version is installed in $app"
  [[ -d "$CAPRI_HOME/app.previous" ]] && say "The previous version is kept in $CAPRI_HOME/app.previous until the next update."
  if ((LAUNCH)) && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    say "Starting Capri"
    setsid "$BIN_DIR/capri" >/dev/null 2>&1 </dev/null &
  fi
}

do_uninstall() {
  local desktop home
  home="$(readlink -f -- "$CAPRI_HOME" 2>/dev/null || echo "$CAPRI_HOME")"
  stop_capri "$home/app"
  stop_capri "$home/app.previous"
  desktop="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  (set_auto_update off) >/dev/null 2>&1 || true
  rm -f -- "$BIN_DIR/capri" "$APPS_DIR/capri.desktop" "$desktop/capri.desktop"
  remove_from_path
  if [[ -f "$APPARMOR_PROFILE" ]] && can_sudo; then
    sudo apparmor_parser -R "$APPARMOR_PROFILE" 2>/dev/null || true
    sudo rm -f -- "$APPARMOR_PROFILE"
  fi
  if [[ -d "$CAPRI_HOME" ]]; then
    if confirm "Delete $CAPRI_HOME, including your Capri profile, memory and models?"; then
      rm -rf -- "$home"
      [[ -L "$CAPRI_HOME" ]] && rm -f -- "$CAPRI_HOME"
      say "Capri removed."
    else
      say "Removed the launchers. Your files are still in $CAPRI_HOME."
    fi
  fi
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
