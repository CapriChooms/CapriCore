#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
umask 077

parent=$1
root=$2
archive=$3
[[ "$parent" =~ ^[0-9]+$ && "$archive" =~ ^Capri-[0-9]+\.[0-9]+\.[0-9]+-macOS-(arm64|x64)\.zip$ &&
  "${PWD##*/}" == capri-macos-update.* && -O "$PWD" && -f install.sh && -f "$archive.sha256" ]] || exit 1
job=$PWD
trap 'rm -f -- install.sh handoff.sh "$archive" "$archive.sha256" proceed cancel; rmdir -- "$job"' EXIT

for ((waited=0; waited<180; waited++)); do
  [[ ! -e cancel ]] || exit 0
  if [[ -e proceed ]] && ! kill -0 "$parent" 2>/dev/null; then break; fi
  sleep 0.5
done
[[ -e proceed && ! -e cancel ]] && ! kill -0 "$parent" 2>/dev/null || exit 1

# Never quit a different copy that was opened during shutdown.
if /bin/bash "$job/install.sh" --archive "$job/$archive"; then
  rm -f -- "$root/logs/macos-update-failed"
  exit 0
fi
if [[ -d "$root/logs" && ! -L "$root/logs" ]]; then
  failed=$(mktemp "$root/logs/.macos-update-failed.XXXXXX")
  mv -f -- "$failed" "$root/logs/macos-update-failed"
fi
exit 1
