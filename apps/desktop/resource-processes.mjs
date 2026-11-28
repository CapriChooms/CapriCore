// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { readFile, readdir, readlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { findExecutable } from '../../packages/runtime/src/host/paths.mjs';
import { memoryUsage } from '../../packages/runtime/src/hardware/memory.mjs';

const run = promisify(execFile);
const KiB = 1024;
const require = createRequire(import.meta.url);
const readText = (file) => readFile(file, 'utf8').catch(() => '');
const readLink = (file) => readlink(file).catch(() => '');

export function linuxAvailableRam(text) {
  const total = /^MemTotal:\s+(\d+) kB/m.exec(text);
  const available = /^MemAvailable:\s+(\d+) kB/m.exec(text);
  return total && available
    ? memoryUsage(Number(total[1]) * KiB, Number(available[1]) * KiB)
    : null;
}

export function linuxProcessMemory(text) {
  const pss = /^Pss:\s+(\d+) kB/m.exec(text);
  const rss = /^Rss:\s+(\d+) kB/m.exec(text);
  return { ram: pss ? Number(pss[1]) * KiB : null, workingSet: rss ? Number(rss[1]) * KiB : null };
}

let libproc;
function darwinIdentity(pid) {
  libproc ??= (() => {
    const library = require('koffi').load('/usr/lib/libproc.dylib');
    return {
      usage: library.func('int proc_pid_rusage(int pid, int flavor, void *buffer)'),
      image: library.func('int proc_pidpath(int pid, void *buffer, uint32_t size)'),
    };
  })();
  const usage = Buffer.alloc(96),
    image = Buffer.alloc(4096);
  if (libproc.usage(pid, 0, usage) !== 0 || libproc.image(pid, image, image.length) <= 0)
    return null;
  // Darwin rusage_info_v0 contains RSS, physical footprint and the monotonic start stamp.
  return {
    image: image.toString('utf8', 0, image.indexOf(0)),
    started: usage.readBigUInt64LE(80).toString(),
    ram: Number(usage.readBigUInt64LE(72)),
    workingSet: Number(usage.readBigUInt64LE(64)),
  };
}

async function linuxIdentity(pid) {
  const [image, stat] = await Promise.all([
    readLink('/proc/' + pid + '/exe'),
    readText('/proc/' + pid + '/stat'),
  ]);
  if (!image || !stat) return null;
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return { image, started: fields[19], parent: Number(fields[1]) };
}

export async function readPosixResources({ root, pid, anchors, platform = process.platform }) {
  const linux = platform === 'linux';
  const { stdout } = await run('/bin/ps', ['-axo', 'pid=,ppid='], {
    timeout: 1600,
    maxBuffer: 512 * KiB,
  });
  const parents = new Map(),
    children = new Map();
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (!match) continue;
    const child = Number(match[1]),
      parent = Number(match[2]);
    parents.set(child, parent);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(child);
  }
  const identify = linux ? linuxIdentity : darwinIdentity;
  const main = await identify(pid);
  if (!main) return null;
  const normalize = (value) => (platform === 'darwin' ? value.toLowerCase() : value);
  const install = normalize(path.resolve(root) + path.sep);
  const read = async (child) => {
    const row = await identify(child);
    if (!row?.started || (linux && row.parent !== parents.get(child))) return null;
    return {
      ...row,
      pid: child,
      parent: parents.get(child),
      installed: normalize(row.image).startsWith(install),
    };
  };
  const owned = new Map([[pid, { ...main, pid, parent: parents.get(pid), installed: true }]]);
  const candidates = await Promise.all(
    anchors.map(async (anchor) => {
      const row = await read(anchor.pid);
      if (!row) return null;
      return (
        anchor.startedAt === '0'
          ? row.parent === pid && BigInt(row.started) >= BigInt(main.started)
          : row.started === anchor.startedAt
      )
        ? row
        : null;
    }),
  );
  for (const row of candidates) if (row?.pid && !owned.has(row.pid)) owned.set(row.pid, row);
  const queue = [...owned.values()];
  for (const parent of queue) {
    if (owned.size >= 512) break;
    const group = (children.get(parent.pid) ?? [])
      .filter((child) => !owned.has(child))
      .slice(0, 512);
    for (let start = 0; start < group.length && owned.size < 512; start += 16) {
      const rows = await Promise.all(group.slice(start, start + 16).map(read));
      for (const row of rows) {
        if (owned.size >= 512 || !row || BigInt(row.started) < BigInt(parent.started)) continue;
        if (
          !row.installed &&
          !/^(?:python[\d.]*|llama-server|ollama)$/i.test(path.basename(row.image))
        )
          continue;
        owned.set(row.pid, row);
        queue.push(row);
      }
    }
  }
  const processes = [...owned.values()];
  for (let start = 0; linux && start < processes.length; start += 8) {
    await Promise.all(
      processes.slice(start, start + 8).map(async (row) => {
        Object.assign(
          row,
          linuxProcessMemory(await readText('/proc/' + row.pid + '/smaps_rollup')),
        );
        if ((await linuxIdentity(row.pid))?.started !== row.started)
          Object.assign(row, { ram: null, workingSet: null });
      }),
    );
  }
  return {
    processes: processes.map(({ installed, ...row }) => ({
      ...row,
      image:
        installed && normalize(row.image).startsWith(install)
          ? row.image.slice(install.length)
          : path.basename(row.image),
    })),
    truncated: owned.size >= 512,
    ram: linux ? linuxAvailableRam(await readText('/proc/meminfo')) : null,
  };
}

export function parseNvidiaProcessMemory(text) {
  const gpu = [];
  const known = new Set();
  for (const line of String(text).trim().split(/\r?\n/)) {
    const [adapter, pid, memory] = line.split(',').map((value) => value.trim());
    if (!/^GPU-[\da-f-]+$/i.test(adapter) || !/^\d+$/.test(pid)) continue;
    if (!/^\d+$/.test(memory)) return null;
    const key = adapter + '/' + pid;
    if (known.has(key)) continue;
    known.add(key);
    gpu.push({ adapter, pid: Number(pid), bytes: Number(memory) * KiB ** 2 });
  }
  return gpu;
}

export async function readLinuxNvidiaProcesses() {
  const executable = findExecutable('nvidia-smi');
  if (!executable) return null;
  const { stdout } = await run(
    executable,
    ['--query-compute-apps=gpu_uuid,pid,used_gpu_memory', '--format=csv,noheader,nounits'],
    { timeout: 1800, maxBuffer: 128 * KiB },
  );
  return parseNvidiaProcessMemory(stdout);
}

export async function readLinuxDedicatedGpus() {
  const cards = await readdir('/sys/class/drm').catch(() => []);
  return (
    await Promise.all(
      cards
        .filter((card) => /^card\d+$/.test(card))
        .slice(0, 16)
        .map(async (card) => {
          const device = '/sys/class/drm/' + card + '/device/';
          const [vendor, total, used] = await Promise.all(
            ['vendor', 'mem_info_vram_total', 'mem_info_vram_used'].map((file) =>
              readText(device + file),
            ),
          );
          if (!total.trim()) return null;
          const capacity = Number(total);
          if (!Number.isSafeInteger(capacity) || capacity <= 0) return null;
          return {
            id: card,
            name: (vendor.trim() === '0x1002' ? 'AMD GPU' : 'GPU') + ' · ' + card,
            totalBytes: capacity,
            usedBytes: used.trim() ? Number(used) : null,
          };
        }),
    )
  ).filter(Boolean);
}
