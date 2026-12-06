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
  (CAPRI_HOME="$u/link" BIN_DIR="$u/bin" APPS_DIR="$u/apps" HOME="$u" ASSUME_YES=1 NODE=/nonexistent; do_uninstall) >/dev/null 2>&1
  sleep 0.5
  check "uninstall stopped running Capri" no "$(kill -0 "$s2" 2>/dev/null && echo yes || echo no)"
  check "uninstall removed the real folder" no "$([[ -e "$u/real" ]] && echo yes || echo no)"
  check "uninstall removed the link" no "$([[ -L "$u/link" ]] && echo yes || echo no)"
  wait "$s2" 2>/dev/null
else
  echo "SKIP pids_under/stop_capri (no /proc cwd links here)"
fi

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
else
  echo "SKIP macOS installer checks (install-capri-macos.sh not next to install-capri.sh)"
fi

printf '\n%d passed, %d failed\n' "$PASS" "$FAIL"
((FAIL == 0))
