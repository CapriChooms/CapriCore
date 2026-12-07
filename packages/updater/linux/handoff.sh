#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
umask 077

parent=$1
root=$2
archive=$3
[[ "$parent" =~ ^[0-9]+$ && "$archive" =~ ^Capri-[0-9]+\.[0-9]+\.[0-9]+-linux-x86_64\.tar\.gz$ &&
  "${PWD##*/}" == capri-linux-update.* && -O "$PWD" && -f install.sh && -f "$archive.sha256" ]] || exit 1
job=$PWD
trap 'rm -f -- install.sh handoff.sh "$archive" "$archive.sha256" proceed cancel; rmdir -- "$job"' EXIT

for ((waited=0; waited<180; waited++)); do
  [[ ! -e cancel ]] || exit 0
  if [[ -e proceed ]] && ! kill -0 "$parent" 2>/dev/null; then break; fi
  sleep 0.5
done
[[ -e proceed && ! -e cancel ]] && ! kill -0 "$parent" 2>/dev/null || exit 1

args=(--archive "$job/$archive" --no-system-packages --no-llama)
if [[ -n "$CAPRI_UPDATE_DIRECTORY" ]]; then args+=(--update-directory "$CAPRI_UPDATE_DIRECTORY"); fi
if bash "$job/install.sh" "${args[@]}"; then
  rm -f -- "$root/logs/linux-update-failed"
  exit 0
fi
if [[ -d "$root/logs" && ! -L "$root/logs" && -f "$root/start-capri.sh" ]]; then
  failed=$(mktemp "$root/logs/.linux-update-failed.XXXXXX")
  mv -T -- "$failed" "$root/logs/linux-update-failed"
  setsid bash "$root/start-capri.sh" </dev/null >/dev/null 2>&1 &
fi
exit 1
