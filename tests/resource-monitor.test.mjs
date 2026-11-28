// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { categorizeResources, resourceBreakdown } from '../apps/desktop/resource-monitor.mjs';
import {
  linuxAvailableRam,
  linuxProcessMemory,
  parseNvidiaProcessMemory,
} from '../apps/desktop/resource-processes.mjs';

const row = (pid, parent, image, ram, started = String(pid)) => ({
  pid,
  parent,
  image,
  ram,
  workingSet: ram === null ? 45 : ram + 4,
  started,
});
const anchors = [
  { pid: 20, startedAt: '20', category: 'gateway' },
  { pid: 30, startedAt: '30', category: 'llama' },
  { pid: 50, startedAt: '50', category: 'tts' },
  { pid: 70, startedAt: '0', category: 'asr' },
];
const processes = [
  row(10, 1, 'electron.exe', 15),
  row(11, 10, 'Capri.exe', 5),
  row(20, 1, '.runtime/node.exe', 10),
  row(21, 20, '.runtime/node.exe', 5),
  row(30, 1, '.runtime/node.exe', 5),
  row(31, 30, 'C:\\bin\\llama-server.exe', 40),
  row(50, 1, '.runtime/python.exe', 20),
  row(70, 10, 'python.exe', 10),
  row(71, 70, 'python.exe', 5),
];
const gpus = [
  {
    id: 'luid-0x00000000_0x01234567',
    name: 'Card A',
    totalBytes: 100,
    usedBytes: 70,
    processCoverage: 'measured',
  },
  {
    id: 'luid-0x00000000_0x07654321',
    name: 'Card B',
    totalBytes: 50,
    usedBytes: 30,
    processCoverage: 'measured',
  },
];
const sample = (args) =>
  resourceBreakdown({
    ownerPid: 10,
    platform: 'win32',
    anchors,
    gpus,
    memory: { ram: { totalBytes: 200, usedBytes: 150 } },
    ...args,
  });

test('a process is attributed once, with separate service and inference worker and PID-reuse guards', () => {
  const classified = categorizeResources(
    [...processes, row(51, 1, 'python.exe', 30, '52'), row(22, 20, 'python.exe', 30, '19')],
    [...anchors, { pid: 51, startedAt: '51', category: 'asr' }],
    10,
  );
  assert.deepEqual(
    classified.map(({ category }) => category),
    [
      'desktop',
      'desktop',
      'gateway',
      'gateway',
      'llama',
      'llm',
      'tts',
      'asr',
      'asr',
      'helpers',
      'helpers',
    ],
  );
  assert.equal(classified.find(({ pid }) => pid === 31).name, 'llama-server.exe');
});

test('RAM and each physical GPU reconcile against independent totals', () => {
  const { ram, vram } = sample({
    reading: {
      processes,
      gpu: [
        { pid: 31, adapter: '0x00000000_0x01234567', bytes: 50 },
        { pid: 50, adapter: '0x00000000_0x01234567', bytes: 5 },
        { pid: 50, adapter: '0x00000000_0x07654321', bytes: 7 },
        { pid: 503, adapter: '0x00000000_0x01234567', bytes: 300 },
        { pid: 31, adapter: 'unmatched', bytes: 300 },
      ],
    },
  });
  assert.deepEqual(ram.details.find(({ id }) => id === 'llm').processes, [
    { pid: 31, name: 'llama-server.exe', bytes: 40, resident: 44 },
  ]);
  assert.deepEqual(ram.segments.slice(-2), [
    { id: 'system', bytes: 35 },
    { id: 'available', bytes: 50 },
  ]);
  assert.equal(ram.capriBytes, 115);
  assert.deepEqual(
    vram.map(({ capriBytes }) => capriBytes),
    [55, 7],
  );
  assert.deepEqual(
    vram.map(({ segments }) => segments),
    [
      [
        { id: 'llm', bytes: 50 },
        { id: 'tts', bytes: 5 },
        { id: 'system', bytes: 15 },
        { id: 'available', bytes: 30 },
      ],
      [
        { id: 'tts', bytes: 7 },
        { id: 'system', bytes: 23 },
        { id: 'available', bytes: 20 },
      ],
    ],
  );
});

test('missing counters, shared-memory-only systems and overlapping allocations remain distinguishable', () => {
  const { ram, vram } = sample({ reading: { processes: [row(10, 1, 'Capri', null)], gpu: null } });
  assert.equal(ram.coverage, 'unavailable');
  assert.equal(ram.capriBytes, null);
  assert.equal(vram[0].capriBytes, null);
  assert.equal(ram.details[0].processes[0].bytes, null);
  assert.deepEqual(vram[0].segments, [
    { id: 'unattributed', bytes: 70 },
    { id: 'available', bytes: 30 },
  ]);
  const overlap = sample({
    reading: {
      processes,
      gpu: [{ pid: 31, adapter: '0x00000000_0x01234567', bytes: 96 }],
    },
  }).vram[0];
  assert.equal(overlap.coverage, 'overlap');
  assert.equal(overlap.capriBytes, null);
  assert.ok(overlap.details.some(({ id, bytes }) => id === 'llm' && bytes === 96));
  assert.equal(overlap.segments[0].bytes, 70);
  const shared = sample({
    platform: 'darwin',
    unified: true,
    gpus: [{ id: 'uma', totalBytes: null }],
  });
  assert.equal(shared.unified, true);
  assert.deepEqual(shared.vram, []);
});

test('Capri totals distinguish measured zero from partial or missing data', () => {
  const reading = { processes: [processes[0], row(50, 1, 'python.exe', null)], gpu: [] };
  const { ram, vram } = sample({ reading });
  assert.equal(ram.coverage, 'partial');
  assert.equal(ram.capriBytes, 15);
  assert.equal(vram[0].capriBytes, 0);
  const partialGpu = sample({
    reading: { ...reading, truncated: true },
  }).vram[0];
  assert.equal(partialGpu.coverage, 'partial');
  assert.equal(partialGpu.capriBytes, null);
});

test('Linux reads resident PSS and MemAvailable, and preserves missing NVIDIA values', () => {
  const meminfo = 'MemTotal:    1024 kB\nMemFree:     128 kB\nMemAvailable:  384 kB';
  assert.equal(linuxAvailableRam(meminfo).usedBytes, 640 * 1024);
  assert.deepEqual(linuxProcessMemory('Rss: 40 kB\nPss: 13 kB\nPss_Anon: 2 kB'), {
    ram: 13 * 1024,
    workingSet: 40 * 1024,
  });
  assert.deepEqual(parseNvidiaProcessMemory('GPU-123abc, 31, 512\nGPU-123abc, 31, 512'), [
    { pid: 31, adapter: 'GPU-123abc', bytes: 512 * 1024 ** 2 },
  ]);
  assert.equal(parseNvidiaProcessMemory('GPU-123abc, 31, [N/A]'), null);
});
