// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { memorySampler } from '../../packages/runtime/src/hardware/memory.mjs';
import { windowsGpuSampler } from '../../packages/runtime/src/hardware/windows-gpu.mjs';
import { readManagedProcessMarker } from '../../packages/runtime/src/host/processes.mjs';
import { ProcessLoadSampler } from './process-load.mjs';
import {
  readLinuxDedicatedGpus,
  readLinuxNvidiaProcesses,
  readPosixResources,
} from './resource-processes.mjs';

const dateTimeEpochOffset = 504911232000000000n;
const byteCount = (value) => Number.isSafeInteger(value) && value >= 0;
const processId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 0x7fffffff;
const gpuId = (value) =>
  String(value)
    .replace(/^luid-/i, '')
    .toLowerCase();
const imageName = (value) => path.posix.basename(value.replaceAll('\\', '/'));

function managedAnchor(name, category, platform) {
  const marker = readManagedProcessMarker(name);
  if (!marker || !processId(marker.pid) || !/^\d{1,19}$/.test(marker.startedAt)) return null;
  const stamp = BigInt(marker.startedAt);
  if (platform !== 'win32') return { pid: marker.pid, startedAt: stamp.toString(), category };
  if (stamp <= dateTimeEpochOffset) return null;
  return { pid: marker.pid, startedAt: (stamp - dateTimeEpochOffset).toString(), category };
}

function nativeCategory(image) {
  const normalized = image.toLowerCase().replaceAll('\\', '/');
  const name = imageName(normalized).replace(/\.exe$/, '');
  if (/^llama-server(?:[.-]|$)|^ollama(?:_llama_server)?$/.test(name)) return 'llm';
  if (name === 'openclaw') return 'gateway';
  if (name.startsWith('stockfish')) return 'chess';
  if (/(?:^|\/)npu-openvino\//.test(normalized)) return 'llm';
  if (/(?:^|\/)(?:cohere-)?asr-venv\//.test(normalized)) return 'asr';
  if (/(?:^|\/)(?:voice-[^/]*venv|qwen[^/]*venv|breeze[^/]*venv)\//.test(normalized)) return 'tts';
  if (/(?:^|\/)(?:router[^/]*venv|wake[^/]*venv)\//.test(normalized)) return 'speech-utils';
  if (/^capri(?:[. -])(?:gpu|processload|audiocapture|loopback)/.test(name)) return 'helpers';
  return null;
}

export function categorizeResources(processes, anchors, ownerPid) {
  const rows = new Map(
    processes
      .filter((row) => processId(row?.pid) && /^\d+$/.test(row.started))
      .map((row) => [row.pid, row]),
  );
  const tags = new Map(
    anchors
      .filter(({ pid, startedAt }) => {
        const row = rows.get(pid);
        return row && (startedAt === row.started || (startedAt === '0' && row.parent === ownerPid));
      })
      .map(({ pid, category }) => [pid, category]),
  );
  const category = (row) => {
    const visited = new Set();
    let current = row;
    while (current && current.pid !== ownerPid && !visited.has(current.pid)) {
      visited.add(current.pid);
      const tag = tags.get(current.pid) ?? nativeCategory(current.image ?? '');
      if (tag) return tag;
      const parent = rows.get(current.parent);
      current = parent && BigInt(parent.started) <= BigInt(current.started) ? parent : null;
    }
    const executable = imageName(row.image ?? '').toLowerCase();
    return row.pid === ownerPid || /^(?:capri|electron)(?:\.exe| helper.*)?$/.test(executable)
      ? 'desktop'
      : 'helpers';
  };
  return [...rows.values()].map((row) => ({
    ...row,
    category: category(row),
    name: imageName(row.image ?? '')
      .replace(/[\x00-\x1f\x7f]/g, '')
      .slice(0, 96),
  }));
}

function amountsByGpu(input, adapters, processes) {
  const cards = new Set(adapters.map(({ id }) => gpuId(id)));
  const owners = new Set(processes.map(({ pid }) => pid));
  const usage = new Map();
  for (const row of Array.isArray(input) ? input : []) {
    if (!owners.has(row.pid) || !byteCount(row.bytes)) continue;
    const id = gpuId(row.adapter);
    if (!cards.has(id)) continue;
    if (!usage.has(id)) usage.set(id, new Map());
    const map = usage.get(id);
    map.set(row.pid, (map.get(row.pid) ?? 0) + row.bytes);
  }
  return usage;
}

function makeChart(total, processes, value, coverage, { showResident = false } = {}) {
  const totalBytes = byteCount(total?.totalBytes) && total.totalBytes > 0 ? total.totalBytes : null;
  const usedBytes =
    totalBytes && byteCount(total.usedBytes) && total.usedBytes <= totalBytes
      ? total.usedBytes
      : null;
  const categories = new Map();
  for (const row of processes) {
    const amount = value(row);
    const measured = byteCount(amount);
    const resident = showResident && byteCount(row.workingSet) ? row.workingSet : null;
    if (!(measured && amount > 0) && resident === null && measured) continue;
    if (!categories.has(row.category))
      categories.set(row.category, { id: row.category, bytes: 0, unknown: 0, processes: [] });
    const item = categories.get(row.category);
    if (measured) item.bytes += amount;
    else item.unknown++;
    item.processes.push({
      pid: row.pid,
      name: row.name,
      bytes: measured ? amount : null,
      resident,
    });
  }
  const details = [...categories.values()].sort((a, b) => b.bytes - a.bytes);
  for (const item of details) {
    item.processes.sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1));
    item.count = item.processes.length;
    item.processes = item.processes.slice(0, 12);
  }
  const tracked = details.reduce((sum, item) => sum + item.bytes, 0);
  const overlap = tracked > (usedBytes ?? totalBytes ?? Infinity);
  const comparable = usedBytes !== null && !overlap;
  const segments = comparable
    ? details.filter(({ bytes }) => bytes > 0).map(({ id, bytes }) => ({ id, bytes }))
    : [];
  if (usedBytes !== null) {
    const remaining = comparable ? usedBytes - tracked : usedBytes;
    if (remaining)
      segments.push({
        id: comparable && coverage !== 'unavailable' ? 'system' : 'unattributed',
        bytes: remaining,
      });
    if (totalBytes > usedBytes) segments.push({ id: 'available', bytes: totalBytes - usedBytes });
  }
  return {
    totalBytes,
    usedBytes,
    capriBytes:
      coverage === 'unavailable' || overlap || (coverage !== 'measured' && tracked === 0)
        ? null
        : tracked,
    segments,
    details,
    coverage: overlap ? 'overlap' : coverage,
  };
}

export function resourceBreakdown({
  memory,
  reading,
  gpus,
  anchors = [],
  ownerPid,
  platform,
  unified = false,
}) {
  const processes = categorizeResources(reading?.processes ?? [], anchors, ownerPid);
  const ramCoverage = !processes.some(({ ram }) => byteCount(ram))
    ? 'unavailable'
    : reading?.truncated || processes.some(({ ram }) => !byteCount(ram))
      ? 'partial'
      : 'measured';
  const ram = makeChart(reading?.ram ?? memory?.ram, processes, (row) => row.ram, ramCoverage, {
    showResident: true,
  });
  const gpuAmounts = amountsByGpu(reading?.gpu, gpus, processes);
  const vram = gpus
    .filter((gpu) => byteCount(gpu.totalBytes) && gpu.totalBytes > 0)
    .map((gpu) => {
      const id = gpuId(gpu.id);
      const coverage =
        !processes.length || !Array.isArray(reading?.gpu) || !gpu.processCoverage
          ? 'unavailable'
          : reading.truncated
            ? 'partial'
            : gpu.processCoverage;
      return {
        id,
        name: gpu.name,
        ...makeChart(
          gpu,
          coverage === 'unavailable' ? [] : processes,
          (row) => gpuAmounts.get(id)?.get(row.pid) ?? 0,
          coverage,
        ),
      };
    })
    .sort((a, b) => b.totalBytes - a.totalBytes);
  return { platform, unified, ram, vram };
}

export class ResourceMonitor {
  constructor({
    root,
    gatewayName,
    liveAnchors,
    platform = process.platform,
    ownerPid = process.pid,
  }) {
    Object.assign(this, { root, gatewayName, liveAnchors, platform, ownerPid });
    this.windows = new ProcessLoadSampler({ root, pid: ownerPid, idleMs: 6000 });
  }

  anchors() {
    return [
      managedAnchor(this.gatewayName, 'gateway', this.platform),
      managedAnchor('llama', 'llama', this.platform),
      managedAnchor('companion-voice', 'tts', this.platform),
      ...this.liveAnchors().map(({ pid, category }) => ({ pid, category, startedAt: '0' })),
    ].filter((entry) => entry && processId(entry.pid));
  }

  sample() {
    if (this.pending) return this.pending;
    if (Date.now() - this.last?.sampledAt < 1250) return Promise.resolve(this.last);
    this.pending = this.read()
      .then((value) => (this.last = value))
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  async read() {
    const { platform, ownerPid } = this;
    const anchors = this.anchors();
    const windows = platform === 'win32',
      linux = platform === 'linux';
    const [memory, reading, nativeGpu, compute] = await Promise.all([
      memorySampler.sample(),
      (windows
        ? this.windows.details(anchors)
        : readPosixResources({ root: this.root, pid: ownerPid, anchors, platform })
      ).catch(() => null),
      (windows
        ? windowsGpuSampler.sample()
        : linux
          ? readLinuxDedicatedGpus()
          : Promise.resolve([])
      ).catch(() => []),
      linux ? readLinuxNvidiaProcesses().catch(() => null) : null,
    ]);
    let gpus;
    if (windows) {
      // Use WDDM IDs for matching per-PID allocations. Match fallback driver
      // totals only when there is exactly one adapter with that display name.
      const matching = (list, gpu) => list.filter((item) => item.name === gpu.name);
      const driver = memory.gpus.filter((gpu) => !gpu.luid);
      gpus = nativeGpu.map((gpu) => {
        const candidates = matching(driver, gpu);
        const fallback =
          gpu.memoryKind !== 'shared' &&
          candidates.length === 1 &&
          matching(nativeGpu, gpu).length === 1
            ? candidates[0]
            : null;
        const totalBytes = gpu.totalBytes ?? fallback?.totalBytes ?? null;
        const usedBytes =
          gpu.usedBytes ?? (fallback?.usedBytes <= totalBytes ? fallback.usedBytes : null);
        return { ...gpu, totalBytes, usedBytes, processCoverage: 'measured' };
      });
      gpus.push(...driver.filter((gpu) => matching(gpus, gpu).every((item) => !item.totalBytes)));
    } else {
      gpus = [...memory.gpus.map((gpu) => ({ ...gpu, processCoverage: 'compute' })), ...nativeGpu];
      if (reading) reading.gpu = compute;
    }
    return {
      sampledAt: Date.now(),
      ...resourceBreakdown({
        memory,
        reading,
        gpus,
        anchors,
        ownerPid,
        platform,
        unified: platform === 'darwin' && process.arch === 'arm64',
      }),
    };
  }

  stop() {
    this.windows.stop();
  }
}
