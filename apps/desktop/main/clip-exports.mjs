// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { exportClip, planClipExport } from '../../../integrations/clipping/trim.mjs';

// A Settings view can go away while an export is queued or rendering. Only
// revoking the skill, locking the session, quitting or Cancel stops these jobs.
export function createClipExports({ notify, shell, available, withReplacement }) {
  const jobs = new Map();
  let tail = Promise.resolve();
  const snapshot = () => [...jobs.values()].reverse().map(({ status }) => ({ ...status }));
  const publish = () => notify(snapshot());

  function enqueue({ source, info, tools }, edits) {
    if (!edits || jobs.size >= 24) return { error: 'busy' };
    const { start, end, lossless, tracks, fadeIn, fadeOut, replace = false } = edits;
    if (
      [...jobs.values()].some(
        (job) => job.controller && job.file === source.file && job.status.replace,
      )
    )
      return { error: 'busy' };
    const cut = { info, start, end, lossless, tracks, fadeIn, fadeOut, replace };
    const { mode } = planClipExport(cut);
    const id = randomUUID();
    const status = {
      id,
      name: path.basename(source.file),
      mode,
      replace,
      sourceId: source.id,
      phase: 'queued',
      progress: 0,
    };
    const controller = new AbortController();
    const job = { status, controller, file: source.file };
    jobs.set(id, job);
    publish();

    async function run() {
      const { signal } = controller;
      try {
        signal.throwIfAborted();
        await source.verify();
        signal.throwIfAborted();
        if (!available()) throw Error('inactive');
        status.phase = 'running';
        publish();
        const result = await exportClip({
          ...cut,
          file: source.file,
          verifySource: () => source.verify(),
          withReplacement: (commit) => withReplacement(source, commit),
          tools,
          signal,
          onProgress(value) {
            const progress = Math.min(99, Math.floor(value * 100));
            if (progress > status.progress && !signal.aborted) {
              status.progress = progress;
              publish();
            }
          },
        });
        job.output = result.file;
        status.phase = 'done';
        status.name = path.basename(result.file);
        status.progress = 100;
      } catch (error) {
        if (signal.aborted) {
          if (jobs.delete(id)) publish();
        } else {
          status.phase = 'failed';
          if (error.message === 'locked') status.locked = true;
        }
      } finally {
        job.controller = null;
        if (jobs.has(id)) {
          const recent = [...jobs.values()].filter((item) => !item.controller);
          if (recent.length > 4) jobs.delete(recent[0].status.id);
          publish();
        }
      }
    }
    // Serialize FFmpeg so a second edit doesn't saturate a machine recording a game.
    tail = tail.then(run, run);
    return { accepted: true, id, mode };
  }
  return {
    snapshot,
    uses(file) {
      return [...jobs.values()].some((job) => job.controller && job.file === file);
    },
    enqueue,
    command(action, id) {
      const job = jobs.get(id);
      if (!job) return { error: 'invalid' };
      if (action === 'cancel' && job.controller) {
        job.controller.abort();
        if (job.status.phase === 'queued') jobs.delete(id);
        else job.status.phase = 'cancelling';
      } else if (action === 'dismiss' && !job.controller) jobs.delete(id);
      else if (action === 'folder' && job.output) shell.showItemInFolder(job.output);
      else return { error: 'invalid' };
      publish();
      return { ok: true };
    },
    clear() {
      for (const job of jobs.values()) job.controller?.abort();
      jobs.clear();
      publish();
    },
    settled: () => tail,
  };
}
