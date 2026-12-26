#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

case "$(uname -s):$(uname -m)" in
  Linux:x86_64 | Linux:aarch64) ;;
  *)
    printf 'This preview uses Linux on x86-64 or arm64.\n' >&2
    exit 1
    ;;
esac
if [[ -z "${DISPLAY:-}" ]]; then
  printf 'Start CapriCore from a desktop session with X11 or XWayland.\n' >&2
  exit 1
fi

node_path="${CAPRI_NODE_PATH:-$(command -v node || true)}"
node_version=$(<.node-version)
if [[ "$node_path" != /* || ! -x "$node_path" ]] ||
   ! "$node_path" -e '
     const [major, minor, patch] = process.versions.node.split(".").map(Number);
     const [minimumMajor, minimumMinor, minimumPatch] = process.argv[1].split(".").map(Number);
     process.exit(major === minimumMajor &&
       (minor > minimumMinor || (minor === minimumMinor && patch >= minimumPatch)) ? 0 : 1);
   ' "$node_version"; then
  printf 'Install Node.js %s or a newer release in the same major series and add node to PATH.\n' "$node_version" >&2
  exit 1
fi
export CAPRI_NODE_PATH="$node_path"

exec "$CAPRI_NODE_PATH" packages/runtime/bin/capri.mjs desktop --wait "$@"
