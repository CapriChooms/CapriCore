// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  LIFELINE_ENV,
  lifelineRequested,
  watchParentLifeline,
} from '../packages/runtime/src/host/lifeline.mjs';

test('the lifeline is requested only by the launcher on POSIX', () => {
  assert.equal(lifelineRequested({ [LIFELINE_ENV]: 'stdin' }, 'linux'), true);
  assert.equal(lifelineRequested({ [LIFELINE_ENV]: 'stdin' }, 'darwin'), true);
  assert.equal(lifelineRequested({ [LIFELINE_ENV]: 'stdin' }, 'win32'), false);
  assert.equal(lifelineRequested({ [LIFELINE_ENV]: 'other' }, 'linux'), false);
  assert.equal(lifelineRequested({}, 'linux'), false);
});

test('watching a lifeline runs the handler on stdin end or error, and nothing without the request', () => {
  const stdin = new EventEmitter();
  stdin.resume = () => {};
  let ended = 0;
  const onEnd = () => ended++;
  assert.equal(watchParentLifeline(onEnd, { stdin, env: {}, platform: 'linux' }), false);
  assert.equal(
    watchParentLifeline(onEnd, {
      stdin,
      env: { [LIFELINE_ENV]: 'stdin' },
      platform: 'win32',
    }),
    false,
  );
  assert.equal(
    watchParentLifeline(onEnd, {
      stdin,
      env: { [LIFELINE_ENV]: 'stdin' },
      platform: 'linux',
    }),
    true,
  );
  stdin.emit('end');
  assert.equal(ended, 1);
  stdin.emit('error', new Error('closed'));
  assert.equal(ended, 1);
});

test('a live host drains once after its parent pipe closes', { timeout: 8000 }, async (t) => {
  const moduleUrl = new URL('../packages/runtime/src/host/lifeline.mjs', import.meta.url);
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      [
        'import {watchParentLifeline} from ' + JSON.stringify(moduleUrl.href) + ';',
        'const timer = setInterval(() => {}, 500);',
        "watchParentLifeline(() => { clearInterval(timer); console.log('stopped'); }, {platform:'linux'});",
        "console.log('ready');",
      ].join('\n'),
    ],
    { env: { ...process.env, [LIFELINE_ENV]: 'stdin' } },
  );
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  let output = '';
  child.stdout.on('data', (data) => {
    output += data;
    if (output.trim() === 'ready') child.stdin.end();
  });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  assert.equal(result, 0);
  assert.deepEqual(output.trim().split(/\s+/), ['ready', 'stopped']);
});
