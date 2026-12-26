// SPDX-License-Identifier: GPL-3.0-only
const TABLE_DIVIDER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

const inline = (text) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1');

/** Release notes are GitHub Markdown; show them as readable plain text. */
export function releaseNotesText(markdown) {
  if (typeof markdown !== 'string') return '';
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((line) => !TABLE_DIVIDER.test(line))
    .map((line) => {
      const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
      if (heading) return inline(heading[1]);
      if (/^\s*\|.*\|\s*$/.test(line))
        return line
          .trim()
          .slice(1, -1)
          .split('|')
          .map((cell) => inline(cell.trim()))
          .filter(Boolean)
          .join(' · ');
      return inline(line.replace(/^(\s*)[-*+]\s+/, '$1• '));
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
