// SPDX-License-Identifier: GPL-3.0-only
// Run explicitly from the repository root with a provisioned Python runtime.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { MusicListeningService } from '../../../apps/desktop/music-listening-service.mjs';

const python = process.argv[2] || 'python';
const folder = path.resolve(process.argv[3] || '.runtime/music-detection-research/yamnet-onnx-float');
const pcm = execFileSync(python, [
  '-B',
  '-c',
  "import sys; sys.path.insert(0,'tools/verify/music-detection'); from test_tempo import rhythm; " +
    'from integrations.music_runtime.capribeat_backend import load_library; load_library(); ' +
    'sys.stdout.buffer.write(rhythm(120).astype("<f4").tobytes())',
]);

process.env.CAPRI_MUSIC_TEMPO = 'capribeat';
let now = 1_800_000_000_000;
const service = new MusicListeningService({
  root: process.cwd(),
  now: () => now,
  settings: () => ({ enabled: true, notes: true, motion: true, autoBpm: true }),
  prepare: async () => ({ python, folder }),
});
async function waitFor(check) {
  const deadline = Date.now() + 20000;
  while (!check(service.diagnostics())) {
    assert.ok(Date.now() < deadline && !service.error, 'Music worker did not respond');
    await sleep(10);
  }
}

try {
  const { sessionId } = service.start();
  assert.ok(service.ready(sessionId));
  await waitFor((s) => s.classifierReady);
  for (let sequence = 0; sequence < 32; sequence++) {
    now += 500;
    const block = pcm.subarray(sequence * 32000, (sequence + 1) * 32000);
    assert.ok(service.packet({ sessionId, sequence, pcm: block, capturedAt: now }).accepted);
    if (sequence % 2) await waitFor((s) => s.classifiedSequence === sequence);
  }
  const state = service.snapshot();
  assert.ok(state.hearingMusic && state.tempoConfidence >= 0.45);
  assert.ok(Math.abs(state.tempo - 120.185) < 0.001);
  assert.ok(Math.abs(now - state.beatAt - 327) < 35);
  console.log({ tempo: state.tempo, beatAgeMs: now - state.beatAt });
  assert.ok(service.packet({ sessionId, sequence: 34, pcm: Buffer.alloc(32000) }).accepted);
  assert.equal(service.snapshot().tempo, 0);
} finally {
  service.stop();
}
