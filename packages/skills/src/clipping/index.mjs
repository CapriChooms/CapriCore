// SPDX-License-Identifier: GPL-3.0-only
import { isRecord, noInput, SKILL_API_VERSION } from '../../../skill-sdk/src/index.mjs';
import { validClipLength, validClipSettings } from './settings.mjs';

const local = ['host', 'settings'];
const saveInput = (input) =>
  noInput(input) ||
  (isRecord(input) &&
    Object.keys(input).length === 1 &&
    Number.isInteger(input.durationSeconds) &&
    input.durationSeconds >= 1 &&
    input.durationSeconds <= 600);
const resizeInput = (input) =>
  isRecord(input) &&
  Object.keys(input).length === 2 &&
  validClipLength(input.seconds) &&
  Number.isInteger(input.retentionSeconds) &&
  input.retentionSeconds >= input.seconds &&
  input.retentionSeconds <= 600;
const state = (s) =>
  isRecord(s) &&
  ['off', 'starting', 'recording', 'saving'].includes(s.phase) &&
  (s.phase === 'off' ? s.mode === undefined : ['replay', 'manual'].includes(s.mode)) &&
  Number.isSafeInteger(s.seconds) &&
  s.seconds >= 0 &&
  (s.mode === 'manual' || s.seconds <= 600);
const issue = (error, fallback) =>
  [
    'display',
    'audio',
    'encoder',
    'tools',
    'install',
    'integrity',
    'space',
    'options',
    'capture',
    'storage',
    'unsupported',
    'slow',
  ].includes(error?.message)
    ? error.message
    : fallback;

export const clippingSkill = {
  manifest: {
    id: 'capri.clipping',
    version: '1.0.0',
    apiVersion: SKILL_API_VERSION,
    requires: ['open', 'inspect', 'remember'],
    ui: { sectionId: 'clipping', labelKey: 'Clipping' },
    commands: {
      inspect: { input: noInput, output: isRecord, sources: ['settings'] },
      start: { input: validClipSettings, output: state, sources: local },
      'start-recording': { input: validClipSettings, output: state, sources: local },
      'stop-recording': { input: noInput, output: state, sources: local },
      save: { input: saveInput, output: state, sources: local },
      resize: { input: resizeInput, output: state, sources: ['host'] },
      snapshot: { input: noInput, output: state, sources: local },
      stop: { input: noInput, output: state, sources: local },
    },
    events: { changed: state },
  },
  create({ ports, emit }) {
    let run, problem, last;
    function snapshot() {
      return {
        phase: !run ? 'off' : run.saving ? 'saving' : run.handle ? 'recording' : 'starting',
        mode: run?.mode,
        seconds: run?.seconds ?? 0,
        problem,
        last,
      };
    }
    function publish() {
      const current = snapshot();
      emit('changed', current);
      return current;
    }
    function end(owner, reason) {
      if (!owner || owner !== run) return snapshot();
      run = undefined;
      owner.signal.removeEventListener('abort', owner.stop);
      owner.control.abort();
      problem = reason;
      return publish();
    }
    async function start(cfg, signal, mode) {
      if (run) return run.mode === mode ? snapshot() : { ...snapshot(), problem: 'busy' };
      const session = {
        mode,
        control: new AbortController(),
        signal,
        seconds: 0,
        stop: () => end(session),
      };
      run = session;
      problem = last = undefined;
      signal.addEventListener('abort', session.stop, { once: true });
      publish();
      try {
        const handle = await ports.open(
          { ...cfg },
          {
            mode,
            signal: session.control.signal,
            progress(seconds) {
              if (session !== run) return;
              const limit = mode === 'manual' ? Number.MAX_SAFE_INTEGER : 600;
              const elapsed = Math.max(0, Math.min(limit, Math.floor(seconds)));
              if (session.seconds === elapsed) return;
              session.seconds = elapsed;
              publish();
            },
            failed: (error) => end(session, issue(error, 'capture')),
          },
        );
        if (session !== run) return snapshot();
        ports.remember(cfg);
        session.settings = cfg;
        session.handle = handle;
        return publish();
      } catch (error) {
        return end(session, issue(error, 'capture'));
      }
    }
    async function resize({ seconds, retentionSeconds }, signal) {
      const session = run;
      if (!session?.handle || session.mode !== 'replay' || session.saving || session.resizing)
        return { ...snapshot(), error: 'busy' };
      const active = AbortSignal.any([signal, session.control.signal]);
      session.resizing = true;
      try {
        const commit = await session.handle.prepareRetention(retentionSeconds, active);
        active.throwIfAborted();
        const settings = { ...session.settings, seconds };
        ports.remember(settings);
        commit();
        session.settings = settings;
        return snapshot();
      } catch (error) {
        return { ...snapshot(), error: issue(error, 'options') };
      } finally {
        session.resizing = false;
      }
    }
    async function save(signal, durationSeconds) {
      const session = run;
      if (!session?.handle) return { ...snapshot(), problem: session ? 'warming' : 'inactive' };
      if (session.saving || session.resizing || session.mode !== 'replay')
        return { ...snapshot(), problem: 'busy' };
      session.saving = true;
      problem = last = undefined;
      publish();
      try {
        const result = await session.handle.save(
          AbortSignal.any([signal, session.control.signal]),
          durationSeconds,
        );
        if (session !== run) return snapshot();
        last = { mode: session.mode, seconds: result.seconds, bytes: result.bytes };
      } catch (error) {
        if (session !== run) return snapshot();
        problem = error?.message === 'warming' ? 'warming' : issue(error, 'save');
      }
      session.saving = false;
      return publish();
    }
    async function stopRecording(signal) {
      const session = run;
      if (session?.mode !== 'manual') return snapshot();
      if (!session.handle) return end(session);
      if (session.finishing) return session.finishing;
      session.saving = true;
      const active = AbortSignal.any([signal, session.control.signal]);
      session.finishing = Promise.resolve().then(async () => {
        try {
          active.throwIfAborted();
          const result = await session.handle.finish(active);
          if (session !== run) return snapshot();
          last = { mode: session.mode, seconds: result.seconds, bytes: result.bytes };
          return end(session);
        } catch (error) {
          return end(session, issue(error, 'save'));
        }
      });
      publish();
      return session.finishing;
    }
    return {
      async invoke(command, input, { signal }) {
        if (command === 'inspect') {
          try {
            return { ...(await ports.inspect(signal)), state: snapshot() };
          } catch (error) {
            return { error: issue(error, 'capture'), state: snapshot() };
          }
        }
        if (command === 'start') return start(input, signal, 'replay');
        if (command === 'start-recording') return start(input, signal, 'manual');
        if (command === 'stop-recording') return stopRecording(signal);
        if (command === 'save') return save(signal, input?.durationSeconds);
        if (command === 'resize') return resize(input, signal);
        if (command === 'stop') return end(run);
        return snapshot();
      },
      dispose: () => {
        end(run);
      },
    };
  },
};
