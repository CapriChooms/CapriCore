// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import languages from '../shared/languages.json' with { type: 'json' };

const run = promisify(execFile);
const dialects = {
  en: ['en-us', 'en-gb', 'en'],
  fr: ['fr-fr', 'fr'],
  no: ['nb', 'no'],
  zh: ['cmn', 'zh'],
  'pt-BR': ['pt-br'],
};
const sampleRate = 24000;
const maxSamples = 45 * sampleRate;
const unavailable = 'Install eSpeak NG with your Linux package manager to use the system voice.';
const noLanguage =
  'The eSpeak NG voice for this language is unavailable. Install its language data or choose Voice API.';

export const LINUX_SYSTEM_VOICE = Object.freeze({
  id: 'linux-system-voice',
  name: 'System voice · eSpeak NG',
  repository: 'espeak-ng/espeak-ng',
  backend: 'espeak-ng',
  languages: Object.freeze(languages.filter(({ speech }) => speech).map(({ id }) => id)),
  voiceIdentity: 'system',
  training: null,
  devices: Object.freeze(['cpu']),
});

export function linuxSystemVoiceExecutable(
  platform = process.platform,
  searchPath = process.env.PATH,
) {
  if (platform !== 'linux') return null;
  for (const directory of (searchPath ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const executable = path.join(directory, 'espeak-ng');
    try {
      if (!statSync(executable).isFile()) continue;
      accessSync(executable, constants.X_OK);
      return executable;
    } catch {}
  }
  return null;
}

export function systemVoiceDialect(output, language) {
  if (!LINUX_SYSTEM_VOICE.languages.includes(language)) return null;
  const candidates = new Set(
    output
      .split(/\r?\n/)
      .map((line) => /^\s*\d+\s+([a-z0-9-]+)\s/i.exec(line)?.[1].toLowerCase())
      .filter(Boolean),
  );
  const requested = dialects[language] ?? [language];
  for (const code of requested) {
    if (candidates.has(code)) return code;
    const sameLanguage = [...candidates].find((candidate) => candidate.startsWith(code + '-'));
    if (sameLanguage) return sameLanguage;
  }
  return null;
}

/** eSpeak NG uses a placeholder for the RIFF length when writing to a pipe. */
export function systemVoicePcm(wav) {
  const invalid = () => new Error('The Linux system voice returned invalid audio.');
  if (
    wav.length <= 44 ||
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('ascii', 36, 40) !== 'data' ||
    wav.length % 2
  )
    throw invalid();
  const rate = wav.readUInt32LE(24);
  const count = (wav.length - 44) / 2;
  if (rate < 8000 || rate > 48000) throw invalid();
  const samples = Math.ceil((count * sampleRate) / rate);
  if (samples > maxSamples) throw invalid();
  const pcm = Buffer.allocUnsafe(samples * 4);
  for (let i = 0; i < samples; i++) {
    const offset = (i * rate) / sampleRate;
    const left = Math.floor(offset);
    const a = wav.readInt16LE(44 + left * 2);
    const b = wav.readInt16LE(44 + Math.min(count - 1, left + 1) * 2);
    pcm.writeFloatLE((a + (b - a) * (offset - left)) / 32768, i * 4);
  }
  return pcm;
}

async function runVoice(executable, args, { input, signal, timeout, maxBuffer }) {
  const command = run(executable, args, {
    encoding: 'buffer',
    signal,
    timeout,
    maxBuffer,
    env: { LANG: 'C.UTF-8' },
  });
  command.child.stdin.on('error', () => {});
  command.child.stdin.end(input, 'utf8');
  return (await command).stdout;
}

export class LinuxSystemVoice {
  constructor({ executable = linuxSystemVoiceExecutable, command = runVoice } = {}) {
    this.executable = executable;
    this.command = command;
    this.controller = new AbortController();
    this.pending = new Set();
    this.voices = new Map();
  }

  async exec(executable, args, { input, signal } = {}) {
    const lifetime = this.controller.signal;
    signal = signal ? AbortSignal.any([lifetime, signal]) : lifetime;
    signal.throwIfAborted();
    const task = this.command(executable, args, {
      input,
      signal,
      timeout: input ? 15000 : 5000,
      maxBuffer: input ? 48000 * 2 * 45 + 44 : 128 * 1024,
    });
    this.pending.add(task);
    try {
      return await task;
    } catch {
      signal.throwIfAborted();
      throw new Error('The Linux system voice could not run. Check the eSpeak NG installation.');
    } finally {
      this.pending.delete(task);
    }
  }

  async prepare(language, { signal } = {}) {
    signal?.throwIfAborted();
    const executable = this.executable();
    if (!executable) throw new Error(unavailable);
    const cached = this.voices.get(language);
    if (cached?.executable === executable) return cached;
    const output = await this.exec(executable, ['--voices'], { signal });
    const dialect = systemVoiceDialect(output.toString('utf8'), language);
    if (!dialect) throw new Error(noLanguage);
    const voice = { executable, dialect };
    this.voices.set(language, voice);
    return voice;
  }

  forLanguage(language) {
    if (!LINUX_SYSTEM_VOICE.languages.includes(language)) return null;
    return {
      backend: LINUX_SYSTEM_VOICE.backend,
      identity: () => LINUX_SYSTEM_VOICE.backend + ':' + language,
      prepare: (options) => this.prepare(language, options),
      synthesize: ({ text, signal }) => this.synthesize(language, text, signal),
    };
  }

  async synthesize(language, text, signal) {
    if (typeof text !== 'string' || !text.trim() || text.length > 1200 || text.includes('\0'))
      throw new Error('The Linux system voice needs a short line of text.');
    signal = signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal;
    const { executable, dialect } = await this.prepare(language, { signal });
    const wav = await this.exec(executable, ['--stdin', '--stdout', '-b', '1', '-v', dialect], {
      input: text,
      signal,
    });
    return new Response(systemVoicePcm(wav), {
      headers: { 'content-type': 'application/octet-stream', 'x-sample-rate': String(sampleRate) },
    });
  }

  async cancel() {
    this.controller.abort();
    this.controller = new AbortController();
    await Promise.allSettled(this.pending);
  }
}
