// SPDX-License-Identifier: GPL-3.0-only
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { noLinks } from '../huggingface/artifacts.mjs';
import { isQwen4Model } from '../config/context-policy.mjs';
import { EMBEDDING_BATCH_TOKENS } from './llama-embeddings.mjs';
import { readResponseJson } from '../http.mjs';

function allocatePort() {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function modelPaths(root, model) {
  const weights = model.files.filter(({ projector }) => !projector);
  const projector = model.files.find((item) => item.projector)?.file;
  if (weights.length === 1) return { file: weights[0].file, projector, dispose() {} };
  const base = noLinks(path.join(root, '.runtime/llama-model-links'));
  mkdirSync(base, { recursive: true });
  const temporary = mkdtempSync(path.join(base, 'shards-'));
  const files = [];
  const dispose = () => {
    for (const file of files) unlinkSync(file);
    rmdirSync(temporary);
  };
  try {
    weights.sort((left, right) => left.relative.localeCompare(right.relative, 'en'));
    for (const [index, item] of weights.entries()) {
      const part = /-(\d{5})-of-(\d{5})\.gguf$/i.exec(item.relative);
      if (!part || Number(part[1]) !== index + 1 || Number(part[2]) !== weights.length)
        throw new Error('The GGUF shard set is incomplete.');
      const link = path.join(temporary, `model-${part[1]}-of-${part[2]}.gguf`);
      linkSync(item.file, link);
      files.push(link);
    }
    return { file: files[0], projector, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

const bounded = (value, fallback, min, max) =>
  Number.isInteger(value) && value >= min && value <= max ? value : fallback;
const illegalInstruction = 'CAPRI_LLAMA_ILLEGAL_INSTRUCTION';
const accessViolation = 'CAPRI_LLAMA_ACCESS_VIOLATION';
const embeddingIdleSeconds = 90;
const cancellationDrainMs = 1800;
export const QWEN4_STARTUP_TIMEOUT_MS = 180000;
export const DEFAULT_STARTUP_TIMEOUT_MS = 160000;
export const AUTO_GPU_TIMEOUT_MS = 75000;

async function workerFailure(error, worker, signal) {
  signal.throwIfAborted();
  const exitCode = error.exitCode ?? (await worker?.exitCode?.());
  signal.throwIfAborted();
  if (Number.isInteger(exitCode) && exitCode >>> 0 === 0xc0000135)
    return Object.assign(new Error('The local engine could not load a required Windows library.'), {
      code: 'CAPRI_LLAMA_WINDOWS_DLL_MISSING',
    });
  if (Number.isInteger(exitCode) && exitCode >>> 0 === 0xc000001d)
    return Object.assign(new Error('The local engine stopped on an illegal CPU instruction.'), {
      code: illegalInstruction,
    });
  if (Number.isInteger(exitCode) && exitCode >>> 0 === 0xc0000005)
    return Object.assign(new Error('The local engine exited with a native access violation.'), {
      code: accessViolation,
    });
  return error;
}

export class LlamaWorkers {
  constructor({
    root,
    start,
    config,
    device,
    hasAutomaticGpu,
    overheadMiB = 768,
    startupTimeoutMs = DEFAULT_STARTUP_TIMEOUT_MS,
    automaticGpuStartupTimeoutMs = AUTO_GPU_TIMEOUT_MS,
    canRetryIllegalInstruction = false,
    idlePolicy,
    onStop,
  }) {
    Object.assign(this, {
      root,
      start,
      config,
      device,
      hasAutomaticGpu,
      overheadMiB,
      startupTimeoutMs,
      automaticGpuStartupTimeoutMs,
      canRetryIllegalInstruction,
      idlePolicy,
      onStop,
    });
    this.slots = {
      chat: { role: 'chat', queue: Promise.resolve() },
      embedding: { role: 'embedding', queue: Promise.resolve() },
    };
    this.shutdown = new AbortController();
    this.baselineModes = new Set();
  }
  enqueue(role, fn) {
    const slot = this.slots[role];
    const next = slot.queue.then(() => fn(slot));
    slot.queue = next.catch(() => {});
    return next;
  }
  async stopSlot(slot, reason) {
    clearTimeout(slot.timer);
    if (!slot.worker) return;
    const worker = slot.worker;
    const exitCode = worker.process.alive() ? undefined : await worker.process.exitCode?.();
    await worker.process.stop();
    slot.worker = undefined;
    worker.dispose();
    this.onStop?.({ role: slot.role, reason, exitCode });
  }
  async idleAfterCancellation(worker) {
    if (!worker.url || !worker.process.alive()) return false;
    const deadline = AbortSignal.any([
      this.shutdown.signal,
      AbortSignal.timeout(cancellationDrainMs),
    ]);
    // The local worker runs a single slot. Keep it only after the cancel has
    // propagated and the slot remains idle while this role's queue is held.
    let idle = false;
    try {
      while (worker.process.alive()) {
        await wait(100, undefined, { signal: deadline });
        const response = await fetch(worker.url + '/slots?fail_on_no_slot=1', {
          redirect: 'error',
          signal: deadline,
          headers: { authorization: 'Bearer ' + worker.token },
        });
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status !== 503) return false;
          idle = false;
          continue;
        }
        const slots = await readResponseJson(response, 16 * 1024);
        if (
          !Array.isArray(slots) ||
          slots.length !== 1 ||
          typeof slots[0]?.is_processing !== 'boolean'
        )
          return false;
        const settled = !slots[0].is_processing;
        if (idle && settled) return true;
        idle = settled;
      }
    } catch {
      // An unavailable or still-busy worker is replaced before the next request.
    }
    return false;
  }
  async open(model, role, options, signal, allowGpu, baseline = false) {
    const qwen4 = role === 'chat' && isQwen4Model(model.name);
    const modelFiles = modelPaths(this.root, model);
    const port = await allocatePort().catch((error) => {
      modelFiles.dispose();
      throw error;
    });
    const token = randomBytes(32).toString('hex');
    const url = `http://127.0.0.1:${port}`;
    const args = [
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--alias',
      model.name,
      '--model',
      modelFiles.file,
      '--ctx-size',
      String(options.context),
      '--threads',
      String(options.threads),
      '--parallel',
      '1',
      '--no-webui',
      '--no-context-shift',
      '--jinja',
      // The separate engram shard is intentionally larger than the RAM used
      // by inference. Keep its embeddings mapped and read rows on demand.
      ...(qwen4 ? ['--load-mode', 'mmap', '--lazy-mode', 'on'] : []),
      ...(allowGpu
        ? [
            '--n-gpu-layers',
            'auto',
            '--fit',
            'on',
            '--fit-ctx',
            String(options.context),
            '--fit-target',
            String(this.overheadMiB),
            ...(this.device ? ['--device', this.device] : []),
          ]
        : ['--device', 'none', '--n-gpu-layers', '0', '--fit', 'off']),
      ...(modelFiles.projector ? ['--mmproj', modelFiles.projector] : []),
      ...(model.templateFile ? ['--chat-template-file', model.templateFile] : []),
      ...(role === 'embedding'
        ? // Non-causal BGE inputs must fit in one physical batch, even with an 8K context.
          [
            '--embeddings',
            '--pooling',
            'cls',
            '--batch-size',
            String(EMBEDDING_BATCH_TOKENS),
            '--ubatch-size',
            String(EMBEDDING_BATCH_TOKENS),
          ]
        : [
            '--flash-attn',
            'on',
            '--cache-type-k',
            'q8_0',
            '--cache-type-v',
            'q8_0',
            '--reasoning-format',
            'deepseek',
          ]),
    ];
    let child;
    try {
      signal.throwIfAborted();
      child = await this.start(role, args, { LLAMA_API_KEY: token }, { allowGpu, baseline });
      // In Automatic mode leave time for a CPU attempt in the caller's normal
      // preparation window if a Vulkan driver stalls instead of exiting.
      const startupTimeoutMs =
        allowGpu && !this.device ? this.automaticGpuStartupTimeoutMs : this.startupTimeoutMs;
      const deadline = AbortSignal.timeout(
        qwen4 ? Math.max(QWEN4_STARTUP_TIMEOUT_MS, startupTimeoutMs) : startupTimeoutMs,
      );
      const timeout = AbortSignal.any([signal, deadline]);
      while (child.alive() && !timeout.aborted) {
        const response = await fetch(url + '/health', {
          redirect: 'error',
          signal: AbortSignal.any([timeout, AbortSignal.timeout(1500)]),
          headers: { authorization: `Bearer ${token}` },
        }).catch(() => null);
        await response?.body?.cancel();
        if (response?.ok && !timeout.aborted)
          return {
            ...options,
            url,
            token,
            model,
            process: child,
            allowGpu,
            baseline,
            dispose: modelFiles.dispose,
          };
        if (!timeout.aborted)
          await wait(200, undefined, { signal: timeout }).catch((error) => {
            if (!timeout.aborted) throw error;
          });
      }
      signal.throwIfAborted();
      throw Object.assign(new Error('llama.cpp could not load the local GGUF model.'), {
        code: allowGpu ? 'CAPRI_LLAMA_GPU_LOAD_FAILED' : 'CAPRI_LLAMA_CPU_LOAD_FAILED',
      });
    } catch (error) {
      try {
        throw await workerFailure(error, child, signal);
      } finally {
        await child?.stop();
        modelFiles.dispose();
      }
    }
  }
  async openCompatible(model, role, options, signal, allowGpu) {
    const baseline = this.baselineModes.has(allowGpu);
    try {
      return await this.open(model, role, options, signal, allowGpu, baseline);
    } catch (error) {
      const compatibleRetry =
        error.code === illegalInstruction || (!allowGpu && error.code === accessViolation);
      if (!compatibleRetry || baseline || !this.canRetryIllegalInstruction) throw error;
      this.baselineModes.add(allowGpu);
      return this.open(model, role, options, signal, allowGpu, true);
    }
  }
  options(supplied, role) {
    const minimum = role === 'embedding' ? 512 : 1024;
    const context =
      role === 'embedding'
        ? 8192
        : bounded(supplied.num_ctx, this.config.contextTokens, minimum, 262144);
    const threads = Math.min(
      bounded(supplied.num_thread, this.config.cpuThreads ?? 4, 1, 64),
      availableParallelism(),
    );
    const cpu =
      role === 'embedding' || this.config.acceleration === 'cpu' || supplied.num_gpu === 0;
    return { context, threads, cpu };
  }
  async use(model, role, input, signal, work, canRetry = () => false) {
    const requestSignal = AbortSignal.any([signal, this.shutdown.signal]);
    return this.enqueue(role, async (slot) => {
      requestSignal.throwIfAborted();
      const options = this.options(input.options ?? {}, role);
      if (!options.cpu && this.device === 'unavailable')
        throw Object.assign(
          new Error('The selected GPU is unavailable. Choose a device in Model devices.'),
          { status: 503, code: 'CAPRI_LLAMA_GPU_UNAVAILABLE' },
        );
      clearTimeout(slot.timer);
      slot.timer = undefined;
      let worker = slot.worker;
      if (
        !worker ||
        !worker.process.alive() ||
        worker.model.name !== model.name ||
        worker.context < options.context ||
        worker.threads !== options.threads ||
        worker.cpu !== options.cpu
      ) {
        if (worker) {
          const reason = !worker.process.alive()
            ? 'worker-exited'
            : worker.model.name !== model.name
              ? 'model-changed'
              : 'configuration-changed';
          await this.stopSlot(slot, reason);
        }
        const allowGpu =
          !options.cpu && (Boolean(this.device) || (await this.hasAutomaticGpu?.()) !== false);
        requestSignal.throwIfAborted();
        try {
          worker = await this.openCompatible(model, role, options, requestSignal, allowGpu);
        } catch (error) {
          requestSignal.throwIfAborted();
          if (!allowGpu || this.device) throw error;
          worker = await this.openCompatible(model, role, options, requestSignal, false);
        }
        slot.worker = worker;
      }
      try {
        try {
          return await work(worker, requestSignal);
        } catch (error) {
          const failure = await workerFailure(error, worker.process, requestSignal);
          if (
            failure.code !== illegalInstruction ||
            worker.baseline ||
            !this.canRetryIllegalInstruction
          )
            throw failure;
          this.baselineModes.add(worker.allowGpu);
          const { allowGpu } = worker;
          await this.stopSlot(slot, 'compatibility-retry');
          if (!canRetry()) throw failure;
          worker = await this.open(model, role, options, requestSignal, allowGpu, true);
          slot.worker = worker;
          try {
            return await work(worker, requestSignal);
          } catch (retryError) {
            throw await workerFailure(retryError, worker.process, requestSignal);
          }
        }
      } finally {
        const keep = this.keepAlive(input.keep_alive, role);
        if (keep === 0) await this.stopSlot(slot, 'keep-alive');
        else if (!this.shutdown.signal.aborted && slot.worker) {
          const settled = !signal.aborted || (await this.idleAfterCancellation(slot.worker));
          if (!this.shutdown.signal.aborted && !settled)
            await this.stopSlot(slot, 'cancelled-busy');
          else this.armIdle(role, slot, keep);
        }
      }
    });
  }
  armIdle(role, slot, seconds) {
    clearTimeout(slot.timer);
    slot.timer = undefined;
    if (!slot.worker || seconds <= 0 || this.shutdown.signal.aborted) return;
    const worker = slot.worker;
    const timer = setTimeout(() => {
      void this.enqueue(role, (current) => {
        if (current.timer !== timer || current.worker !== worker) return;
        if (!this.idlePolicy || this.idlePolicy().unloadIdle) return this.stopSlot(current, 'idle');
        current.timer = undefined;
      }).catch(() => {});
    }, seconds * 1000);
    slot.timer = timer;
    timer.unref();
  }
  refreshIdlePolicy() {
    return Promise.all(
      Object.keys(this.slots).map((role) =>
        this.enqueue(role, (slot) => this.armIdle(role, slot, this.keepAlive(undefined, role))),
      ),
    );
  }
  keepAlive(value, role) {
    if (typeof value === 'string') {
      const match = /^(\d{1,5})(s|m|h)$/.exec(value);
      if (match) value = Number(match[1]) * { s: 1, m: 60, h: 3600 }[match[2]];
    }
    if (this.idlePolicy) {
      const { unloadIdle, idleMinutes } = this.idlePolicy();
      if (value === 0) return 0; // Explicit manual unload remains available.
      return unloadIdle ? idleMinutes * 60 : -1;
    }
    const configured = this.config.keepAlive;
    const idle =
      role === 'embedding' && !(configured >= 0 && configured < embeddingIdleSeconds)
        ? embeddingIdleSeconds
        : configured;
    return bounded(value, idle, -1, 86400);
  }
  list() {
    return Object.values(this.slots).flatMap(({ worker }) =>
      worker?.process.alive()
        ? [
            {
              name: worker.model.name,
              model: worker.model.name,
              size: worker.model.size,
              context_length: worker.context,
              ...(!worker.allowGpu ? { size_vram: 0 } : {}),
            },
          ]
        : [],
    );
  }
  async unload(model) {
    await Promise.all(
      Object.keys(this.slots).map((role) =>
        this.enqueue(role, (slot) =>
          slot.worker?.model.name === model ? this.stopSlot(slot, 'explicit') : undefined,
        ),
      ),
    );
  }
  async close() {
    this.shutdown.abort();
    await Promise.all(
      Object.keys(this.slots).map((role) =>
        this.enqueue(role, (slot) => this.stopSlot(slot, 'shutdown')),
      ),
    );
  }
}
