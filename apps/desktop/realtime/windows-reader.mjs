// SPDX-License-Identifier: GPL-3.0-only
import { spawn } from 'node:child_process';
import path from 'node:path';
import { applicationBridgeExecutable } from '../../../integrations/desktop-actions/service.mjs';
import { identity, makeView, realtimeError, sameWindow } from './instant.mjs';

// A channel has exactly one purpose for the lifetime of the helper. Reads
// and writes never share a queue, even when UI Automation blocks on a call.
class WindowChannel {
  constructor(
    {
      root,
      binding,
      signal,
      valid,
      foregroundOnly = false,
      spawnImpl = spawn,
      executable = applicationBridgeExecutable,
    },
    mode,
  ) {
    signal.throwIfAborted();
    const independent = mode === 'epoch' || mode === 'state';
    if ((!independent && !sameWindow(binding, binding)) || !valid())
      throw realtimeError('COMPUTER_TARGET_STALE');
    Object.assign(this, { binding: independent ? null : identity(binding), valid, signal, mode });
    const windows = process.env.SystemRoot ?? 'C:\\Windows';
    this.child = spawnImpl(executable(root), [], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        SystemRoot: windows,
        WINDIR: windows,
        PATH: path.join(windows, 'System32'),
        TEMP: path.join(root, '.runtime/tmp'),
        TMP: path.join(root, '.runtime/tmp'),
      },
    });
    this.buffer = '';
    this.exited = new Promise((done) => this.child.once('close', done));
    this.abort = () => this.close(signal.reason);
    signal.addEventListener('abort', this.abort, { once: true });
    const fail = () => this.close(realtimeError('COMPUTER_APPLICATION_UNAVAILABLE'));
    this.child.on('error', fail).on('close', fail);
    this.child.stdin.on('error', fail);
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('error', fail);
    this.child.stdout.on('data', (chunk) => {
      if (this.closed) return;
      this.buffer += chunk;
      if (!this.pending || this.buffer.length > 65536) return fail();
      if (!this.buffer.endsWith('\n')) return;
      try {
        const data = JSON.parse(this.buffer);
        if (!this.valid() || typeof data?.ok !== 'boolean')
          throw realtimeError('COMPUTER_TARGET_STALE');
        const view = this.mode ? data : makeView(data, this.binding);
        this.buffer = '';
        clearTimeout(this.timer);
        this.pending.resolve(view);
        this.pending = null;
      } catch {
        this.close(realtimeError('COMPUTER_TARGET_STALE'));
      }
    });
    this.child.stdin.write(
      JSON.stringify(
        independent
          ? {
              action: mode === 'epoch' ? 'computer_realtime_epoch' : 'computer_realtime_state',
              ignoreProcessId: String(process.pid),
            }
          : {
              action: mode ? 'computer_realtime_input' : 'computer_realtime_watch',
              mode,
              ...(!mode && foregroundOnly && { scope: 'active' }),
              ...this.binding,
              ignoreProcessId: String(process.pid),
            },
      ) + '\n',
    );
  }
  async request(line) {
    if (this.closed || !this.valid()) throw realtimeError('COMPUTER_TARGET_STALE');
    if (this.pending) throw realtimeError('COMPUTER_INPUT_BUSY');
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.timer = setTimeout(
        () => this.close(realtimeError('COMPUTER_OBSERVATION_TIMEOUT')),
        4000,
      );
      this.child.stdin.write(line + '\n');
    });
  }
  close(error = realtimeError('COMPUTER_TARGET_STALE')) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.signal.removeEventListener('abort', this.abort);
    const pending = this.pending;
    if (pending && ['live', 'background'].includes(this.mode))
      this.exited.then(() => pending.reject(error));
    else pending?.reject(error);
    this.pending = null;
    this.buffer = '';
    this.child.stdin.end();
    this.child.kill();
  }
}

// Independent of the UIA traversal and input pipes. A wedged provider cannot
// block a foreground check. Never transfer a token to a replacement monitor.
class WindowsForeground extends WindowChannel {
  constructor(options) {
    super(options, 'epoch');
    this.tail = Promise.resolve();
  }
  sample() {
    const result = this.tail.then(async () => {
      const state = await this.request('sample');
      if (!state.ok) throw realtimeError('COMPUTER_FOREGROUND_CHANGED');
      if (
        typeof state.generation !== 'string' ||
        !/^[0-9a-f]{32}$/u.test(state.generation) ||
        !Number.isSafeInteger(state.epoch) ||
        state.epoch < 0
      )
        throw realtimeError('COMPUTER_TARGET_STALE');
      return state;
    });
    this.tail = result.catch(() => {});
    return result;
  }
}

// The line protocol has no request IDs. Cancelling an in-flight read
// retires that pipe, including a sample queued behind speech warmup.
// Otherwise its late reply could satisfy the next command's check.
async function observeUntilCancelled(pipe, signal, read) {
  signal.throwIfAborted();
  const cancel = () => pipe.close(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const result = await read();
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

// One owner per live desktop session. The monitor never waits for UIA.
// The state channel serves only the planner's read-only observation protocol.
export class WindowsObservation {
  constructor(options) {
    this.options = options;
  }
  warm() {
    // Load the helper while the owner speaks, but never carry the sample
    // from speech onset into a decision after recognition.
    if (!this.monitor || this.monitor.closed) this.pin(this.options.signal).catch(() => {});
  }
  async pin(signal) {
    const { valid } = this.options;
    signal.throwIfAborted();
    if (!this.monitor || this.monitor.closed) this.monitor = new WindowsForeground(this.options);
    const monitor = this.monitor;
    const sample = () => observeUntilCancelled(monitor, signal, () => monitor.sample());
    let token = await sample();
    return async ({ beforeShortcutResult = false } = {}) => {
      signal.throwIfAborted();
      if (!valid() || monitor !== this.monitor || monitor.closed)
        throw realtimeError('COMPUTER_FOREGROUND_CHANGED');
      const current = await sample();
      // An acknowledged shortcut can open a separate browser Find widget.
      // Permit one transition only before a new, fixed-window observation.
      // Never rebase a previous observation, a new generation or A -> B -> A.
      const delta = current.epoch - token.epoch;
      if (
        !valid() ||
        monitor.closed ||
        monitor !== this.monitor ||
        current.generation !== token.generation ||
        (delta !== 0 && !(beforeShortcutResult && delta === 1))
      )
        throw realtimeError('COMPUTER_FOREGROUND_CHANGED');
      token = current;
    };
  }
  async readState(command, { signal }) {
    signal.throwIfAborted();
    const detail = command.liveObservation;
    if (command.action !== 'computer_state' || !['controls', 'identity'].includes(detail))
      throw realtimeError('COMPUTER_TARGET_STALE');
    let pipe = this.state;
    if (pipe?.pending) throw realtimeError('COMPUTER_INPUT_BUSY');
    if (!pipe || pipe.closed || pipe.reads >= 64 || performance.now() - pipe.start >= 120000) {
      pipe?.close();
      pipe = this.state = new WindowChannel(this.options, 'state');
      pipe.reads = 0;
      pipe.start = performance.now();
    }
    clearTimeout(this.idle);
    try {
      pipe.reads++;
      let request = detail;
      if (detail === 'controls') {
        if (command.navigationOnly && command.windowOnly) request = 'navigation';
        else if (command.windowOnly === true)
          request = command.deferVisualTree ? 'windowPreview' : 'window';
        else if (command.deferVisualTree) request = 'preview';
      }
      // A replacement worker has no cached UIA references. Take a new
      // window-only observation then and compare it with the original.
      if (command.verifySurface === true && request === 'window' && pipe.surfaceProbe)
        request = 'surface';
      const state = await observeUntilCancelled(pipe, signal, () => pipe.request(request));
      pipe.surfaceProbe = state.surfaceProbe === true;
      if (!state.ok) {
        pipe.close();
        throw realtimeError(
          state.errorCode === 'COMPUTER_FOREGROUND_CHANGED'
            ? state.errorCode
            : 'COMPUTER_APPLICATION_UNAVAILABLE',
        );
      }
      return state;
    } finally {
      if (!pipe.closed && pipe === this.state) {
        this.idle = setTimeout(() => pipe.close(), 15000);
        this.idle.unref?.();
      }
    }
  }
  close() {
    clearTimeout(this.idle);
    this.state?.close();
    this.monitor?.close();
  }
}

// The only arguments accepted by the read-only UIA channel are runtime IDs.
function readId(id) {
  if (typeof id !== 'string' || id.length > 180 || !/^-?\d+(?:\.-?\d+){0,31}$/u.test(id))
    throw realtimeError('COMPUTER_TARGET_STALE');
  return id;
}

/** No input actions or target changes are accepted on the read channel. */
export class WindowsReader extends WindowChannel {
  constructor(options) {
    super(options);
  }
  async read(detail = 'snapshot', invoked) {
    if (detail === 'snapshot' && invoked !== undefined)
      return this.request('button:' + readId(invoked));
    if (!['snapshot', 'metadata', 'instant'].includes(detail))
      throw realtimeError('COMPUTER_INPUT_BUSY');
    return this.request(detail);
  }
  async target(field) {
    if (!field?.probe) throw realtimeError('COMPUTER_TARGET_STALE');
    return this.request('target:' + readId(field.id));
  }
}

/** Only ComputerControl receives the dispatch closure. No renderer access. */
export class WindowsInput extends WindowChannel {
  constructor(options) {
    if (!['live', 'background'].includes(options.mode))
      throw realtimeError('COMPUTER_TARGET_STALE');
    super(options, options.mode);
  }
  async dispatch(command, { signal, stillAllowed }) {
    signal.throwIfAborted();
    const pattern =
      command.action === 'computer_realtime_apply' && command.realtimeMode === this.mode;
    const shortcut =
      this.mode === 'live' && ['computer_keys', 'computer_scroll'].includes(command.action);
    if (
      !sameWindow(command, this.binding) ||
      !command.realtimeStamp ||
      !stillAllowed() ||
      (!pattern && !shortcut)
    )
      throw Object.assign(realtimeError('COMPUTER_TARGET_STALE'), { inputPerformed: false });
    const abort = () => this.close(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    const revoke = setInterval(() => {
      if (!stillAllowed()) this.close();
    }, 50);
    try {
      const result = await this.request(JSON.stringify(command));
      signal.throwIfAborted();
      if (!result.ok) {
        const code = /^COMPUTER_[A-Z_]+$/u.test(result.errorCode)
          ? result.errorCode
          : 'COMPUTER_APPLICATION_UNAVAILABLE';
        throw Object.assign(realtimeError(code), { inputPerformed: result.inputPerformed });
      }
      return result;
    } finally {
      clearInterval(revoke);
      signal.removeEventListener('abort', abort);
    }
  }
}
