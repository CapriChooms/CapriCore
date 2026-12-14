// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// The Linux and macOS install scripts carry their own bash test suite.
const suite = path.resolve('scripts/install/tests/install-capri.test.sh');
const bash =
  process.platform === 'win32' ? null : spawnSync('bash', ['--version'], { encoding: 'utf8' });

test(
  'the Linux and macOS install scripts pass their bash test suite',
  { skip: !bash || bash.status !== 0 ? 'needs bash on Linux or macOS' : false, timeout: 300000 },
  () => {
    const result = spawnSync('bash', [suite], { encoding: 'utf8', timeout: 280000 });
    const summary = /(\d+) passed, (\d+) failed/.exec(result.stdout);
    assert.ok(summary, result.stdout + result.stderr);
    assert.equal(summary[2], '0', result.stdout);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  },
);
