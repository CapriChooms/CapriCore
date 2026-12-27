// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { inspectClip } from '../../../integrations/clipping/trim.mjs';
import { clipFrame } from '../../../integrations/clipping/preview.mjs';
import { preparePlayback } from '../../../integrations/clipping/playback.mjs';
import { createClipExports } from './clip-exports.mjs';
import { savedClip, streamClip } from './clip-source.mjs';
import { readClipName } from '../../../packages/skills/src/clipping/names.mjs';

async function readLibrary(folder, known, signal) {
  let directory;
  try {
    directory = await realpath(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
  const files = (await readdir(directory, { withFileTypes: true })).filter(
    (entry) => entry.isFile() && readClipName(entry.name),
  );
  const sources = new Map();
  // Listing reads metadata only. Decode thumbnails separately and on demand.
  async function readNext() {
    while (files.length) {
      signal.throwIfAborted();
      const file = path.join(directory, files.pop().name);
      let source = known.get(file);
      if (
        source &&
        !(await source.verify().then(
          () => true,
          () => false,
        ))
      )
        source = null;
      source ??= await savedClip(file).catch(() => null);
      if (source && path.dirname(source.file) === directory) sources.set(source.id, source);
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, readNext));
  return sources;
}

export function createClipEditor({ available, shell, navigate, chooseVideo, notify = () => {} }) {
  const exports = createClipExports({ available, shell, notify, withReplacement });
  let swapping, removing, thumbnailTools;
  const thumbnails = new Map();
  const draining = new Map();
  let latest,
    selected,
    scan,
    picked,
    picker,
    generation = 0;
  let library = new Map();
  const pending = new Set();
  async function track(task) {
    pending.add(task);
    try {
      return await task;
    } finally {
      pending.delete(task);
    }
  }
  function stopPreview(entry) {
    const file = entry.source.file;
    const closing = Promise.allSettled([
      draining.get(file),
      ...entry.readers,
      ...entry.previews.values(),
      entry.framePending,
      entry.inspection,
    ]);
    draining.set(file, closing);
    void track(closing).then(() => {
      if (draining.get(file) === closing) draining.delete(file);
    });
    entry.controller.abort();
    for (const work of entry.previews.values())
      void track(work.then(({ dispose }) => dispose()).catch(() => {}));
    entry.previews.clear();
  }
  function release() {
    const entry = selected;
    if (!entry) return;
    selected = null;
    stopPreview(entry);
  }
  async function stopReaders(file) {
    const task = thumbnails.get(file);
    task?.controller.abort();
    await Promise.allSettled([task?.reading, draining.get(file)]);
  }
  // Chromium can leave a paused range request open indefinitely. Stop only
  // this file's readers, after rendering and probing the replacement.
  async function withReplacement(source, commit) {
    const entry = selected?.source.file === source.file ? selected : null;
    const gate = Promise.withResolvers();
    swapping = { file: source.file, done: gate.promise };
    try {
      if (entry) stopPreview(entry);
      await stopReaders(source.file);
      await commit();
      await replaced(source, entry);
    } catch (error) {
      // Retain the edit and allow Retry or Save a copy after an external lock.
      if (entry?.media && entry === selected) {
        entry.controller = new AbortController();
        entry.media = { ...entry.media, signal: entry.controller.signal };
      }
      throw error;
    } finally {
      swapping = undefined;
      gate.resolve();
    }
  }
  async function replaced(source, entry) {
    // Refresh the file identity but keep the library/notification handle valid.
    const next = await savedClip(source.file, source.tools).catch(() => null);
    if (entry && entry === selected) release();
    if (!next) return;
    next.id = source.id;
    if (library.get(source.id) === source) library.set(source.id, next);
    if (latest === source) latest = next;
    if (picked === source) picked = next;
  }
  function leaveLibrary() {
    picker = picked = undefined;
    scan?.controller.abort();
    thumbnailTools?.controller.abort();
    thumbnailTools = undefined;
    for (const task of thumbnails.values()) task.controller.abort();
    library.clear();
    release();
  }
  async function list(folder) {
    scan?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    const known = new Map([...library.values()].map((item) => [item.file, item]));
    if (latest) known.set(latest.file, latest);
    scan = { controller };
    try {
      if (removing) await removing.done;
      signal.throwIfAborted();
      const sources = await readLibrary(folder, known, signal);
      signal.throwIfAborted();
      // Permit a new lookup after the tools have finished installing. A
      // failed lookup must not restart on every tile of the same view.
      if (thumbnailTools?.failed) thumbnailTools = undefined;
      library = sources;
      const clips = [...library.values()].map(({ id, file, size, date }) => ({
        id,
        name: path.basename(file),
        size,
        date,
      }));
      clips.sort((a, b) => b.date - a.date || a.name.localeCompare(b.name));
      return { clips, jobs: exports.snapshot() };
    } finally {
      if (scan?.controller === controller) scan = null;
    }
  }

  // Only list() issues library permissions. A manually picked video or a
  // notification ID is not a library entry until found in the current folder.
  async function verifyLibrarySource(source, folder, signal) {
    signal?.throwIfAborted();
    const directory = await realpath(folder);
    if (path.dirname(source.file) !== directory || !readClipName(path.basename(source.file)))
      throw Error('source');
    await source.verify();
    signal?.throwIfAborted();
    if (!available() || library.get(source.id) !== source) throw Error('source');
  }

  // Reuse tool discovery, not the pixels. Cancel an obsolete read before
  // replacing or trashing the file, and never send a stale frame to Settings.
  async function thumbnail(source, folder, getTools) {
    const { file } = source;
    if (thumbnails.size >= 2 || thumbnails.has(file)) return { error: 'busy' };
    const task = { controller: new AbortController() };
    const { signal } = task.controller;
    thumbnails.set(file, task);
    try {
      await verifyLibrarySource(source, folder, signal);
      let tools = source.tools;
      if (!tools) {
        if (!thumbnailTools) {
          const controller = new AbortController();
          const lookup = { controller };
          lookup.result = Promise.resolve(
            getTools(controller.signal, { allowPrepare: false }),
          ).catch((error) => {
            lookup.failed = true;
            throw error;
          });
          thumbnailTools = lookup;
        }
        tools = await thumbnailTools.result;
        await verifyLibrarySource(source, folder, signal);
      }
      // Avoid the black first frame of a video fade. Very short cuts fall back to their last frame.
      task.reading = clipFrame({ file, tools, signal, seconds: 0.5, fallbackToEnd: true });
      const bytes = await task.reading;
      await verifyLibrarySource(source, folder, signal);
      return { bytes: new Uint8Array(bytes) };
    } finally {
      thumbnails.delete(file);
    }
  }

  async function trash(source, folder) {
    const { file } = source;
    if (removing || scan || selected?.source.file === file || exports.uses(file))
      return { error: 'busy' };
    const gate = Promise.withResolvers();
    removing = { file, done: gate.promise };
    try {
      await stopReaders(file);
      await verifyLibrarySource(source, folder);
      // No permanent-delete fallback if the OS recycle bin is unavailable.
      await shell.trashItem(file);
      library.delete(source.id);
      if (latest?.file === file) latest = undefined;
      if (picked?.file === file) picked = undefined;
      return { ok: true };
    } finally {
      removing = undefined;
      gate.resolve();
    }
  }

  async function select(id, token, getTools) {
    const lookup = () =>
      library.get(id) ?? (picked?.id === id ? picked : latest?.id === id && latest);
    let source = lookup();
    if (!source || typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token))
      return { error: 'source' };
    if (removing?.file === source.file) return { error: 'busy' };
    release();
    const entry = (selected = {
      source,
      token,
      controller: new AbortController(),
      readers: new Set(),
      previews: new Map(),
      url: 'capri-clip://' + randomUUID() + '/',
    });
    const { signal } = entry.controller;
    if (swapping?.file === source.file) {
      await swapping.done;
      signal.throwIfAborted();
      source = lookup();
      if (!source) return { error: 'source' };
      entry.source = source;
    }
    signal.throwIfAborted();
    const tools = source.tools ?? (await getTools(signal));
    signal.throwIfAborted();
    await source.verify();
    const media = { file: source.file, tools, signal };
    entry.inspection = inspectClip(media);
    const info = await entry.inspection;
    signal.throwIfAborted();
    Object.assign(entry, { info, media, tools });
    return { info, url: entry.url + 'source' };
  }

  async function prepare(entry, kind) {
    const { media, info } = entry;
    await entry.source.verify();
    const preview = await preparePlayback({ ...media, info, kind, memory: info.duration <= 15 });
    try {
      const type = kind === 'video' ? 'video/webm' : 'audio/webm';
      if (preview.bytes) {
        const { bytes, peaks, dispose } = preview;
        return { peaks, dispose, source: { bytes, size: bytes.length, type } };
      }
      return { ...preview, source: await savedClip(preview.file, null, type) };
    } catch (error) {
      await preview.dispose();
      throw error;
    }
  }

  // Only the validated Settings main frame can request edits. The renderer
  // never supplies a file path, executable name, FFmpeg argument or output name.
  async function request(value = {}, folder, getTools) {
    const { action, id, token, kind, seconds, large, edits } = value;
    if (!available()) return { error: 'inactive' };
    if (action === 'list') return list(folder);
    if (['thumbnail', 'reveal', 'trash'].includes(action)) {
      if (typeof id !== 'string' || Object.keys(value).some((k) => k !== 'action' && k !== 'id'))
        return { error: 'invalid' };
      const source = library.get(id);
      if (!source) return { error: 'source' };
      if (swapping?.file === source.file || removing?.file === source.file)
        return { error: 'busy' };
      if (action === 'thumbnail') return thumbnail(source, folder, getTools);
      if (action === 'trash') return trash(source, folder);
      await verifyLibrarySource(source, folder);
      if (removing?.file === source.file || swapping?.file === source.file)
        return { error: 'busy' };
      shell.showItemInFolder(source.file);
      return { ok: true };
    }
    if (action === 'pick' && !picker && chooseVideo) {
      const current = (picker = {});
      try {
        const file = await chooseVideo(folder);
        if (!file) return { cancelled: true };
        const source = await savedClip(file);
        if (picker !== current || !available()) return { error: 'inactive' };
        picked = source;
        return { id: picked.id, name: path.basename(picked.file) };
      } finally {
        if (picker === current) picker = undefined;
      }
    }
    if (action === 'info') return select(id, token, getTools);
    if (['folder', 'cancel', 'dismiss'].includes(action)) return exports.command(action, id);
    const entry = selected;
    if (!entry || entry.token !== token) return { error: 'source' };
    if (action === 'release') {
      release();
      return { ok: true };
    }
    const { source, info, media } = entry;
    if (!info) return { error: 'source' };
    if (
      action === 'prepare' &&
      (kind === 'video' ||
        (typeof kind === 'string' &&
          /^audio-[01]$/.test(kind) &&
          Number(kind.at(-1)) < info.tracks))
    ) {
      if (!entry.previews.has(kind)) entry.previews.set(kind, prepare(entry, kind));
      const { peaks } = await entry.previews.get(kind);
      media.signal.throwIfAborted();
      return { url: entry.url + kind, peaks };
    }
    if (
      action === 'frame' &&
      Number.isFinite(seconds) &&
      seconds >= 0 &&
      seconds <= info.duration &&
      typeof large === 'boolean' &&
      !entry.framePending
    ) {
      const frame = Promise.withResolvers();
      entry.framePending = frame.promise;
      try {
        await source.verify();
        return await clipFrame({ ...media, seconds, large });
      } finally {
        frame.resolve();
        entry.framePending = null;
      }
    }
    if (action === 'save') {
      await source.verify();
      media.signal.throwIfAborted();
      return exports.enqueue(entry, edits);
    }
    return { error: 'invalid' };
  }

  return {
    get id() {
      return latest?.id;
    },
    async remember(file, tools) {
      const current = ++generation;
      latest = undefined;
      try {
        const source = await savedClip(file, tools);
        if (current === generation && available()) latest = source;
      } catch {
        // A moved file must not turn a successful capture into a failed save.
      }
    },
    async open(id) {
      if (!latest || id !== latest.id || !available()) return false;
      await navigate(id);
      return true;
    },
    async stream(request) {
      const entry = selected;
      if (
        entry?.info &&
        available() &&
        ['GET', 'HEAD'].includes(request.method) &&
        request.url.startsWith(entry.url)
      ) {
        const kind = request.url.slice(entry.url.length);
        try {
          const source =
            kind === 'source' ? entry.source : (await entry.previews.get(kind))?.source;
          if (source)
            return await streamClip(source, request, entry.controller.signal, entry.readers);
        } catch {
          // A disposed preview or replaced file is no longer available.
        }
      }
      return new Response(null, { status: 404 });
    },
    request(value, folder, getTools) {
      return track(request(value, folder, getTools)).catch(() => ({ error: 'source' }));
    },
    leaveLibrary,
    close({ forget = true } = {}) {
      generation++;
      if (forget) latest = undefined;
      leaveLibrary();
      exports.clear();
    },
    async settled() {
      this.close();
      await Promise.allSettled([...pending, exports.settled()]);
    },
  };
}
