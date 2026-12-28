// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { mobilePairs } from '../../chat-service.mjs';
import { changeOwnerFact, listOwnerFacts, saveOwnerFact } from '../../owner-notes.mjs';
import { readVoicePcm, SentenceBuffer } from '../../voice-service.mjs';
import { speechLanguageMismatch } from '../../renderer/speech-text.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const revision = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
import { mobileFields, fieldPatch, mobileSchema } from './preferences.mjs';
const fields = Object.keys(mobileFields);
export { permissions, grantsFor } from '../../../../packages/skills/src/mobile.mjs';

export class MobileVoiceError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

export async function awaitVoiceWorker(request, signal) {
  for (;;) {
    signal.throwIfAborted();
    const response = await request(signal);
    if (response.status !== 409) return response;
    await response.body?.cancel();
    await delay(120, undefined, { signal });
  }
}

function settingsView(value) {
  return Object.fromEntries(fields.map((key) => [key, value[key]]));
}

const integrationPhases = {
  telegramPhase: [
    'off',
    'stopped',
    'setup-required',
    'connecting',
    'connected',
    'waiting',
    'conflict',
    'failed',
  ],
  discordPhase: ['off', 'setup-required', 'connecting', 'connected', 'waiting', 'unavailable'],
};

function statusView(value, full) {
  const keys = ['model', 'modelSource', 'modelState'];
  if (full)
    keys.push(
      'version',
      'interfaceLanguage',
      'conversationLanguage',
      'recognitionLanguage',
      'speechLanguage',
      'recognitionModel',
      'speechEngine',
      'speechModel',
      'microphone',
      'speaker',
    );
  const view = {};
  for (const key of keys) {
    const text = value?.[key];
    if (
      typeof text === 'string' &&
      text.trim() &&
      text.length <= 160 &&
      !/[\p{Cc}<>]/u.test(text)
    ) {
      view[key] =
        key === 'version'
          ? text
              .trim()
              .replace(/^v(?=\d)/, '')
              .replace(/-experimental\.([1-9]\d*)$/, 'E$1')
          : text.trim();
    }
  }
  if (full) {
    for (const [key, phases] of Object.entries(integrationPhases)) {
      if (phases.includes(value?.[key])) view[key] = value[key];
    }
  }
  return view;
}

// The phone only receives completed, still-active alerts from its own session.
// The revision is independent of chat and speech so a long model turn never
// blocks the timer channel. No subscription survives disconnect or revocation.
function clockBatch(rows, pairedAt) {
  const alerts = rows
    .filter(
      (row) =>
        row.state === 'due' &&
        row.clockRevision >= pairedAt &&
        (row.kind === 'timer' || row.kind === 'reminder'),
    )
    .sort((a, b) => b.clockRevision - a.clockRevision)
    .slice(0, 64)
    .map((row) => ({
      id: revision([row.id, row.dueAt]),
      kind: row.kind,
      title: row.title
        .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
        .trim()
        .slice(0, 180),
    }));
  return { cursor: revision(alerts), alerts };
}

export function desktopSync({
  grants,
  allowed,
  name,
  history,
  workspace,
  preferences,
  clocks,
  memoryEnabled,
  memoryChanged,
  settingsChanged,
  canSpeak,
  synthesize,
  cachedSpeech = () => null,
  providerFiles,
  canWrite = () => true,
  status = () => null,
}) {
  const has = (key) => grants.includes(key);
  const files = () => {
    if (!providerFiles || !has('inference')) return [];
    const mode = providerFiles();
    return [
      'phone-attachment-v1',
      ...(mode ? ['phone-document-v1'] : []),
      ...(mode === 'vision' ? ['phone-vision-v1'] : []),
    ];
  };
  const capabilities = () => [
    'chat',
    'sync',
    ...grants.filter((key) =>
      key === 'clockAlerts'
        ? clocks?.enabled() === true
        : key === 'memory'
          ? memoryEnabled()
          : key === 'voice'
            ? canSpeak()
            : true,
    ),
    ...(has('inference') ? ['phone-personality'] : []),
    ...files(),
  ];
  const available = (key) => allowed() && capabilities().includes(key);
  const sharedRows = () => mobilePairs(history()).slice(-100);
  const cached = (id) => {
    const reply = sharedRows().find(([u]) => u.turnId === id)?.[1];
    if (!reply?.mobileText || reply.source === 'mobile') return;
    return cachedSpeech(reply.id);
  };
  const pairs = () =>
    sharedRows().map(([u, a]) => ({
      id: u.turnId,
      question: u.text,
      answer: a.text,
      at: Date.parse(u.createdAt) || 0,
    }));
  function section(key) {
    if (key === 'history') return pairs();
    if (key === 'settings') return settingsView(preferences.snapshot());
    return listOwnerFacts(workspace);
  }
  function snapshot(cursor, { phone = false } = {}) {
    if (!allowed()) throw Error();
    const data = { character: name, capabilities: capabilities() };
    for (const key of ['history', 'memory', 'settings']) {
      // Current phones only read PC status. Legacy clients still receive
      // the full editable settings projection through the original route.
      if (!data.capabilities.includes(key) || (phone && key === 'settings')) continue;
      const value = section(key);
      data[key] = { revision: revision(value), value };
    }
    if (data.settings) data.settings.schema = mobileSchema();
    const latest = data.history?.value.at(-1)?.id;
    if (latest && data.capabilities.includes('voice') && cached(latest)?.length)
      data.spoken = latest;
    if (has('settings') || has('inference')) {
      try {
        const view = statusView(status(), has('settings'));
        if (Object.keys(view).length) data.hostStatus = view;
      } catch {
        // A missing model or speech runtime does not make preferences unavailable.
      }
    }
    const version = revision([
      name,
      data.capabilities,
      data.spoken,
      data.hostStatus,
      ...['history', 'memory', 'settings'].map((k) => data[k]?.revision),
    ]);
    return version === cursor ? { cursor: version } : { ...data, cursor: version };
  }
  function patch({ section: key, base, change }) {
    if (
      !['settings', 'memory'].includes(key) ||
      !available(key) ||
      !canWrite() ||
      !change ||
      typeof change !== 'object' ||
      Array.isArray(change)
    )
      throw Error();
    const current = revision(section(key));
    if (current !== base) return { conflict: true, revision: current };
    const exact = (...keys) =>
      Object.keys(change).length === keys.length && keys.every((k) => Object.hasOwn(change, k));
    // Validation, revision check and the desktop's atomic write are synchronous.
    if (key === 'settings') {
      const settings = preferences.set({ ...preferences.snapshot(), ...fieldPatch(change) });
      settingsChanged(settings);
    } else {
      const { op, id, text } = change;
      if (op === 'add' && exact('op', 'text') && typeof text === 'string')
        saveOwnerFact(workspace, text);
      else if (op === 'edit' && exact('op', 'id', 'text') && typeof text === 'string')
        changeOwnerFact(workspace, { id, text });
      else if (op === 'remove' && exact('op', 'id')) changeOwnerFact(workspace, { id });
      else throw Error();
      memoryChanged();
    }
    return { applied: true, revision: revision(section(key)) };
  }
  const recent = new Map();
  return {
    // Informational only. A granted service (voice, memory or alarms) may be
    // unavailable right now. Authorization always uses available() at execution.
    sessionGrants: Object.freeze([...grants]),
    capabilities,
    snapshot,
    patch,
    async clockAlerts(cursor, pairedAt, signal) {
      const read = () => {
        signal.throwIfAborted();
        if (!available('clockAlerts') || !Number.isSafeInteger(pairedAt)) throw Error();
        return clockBatch(clocks.snapshot(), pairedAt);
      };
      const batch = read();
      if (batch.cursor !== cursor) return batch;
      const { promise, resolve } = Promise.withResolvers();
      const stop = clocks.watch(() => resolve());
      const timer = setTimeout(resolve, 45000);
      signal.addEventListener('abort', resolve, { once: true });
      try {
        await promise;
        const next = read();
        return next.cursor === cursor ? { cursor } : next;
      } finally {
        signal.removeEventListener('abort', resolve);
        clearTimeout(timer);
        stop();
      }
    },
    remember(id, text) {
      if (!has('voice') || has('history')) return;
      recent.set(id, text);
      if (recent.size > 4) recent.delete(recent.keys().next().value);
    },
    async *audio(id, signal, cachedOnly = false) {
      if (!available('voice')) throw new MobileVoiceError('voice_permission');
      const lookup = () =>
        has('history') ? pairs().find((turn) => turn.id === id)?.answer : recent.get(id);
      const text = lookup();
      if (!text) throw new MobileVoiceError('voice_reply');
      // Mirroring an answer spoken on the PC must never start a second TTS job.
      const packets = has('history') && cached(id);
      if (packets?.length) {
        let total = 0;
        for (const { sampleRate, pcm } of packets) {
          signal.throwIfAborted();
          total += pcm.byteLength / 2;
          if (
            !available('voice') ||
            cached(id) !== packets ||
            sampleRate !== 24000 ||
            total > 24000 * 2 * 180
          )
            throw Error();
          yield pcm16(pcm);
        }
        return;
      }
      if (cachedOnly) throw new MobileVoiceError('voice_reply');
      for await (const packet of synthesize(text, signal)) {
        signal.throwIfAborted();
        if (!available('voice') || text !== lookup()) throw Error();
        yield packet;
      }
    },
  };
}

// A source sentence is returned as mono 24 kHz float32 by the Desktop voice
// engine. Transfer PCM16LE in bounded frames. No audio files on either device.
export async function* mobileSpeech(text, language, synthesize, signal, { external = false } = {}) {
  if (!language || language === 'off') throw new MobileVoiceError('voice_permission');
  const sentences = new SentenceBuffer()
    .push(text, true)
    .filter((sentence) => external || !speechLanguageMismatch(sentence, language));
  if (!sentences.length) throw new MobileVoiceError('voice_language');
  if (sentences.length > 100) throw new MobileVoiceError('voice_length');
  let total = 0;
  for (const sentence of sentences) {
    if (sentence.length > 1200) throw new MobileVoiceError('voice_length');
    signal.throwIfAborted();
    const res = await synthesize(sentence, signal);
    if (
      !res.ok ||
      res.headers.get('content-type') !== 'application/octet-stream' ||
      res.headers.get('x-sample-rate') !== '24000'
    ) {
      await res.body?.cancel();
      throw new MobileVoiceError('voice_engine');
    }
    const pcm = await readVoicePcm(res);
    total += pcm.byteLength / 2;
    if (total > 24000 * 2 * 180) throw Error();
    yield pcm16(pcm);
  }
}

function pcm16(pcm) {
  if (!pcm.byteLength || pcm.byteLength % 4 || pcm.byteLength > 24000 * 4 * 45) throw Error();
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = Buffer.alloc(pcm.byteLength / 2);
  for (let i = 0; i < out.length; i += 2) {
    const value = samples.getFloat32(i * 2, true);
    if (!Number.isFinite(value)) throw Error();
    out.writeInt16LE(Math.round(Math.min(1, Math.max(-1, value)) * 32767), i);
  }
  return out;
}
