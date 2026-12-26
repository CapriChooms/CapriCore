// SPDX-License-Identifier: GPL-3.0-only
import { setTimeout as wait } from 'node:timers/promises';

/**
 * Cancel owned work and wait for its cleanup before the active profile changes.
 * A task with no cancellation entry point is allowed to reach a safe boundary.
 */
export async function settleCharacterActivity(
  activities,
  { onProgress = () => {}, timeoutMs = 15000, intervalMs = 50 } = {},
) {
  const deadline = performance.now() + timeoutMs;
  const started = new Set();
  const stopping = new Set();
  const failed = new Set();
  let detail = '';
  for (;;) {
    const active = activities.filter((task) => stopping.has(task) || task.active());
    const next = active.map(({ name }) => name).join(' · ');
    if (next !== detail) {
      detail = next;
      onProgress(detail);
    }
    if (!active.length) return [...failed].map(({ name }) => name);
    for (const task of active) {
      if (!task.stop || started.has(task)) continue;
      started.add(task);
      stopping.add(task);
      void Promise.resolve()
        .then(task.stop)
        .catch(() => failed.add(task))
        .finally(() => stopping.delete(task));
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0) return [...new Set([...active, ...failed])].map(({ name }) => name);
    await wait(Math.min(intervalMs, remaining));
  }
}
