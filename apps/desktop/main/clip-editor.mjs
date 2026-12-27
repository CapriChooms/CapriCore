// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { inspectClip } from '../../../integrations/clipping/trim.mjs';
import { clipFrame } from '../../../integrations/clipping/preview.mjs';
import { preparePlayback } from '../../../integrations/clipping/playback.mjs';
import { createClipExports } from './clip-exports.mjs';
import { savedClip, streamClip } from './clip-source.mjs';

const capture = /^CapriCore-(Clip|Recording|Trim|Edit)-.+\.mp4$/i;

async function readLibrary(folder, known, signal) {
  let directory;
  try {
    directory = await realpath(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
  const files = (await readdir(directory, { withFileTypes: true })).filter(
    (entry) => entry.isFile() && capture.test(entry.name),
  );
  const sources = new Map();
  // Limit parallel metadata reads. No FFmpeg process until a clip is selected.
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
  const exports = createClipExports({ available, shell, notify, replaced });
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
  function release() {
    const entry = selected;
    if (!entry) return;
    selected = null;
    entry.controller.abort();
    for (const work of entry.previews.values())
      void track(work.then(({ dispose }) => dispose()).catch(() => {}));
  }
  async function replaced(source) {
    // Refresh the file identity but keep the library/notification handle valid.
    const next = await savedClip(source.file, source.tools).catch(() => null);
    if (selected?.source === source) release();
    if (!next) return;
    next.id = source.id;
    if (library.get(source.id) === source) library.set(source.id, next);
    if (latest === source) latest = next;
    if (picked === source) picked = next;
  }
  function leaveLibrary() {
    picker = picked = undefined;
    scan?.controller.abort();
    library.clear();
    release();
  }
  async function list(folder) {
    scan?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    const known = new Map([...library.values()].map((item) => [item.file, item]));
    if (latest) known.set(latest.file, latest);
    const result = readLibrary(folder, known, signal).then((sources) => {
      signal.throwIfAborted();
      library = sources;
      const clips = [...library.values()].map(({ id, file, size, date }) => ({
        id,
        name: path.basename(file),
        size,
        date,
      }));
      clips.sort((a, b) => b.date - a.date || a.name.localeCompare(b.name));
      return { clips, jobs: exports.snapshot() };
    });
    scan = { controller };
    try {
      return await result;
    } finally {
      if (scan?.controller === controller) scan = null;
    }
  }

  async function select(id, token, getTools) {
    const source = library.get(id) ?? (picked?.id === id ? picked : latest?.id === id && latest);
    if (!source || typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token))
      return { error: 'source' };
    release();
    const entry = (selected = {
      source,
      token,
      controller: new AbortController(),
      previews: new Map(),
      url: 'capri-clip://' + randomUUID() + '/',
    });
    const { signal } = entry.controller;
    const tools = source.tools ?? (await getTools(signal));
    signal.throwIfAborted();
    await source.verify();
    const media = { file: source.file, tools, signal };
    const info = await inspectClip(media);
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
  async function request(
    { action, id, token, kind, seconds, large, edits } = {},
    folder,
    getTools,
  ) {
    if (!available()) return { error: 'inactive' };
    if (action === 'list') return list(folder);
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
      entry.framePending = true;
      try {
        await source.verify();
        return await clipFrame({ ...media, seconds, large });
      } finally {
        entry.framePending = false;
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
          if (source) return await streamClip(source, request, entry.controller.signal);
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
