// SPDX-License-Identifier: GPL-3.0-only
// One executor per paired session. Receipts outlive an HTTP connection, never a revocation.
import { createHash } from 'node:crypto';

// Keep exact replay protection for the lifetime of the approved peer. Only the
// traffic budget rolls over, so long-lived pairings do not stall at turn 1000.
export function mobileRequestGate(now = Date.now) {
  const seen = new Set();
  const recent = [];
  return (id) => {
    const at = now();
    while (recent.length && recent[0] <= at - 8 * 3600000) recent.shift();
    if (recent.length >= 1000 || seen.has(id)) return false;
    recent.push(at);
    seen.add(id);
    return true;
  };
}

export function mobileJobs({ lifetime, execute, now = Date.now, claim = mobileRequestGate(now) }) {
  const receipts = new Map();
  let active;
  const expire = () => {
    for (const [id, r] of receipts)
      if (r.finished && now() - r.finished >= 600000) receipts.delete(id);
  };
  lifetime.addEventListener(
    'abort',
    () => {
      receipts.clear();
      active?.controller.abort();
    },
    { once: true },
  );
  function read(id) {
    expire();
    const row = receipts.get(id);
    if (!row) return null;
    const result = { id, status: row.status };
    if (row.status === 'done') {
      result.text = row.text;
      if (row.phoneChoice) result.phoneChoice = row.phoneChoice;
      if (row.panel) result.panel = row.panel;
    }
    if (row.status === 'running' && row.approving) result.approving = true;
    if (row.status === 'running' && row.partial) result.partial = row.partial;
    if (row.status === 'failed') result.reason = row.reason;
    return result;
  }
  function submit(id, text, providerHistory, providerProfile, menu, attachment) {
    lifetime.throwIfAborted();
    expire();
    // Keep only a replay checksum for large conversation profiles.
    const input = createHash('sha256')
      .update(
        JSON.stringify([
          text,
          providerHistory ?? null,
          providerProfile ?? null,
          menu ?? null,
          attachment ?? null,
        ]),
      )
      .digest('hex');
    if (receipts.has(id)) return receipts.get(id).input === input ? read(id) : null;
    if (active || !claim(id)) return null;
    if (receipts.size >= 24) receipts.delete(receipts.keys().next().value);
    const controller = new AbortController();
    const row = { id, input, controller, status: 'running' };
    receipts.set(id, row);
    active = row;
    const signal = AbortSignal.any([controller.signal, lifetime, AbortSignal.timeout(90000)]);
    const stopped = (error) => {
      row.status = controller.signal.aborted ? 'canceled' : 'failed';
      // Never pass provider messages, account details or stack traces to a client.
      row.reason =
        signal.reason?.name === 'TimeoutError'
          ? 'timeout'
          : error?.reason === 'busy'
            ? 'busy'
            : error?.reason === 'unavailable'
              ? 'unavailable'
              : 'failed';
    };
    signal.addEventListener('abort', stopped, { once: true });
    void Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return execute({
          id,
          text,
          providerHistory,
          providerProfile,
          menu,
          attachment,
          signal,
          approving() {
            if (!signal.aborted && row.status === 'running' && menu?.target === 'pc')
              row.approving = true;
          },
          progress(partial) {
            if (
              !signal.aborted &&
              row.status === 'running' &&
              typeof partial === 'string' &&
              partial.length <= 31000
            )
              row.partial = partial;
          },
        });
      })
      .then((output) => {
        signal.throwIfAborted();
        const answer = typeof output === 'string' ? output : output?.text;
        if (typeof answer !== 'string' || !answer.trim() || answer.length > 32000) throw Error();
        if (typeof output !== 'string') {
          if (
            menu?.target === 'phone' &&
            typeof output.phoneChoice === 'string' &&
            output.phoneChoice.length <= 4096
          )
            row.phoneChoice = output.phoneChoice;
          else if (
            menu?.target === 'pc' &&
            ['document', 'screen'].includes(output.panel) &&
            menu.names.includes(output.panel)
          )
            row.panel = output.panel;
          else throw Error();
        }
        row.text = answer;
        row.status = 'done';
      })
      .catch(stopped)
      .finally(() => {
        signal.removeEventListener('abort', stopped);
        delete row.partial;
        row.finished = now();
        active = null;
      });
    return read(id);
  }
  return {
    submit,
    read,
    interrupt() {
      active?.controller.abort();
    },
    get busy() {
      return Boolean(active);
    },
    cancel(id) {
      if (active?.id === id && active.status === 'running') active.controller.abort();
      return read(id);
    },
  };
}
