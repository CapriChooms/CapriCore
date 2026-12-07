#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Tests for install-capri.sh and install-capri-macos.sh. Run: bash tests/install-capri.test.sh
set -uo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname -- "$HERE")"
# shellcheck source=../install-capri.sh
source "$ROOT/install-capri.sh"
set +e

PASS=0 FAIL=0
TMP_ROOTS=()
cleanup() { ((${#TMP_ROOTS[@]})) && rm -rf -- "${TMP_ROOTS[@]}"; }
trap cleanup EXIT
tmp() {
  local d
  d="$(mktemp -d)"
  TMP_ROOTS+=("$d")
  echo "$d"
}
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

# --- preserve_profile
old="$(tmp)" new="$(tmp)"
mkdir -p "$old/data/memory" "$old/.runtime/models" "$old/config/sub" "$old/node_modules/x" "$old/logs" "$new/config" "$new/apps"
echo mem >"$old/data/memory/m.json"
echo model >"$old/.runtime/models/m.gguf"
echo '{"local":1}' >"$old/config/core.local.json"
echo old-shipped >"$old/config/core.json"
echo nested >"$old/config/sub/extra.json"
echo stale >"$old/node_modules/x/i.js"
echo upstream >"$new/config/core.json"
mkdir -p "$old/apps" && echo oldapp >"$old/apps/main.mjs"
preserve_profile "$old" "$new"
check "data kept" mem "$(cat "$new/data/memory/m.json")"
check "models kept" model "$(cat "$new/.runtime/models/m.gguf")"
check "local config kept" '{"local":1}' "$(cat "$new/config/core.local.json")"
check "nested config kept" nested "$(cat "$new/config/sub/extra.json")"
check "shipped config not overwritten" upstream "$(cat "$new/config/core.json")"
check "old node_modules not copied" no "$([[ -e "$new/node_modules" ]] && echo yes || echo no)"
check "shipped app dir not touched" no "$([[ -e "$new/apps/main.mjs" ]] && echo yes || echo no)"
check "empty logs dir kept" yes "$([[ -d "$new/logs" ]] && echo yes || echo no)"
preserve_profile "$(tmp)/missing" "$new"; ok "missing old install is a no-op" $?

# --- desktop_entry
entry="$(desktop_entry /home/u/.local/bin/capri /x/icon.png)"
check "desktop Exec" "Exec=/home/u/.local/bin/capri" "$(grep ^Exec= <<<"$entry")"
check "desktop Icon" "Icon=/x/icon.png" "$(grep ^Icon= <<<"$entry")"
check "desktop type" "Type=Application" "$(grep ^Type= <<<"$entry")"

# --- parse_args
(parse_args --bogus) 2>/dev/null; notok "unknown option rejected" $?
(parse_args --version) 2>/dev/null; notok "--version needs a value" $?
(
  parse_args --version v1.4.0 --no-llama --with-models --no-launch --yes --no-system-packages
  echo "$TAG $LLAMA $MODELS $LAUNCH $ASSUME_YES $SYSTEM_PACKAGES $ACTION"
) >"$d/args"
check "options parsed" "v1.4.0 0 1 0 1 0 install" "$(cat "$d/args")"
check "uninstall action" uninstall "$(parse_args --uninstall; echo "$ACTION")"

# --- resolve_release picks the Linux asset, its checksum and manifest (needs node)
if command -v node >/dev/null; then
  NODE="$(command -v node)"
  json='{"tag_name":"v9.9.9","draft":false,"assets":[
    {"name":"Capri-9.9.9-macOS-arm64.zip","browser_download_url":"https://x/mac.zip"},
    {"name":"Capri-9.9.9-linux-x86_64.tar.gz","browser_download_url":"https://x/r/Capri-9.9.9-linux-x86_64.tar.gz"},
    {"name":"Capri-9.9.9-linux-x86_64.tar.gz.sha256","browser_download_url":"https://x/r/sum"},
    {"name":"BUILD_MANIFEST.json","browser_download_url":"https://x/r/BUILD_MANIFEST.json"}]}'
  fetch_text() { printf '%s' "$json"; }
  check "release picked" "v9.9.9 https://x/r/Capri-9.9.9-linux-x86_64.tar.gz https://x/r/sum https://x/r/BUILD_MANIFEST.json" "$(resolve_release)"
  json='[{"tag_name":"v2-draft","draft":true,"assets":[{"name":"Capri-2-linux-x86_64.tar.gz","browser_download_url":"d"}]},
    {"tag_name":"v1.9","draft":false,"assets":[{"name":"Capri-1.9-linux-x86_64.tar.gz","browser_download_url":"u"}]}]'
  check "drafts skipped, missing sum marked" "v1.9 u - -" "$(resolve_release)"
  json='{"tag_name":"v0","draft":false,"assets":[{"name":"CapriSetup.exe","browser_download_url":"u"}]}'
  resolve_release >/dev/null 2>&1; notok "release without Linux build" $?
  unset -f fetch_text
else
  echo "SKIP resolve_release (node not on PATH)"
fi

# --- end to end: install from a local archive with npm, electron and network stubbed
if command -v node >/dev/null && command -v tar >/dev/null; then
  e="$(tmp)"
  src="$e/src/Capri-9.9.9-linux-x86_64"
  mkdir -p "$src/assets/default" "$src/config" "$src/node_modules/electron/dist"
  echo '{"name":"capri"}' >"$src/package.json"
  printf '#!/usr/bin/env bash\necho started "$@"\n' >"$src/start-capri.sh"
  echo "24.0.0" >"$src/.node-version"
  echo shipped >"$src/config/core.json"
  echo 'require("fs").writeFileSync("electron-installed","1")' >"$src/node_modules/electron/install.js"
  (cd "$e/src" && tar -czf "$e/Capri-9.9.9-linux-x86_64.tar.gz" Capri-9.9.9-linux-x86_64)
  (cd "$e" && sha256sum Capri-9.9.9-linux-x86_64.tar.gz >Capri-9.9.9-linux-x86_64.tar.gz.sha256)
  printf 'pack' >"$e/capri-1.0.0.tar.gz"
  pack_sha="$(sha256sum "$e/capri-1.0.0.tar.gz" | cut -d' ' -f1)"
  printf '{"characterArtifacts":[{"file":"capri-1.0.0.tar.gz","sha256":"%s"},{"file":"../evil","sha256":"%s"}]}' "$pack_sha" "$pack_sha" >"$e/BUILD_MANIFEST.json"
  # A previous install with a profile.
  home="$e/home"
  mkdir -p "$home/capri/app/data" "$home/capri/app/config"
  echo profile >"$home/capri/app/data/profile.json"
  echo '{"mine":1}' >"$home/capri/app/config/core.local.json"
  (
    CAPRI_HOME="$home/capri" BIN_DIR="$home/bin" APPS_DIR="$home/apps" HOME="$home"
    SYSTEM_PACKAGES=0 LLAMA=0 LAUNCH=0 ARCHIVE="$e/Capri-9.9.9-linux-x86_64.tar.gz"
    UNIT_DIR="$e/units" TTY=/nonexistent
    systemctl() { echo "systemctl $*" >>"$e/systemctl.log"; }
    # Stubs: this machine, a node with npm, no network.
    check_machine() { :; }
    os_release() { FAMILY=debian; }
    apparmor_profile() { echo "$1" >"$e/apparmor-path"; }
    install_node() { NODE="$(command -v node)"; }
    npm_dir="$e/npmstub/lib/node_modules/npm/bin"
    mkdir -p "$npm_dir" "$e/npmstub/bin"
    echo 'require("fs").writeFileSync("npm-ci-ran", process.argv.slice(2).join(" "))' >"$npm_dir/npm-cli.js"
    ln -sf "$(command -v node)" "$e/npmstub/bin/node" 2>/dev/null || cp "$(command -v node)" "$e/npmstub/bin/node"
    install_node() { NODE="$e/npmstub/bin/node"; }
    download() { echo "network used: $1" >&2; return 1; }
    do_install
  ) >"$e/out" 2>&1
  ok "end-to-end install exit" $?
  app="$e/home/capri/app"
  check "release extracted" shipped "$(cat "$app/config/core.json" 2>/dev/null)"
  check "npm ci ran" "ci --no-audit --no-fund --loglevel=error" "$(cat "$app/npm-ci-ran" 2>/dev/null)"
  check "electron installed" 1 "$(cat "$app/electron-installed" 2>/dev/null)"
  check "profile carried over" profile "$(cat "$app/data/profile.json" 2>/dev/null)"
  check "local settings carried over" '{"mine":1}' "$(cat "$app/config/core.local.json" 2>/dev/null)"
  check "previous version kept" profile "$(cat "$e/home/capri/app.previous/data/profile.json" 2>/dev/null)"
  check "character pack installed" pack "$(cat "$app/character-artifacts/capri-1.0.0.tar.gz" 2>/dev/null)"
  check "path-traversal pack name ignored" no "$([[ -e "$app/evil" || -e "$e/home/capri/evil" ]] && echo yes || echo no)"
  check "apparmor got electron path" "$app/node_modules/electron/dist/electron" "$(cat "$e/apparmor-path" 2>/dev/null)"
  check "launcher runs start-capri" yes "$(grep -q "start-capri.sh" "$e/home/bin/capri" && echo yes || echo no)"
  check "desktop entry written" yes "$(grep -q "^Exec=$e/home/bin/capri" "$e/home/apps/capri.desktop" 2>/dev/null && echo yes || echo no)"
  check "no network in local mode" no "$(grep -q 'network used' "$e/out" && echo yes || echo no)"
  check "launcher works" "started --x" "$(bash "$e/home/bin/capri" --x 2>&1)"
  mkdir -p "$app/packages/runtime/bin"
  echo 'console.log("capri.mjs", process.argv.slice(2).join(" "), process.cwd().endsWith("app"))' >"$app/packages/runtime/bin/capri.mjs"
  echo 'console.log("core.mjs", process.argv.slice(2).join(" "))' >"$app/packages/runtime/bin/core.mjs"
  check "launcher stop goes to capri.mjs in the app folder" "capri.mjs stop true" "$(bash "$e/home/bin/capri" stop 2>&1)"
  check "launcher status" "capri.mjs status true" "$(bash "$e/home/bin/capri" status 2>&1)"
  check "launcher doctor" "capri.mjs doctor true" "$(bash "$e/home/bin/capri" doctor 2>&1)"
  check "launcher chat goes to core.mjs" "core.mjs chat hello there" "$(bash "$e/home/bin/capri" chat hello there 2>&1)"
  check "PATH added to .profile once" 1 "$(grep -c 'added by install-capri.sh' "$e/home/.profile" 2>/dev/null)"
  check "desktop entry WM class" "StartupWMClass=electron" "$(grep ^StartupWMClass= "$e/home/apps/capri.desktop")"
  # Update settings, the saved installer and Capri's updater.json.
  conf="$e/home/capri/update.conf"
  check "installed version recorded" v9.9.9 "$(conf_get "$conf" installed)"
  check "channel recorded" stable "$(conf_get "$conf" channel)"
  check "llama choice recorded" 0 "$(conf_get "$conf" llama)"
  check "no terminal: auto-update off" 0 "$(conf_get "$conf" auto)"
  check "installer saved for updates" yes "$(cmp -s "$ROOT/install-capri.sh" "$e/home/capri/installer/install-capri.sh" && echo yes || echo no)"
  check "saved installer executable" yes "$([[ -x "$e/home/capri/installer/install-capri.sh" ]] && echo yes || echo no)"
  check "updater.json for Capri" "$e/home/bin/capri update --from-app|$e/home/bin/capri auto-update|false" \
    "$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(j.update.join(" ")+"|"+j.autoUpdate.join(" ")+"|"+j.automatic)' "$e/home/capri/updater.json" 2>&1)"
  check "launcher auto-update status runs the saved installer" off "$(bash "$e/home/bin/capri" auto-update status 2>&1)"
  cp "$e/home/capri/installer/install-capri.sh" "$e/saved-installer"
  printf 'echo "$* $CAPRI_HOME $CAPRI_BIN_DIR"\n' >"$e/home/capri/installer/install-capri.sh"
  check "launcher update goes to the saved installer" "--update --background $e/home/capri $e/home/bin" "$(bash "$e/home/bin/capri" update --background 2>&1)"
  check "launcher auto-update passes on/off" "--set-auto-update on $e/home/capri $e/home/bin" "$(bash "$e/home/bin/capri" auto-update on 2>&1)"
  cp "$e/saved-installer" "$e/home/capri/installer/install-capri.sh"
  # An update finds the release it already has and stops before touching anything.
  (
    CAPRI_HOME="$home/capri" BIN_DIR="$home/bin" APPS_DIR="$home/apps" HOME="$home" UNIT_DIR="$e/units"
    check_machine() { :; }
    os_release() { FAMILY=debian; }
    install_node() { NODE="$(command -v node)"; }
    resolve_release() { echo "v9.9.9 https://x/t https://x/s -"; }
    download() { echo "network used: $1" >&2; return 1; }
    stage_release() { echo "staged" >&2; }
    systemctl() { echo "systemctl $*" >>"$e/systemctl.log"; }
    UPDATE_MODE=background
    pids_under() { :; }
    do_update
  ) >"$e/out3" 2>&1
  ok "update with nothing new exits 0" $?
  check "update with nothing new says so" yes "$(grep -q 'already the newest' "$e/out3" && echo yes || echo no)"
  check "update with nothing new downloads nothing" no "$(grep -q 'network used' "$e/out3" && echo yes || echo no)"
  # Corrupt archive is refused before anything changes.
  echo tampered >>"$e/Capri-9.9.9-linux-x86_64.tar.gz"
  (
    CAPRI_HOME="$home/capri" BIN_DIR="$home/bin" APPS_DIR="$home/apps" HOME="$home"
    SYSTEM_PACKAGES=0 LLAMA=0 LAUNCH=0 ARCHIVE="$e/Capri-9.9.9-linux-x86_64.tar.gz"
    check_machine() { :; }
    os_release() { FAMILY=debian; }
    install_node() { NODE="$(command -v node)"; }
    do_install
  ) >"$e/out2" 2>&1
  notok "tampered archive refused" $?
  check "tamper message" yes "$(grep -q 'Checksum mismatch' "$e/out2" && echo yes || echo no)"
  check "install untouched after refusal" profile "$(cat "$app/data/profile.json" 2>/dev/null)"
else
  echo "SKIP end-to-end (node or tar missing)"
fi

# --- check_machine refuses root and non-x86 (run in subshells with stubbed uname)
(uname() { [[ "$1" == -s ]] && echo Linux || echo aarch64; }; check_machine) 2>"$d/arm"
notok "arm refused" $?
check "arm message" yes "$(grep -q 'x86-64 only' "$d/arm" && echo yes || echo no)"
(uname() { [[ "$1" == -s ]] && echo Darwin || echo arm64; }; check_machine) 2>"$d/mac"
notok "mac refused by linux installer" $?

# --- space_needed_kb / check_space
check "space for a new install" $((5 * 1024 * 1024 / 2)) "$(space_needed_kb install)"
check "space for an update" $((4 * 1024 * 1024)) "$(space_needed_kb update)"
(space_needed_kb() { echo 999999999999; }; check_space "$d" install) 2>"$d/space"
notok "too little space refused" $?
check "space message" yes "$(grep -q 'Not enough free space' "$d/space" && echo yes || echo no)"
(space_needed_kb() { echo 1; }; check_space "$d" install); ok "enough space" $?
(space_needed_kb() { echo 999999999999; }; check_space "$d/not/yet/there" install) 2>/dev/null
notok "space refused for a folder that does not exist yet" $?
check "failed space check creates nothing" no "$([[ -e "$d/not" ]] && echo yes || echo no)"
(space_needed_kb() { echo 1; }; check_space "$d/not/yet/there" install); ok "space measured on the nearest existing folder" $?
check "passing space check creates nothing either" no "$([[ -e "$d/not" ]] && echo yes || echo no)"

# --- add_to_path is idempotent and skips a missing .bashrc
p="$(tmp)"
(HOME="$p" BIN_DIR="$p/bin"; add_to_path; add_to_path)
check "profile line once" 1 "$(grep -c 'added by install-capri.sh' "$p/.profile")"
check "no bashrc created" no "$([[ -e "$p/.bashrc" ]] && echo yes || echo no)"
check "line content" "export PATH=\"$p/bin:\$PATH\" # added by install-capri.sh" "$(grep 'install-capri' "$p/.profile")"

# --- remove_from_path takes out only the marked lines, in both files
r="$(tmp)"
printf 'alias ll="ls -l"\n' >"$r/.profile"
printf 'export EDITOR=vi\n' >"$r/.bashrc"
(HOME="$r" BIN_DIR="$r/bin"; add_to_path; remove_from_path)
check "profile marker removed" 0 "$(grep -c 'added by install-capri.sh' "$r/.profile")"
check "bashrc marker removed" 0 "$(grep -c 'added by install-capri.sh' "$r/.bashrc")"
check "profile user line kept" 'alias ll="ls -l"' "$(grep alias "$r/.profile")"
check "bashrc user line kept" "export EDITOR=vi" "$(grep EDITOR "$r/.bashrc")"
(HOME="$r"; remove_from_path); ok "remove with nothing to remove" $?
q="$(tmp)"
(HOME="$q"; remove_from_path); ok "remove with no profile files" $?
check "no profile created by remove" no "$([[ -e "$q/.profile" ]] && echo yes || echo no)"

# --- pick_llama_asset skips releases without builds (llama.cpp "latest" can be a bare tag)
if command -v node >/dev/null; then
  NODE="$(command -v node)"
  rel='[{"tag_name":"v1.1.1","draft":false,"assets":[{"name":"nightly-tag.txt","browser_download_url":"t"}]},
    {"tag_name":"b2","draft":true,"assets":[{"name":"llama-b2-bin-ubuntu-x64.tar.gz","browser_download_url":"d"}]},
    {"tag_name":"b1","draft":false,"assets":[
      {"name":"llama-b1-bin-ubuntu-vulkan-x64.tar.gz","browser_download_url":"v","digest":"sha256:abc"},
      {"name":"llama-b1-bin-ubuntu-x64.tar.gz","browser_download_url":"c"},
      {"name":"llama-b1-bin-win-cpu-x64.zip","browser_download_url":"w"}]}]'
  check "cpu build preferred without vulkan" "llama-b1-bin-ubuntu-x64.tar.gz c -" "$(pick_llama_asset cpu <<<"$rel")"
  check "vulkan build with digest" "llama-b1-bin-ubuntu-vulkan-x64.tar.gz v abc" "$(pick_llama_asset vulkan <<<"$rel")"
  pick_llama_asset cpu <<<'[{"draft":false,"assets":[{"name":"x.txt"}]}]' >/dev/null; notok "no build anywhere" $?
fi

# --- pids_under / stop_capri on real processes (needs /proc with exe and cwd links)
if [[ -r /proc/$$/cwd && "$(uname -s)" == Linux ]]; then
  a="$(tmp)"
  mkdir -p "$a/app"
  (cd "$a/app" && exec sleep 300) &
  sleeper=$!
  (exec sleep 301) &
  other=$!
  sleep 0.5
  found="$(pids_under "$a/app")"
  check "process with cwd in the app is found" yes "$(grep -qx "$sleeper" <<<"$found" && echo yes || echo no)"
  check "unrelated process not found" no "$(grep -qx "$other" <<<"$found" && echo yes || echo no)"
  check "prefix folder not confused" "" "$(pids_under "$a/ap")"
  # A script run from the app is Capri's; a viewer that merely names an app file is not.
  printf 'sleep 305\n' >"$a/app/run.sh"
  : >"$a/app/log.txt"
  (exec bash "$a/app/run.sh") &
  script=$!
  (exec tail -f "$a/app/log.txt") &
  viewer=$!
  sleep 0.5
  found="$(pids_under "$a/app")"
  check "script from the app is found" yes "$(grep -qx "$script" <<<"$found" && echo yes || echo no)"
  check "tail -f on an app file is not found" no "$(grep -qx "$viewer" <<<"$found" && echo yes || echo no)"
  kill "$viewer" 2>/dev/null
  pkill -P "$script" 2>/dev/null
  kill "$script" 2>/dev/null
  wait "$viewer" "$script" 2>/dev/null
  (NODE=/nonexistent; stop_capri "$a/app") >/dev/null 2>&1
  sleep 0.5
  check "stop_capri stopped it" no "$(kill -0 "$sleeper" 2>/dev/null && echo yes || echo no)"
  check "stop_capri left others alone" yes "$(kill -0 "$other" 2>/dev/null && echo yes || echo no)"
  kill "$other" 2>/dev/null
  wait "$sleeper" "$other" 2>/dev/null
  # Uninstall stops Capri, follows a symlinked CAPRI_HOME and removes the real folder.
  u="$(tmp)"
  mkdir -p "$u/real/app" "$u/bin" "$u/apps"
  ln -s "$u/real" "$u/link"
  (cd "$u/real/app" && exec sleep 302) &
  s2=$!
  sleep 0.5
  mkdir -p "$u/units"
  : >"$u/units/capri-update.timer"
  : >"$u/units/capri-update.service"
  (
    CAPRI_HOME="$u/link" BIN_DIR="$u/bin" APPS_DIR="$u/apps" HOME="$u" ASSUME_YES=1 NODE=/nonexistent UNIT_DIR="$u/units"
    systemctl() { echo "$*" >>"$u/systemctl.log"; }
    do_uninstall
  ) >/dev/null 2>&1
  check "uninstall turns automatic updates off" yes "$(grep -qx -- '--user disable --now capri-update.timer' "$u/systemctl.log" && echo yes || echo no)"
  check "uninstall removes the update units" no "$([[ -e "$u/units/capri-update.timer" || -e "$u/units/capri-update.service" ]] && echo yes || echo no)"
  sleep 0.5
  check "uninstall stopped running Capri" no "$(kill -0 "$s2" 2>/dev/null && echo yes || echo no)"
  check "uninstall removed the real folder" no "$([[ -e "$u/real" ]] && echo yes || echo no)"
  check "uninstall removed the link" no "$([[ -L "$u/link" ]] && echo yes || echo no)"
  wait "$s2" 2>/dev/null
else
  echo "SKIP pids_under/stop_capri (no /proc cwd links here)"
fi


# --- automatic updates: settings file, updater.json, systemd units, the choice and `capri update`
au="$(tmp)"
check "conf_get on a missing file" "" "$(conf_get "$au/none.conf" auto)"
conf_set "$au/u.conf" auto 1
conf_set "$au/u.conf" channel stable
conf_set "$au/u.conf" auto 0
check "conf_set overwrites" 0 "$(conf_get "$au/u.conf" auto)"
check "conf_set keeps other keys" stable "$(conf_get "$au/u.conf" channel)"
check "conf_set one line per key" 2 "$(wc -l <"$au/u.conf" | tr -d ' ')"
check "conf_set leaves no temp files" 1 "$(ls "$au" | wc -l | tr -d ' ')"
check "conf_get exact key" "" "$(conf_set "$au/u.conf" autoX 5; conf_get "$au/u.conf" auto_)"
if command -v node >/dev/null; then
  updater_json '/home/a "b"\c/bin/capri' 1 >"$au/u.json"
  check "updater.json parses, odd path survives" '/home/a "b"\c/bin/capri|update,--from-app|auto-update|true|1' \
    "$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log([j.update[0],j.update.slice(1),j.autoUpdate[1],j.automatic,j.version].join("|"))' "$au/u.json" 2>&1)"
  check "updater.json automatic false" false "$(updater_json /x/capri 0 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).automatic))')"
  check "updater.json empty choice is false" false "$(updater_json /x/capri '' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).automatic))')"
fi
check "service runs capri update in the background" 'ExecStart="/x y/capri" update --background' "$(update_service '/x y/capri' | grep ^ExecStart=)"
check "service is oneshot" Type=oneshot "$(update_service /x | grep ^Type=)"
check "timer daily" OnCalendar=daily "$(update_timer | grep ^OnCalendar=)"
check "timer catches up after sleep" Persistent=true "$(update_timer | grep ^Persistent=)"
check "timer installs under timers.target" WantedBy=timers.target "$(update_timer | grep ^WantedBy=)"

# Options.
check "--auto-update" "1 install" "$(parse_args --auto-update; echo "$AUTO $ACTION")"
check "--no-auto-update" "0 install" "$(parse_args --no-auto-update; echo "$AUTO $ACTION")"
check "--update --background" "update background" "$(parse_args --update --background; echo "$ACTION $UPDATE_MODE")"
check "--update --from-app" "update app" "$(parse_args --update --from-app; echo "$ACTION $UPDATE_MODE")"
check "--set-auto-update off" "set-auto off" "$(parse_args --set-auto-update off; echo "$ACTION $SET_AUTO")"
(parse_args --set-auto-update) 2>/dev/null; notok "--set-auto-update needs a value" $?
check "usage mentions capri update" yes "$(usage | grep -q 'capri update' && echo yes || echo no)"

# set_auto_update with systemctl stubbed. SYSTEMD_OK=0 makes the user session look absent.
fake_install() {
  rm -rf -- "$1"
  mkdir -p "$1/home/app" "$1/bin"
  printf '#!/usr/bin/env bash\n' >"$1/bin/capri"
  chmod 755 "$1/bin/capri"
}
auto_env() {
  CAPRI_HOME="$1/home" BIN_DIR="$1/bin" UNIT_DIR="$1/units" HOME="$1"
  SYSTEMD_OK="${SYSTEMD_OK:-1}"
  systemctl() {
    echo "$*" >>"$CAPRI_HOME/../systemctl.log"
    [[ "$*" == "--user show-environment" ]] && ((!SYSTEMD_OK)) && return 1
    return 0
  }
}
s="$(tmp)"
fake_install "$s"
check "status with no settings" off "$(auto_env "$s"; set_auto_update status)"
(auto_env "$s"; set_auto_update bogus) >/dev/null 2>&1; notok "unknown auto-update word" $?
(auto_env "$s"; set_auto_update on) >"$s/on.out" 2>&1
ok "turn on" $?
check "service unit written" yes "$(grep -q 'update --background' "$s/units/capri-update.service" 2>/dev/null && echo yes || echo no)"
check "timer unit written" yes "$(grep -q OnCalendar=daily "$s/units/capri-update.timer" 2>/dev/null && echo yes || echo no)"
check "timer enabled" yes "$(grep -qx -- '--user enable --now capri-update.timer' "$s/systemctl.log" && echo yes || echo no)"
check "daemon reloaded before enable" "--user daemon-reload" "$(grep -B1 -- 'enable --now' "$s/systemctl.log" | head -n1)"
check "choice saved on" 1 "$(conf_get "$s/home/update.conf" auto)"
check "status on" on "$(auto_env "$s"; set_auto_update status)"
check "updater.json says automatic" yes "$(grep -q '"automatic": true' "$s/home/updater.json" && echo yes || echo no)"
check "updater.json not writable by others" 644 "$(stat -c %a "$s/home/updater.json" 2>/dev/null || stat -f %Lp "$s/home/updater.json")"
(auto_env "$s"; set_auto_update off) >/dev/null 2>&1
ok "turn off" $?
check "units removed" no "$([[ -e "$s/units/capri-update.service" || -e "$s/units/capri-update.timer" ]] && echo yes || echo no)"
check "timer disabled" yes "$(grep -qx -- '--user disable --now capri-update.timer' "$s/systemctl.log" && echo yes || echo no)"
check "choice saved off" 0 "$(conf_get "$s/home/update.conf" auto)"
check "updater.json says not automatic" yes "$(grep -q '"automatic": false' "$s/home/updater.json" && echo yes || echo no)"
n="$(tmp)"
fake_install "$n"
(SYSTEMD_OK=0; auto_env "$n"; set_auto_update on) >"$n/out" 2>&1
notok "on without a systemd user session" $?
check "no-systemd message" yes "$(grep -q 'systemd user session' "$n/out" && echo yes || echo no)"
check "no units without systemd" no "$([[ -e "$n/units/capri-update.timer" ]] && echo yes || echo no)"
check "choice not saved without systemd" "" "$(conf_get "$n/home/update.conf" auto)"
m="$(tmp)"
(auto_env "$m"; set_auto_update on) >"$m/out" 2>&1
notok "on when Capri is not installed" $?
check "off when Capri is not installed" 0 "$( (auto_env "$m"; set_auto_update off) >/dev/null 2>&1; echo $?)"
check "off when not installed writes no settings" no "$([[ -e "$m/home/update.conf" ]] && echo yes || echo no)"

# choose_auto_update: flag, saved answer, --yes, the question, and a failed turn-on.
c="$(tmp)"
ans="$(tmp)"
choose() { # dir, then variable assignments
  local dir="$1"
  shift
  (
    auto_env "$dir"
    ASSUME_YES=0 AUTO="" TTY=/nonexistent
    local kv
    for kv in "$@"; do eval "$kv"; done
    choose_auto_update
    set_auto_update status
  ) 2>&1 | tail -n 1
}
fake_install "$c"; check "--auto-update turns it on" on "$(choose "$c" AUTO=1)"
fake_install "$c"; check "--no-auto-update keeps it off" off "$(choose "$c" AUTO=0)"
fake_install "$c"; check "--yes without a flag means off" off "$(choose "$c" ASSUME_YES=1 TTY="$ans/answer-yes")"
fake_install "$c"; check "no terminal means off" off "$(choose "$c")"
fake_install "$c"; conf_set "$c/home/update.conf" auto 1; check "update keeps the saved yes" on "$(choose "$c")"
fake_install "$c"; conf_set "$c/home/update.conf" auto 0; check "update keeps the saved no" off "$(choose "$c" TTY="$ans/answer-yes")"
fake_install "$c"; conf_set "$c/home/update.conf" auto 0; check "flag beats the saved answer" on "$(choose "$c" AUTO=1)"
echo y >"$ans/answer-yes"
fake_install "$c"; check "answer y" on "$(choose "$c" TTY="$ans/answer-yes")"
check "question was asked" yes "$(grep -q 'Keep Capri up to date automatically' "$ans/answer-yes" && echo yes || echo no)"
echo n >"$ans/answer-no"
fake_install "$c"; check "answer n" off "$(choose "$c" TTY="$ans/answer-no")"
: >"$ans/answer-empty"
fake_install "$c"; check "empty answer means no" off "$(choose "$c" TTY="$ans/answer-empty")"
fake_install "$c"; check "systemd missing falls back to off" off "$(choose "$c" AUTO=1 SYSTEMD_OK=0)"
fake_install "$c"; check "fallback records off" 0 "$( (choose "$c" AUTO=1 SYSTEMD_OK=0) >/dev/null; conf_get "$c/home/update.conf" auto)"

# do_update: the settings it reuses, the running-Capri skip and Capri's own button.
du="$(tmp)"
(CAPRI_HOME="$du/none"; do_update) >"$du/out" 2>&1
notok "update when not installed" $?
check "not-installed message" yes "$(grep -q 'not installed' "$du/out" && echo yes || echo no)"
fake_install "$du"
printf 'installed=v1\nchannel=prerelease\nllama=0\nauto=1\n' >"$du/home/update.conf"
upd() {
  (
    auto_env "$du"
    PRERELEASE=0 LLAMA=1 LAUNCH=1 ASSUME_YES=0 SYSTEM_PACKAGES=1 UPDATE_ONLY=0 AUTO=""
    UPDATE_MODE="$1"
    pids_under() { [[ -n "${RUNNING:-}" ]] && echo 4242; }
    do_install() { echo "install $PRERELEASE $LLAMA $AUTO $ASSUME_YES $SYSTEM_PACKAGES $UPDATE_ONLY $LAUNCH $PWD"; }
    do_update
  ) 2>&1 | tail -n 1
}
check "manual update reuses settings" "install 1 0 1 1 0 1 1 $du" "$(upd "")"
check "background update does not open Capri" "install 1 0 1 1 0 1 0 $du" "$(upd background)"
check "background update waits while Capri runs" yes "$(RUNNING=1 upd background | grep -q 'Capri is running' && echo yes || echo no)"
printf 'installed=v1\n' >"$du/home/update.conf"
check "stable channel, llama kept on" "install 0 1  1 0 1 1 $du" "$(upd "")"
(
  auto_env "$du"
  UPDATE_MODE=app
  unset CAPRI_UPDATE_DETACHED
  setsid() { echo "${CAPRI_UPDATE_DETACHED:-} $PWD $*" >"$du/setsid"; }
  do_update
) >"$du/app.out" 2>&1
ok "Install-button update returns at once" $?
for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -s "$du/setsid" ]] && break; sleep 0.2; done
check "Install-button update detaches into its own session" "1 / bash $ROOT/install-capri.sh --update --from-app" "$(cat "$du/setsid" 2>/dev/null)"
check "Install-button update says where the log is" yes "$(grep -q 'update.log' "$du/app.out" && echo yes || echo no)"
check "detached run continues the update" "install 0 1  1 0 1 1 $du" "$(CAPRI_UPDATE_DETACHED=1 upd app)"

# --- macOS installer: parsing helpers that run anywhere (skipped if the file is not alongside)
if [[ -f "$ROOT/install-capri-macos.sh" ]]; then
(
  source "$ROOT/install-capri-macos.sh"
  set +e
  parse_args --prerelease --no-launch
  echo "$PRERELEASE $LAUNCH $ACTION"
  printf 'ABC%061d  x.zip\n' 0 >"$d/m.sha256"
  sha_from_file "$d/m.sha256"
  uname() { echo Linux; }
  (check_machine) 2>/dev/null
  echo "linux-refused=$?"
) >"$d/macout" 2>&1
check "mac options" "1 0 install" "$(sed -n 1p "$d/macout")"
check "mac sha lowercased" "abc$(printf '%061d' 0)" "$(sed -n 2p "$d/macout")"
check "mac installer refuses linux" "linux-refused=1" "$(sed -n 3p "$d/macout")"

# macOS automatic updates, with launchctl stubbed (runs on any system).
mu="$(tmp)"
macauto() { # dir, then commands to run after sourcing
  local dir="$1"
  shift
  (
    source "$ROOT/install-capri-macos.sh"
    set +e
    HOME="$dir" APPS="$dir/Applications" SUPPORT="$dir/Support/CapriCore" INSTALLER_DIR="$dir/Support/CapriCore/installer"
    AGENTS_DIR="$dir/LaunchAgents" TTY=/nonexistent
    LAUNCHCTL_OK="${LAUNCHCTL_OK:-1}"
    launchctl() { echo "$*" >>"$dir/launchctl.log"; [[ "$1" == bootstrap ]] && ((!LAUNCHCTL_OK)) && return 1; return 0; }
    id() { echo 501; }
    eval "$*"
  ) 2>&1
}
mac_fake_install() {
  rm -rf -- "$1"
  mkdir -p "$1/Applications/CapriCore.app/Contents/MacOS" "$1/Support/CapriCore/installer"
  macauto "$1" 'update_wrapper >"$INSTALLER_DIR/capri-update"; chmod 755 "$INSTALLER_DIR/capri-update"' >/dev/null
}
check "mac options auto" "1 update background" "$(macauto "$mu" 'parse_args --auto-update --update --background; echo "$AUTO $ACTION $UPDATE_MODE"')"
check "mac set-auto option" "set-auto status 1" "$(macauto "$mu" 'parse_args --set-auto-update status --yes; echo "$ACTION $SET_AUTO $ASSUME_YES"')"
macauto "$mu" 'update_agent_plist "/U/a b/Support & Co/capri-update" "/U/log<1>" >"'"$mu"'/agent.plist"' >/dev/null
check "agent runs the wrapper in the background" yes "$(grep -q '<string>/U/a b/Support &amp; Co/capri-update</string>' "$mu/agent.plist" && grep -q '<string>--background</string>' "$mu/agent.plist" && echo yes || echo no)"
check "agent runs daily" yes "$(grep -A1 StartInterval "$mu/agent.plist" | grep -q '<integer>86400</integer>' && echo yes || echo no)"
check "agent log path escaped" yes "$(grep -q '/U/log&lt;1&gt;' "$mu/agent.plist" && echo yes || echo no)"
if [[ "$(uname -s)" == Darwin ]]; then # Linux "plutil" (GNUstep) rejects valid files
  plutil -lint "$mu/agent.plist" >/dev/null 2>&1; ok "agent plist is valid" $?
fi
if command -v node >/dev/null; then
  check "mac updater.json parses" '/U/Application Support/CapriCore/installer/capri-update|update,--from-app|true' \
    "$(macauto "$mu" 'updater_json "/U/Application Support/CapriCore/installer/capri-update" 1' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log([j.update[0],j.update.slice(1),j.automatic].join("|"))})')"
fi
# The wrapper passes its words on to the saved installer next to it.
w="$(tmp)"
macauto "$w" 'update_wrapper' >"$w/capri-update"
printf 'echo "$*"\n' >"$w/install-capri-macos.sh"
check "wrapper keeps the install folders" "export CAPRI_APPLICATIONS=$w/Applications CAPRI_SUPPORT_DIR=$w/Support/CapriCore" "$(grep '^export' "$w/capri-update")"
check "wrapper is a bash script" '#!/bin/bash' "$(head -n 1 "$w/capri-update")"
check "wrapper update" "--update --from-app" "$(bash "$w/capri-update" update --from-app)"
check "wrapper auto-update" "--set-auto-update off" "$(bash "$w/capri-update" auto-update off)"
check "wrapper auto-update defaults to status" "--set-auto-update status" "$(bash "$w/capri-update" auto-update)"
bash "$w/capri-update" bogus >/dev/null 2>&1; notok "wrapper rejects other words" $?

mac_fake_install "$mu"
check "mac status with no settings" off "$(macauto "$mu" 'set_auto_update status')"
macauto "$mu" 'set_auto_update on' >/dev/null; ok "mac turn on" $?
check "mac agent written" yes "$(grep -q org.caprichooms.capri-update "$mu/LaunchAgents/org.caprichooms.capri-update.plist" 2>/dev/null && echo yes || echo no)"
check "mac agent loaded for this user" yes "$(grep -qx "bootstrap gui/501 $mu/LaunchAgents/org.caprichooms.capri-update.plist" "$mu/launchctl.log" && echo yes || echo no)"
check "mac choice saved on" on "$(macauto "$mu" 'set_auto_update status')"
check "mac updater.json in the profile folder" yes "$(grep -q '"automatic": true' "$mu/Support/CapriCore/updater.json" && grep -q "installer/capri-update" "$mu/Support/CapriCore/updater.json" && echo yes || echo no)"
macauto "$mu" 'set_auto_update on' >/dev/null
check "mac turning on twice unloads first" 2 "$(grep -c "^bootout gui/501/org.caprichooms.capri-update" "$mu/launchctl.log")"
macauto "$mu" 'set_auto_update off' >/dev/null; ok "mac turn off" $?
check "mac agent removed" no "$([[ -e "$mu/LaunchAgents/org.caprichooms.capri-update.plist" ]] && echo yes || echo no)"
check "mac choice saved off" off "$(macauto "$mu" 'set_auto_update status')"
check "mac updater.json not automatic" yes "$(grep -q '"automatic": false' "$mu/Support/CapriCore/updater.json" && echo yes || echo no)"
mac_fake_install "$mu"
LAUNCHCTL_OK=0 macauto "$mu" 'set_auto_update on' >"$mu/fail.out"; notok "mac launchctl failure reported" $?
check "mac launchctl failure keeps it off" off "$(macauto "$mu" 'set_auto_update status')"
check "mac choose: flag on" on "$(mac_fake_install "$mu"; macauto "$mu" 'AUTO=1; choose_auto_update >/dev/null; set_auto_update status')"
check "mac choose: --yes means off" off "$(mac_fake_install "$mu"; macauto "$mu" 'ASSUME_YES=1; choose_auto_update >/dev/null; set_auto_update status')"
echo y >"$ans/mac-yes"
check "mac choose: answer y" on "$(mac_fake_install "$mu"; macauto "$mu" 'TTY="'"$ans"'/mac-yes"; choose_auto_update >/dev/null; set_auto_update status')"
check "mac choose: launchctl failure falls back to off" off "$(mac_fake_install "$mu"; LAUNCHCTL_OK=0 macauto "$mu" 'AUTO=1; choose_auto_update >/dev/null 2>&1; set_auto_update status')"
# do_update
nm="$(tmp)"
macauto "$nm" 'do_update' >"$nm/out"; notok "mac update when not installed" $?
mac_fake_install "$mu"
printf 'installed=v1\nchannel=prerelease\nauto=1\n' >"$mu/Support/CapriCore/installer/update.conf"
macupd() { macauto "$mu" "UPDATE_MODE=$1; capri_running() { [[ -n \"\${RUNNING:-}\" ]]; }; do_install() { echo \"install \$PRERELEASE \$AUTO \$ASSUME_YES \$UPDATE_ONLY \$LAUNCH\"; }; do_update" | tail -n 1; }
check "mac manual update reuses settings" "install 1 1 1 1 1" "$(macupd '""')"
check "mac background update does not open Capri" "install 1 1 1 1 0" "$(macupd background)"
check "mac background update waits while Capri runs" yes "$(RUNNING=1 macupd background | grep -q 'Capri is running' && echo yes || echo no)"
macauto "$mu" 'UPDATE_MODE=app; unset CAPRI_UPDATE_DETACHED; nohup() { echo "${CAPRI_UPDATE_DETACHED:-} $PWD $*" >"'"$mu"'/nohup"; }; do_update' >"$mu/app.out"
ok "mac Install-button update returns at once" $?
for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -s "$mu/nohup" ]] && break; sleep 0.2; done
check "mac Install-button update detaches" "1 / /bin/bash $ROOT/install-capri-macos.sh --update --from-app" "$(cat "$mu/nohup" 2>/dev/null)"
# Already the newest release: nothing downloaded.
check "mac update with nothing new" yes "$(macauto "$mu" 'check_machine() { :; }; curl() { [[ "$*" == *api.github.com* ]] && echo "{}" || echo "network used $*" >&2; return 0; }; pick_release() { echo "v1 https://x/z.zip https://x/z.sha256 -"; }; download() { echo "network used $1"; }; UPDATE_ONLY=1; do_install' | grep -q 'already the newest' && echo yes || echo no)"
# Uninstall turns the agent off and removes the saved installer, keeps the profile.
mac_fake_install "$mu"
macauto "$mu" 'set_auto_update on' >/dev/null
mkdir -p "$mu/Support/CapriCore/data"
echo mem >"$mu/Support/CapriCore/data/memory.json"
macauto "$mu" 'do_uninstall' >/dev/null
check "mac uninstall removes the agent" no "$([[ -e "$mu/LaunchAgents/org.caprichooms.capri-update.plist" ]] && echo yes || echo no)"
check "mac uninstall removes the saved installer" no "$([[ -e "$mu/Support/CapriCore/installer" ]] && echo yes || echo no)"
check "mac uninstall removes updater.json" no "$([[ -e "$mu/Support/CapriCore/updater.json" ]] && echo yes || echo no)"
check "mac uninstall keeps the profile" mem "$(cat "$mu/Support/CapriCore/data/memory.json" 2>/dev/null)"
check "mac uninstall removes the app" no "$([[ -e "$mu/Applications/CapriCore.app" ]] && echo yes || echo no)"
else
  echo "SKIP macOS installer checks (install-capri-macos.sh not next to install-capri.sh)"
fi

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
((FAIL == 0))
