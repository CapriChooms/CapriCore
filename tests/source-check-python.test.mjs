// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { sourceCheckPython } from '../tools/checks/python-executable.mjs';

const finder = (available) => (name, options) => {
  finder.calls.push([name, options]);
  return available[name] ?? null;
};
finder.calls = [];

test('source checks find python3 on Linux and macOS when python is absent', () => {
  for (const platform of ['linux', 'darwin'])
    assert.equal(
      sourceCheckPython(finder({ python3: '/usr/bin/python3' }), '/capri', platform),
      '/usr/bin/python3',
    );
  assert.equal(
    sourceCheckPython(finder({ python: '/usr/bin/python', python3: '/x' }), '/capri', 'linux'),
    '/usr/bin/python',
  );
});

test('Windows keeps using python and the speech environment, never the python3 alias', () => {
  finder.calls = [];
  assert.equal(sourceCheckPython(finder({ python3: 'C:\alias' }), 'C:\capri', 'win32'), null);
  assert.deepEqual(finder.calls, [
    ['python', { extra: [path.join('C:\capri', '.runtime/asr-venv/Scripts/python.exe')] }],
  ]);
});
