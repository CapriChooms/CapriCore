// SPDX-License-Identifier: GPL-3.0-only

const protocolNames = ['tool_call', 'tool_response', 'function', 'parameter'];
const protocolTags = new RegExp(
  `<(\\/?)((?:${protocolNames.join('|')}))(?:[= \\t][^<>\\r\\n]{0,80})?>`,
  'giu',
);
const protocolPrefixes = protocolNames.flatMap((name) => [`<${name}`, `</${name}`]);
export const mentionsReplyProtocol = (text) =>
  /<\/?(?:tool_call|tool_response|function|parameter)(?=[\s=>])/iu.test(text);

const privateContext =
  /\b(?:detected desk state|desktop state(?: for this turn)?|current desktop interface|fullComputerAccess|screenVisionAvailable|modelToolsAvailable|screenObservation|capriTurnContext|desktop_control|application_control|settings_control|filesystem_control|time_control|run_task)\b/iu;
export const hasPrivateReplyMaterial = (text) =>
  privateContext.test(text) || mentionsReplyProtocol(text);
const unsolicitedCapabilities =
  /\b(?:full computer (?:access|control)|microphone(?:['’]s| (?:is|already|on|off|enabled|disabled))|(?:launch|open) an app like|(?:run|execute) a script or calculation|(?:set|start) a reminder\s*\/\s*timer)\b|(?:состояние рабочего стола|полный доступ к компьютеру|микрофон (?:включ[её]н|выключ[её]н))/iu;
const maxShortSentence = 360;
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });

/** Strip leaked model protocol across packets. Brief dialogue also omits state narration. */
export class PublicReplyStream {
  constructor({ preserveProtocol = false } = {}) {
    this.preserveProtocol = preserveProtocol;
    this.protocolTail = '';
    this.hiddenUntil = null;
    this.shortTail = '';
    this.sentenceLimit = 0;
    this.sentenceCount = 0;
    this.done = false;
    this.suppressed = false;
  }

  stripProtocol(text, final) {
    if (this.preserveProtocol) return text;
    let input = this.protocolTail + text;
    this.protocolTail = '';
    const lastOpen = input.lastIndexOf('<');
    if (lastOpen >= 0 && input.length - lastOpen <= 96) {
      const suffix = input.slice(lastOpen).toLowerCase();
      const partial = protocolPrefixes.some(
        (prefix) =>
          prefix.startsWith(suffix) ||
          (suffix.startsWith(prefix) && /^[= \t][^<>\r\n]*$/u.test(suffix.slice(prefix.length))),
      );
      if (partial && (!final || suffix.length >= 4)) {
        if (!final) this.protocolTail = input.slice(lastOpen);
        else this.suppressed = true;
        input = input.slice(0, lastOpen);
      }
    }

    let visible = '';
    let from = 0;
    for (const match of input.matchAll(protocolTags)) {
      if (!this.hiddenUntil) visible += input.slice(from, match.index);
      const [, closing, name] = match;
      if (!closing) this.hiddenUntil ??= name.toLowerCase();
      else if (this.hiddenUntil === name.toLowerCase()) this.hiddenUntil = null;
      this.suppressed = true;
      from = match.index + match[0].length;
    }
    return this.hiddenUntil ? visible : visible + input.slice(from);
  }

  push(text, final = false) {
    const visible = this.stripProtocol(text, final);
    if (!this.sentenceLimit) return visible;
    if (this.done) return '';
    this.shortTail += visible;
    let output = '';
    const parts = [...sentences.segment(this.shortTail)];
    for (const [index, { segment }] of parts.entries()) {
      const last = index === parts.length - 1;
      if (last && !final && segment.length <= maxShortSentence) break;
      this.shortTail = this.shortTail.slice(segment.length);
      const line = segment.trim();
      if (!line) continue;
      if (
        line.length > maxShortSentence ||
        privateContext.test(line) ||
        unsolicitedCapabilities.test(line) ||
        /^(?:[-–•]|\d+[.)])\s+/u.test(line)
      ) {
        this.suppressed = true;
        this.done = true;
        this.shortTail = '';
        break;
      }
      output += (this.sentenceCount ? ' ' : '') + line;
      if (++this.sentenceCount >= this.sentenceLimit) {
        this.done = true;
        this.shortTail = '';
        break;
      }
    }
    return output;
  }
}
