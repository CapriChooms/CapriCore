#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Tests for install-capri.sh. Run: bash scripts/install/tests/install-capri.test.sh
set -uo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname -- "$HERE")"
# shellcheck source=../install-capri.sh
source "$ROOT/install-capri.sh"
set +e

PASS=0 FAIL=0
TEST_TEMP="$(mktemp -d)"
trap 'rm -rf -- "$TEST_TEMP"' EXIT
tmp() { mktemp -d "$TEST_TEMP/case.XXXXXX"; }
check() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$expected" == "$actual" ]]; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$name" "$expected" "$actual"
  fi
}
ok() { check "$1" 0 "$2"; }
notok() { [[ "$2" != 0 ]] && check "$1" x x || check "$1" "nonzero" "$2"; }

# --- distro_family: every distribution the instructions cover, plus fallbacks
check "ubuntu" debian "$(distro_family ubuntu debian)"
check "pop" debian "$(distro_family pop 'ubuntu debian')"
check "mint" debian "$(distro_family linuxmint 'ubuntu debian')"
check "fedora" fedora "$(distro_family fedora '')"
check "nobara" fedora "$(distro_family nobara 'fedora')"
check "cachyos" arch "$(distro_family cachyos arch)"
check "steamos" steamos "$(distro_family steamos arch)"
check "steamos beats ostree" steamos "$(distro_family steamos arch 1)"
check "bazzite (ostree)" immutable "$(distro_family bazzite fedora 1)"
check "unknown id, like debian" debian "$(distro_family someos 'debian')"
check "unknown id, like rhel" fedora "$(distro_family someos 'rhel centos')"
check "unknown id, like arch" arch "$(distro_family someos 'arch')"
check "nothing known" unknown "$(distro_family gentoo '')"
check "case-insensitive" fedora "$(distro_family Fedora '')"
check "like-word boundary" unknown "$(distro_family x 'archlike')"

# --- package_for / install_command
check "debian gtk t64" libgtk-3-0t64 "$(package_for debian libgtk-3.so.0 1)"
check "debian gtk old" libgtk-3-0 "$(package_for debian libgtk-3.so.0 0)"
check "debian alsa t64" libasound2t64 "$(package_for debian libasound.so.2 1)"
check "fedora gbm" mesa-libgbm "$(package_for fedora libgbm.so.1)"
check "arch xss" libxss "$(package_for arch libXss.so.1)"
check "espeak everywhere" "espeak-ng espeak-ng espeak-ng" "$(package_for debian espeak-ng) $(package_for fedora espeak-ng) $(package_for arch espeak-ng)"
package_for steamos libnss3.so >/dev/null; notok "no packages on steamos" $?
package_for debian libfoo.so >/dev/null; notok "unknown library" $?
check "window tools debian" "wmctrl x11-utils libgtk-3-bin" "$(package_for debian wmctrl) $(package_for debian xprop) $(package_for debian gtk-launch)"
check "window tools fedora" "wmctrl xprop gtk3" "$(package_for fedora wmctrl) $(package_for fedora xprop) $(package_for fedora gtk-launch)"
check "window tools arch" "wmctrl xorg-xprop gtk3" "$(package_for arch wmctrl) $(package_for arch xprop) $(package_for arch gtk-launch)"
wt="$(mktemp -d)"
tool() { : > "$wt/$1"; chmod +x "$wt/$1"; }
check "all window tools missing" "wmctrl x11-utils libgtk-3-bin" "$(missing_window_tools debian "$wt" | paste -sd ' ')"
tool xprop; tool gtk-launch
check "only wmctrl missing" "wmctrl" "$(missing_window_tools debian "$wt")"
tool wmctrl
check "no window tools missing" "" "$(missing_window_tools debian "$wt")"
chmod -x "$wt/wmctrl"
check "a non-executable tool counts as missing" "wmctrl" "$(missing_window_tools debian "$wt")"
check "no window tool packages on steamos" "" "$(missing_window_tools steamos "$wt")"
rm -rf "$wt"
check "apt" "apt-get install -y" "$(install_command debian)"
check "dnf" "dnf install -y" "$(install_command fedora)"
check "pacman" "pacman -S --needed --noconfirm" "$(install_command arch)"
install_command steamos >/dev/null; notok "no installer for steamos" $?

# --- version_at_least
version_at_least 24.23.0 24.22.3; ok "newer minor" $?
version_at_least v24.22.3 24.22.3; ok "equal with v" $?
version_at_least 24.22.10 24.22.9; ok "numeric not lexical" $?
version_at_least 24.9.0 24.22.3; notok "older minor" $?
version_at_least 22.22.1 24.22.3; notok "older major" $?
version_at_least 25.0.0 24.22.3; ok "newer major" $?
version_at_least 24.08.0 24.8.0; ok "leading zero is decimal" $?

# --- archive_version
check "archive version" 1.4.0 "$(archive_version /x/Capri-1.4.0-linux-x86_64.tar.gz)"
check "prerelease version" 1.4.0-rc.1 "$(archive_version Capri-1.4.0-rc.1-linux-x86_64.tar.gz)"
archive_version Capri-1.4.0-macOS-arm64.zip >/dev/null; notok "mac zip is not linux" $?
archive_version evil.tar.gz >/dev/null; notok "random name" $?

# --- sha_from_file
d="$(tmp)"
printf 'ABCDEF%058d  Capri-1.4.0-linux-x86_64.tar.gz\n' 0 >"$d/a.sha256"
check "sha lowercased" "abcdef$(printf '%058d' 0)" "$(sha_from_file "$d/a.sha256")"
printf '%064d *file\n' 7 >"$d/b.sha256"
check "binary-mode line" "$(printf '%064d' 7)" "$(sha_from_file "$d/b.sha256")"
printf 'not-a-digest file\n' >"$d/c.sha256"
sha_from_file "$d/c.sha256" >/dev/null; notok "bad digest" $?
: >"$d/empty.sha256"
sha_from_file "$d/empty.sha256" >/dev/null; notok "empty file" $?

# --- verify_sha256 dies on mismatch, passes on match
printf 'hello' >"$d/f"
good="$(sha256sum "$d/f" | cut -d' ' -f1)"
(verify_sha256 "$d/f" "$good"); ok "checksum match" $?
(verify_sha256 "$d/f" "$(printf '%064d' 0)") 2>/dev/null; notok "checksum mismatch dies" $?
(verify_sha256 "$d/f" "$(tr "[:lower:]" "[:upper:]" <<<"$good")"); ok "uppercase expected digest" $?


# --- profile transfer, configuration and desktop entry
old="$(tmp)" new="$(tmp)"
mkdir -p "$old/data/memory" "$old/.runtime/models" "$old/config/sub" "$old/Characters/Capri" "$old/node_modules/x" "$old/logs" "$new/config"
printf 'mem\n' >"$old/data/memory/m.json"
printf 'model\n' >"$old/.runtime/models/m.gguf"
printf '{"local":1}\n' >"$old/config/core.local.json"
printf 'old-shipped\n' >"$old/config/core.json"
printf 'nested\n' >"$old/config/sub/extra.local.json"
printf 'upstream\n' >"$new/config/core.json"
transfer_profile copy "$old" "$new"; ok "the legacy profile is copied" $?
copy_profile_config "$old" "$new"; ok "local overrides are copied" $?
check "legacy memory remains in place" mem "$(cat "$old/data/memory/m.json")"
check "data kept" mem "$(cat "$new/data/memory/m.json")"
check "models kept" model "$(cat "$new/.runtime/models/m.gguf")"
check "local config kept" '{"local":1}' "$(cat "$new/config/core.local.json")"
check "nested config kept" nested "$(cat "$new/config/sub/extra.local.json")"
check "shipped config not overwritten" upstream "$(cat "$new/config/core.json")"
check "old modules not copied" no "$([[ -e "$new/node_modules" ]] && echo yes || echo no)"
collision="$(tmp)"
mkdir "$collision/data"
transfer_profile move "$old" "$collision"; notok "mutable directory collision is refused" $?
check "collision leaves source data intact" mem "$(cat "$old/data/memory/m.json")"

entry="$(desktop_entry '/home/A B/.local/bin/capri' /x/icon.png)"
check "desktop Exec is quoted" 'Exec="/home/A B/.local/bin/capri"' "$(grep ^Exec= <<<"$entry")"
check "desktop escaped field code" '"/home/A%%B/capri"' "$(desktop_exec_path '/home/A%B/capri')"
check "desktop Icon" "Icon=/x/icon.png" "$(grep ^Icon= <<<"$entry")"
check "desktop matches released WM class" "StartupWMClass=capricore" "$(grep ^StartupWMClass= <<<"$entry")"
desktop_exec_path $'/a/b\nc' >/dev/null; notok "desktop command rejects newlines" $?

# --- flags and release selection
(parse_args --bogus) 2>/dev/null; notok "unknown option rejected" $?
(parse_args --version) 2>/dev/null; notok "--version needs a value" $?
check "options parsed" "v1.4.0 0 1 0 1 0 install" "$(
  parse_args --version v1.4.0 --no-llama --with-models --no-launch --yes --no-system-packages
  echo "$TAG $LLAMA $MODELS $LAUNCH $ASSUME_YES $SYSTEM_PACKAGES $ACTION"
)"
check "migration argument handles spaces" '/home/user/Capri old' "$(parse_args --migrate-from '/home/user/Capri old'; echo "$MIGRATE_FROM")"
check "rollback action" rollback "$(parse_args --rollback; echo "$ACTION")"
check "purge is opt-in" 'uninstall 0' "$(parse_args --uninstall; echo "$ACTION $PURGE_DATA")"
check "purge action" 'uninstall 1' "$(parse_args --uninstall --purge-data; echo "$ACTION $PURGE_DATA")"
(main --purge-data --yes) >/dev/null 2>&1; notok "purge requires uninstall" $?

# --- space probe must reject a shortfall without creating the requested directory
(check_space "$d/not/yet/there" 999999999999) 2>"$d/space"
notok "too little space refused" $?
check "space error names the shortfall" yes "$(grep -q 'Not enough free space' "$d/space" && echo yes || echo no)"
check "failed check creates nothing" no "$([[ -e "$d/not" ]] && echo yes || echo no)"
(check_space "$d/not/yet/there" 1); ok "nearest existing folder provides free space" $?
check "passing check creates nothing" no "$([[ -e "$d/not" ]] && echo yes || echo no)"

# --- PATH has a single escaped entry and removes only that entry
p="$(tmp)"
printf 'alias ll="ls -l"\n' >"$p/.profile"
(
  HOME="$p" BIN_DIR="$p/A B's/bin"; add_to_path; add_to_path
  PATH=''
  . "$HOME/.profile"
  printf '%s\n' "$PATH"
) >"$p/resolved"
check "PATH written once" 1 "$(grep -c 'CapriCore installer:' "$p/.profile")"
check "profile path with spaces and apostrophe is executable shell" "$p/A B's/bin:" "$(cat "$p/resolved")"
(HOME="$p" BIN_DIR="$p/A B's/bin"; remove_from_path)
check "profile user line kept" 'alias ll="ls -l"' "$(cat "$p/.profile")"

if command -v node >/dev/null; then
  NODE="$(command -v node)"
  CAPRI_REPO=CapriChooms/CapriCore
  rel='[{"tag_name":"v3-draft","draft":true,"assets":[{"name":"Capri-3-linux-x86_64.tar.gz","browser_download_url":"d"}]},
    {"tag_name":"v1.9","draft":false,"assets":[
      {"name":"Capri-1.9-linux-x86_64.tar.gz","browser_download_url":"u"},
      {"name":"Capri-1.9-linux-x86_64.tar.gz.sha256","browser_download_url":"s"},
      {"name":"BUILD_MANIFEST.json","browser_download_url":"m"}]}]'
  fetch_text() { printf '%s' "$rel"; }
  base="https://github.com/$CAPRI_REPO/releases/download/v1.9"
  check "API file names produce official URLs without following metadata URLs" \
    "v1.9 $base/Capri-1.9-linux-x86_64.tar.gz $base/Capri-1.9-linux-x86_64.tar.gz.sha256 $base/BUILD_MANIFEST.json" "$(resolve_release)"
  rel='{"tag_name":"v0","draft":false,"assets":[{"name":"CapriSetup.exe","browser_download_url":"u"}]}'
  resolve_api_release >/dev/null 2>&1; notok "API release without Linux build" $?
  rel='[{"tag_name":"v2.0.0-rc.1","prerelease":true,"assets":[{"name":"Capri-2.0.0-rc.1-linux-x86_64.tar.gz"}]}]'
  base="https://github.com/$CAPRI_REPO/releases/download/v2.0.0-rc.1"
  check "prereleases still resolve through the API" \
    "v2.0.0-rc.1 $base/Capri-2.0.0-rc.1-linux-x86_64.tar.gz - -" "$(PRERELEASE=1 resolve_release)"

  fetch_text() { return 22; }
  redirect_location="https://github.com/$CAPRI_REPO/releases/tag/v1.4.0"
  github_latest_location() {
    [[ "$1" == "https://github.com/$CAPRI_REPO/releases/latest" ]] || return 1
    printf '%s\n' "$redirect_location"
  }
  base="https://github.com/$CAPRI_REPO/releases/download/v1.4.0"
  expected="v1.4.0 $base/Capri-1.4.0-linux-x86_64.tar.gz $base/Capri-1.4.0-linux-x86_64.tar.gz.sha256 $base/BUILD_MANIFEST.json"
  check "explicit stable release survives API HTTP 403" "$expected" "$(TAG=v1.4.0 resolve_release 2>/dev/null)"
  check "stable latest survives API HTTP 403" "$expected" "$(resolve_release 2>/dev/null)"
  check "relative verified latest redirect accepted" "$expected" \
    "$(redirect_location="/$CAPRI_REPO/releases/tag/v1.4.0" resolve_release 2>/dev/null)"
  redirect_location="https://outside.example/$CAPRI_REPO/releases/tag/v1.4.0" resolve_release >/dev/null 2>&1
  notok "external redirect cannot select a release" $?
  redirect_location='https://github.com/Other/Project/releases/tag/v1.4.0' resolve_release >/dev/null 2>&1
  notok "neighboring GitHub repository cannot select a release" $?
  redirect_location="https://github.com/$CAPRI_REPO/releases/tag/v1.4.0?spoof=1" resolve_release >/dev/null 2>&1
  notok "noncanonical redirect tag rejected" $?
  redirect_location="https://github.com/$CAPRI_REPO/releases/tag/v1.4.0-rc.1" resolve_release >/dev/null 2>&1
  notok "prerelease tag cannot be selected by stable fallback" $?
  CAPRI_REPO='capri/../../Other/Repo' TAG=v1.4.0 resolve_release >/dev/null 2>&1
  notok "malformed repository rejected" $?
  PRERELEASE=1 resolve_release >/dev/null 2>&1; notok "preview mode refuses stable fallback" $?
  TAG=v1.4.0-rc.1 resolve_release >/dev/null 2>&1; notok "explicit prerelease refuses stable fallback" $?
  unset -f fetch_text github_latest_location

  rel='[{"draft":false,"assets":[
    {"name":"llama-b1-bin-ubuntu-vulkan-x64.tar.gz","browser_download_url":"v","digest":"sha256:abc"},
    {"name":"llama-b1-bin-ubuntu-x64.tar.gz","browser_download_url":"c"}]}]'
  check "CPU asset selected" "llama-b1-bin-ubuntu-x64.tar.gz c -" "$(pick_llama_asset cpu <<<"$rel")"
  check "Vulkan asset and digest selected" "llama-b1-bin-ubuntu-vulkan-x64.tar.gz v abc" "$(pick_llama_asset vulkan <<<"$rel")"
fi

# --- fallback's optional release metadata, including a rejected HTTP 403
(
  curl() {
    while (($#)); do
      if [[ "$1" == -o ]]; then printf '%s\n' 'arbitrary HTTP body' >"$2"; shift; fi
      shift
    done
    printf '%s' "$http"
  }
  url='https://github.com/CapriChooms/CapriCore/releases/download/v1.0.0/BUILD_MANIFEST.json'
  http=404 download_manifest "$url" "$d/missing.json" >/dev/null && [[ ! -e "$d/missing.json" ]]
)
ok "older release manifest HTTP 404 is optional and its response is discarded" $?
(
  curl() { printf '403'; }
  download_manifest 'https://github.com/CapriChooms/CapriCore/releases/download/v1.4.0/BUILD_MANIFEST.json' "$d/forbidden.json" >/dev/null 2>&1
)
notok "a forbidden manifest is not mistaken for a missing one" $?

# --- synthetic release lifecycle. npm, Electron, system packages and downloads are stubs.
if command -v node >/dev/null && command -v tar >/dev/null; then
  e="$(tmp)"
  fixture_node="$(command -v node)"
  make_archive() {
    local version="$1" prefix="Capri-$1-linux-x86_64" src="$e/Capri-$1-linux-x86_64"
    mkdir -p "$src/config" "$src/node_modules/electron" "$src/packages/runtime/bin"
    printf '{\n  "name": "capri",\n  "version": "%s"\n}\n' "$version" >"$src/package.json"
    printf '#!/usr/bin/env bash\necho started "$@"\n' >"$src/start-capri.sh"
    printf '24.0.0\n' >"$src/.node-version"
    printf 'v%s\n' "$version" >"$src/.capri-linux-release"
    printf 'shipped %s\n' "$version" >"$src/config/core.json"
    printf 'require("fs").writeFileSync("electron-installed","1")\n' >"$src/node_modules/electron/install.js"
    printf 'console.log("stop invoked");\n' >"$src/packages/runtime/bin/capri.mjs"
    (cd "$e" && tar -czf "$prefix.tar.gz" "$prefix" &&
      sha256sum "$prefix.tar.gz" >"$prefix.tar.gz.sha256")
  }
  make_archive 9.9.9
  make_archive 9.9.10
  printf 'pack\n' >"$e/capri-1.0.0.tar.gz"
  pack_sha="$(sha256sum "$e/capri-1.0.0.tar.gz" | cut -d' ' -f1)"
  printf '{"characterArtifacts":[{"file":"capri-1.0.0.tar.gz","sha256":"%s"}]}\n' "$pack_sha" >"$e/BUILD_MANIFEST.json"

  legacy="$e/Capri-9.9.9-linux-x86_64"
  mkdir -p "$legacy/data/models" "$legacy/Characters/Capri"
  printf 'old-memory\n' >"$legacy/data/profile.json"
  printf 'existing-model\n' >"$legacy/data/models/weights.gguf"
  printf 'legacy settings\n' >"$legacy/config/core.local.json"
  printf 'character\n' >"$legacy/Characters/Capri/pack.json"
  home="$e/home"
  managed="$home/managed"
  app="$managed/app"
  mkdir -p "$home/Desktop"

  fixture_run() (
    set -Eeuo pipefail
    HOME="$home" CAPRI_HOME="${FIXTURE_HOME:-$managed}" BIN_DIR="$home/Bin Folder" APPS_DIR="$home/apps"
    check_machine() { :; }
    os_release() { FAMILY=debian; }
    apparmor_profile() { :; }
    desktop_directory() { printf '%s\n' "$HOME/Desktop"; }
    if [[ -n "${FALLBACK_MODE:-}" ]]; then
      fetch_text() { return 22; }
      github_latest_location() { printf '%s\n' 'https://github.com/CapriChooms/CapriCore/releases/tag/v9.9.9'; }
      download() {
        local origin='https://github.com/CapriChooms/CapriCore/releases/download/v9.9.9/'
        [[ "$1" == "$origin"* ]] || return 1
        case "${1#"$origin"}" in
          Capri-9.9.9-linux-x86_64.tar.gz) cp -- "$v1" "$2" ;;
          Capri-9.9.9-linux-x86_64.tar.gz.sha256)
            if [[ "$FALLBACK_MODE" == checksum-bad ]]; then printf '%064d\n' 0 >"$2"; else cp -- "$v1.sha256" "$2"; fi ;;
          capri-1.0.0.tar.gz)
            if [[ "$FALLBACK_MODE" == pack-bad ]]; then printf '%s\n' 'wrong bytes' >"$2"; else cp -- "$e/capri-1.0.0.tar.gz" "$2"; fi ;;
          *) return 1 ;;
        esac
      }
      download_manifest() { cp -- "$e/BUILD_MANIFEST.json" "$2"; }
    else
      download() { echo "unexpected network request: $1" >&2; return 1; }
    fi
    if ! command -v flock >/dev/null; then flock() { :; }; fi
    install_node() {
      local npm="$CAPRI_HOME/node/lib/node_modules/npm/bin"
      NODE="$CAPRI_HOME/node/bin/node"
      mkdir -p "$npm" "$(dirname -- "$NODE")"
      printf '#!/usr/bin/env bash\nexec %q "$@"\n' "$fixture_node" >"$NODE"
      chmod +x "$NODE"
      printf 'require("fs").writeFileSync("npm-ci-ran", process.argv.slice(2).join(" "))\n' >"$npm/npm-cli.js"
    }
    if [[ "${FAIL_LAUNCHER:-0}" == 1 ]]; then write_launcher() { die "Interrupted launcher replacement."; }; fi
    if [[ "${FAIL_LLAMA:-0}" == 1 ]]; then install_llama() { return 1; }; fi
    main --no-system-packages --no-launch "$@"
  )
  v1="$e/Capri-9.9.9-linux-x86_64.tar.gz"
  v2="$e/Capri-9.9.10-linux-x86_64.tar.gz"
  extracted="$e/Capri desktop install"
  cp -a -- "$legacy" "$extracted"
  fixture_run --archive "$v2" --update-directory "$extracted" --no-llama >"$e/extracted.log" 2>&1
  ok "updates a packaged release in the same folder" $?
  check "extracted release code swapped" 'shipped 9.9.10' "$(cat "$extracted/config/core.json" 2>/dev/null)"
  check "extracted release profile retained" old-memory "$(cat "$extracted/data/profile.json" 2>/dev/null)"
  check "extracted release model retained" existing-model "$(cat "$extracted/data/models/weights.gguf" 2>/dev/null)"
  check "extracted release settings retained" 'legacy settings' "$(cat "$extracted/config/core.local.json" 2>/dev/null)"
  check "in-place update leaves existing shortcuts alone" no "$([[ -e "$home/Bin Folder/capri" ]] && echo yes || echo no)"
  mkdir "$extracted/.git"
  fixture_run --archive "$v1" --update-directory "$extracted" --no-llama >/dev/null 2>&1
  notok "in-place update rejects a source checkout" $?
  check "source checkout code untouched" 'shipped 9.9.10' "$(cat "$extracted/config/core.json" 2>/dev/null)"
  FAIL_LLAMA=1 fixture_run --archive "$v1" --migrate-from "$legacy" >"$e/install.log" 2>&1
  ok "fresh install + migration succeeds with llama unavailable" $?
  if [[ ! -f "$app/package.json" ]]; then cat "$e/install.log"; fi
  check "llama failure names API fallback" yes "$(grep -q 'Configure an API model' "$e/install.log" && echo yes || echo no)"
  check "original migration source remains intact" old-memory "$(cat "$legacy/data/profile.json" 2>/dev/null)"
  check "legacy conversation imported" old-memory "$(cat "$app/data/profile.json" 2>/dev/null)"
  check "existing model imported" existing-model "$(cat "$app/data/models/weights.gguf" 2>/dev/null)"
  check "profile character pack preserved" character "$(cat "$app/Characters/Capri/pack.json" 2>/dev/null)"
  check "existing settings imported" 'legacy settings' "$(cat "$app/config/core.local.json" 2>/dev/null)"
  check "npm ci ran" "ci --no-audit --no-fund --loglevel=error" "$(cat "$app/npm-ci-ran" 2>/dev/null)"
  check "Electron preparation ran" 1 "$(cat "$app/electron-installed" 2>/dev/null)"
  check "manifest pack installed" pack "$(cat "$app/character-artifacts/capri-1.0.0.tar.gz" 2>/dev/null)"
  check "desktop command is quoted" "Exec=\"$home/Bin Folder/capri\"" "$(grep '^Exec=' "$home/apps/capri.desktop" 2>/dev/null)"
  check "launcher runs shipped top-level entry" 'started --x' "$(bash "$home/Bin Folder/capri" --x 2>&1)"
  for flag in help --help -h; do
    check "launcher sends $flag to the command line, not the desktop" 'stop invoked' "$(bash "$home/Bin Folder/capri" "$flag" 2>&1)"
  done
  check "managed receipt created" yes "$([[ -f "$managed/$RECEIPT" ]] && echo yes || echo no)"
  fixture_run --migrate-from "$legacy" --archive "$v1" >/dev/null 2>&1
  notok "cannot import over the current profile" $?

  printf 'current-memory\n' >"$app/data/profile.json"
  printf 'current settings\n' >"$app/config/core.local.json"
  before_inode="$(stat -c '%i' "$app/data/models/weights.gguf" 2>/dev/null)"
  fixture_run --archive "$v2" --no-llama >"$e/update.log" 2>&1
  ok "update succeeds" $?
  if [[ -f "$e/update.log" ]] && ! grep -q 'is installed' "$e/update.log"; then cat "$e/update.log"; fi
  check "new release active" 9.9.10 "$(app_version "$app" 2>/dev/null)"
  check "previous app kept" 9.9.9 "$(app_version "$managed/app.previous" 2>/dev/null)"
  check "model inode did not change during update" "$before_inode" "$(stat -c '%i' "$app/data/models/weights.gguf" 2>/dev/null)"
  check "no duplicate private profile in backup" no "$([[ -e "$managed/app.previous/data" ]] && echo yes || echo no)"
  check "installer status shows active version" yes "$(fixture_run --status | grep 'Installed version: 9.9.10' >/dev/null && echo yes || echo no)"

  FAIL_LAUNCHER=1 fixture_run --archive "$v1" --no-llama >"$e/failed.log" 2>&1
  notok "activation error is surfaced" $?
  check "failed update restores active version" 9.9.10 "$(app_version "$app" 2>/dev/null)"
  check "failed update preserves older rollback app" 9.9.9 "$(app_version "$managed/app.previous" 2>/dev/null)"
  check "failed update restores memory" current-memory "$(cat "$app/data/profile.json" 2>/dev/null)"
  check "transaction marker cleared after recovery" no "$([[ -e "$managed/.pending" ]] && echo yes || echo no)"

  fixture_run --rollback >"$e/rollback.log" 2>&1
  ok "rollback succeeds" $?
  if ! grep -q 'Restored CapriCore' "$e/rollback.log"; then cat "$e/rollback.log"; fi
  check "rollback uses earlier app" 9.9.9 "$(app_version "$app" 2>/dev/null)"
  check "rollback keeps latest conversation" current-memory "$(cat "$app/data/profile.json" 2>/dev/null)"
  check "rollback keeps latest settings" 'current settings' "$(cat "$app/config/core.local.json" 2>/dev/null)"

  if command -v flock >/dev/null; then
    (
      exec 8>>"$managed/.lock"
      flock -n 8
      fixture_run --archive "$v2" --no-llama
    ) >"$e/concurrent.log" 2>&1
    notok "second install refused while lock is held" $?
    check "concurrency error is actionable" yes "$(grep -q 'Another CapriCore installer' "$e/concurrent.log" && echo yes || echo no)"
  else
    printf '%s\n' 'SKIP actual concurrent lock (flock unavailable)'
  fi

  fixture_run --uninstall --yes >"$e/uninstall.log" 2>&1
  ok "uninstall succeeds without purging data even with --yes" $?
  check "uninstall retains latest memory" current-memory "$(cat "$managed/profile/data/profile.json" 2>/dev/null)"
  check "uninstall retains model weights" existing-model "$(cat "$managed/profile/data/models/weights.gguf" 2>/dev/null)"
  check "uninstall removes app and managed launchers" no "$([[ -e "$app" || -e "$home/Bin Folder/capri" || -e "$home/apps/capri.desktop" ]] && echo yes || echo no)"
  fixture_run --archive "$v2" --no-llama >"$e/reinstall.log" 2>&1
  ok "reinstall restores retained profile" $?
  check "reinstalled profile has latest memory" current-memory "$(cat "$app/data/profile.json" 2>/dev/null)"
  fixture_run --uninstall --purge-data --yes >"$e/purge.log" 2>&1
  ok "explicit purge succeeds" $?
  check "purge removes retained profile" no "$([[ -e "$managed/profile" ]] && echo yes || echo no)"

  foreign="$e/not-capri"
  mkdir -p "$foreign"
  printf 'important\n' >"$foreign/user-file"
  FIXTURE_HOME="$foreign" fixture_run --uninstall --purge-data --yes >"$e/foreign.log" 2>&1
  notok "uninstall refuses an unowned destination" $?
  check "foreign directory survives" important "$(cat "$foreign/user-file" 2>/dev/null)"
  FIXTURE_HOME="$foreign" fixture_run --archive "$v1" --no-llama >/dev/null 2>&1
  notok "install refuses a nonempty unowned destination" $?
  check "foreign destination was not given a lock or receipt" no "$([[ -e "$foreign/.lock" || -e "$foreign/$RECEIPT" ]] && echo yes || echo no)"

  fallback_home="$e/fallback"
  FALLBACK_MODE=checksum-bad FIXTURE_HOME="$fallback_home" fixture_run --version v9.9.9 --no-llama >"$e/fallback-sum.log" 2>&1
  notok "direct stable fallback rejects incorrect archive checksum" $?
  check "archive checksum error surfaced" yes "$(grep -q 'Checksum mismatch for Capri-9.9.9-linux-x86_64.tar.gz' "$e/fallback-sum.log" && echo yes || echo no)"
  FALLBACK_MODE=pack-bad FIXTURE_HOME="$fallback_home" fixture_run --version v9.9.9 --no-llama >"$e/fallback-pack.log" 2>&1
  notok "direct stable fallback rejects corrupted character pack" $?
  check "character checksum error surfaced" yes "$(grep -q 'Checksum mismatch for capri-1.0.0.tar.gz' "$e/fallback-pack.log" && echo yes || echo no)"
  FALLBACK_MODE=valid FIXTURE_HOME="$fallback_home" fixture_run --no-llama >"$e/fallback-ok.log" 2>&1
  ok "latest fallback installs a matching verified release" $?
  check "latest fallback installed verified pack" pack "$(cat "$fallback_home/app/character-artifacts/capri-1.0.0.tar.gz" 2>/dev/null)"
fi

# --- private marker ownership and native Wayland diagnostics
if [[ "$(uname -s)" == Linux ]] && command -v node >/dev/null; then
  machine="$(tmp)"
  mkdir -p "$machine/data/run" "$machine/packages/runtime/src/host" "$machine/packages/runtime/bin"
  (cd "$machine" && exec sleep 45) &
  unrelated=$!
  printf 'export async function managedProcesses() { return new Map(); }\n' >"$machine/packages/runtime/src/host/processes.mjs"
  printf 'throw new Error("Unrelated processes must not request stop.");\n' >"$machine/packages/runtime/bin/capri.mjs"
  printf '{"pid":%s}\n' "$unrelated" >"$machine/data/run/unrelated.json"
  (NODE="$(command -v node)"; stop_capri "$machine")
  ok "an unrelated process in CapriCore's directory does not trigger a stop" $?
  kill -0 "$unrelated" 2>/dev/null; ok "unrelated same-directory process is alive" $?
  kill "$unrelated" 2>/dev/null || true
  wait "$unrelated" 2>/dev/null || true
fi
(DISPLAY='' WAYLAND_DISPLAY=wayland-0 launch_capri) >"$d/wayland.log" 2>&1
check "native Wayland launch gives clear instructions" yes "$(grep -q 'X11 or XWayland' "$d/wayland.log" && echo yes || echo no)"

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
((FAIL == 0))
