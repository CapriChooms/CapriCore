// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { clippingSkill } from '../../../packages/skills/src/clipping/index.mjs';
import {
  clipDefaults,
  rates,
  sizes,
  validClipLength,
  validClipSettings,
  resolveClip,
} from '../../../packages/skills/src/clipping/settings.mjs';
import {
  captureApplication,
  deviceProvider,
  run,
  processOptions,
} from '../../../integrations/clipping/devices.mjs';
import { record } from '../../../integrations/clipping/ffmpeg.mjs';
import { findTools, toolPreparation } from '../../../integrations/clipping/toolchain.mjs';
import { recordWindow } from '../../../integrations/clipping/window-recording.mjs';
import { prepareNativeHelper } from '../native-helper.mjs';
import { Preferences } from '../preferences.mjs';
import { defaultClippingShortcuts, validateClippingShortcuts } from './clipping-shortcuts.mjs';

export function registerClipping({
  skills,
  root,
  state,
  windowsAudio,
  screen,
  globalShortcut,
  folder,
  chooseDirectory,
  shell,
  enabled,
  available,
  visible,
  changed,
  installation,
  feedback,
  clipEditor,
  verification,
  createDeviceProvider = deviceProvider,
}) {
  const skillId = 'capri.clipping';
  const invoke = (command, input, source = 'host') =>
    skills.call({ skillId, command, input }, { source });
  const preferences = new Preferences(path.join(state, 'clipping.json'), clipDefaults, (v) => {
    if (!validClipSettings(v)) throw Error('options');
    return { ...v };
  });
  const controls = new Preferences(
    path.join(state, 'clipping-controls.json'),
    { directory: '', shortcuts: defaultClippingShortcuts },
    ({ directory, shortcuts }) => {
      if (
        typeof directory !== 'string' ||
        directory.length > 32767 ||
        /[\0\r\n]/u.test(directory) ||
        (directory && !path.isAbsolute(directory))
      )
        throw Error('folder');
      return { directory, shortcuts: validateClippingShortcuts(shortcuts) };
    },
    160_000,
  );
  const outputFolder = () => controls.value.directory || folder();
  const preparation = toolPreparation(root, installation);
  // Playing an existing file does not require the capture GPU or a display.
  async function editorTools(signal, { allowPrepare = true } = {}) {
    try {
      return await findTools(root, {
        signal,
        async check({ ffmpeg, ffprobe }, active) {
          const options = { ...processOptions(active), timeout: 5000 };
          const [video, probe] = await Promise.all([
            run(ffmpeg, ['-version'], options),
            run(ffprobe, ['-version'], options),
          ]);
          return (
            video.stdout.startsWith('ffmpeg version ') &&
            probe.stdout.startsWith('ffprobe version ')
          );
        },
      });
    } catch (error) {
      signal.throwIfAborted();
      // Scrolling through a library must not trigger a tool installation.
      if (!allowPrepare) throw error;
      return preparation.prepare();
    }
  }
  const devices = createDeviceProvider({
    root,
    getTools(signal) {
      signal?.throwIfAborted();
      if (!enabled() || !available()) throw Error('inactive');
      return preparation.prepare();
    },
    windowsAudio,
    listDisplays: () => screen.getAllDisplays(),
    async windowsDisplays(signal) {
      const file = await prepareNativeHelper(root, 'clip-displays');
      const { stdout } = await run(file, [], { ...processOptions(signal), timeout: 5000 });
      return JSON.parse(stdout);
    },
  });
  let inspecting;
  function capabilities(signal) {
    if (!inspecting) {
      const task = devices(signal, current.phase === 'off').finally(() => {
        if (inspecting === task) inspecting = undefined;
      });
      inspecting = task;
    }
    return inspecting;
  }
  let current = { phase: 'off', seconds: 0 };
  let lastCaptureFailure;
  let pendingDisplay;
  let unavailableShortcuts = [];
  let picking = false;
  let selectedFolder;
  let folderPickerGeneration = 0;
  function clearFolderPreview() {
    selectedFolder = undefined;
    folderPickerGeneration++;
  }
  let captureRetention = 0;
  const registered = new Map();
  const jobs = new Set();
  let windowJob;
  const canRecordWindow = () => enabled() && available() && !verification && !windowJob;
  async function captureWindow({ seconds, frame, validate, signal, app }) {
    if (!canRecordWindow()) throw Error('inactive');
    const owner = (windowJob = new AbortController());
    const active = AbortSignal.any([signal, owner.signal]);
    const task = (async () => {
      const tools = await findTools(root, { signal: active, allowInstall: false });
      active.throwIfAborted();
      if (!enabled() || !available()) throw Error('inactive');
      const saved = await recordWindow({
        seconds,
        frame,
        validate,
        tools,
        folder: outputFolder(),
        signal: active,
        capture: { app, date: new Date() },
        onSaved: clipEditor?.remember,
      });
      if (enabled() && available() && !active.aborted) {
        changed(stateSnapshot(), null);
        feedback({ last: { mode: 'manual', seconds: saved.seconds, bytes: saved.bytes } });
      }
      return saved;
    })();
    jobs.add(task);
    try {
      return await task;
    } finally {
      jobs.delete(task);
      if (windowJob === owner) windowJob = null;
    }
  }
  const replaySeconds = (options) =>
    Math.max(options.seconds, ...controls.value.shortcuts.clips.map(({ seconds }) => seconds));
  const stateSnapshot = () => ({
    ...current,
    ...(clipEditor?.id && { editId: clipEditor.id }),
    enabled: enabled(),
    clipLength: preferences.value.seconds,
    unavailableShortcuts,
    ...(current.mode === 'replay' && { retentionSeconds: captureRetention }),
  });
  skills.register(clippingSkill, {
    async inspect(signal) {
      const { displays, audio, encoders } = await capabilities(signal);
      return {
        settings: preferences.snapshot(),
        encoders,
        displays: displays.map(({ id, width, height, label, hz }) => ({
          id,
          width,
          height,
          label,
          hz,
        })),
        audio: audio.map(({ id, kind, label }) => ({ id, kind, label })),
      };
    },
    remember: (v) => preferences.set(v),
    async open(options, session) {
      await Promise.allSettled([...jobs]);
      session.signal.throwIfAborted();
      const capabilities = await devices(session.signal);
      const cfg = resolveClip(options, capabilities);
      session.signal.throwIfAborted();
      if (!enabled() || !available() || verification) throw Error('capture');
      cfg.retentionSeconds = session.mode === 'replay' ? replaySeconds(options) : undefined;
      return record(cfg, {
        ...session,
        failed(error) {
          if (session.signal.aborted) return;
          lastCaptureFailure = {
            code: /^CAPRI_CLIP_[A-Z_]{1,32}$/.test(error.code) ? error.code : 'CAPRI_CLIP_CAPTURE',
            fps: cfg.fps,
            width: cfg.w,
            height: cfg.h,
            tracks: cfg.audio.length,
            manual: session.mode === 'manual',
            elapsedSeconds: current.seconds,
          };
          session.failed(error);
        },
        tools: capabilities.tools,
        captureApp: (display, signal) =>
          captureApplication(display, capabilities.displays.length, signal, () =>
            prepareNativeHelper(root, 'clip-displays'),
          ),
        onSaved: clipEditor?.remember,
        folder: outputFolder(),
        cache: path.join(root, '.runtime', 'clipping'),
        windowsAudio,
        track(job) {
          jobs.add(job);
          const release = () => jobs.delete(job);
          void job.then(release, release);
        },
      });
    },
  });
  async function save(source = 'host', durationSeconds) {
    if (!available()) return stateSnapshot();
    const input = { durationSeconds: durationSeconds ?? preferences.value.seconds };
    const result =
      enabled() && current.mode !== 'manual'
        ? await invoke('save', input, source).catch(() => ({ ...current, problem: 'save' }))
        : { ...current, problem: 'inactive' };
    if (available() && (result.problem || result.last)) feedback(result);
    return { ...stateSnapshot(), ...result };
  }
  async function start(mode, settings, source) {
    if (!enabled() || !available()) return { ...stateSnapshot(), problem: 'inactive' };
    if (picking || current.phase !== 'off') return { ...stateSnapshot(), problem: 'busy' };
    if (!validClipSettings(settings) || !settings.display) {
      const result = { ...stateSnapshot(), problem: 'options' };
      if (source === 'host') feedback(result);
      return result;
    }
    const action = mode === 'manual' ? 'start-recording' : 'start';
    captureRetention = mode === 'replay' ? replaySeconds(settings) : 0;
    const result = await invoke(action, settings, source);
    return { ...stateSnapshot(), ...result };
  }
  let finishing;
  function finishRecording(source = 'host') {
    if (current.mode !== 'manual') return Promise.resolve(stateSnapshot());
    if (finishing) return finishing;
    const task = invoke('stop-recording', undefined, source)
      .then((result) => {
        if (result.last && available()) feedback(result);
        return { ...stateSnapshot(), ...result };
      })
      .finally(() => {
        if (finishing === task) finishing = undefined;
      });
    finishing = task;
    return task;
  }
  async function toggle(mode) {
    if (!enabled() || !available()) return;
    if (current.phase === 'off') await start(mode, preferences.snapshot(), 'host');
    else if (current.mode !== mode) feedback({ problem: 'busy' });
    else if (mode === 'manual') await finishRecording();
    else await invoke('stop');
  }
  function refreshShortcuts() {
    const wanted = new Map();
    if (enabled() && !verification) {
      const { toggleReplay, saveClip, toggleRecording, clips } = controls.value.shortcuts;
      for (const [key, handler] of [
        [toggleReplay, () => toggle('replay')],
        [saveClip, () => current.mode === 'replay' && save()],
        [toggleRecording, () => toggle('manual')],
        ...clips.map(({ accelerator, seconds }) => [
          accelerator,
          () => current.mode === 'replay' && save('host', seconds),
        ]),
      ])
        if (key) wanted.set(key, handler);
    }
    for (const key of registered.keys()) {
      if (wanted.has(key)) continue;
      globalShortcut.unregister(key);
      registered.delete(key);
    }
    unavailableShortcuts = [];
    for (const [key, handler] of wanted) {
      if (registered.has(key)) {
        registered.set(key, handler);
        continue;
      }
      try {
        const ok = globalShortcut.register(key, () => {
          void Promise.resolve()
            .then(() => registered.get(key)?.())
            .catch(() => {
              if (enabled() && available()) feedback({ problem: 'capture' });
            });
        });
        if (ok) {
          registered.set(key, handler);
          continue;
        }
      } catch {
        // The operating system or another program can reserve a key.
      }
      unavailableShortcuts.push(key);
    }
  }
  skills.subscribe({ skillId, event: 'changed' }, ({ data }) => {
    pendingDisplay = undefined;
    const previous = stateSnapshot();
    current = data;
    changed(stateSnapshot(), previous);
    if (data.phase === 'off' && data.problem && available()) feedback(data);
  });
  return {
    get active() {
      return current.phase !== 'off';
    },
    diagnostics() {
      return { active: current.phase !== 'off', lastFailure: lastCaptureFailure };
    },
    get state() {
      return stateSnapshot();
    },
    refreshEnabled() {
      refreshShortcuts();
      changed(stateSnapshot(), null);
    },
    prepare() {
      if (!enabled() || !available()) return;
      void preparation.prepare().catch((error) => {
        if (enabled() && available() && error.name !== 'AbortError')
          feedback({
            problem: ['space', 'integrity', 'tools', 'encoder'].includes(error.message)
              ? error.message
              : 'install',
          });
      });
    },
    disable() {
      clipEditor?.close();
      windowJob?.abort();
      pendingDisplay = undefined;
      this.refreshEnabled();
      inspecting = undefined;
      preparation.cancel();
      if (current.phase !== 'off') void invoke('stop').catch(() => {});
    },
    async settled() {
      windowJob?.abort();
      pendingDisplay = undefined;
      preparation.cancel();
      if (current.mode === 'manual') await finishRecording();
      else if (current.phase !== 'off') await invoke('stop');
      return Promise.allSettled([...jobs, preparation.settled(), clipEditor?.settled()]);
    },
    save,
    finishRecording,
    canRecordWindow,
    captureWindow,
    stop() {
      pendingDisplay = undefined;
      if (current.phase !== 'off') void invoke('stop').catch(() => {});
    },
    clearFolderPreview,
    async toolbar({ action, seconds } = {}, { role }) {
      if (role !== 'companion') throw Error('Clipping toolbar is unavailable.');
      if (!available() || !enabled()) return { ...stateSnapshot(), error: 'inactive' };
      if (action === 'stop' && seconds === undefined) {
        if (current.mode !== 'replay' || current.phase !== 'recording')
          return { ...stateSnapshot(), error: 'busy' };
        await invoke('stop');
        return stateSnapshot();
      }
      if (action === 'start' && seconds === undefined) {
        if (current.phase !== 'off' || picking || pendingDisplay)
          return { ...stateSnapshot(), error: 'busy' };
        const settings = preferences.snapshot();
        if (!settings.display) {
          // Match Settings on first use. Never substitute another screen for a saved one.
          const request = {};
          pendingDisplay = request;
          try {
            const { displays, encoders } = await capabilities();
            if (pendingDisplay !== request || preferences.value.display) return stateSnapshot();
            if (displays.length !== 1) return { ...stateSnapshot(), error: 'chooseDisplay' };
            const [display] = displays;
            settings.display = display.id;
            settings.height = Math.min(settings.height, sizes(display).at(-1).height);
            settings.seconds = preferences.value.seconds;
            settings.fps = rates(display.hz)[0];
            if (!encoders[settings.codec]) settings.codec = Object.keys(encoders)[0];
            if (!settings.codec) return { ...stateSnapshot(), error: 'encoder' };
          } catch (error) {
            const known = [
              'tools',
              'install',
              'integrity',
              'unsupported',
              'display',
              'encoder',
              'space',
            ];
            return {
              ...stateSnapshot(),
              error: known.includes(error.message) ? error.message : 'capture',
            };
          } finally {
            if (pendingDisplay === request) pendingDisplay = undefined;
          }
        }
        return start('replay', settings, 'host');
      }
      if (action === 'save' && seconds === undefined) {
        if (current.mode !== 'replay' || current.phase !== 'recording')
          return { ...stateSnapshot(), error: 'inactive' };
        return save();
      }
      if (action !== 'duration' || !validClipLength(seconds))
        return { ...stateSnapshot(), error: 'options' };
      const previous = stateSnapshot();
      if (seconds === previous.clipLength) return previous;
      if (current.phase === 'starting' || current.phase === 'saving' || picking)
        return { ...previous, error: 'busy' };
      try {
        const settings = { ...preferences.snapshot(), seconds };
        if (current.mode === 'replay') {
          const retentionSeconds = replaySeconds(settings);
          const result = await invoke('resize', { seconds, retentionSeconds });
          if (result.error) return { ...stateSnapshot(), error: result.error };
          captureRetention = retentionSeconds;
        } else preferences.set(settings);
      } catch {
        return { ...stateSnapshot(), error: 'options' };
      }
      const next = stateSnapshot();
      changed(next, previous);
      return next;
    },
    async request({ action, settings } = {}, { role }) {
      if (action === 'edit') {
        if (
          !clipEditor ||
          !available() ||
          !enabled() ||
          !(role === 'companion' || (role === 'settings' && visible()))
        )
          return false;
        return clipEditor.open(settings);
      }
      if (role !== 'settings' || (action !== 'inspect' && !visible()))
        throw Error('Open Clipping in Settings.');
      if (action === 'editor') {
        if (!clipEditor || !available() || !enabled()) return { error: 'inactive' };
        return clipEditor.request(settings, outputFolder(), editorTools);
      }
      if (action === 'stop') {
        const result = await invoke('stop', undefined, role);
        return { ...stateSnapshot(), ...result };
      }
      if (action === 'discardFolder') {
        clearFolderPreview();
        return { outputFolder: outputFolder(), defaultOutputFolder: folder() };
      }
      if (!available()) throw Error('Clipping unavailable.');
      if (action === 'folder') {
        const target = outputFolder();
        await mkdir(target, { recursive: true, mode: 0o700 });
        if (await shell.openPath(target)) throw Error('Folder unavailable.');
        return stateSnapshot();
      }
      if (action === 'inspect') {
        return {
          ...(await invoke(action, undefined, role)),
          settings: preferences.snapshot(),
          state: stateSnapshot(),
          outputFolder: outputFolder(),
          defaultOutputFolder: folder(),
          shortcuts: controls.snapshot().shortcuts,
          unavailableShortcuts,
        };
      }
      if (action === 'save') return save(role);
      if (action === 'stopRecording') return finishRecording(role);
      if (action === 'start') return start('replay', settings, role);
      if (action === 'record') return start('manual', settings, role);
      if (!enabled() || current.phase !== 'off' || picking) return { error: 'busy' };
      if (action === 'configure') {
        if (!validClipSettings(settings) || !settings.display) return { error: 'options' };
        const previous = stateSnapshot();
        const stored = preferences.set(settings);
        if (stored.seconds !== previous.clipLength) changed(stateSnapshot(), previous);
        return { settings: stored };
      }
      if (action === 'shortcuts') {
        let shortcuts;
        try {
          shortcuts = validateClippingShortcuts(settings);
        } catch {
          return { error: 'shortcuts' };
        }
        controls.set({ ...controls.value, shortcuts });
        refreshShortcuts();
        return { shortcuts, unavailableShortcuts };
      }
      if (action === 'setFolder') {
        if (settings !== '' && (selectedFolder === undefined || settings !== selectedFolder))
          return { error: 'folder' };
        controls.set({ ...controls.value, directory: settings });
        clipEditor?.leaveLibrary?.();
        selectedFolder = undefined;
        return { outputFolder: outputFolder(), defaultOutputFolder: folder() };
      }
      if (['resetFolder', 'chooseFolder', 'selectFolder'].includes(action)) {
        picking = true;
        const generation = folderPickerGeneration;
        try {
          const selection =
            action === 'resetFolder' ? '' : await chooseDirectory(selectedFolder ?? outputFolder());
          if (
            selection !== undefined &&
            generation === folderPickerGeneration &&
            visible() &&
            enabled() &&
            available() &&
            current.phase === 'off'
          ) {
            const directory = selection && path.normalize(selection);
            if (action === 'selectFolder') {
              selectedFolder = directory;
              return { outputFolder: directory, defaultOutputFolder: folder() };
            }
            controls.set({ ...controls.value, directory });
            clipEditor?.leaveLibrary?.();
          }
          return {
            ...(action !== 'selectFolder' && { outputFolder: outputFolder() }),
            defaultOutputFolder: folder(),
          };
        } finally {
          picking = false;
        }
      }
      throw Error('Invalid clipping action.');
    },
  };
}
