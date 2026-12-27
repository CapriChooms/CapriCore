// SPDX-License-Identifier: GPL-3.0-only
// Only trim courtesy phrases at the boundary of a command. Keep labels,
// quoted text and values in the original utterance for actual input.
const courtesy = /(?:please|пожалуйста|por favor|s['’]il (?:te|vous) plaît|bitte)/iu;
const leadingCourtesy = new RegExp('^' + courtesy.source + '[, ]+', 'iu');
const trailingCourtesy = new RegExp('[, ]+' + courtesy.source + '$', 'iu');
const parenthetical = new RegExp(', *' + courtesy.source + ' *,', 'giu');

export function commandBody(text) {
  return text
    .trim()
    .replace(/[.!。！]+$/u, '')
    .trim()
    .replace(leadingCourtesy, '')
    .replace(trailingCourtesy, '');
}

// For classification only, after masking literals. Never derive field
// values, captions or search terms from the normalized text.
export function commandStructure(text) {
  return (
    commandBody(text.replace(/[?？]+$/u, ''))
      .replace(/^(?:listen|слушай(?:те)?|послушай(?:те)?)[,!:]\s+/iu, '')
      .replace(parenthetical, ' ')
      // A subordinating conjunction introduces the object of a request,
      // not a second instruction. Keep actual action boundaries intact.
      .replace(/,\s+(?=(?:чтобы|чтоб|чтобы́)\s)/iu, ' ')
      .replace(/\s+/gu, ' ')
  );
}
