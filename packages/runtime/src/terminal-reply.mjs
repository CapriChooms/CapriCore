// SPDX-License-Identifier: GPL-3.0-only

const opening = /^\s*\[(?:avatar|аватар):[^\]\n]*\][ \t]*(?:\r?\n)?/iu;
const closing = /\[\/(?:avatar|аватар)(?::[^\]\n]*)?\]/giu;

/** The desktop hides the expression marker that starts each reply; so does the terminal. */
export function terminalReply(text) {
  return String(text ?? '')
    .replace(opening, '')
    .replace(closing, '')
    .trim();
}
