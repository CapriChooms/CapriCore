// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CommandTrace } from '../apps/desktop/diagnostics/command-trace.mjs';
import { tracePreferences } from '../apps/desktop/diagnostics/trace-preferences.mjs';

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'capri-trace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'voice-control-privacy.json');
  const start = () => {
    const trace = new CommandTrace();
    return { trace, ...tracePreferences(dir, trace) };
  };
  return { dir, file, start };
}

test('launch is silent and only a developer setting enables command logging', (t) => {
  const { dir, file, start } = setup(t);
  const first = start();
  assert.equal(first.offer, undefined);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(first.trace.snapshot().enabled, false);
  first.setEnabled(true);
  first.trace.begin('private fixture', 'fixture', true, 'freeform');
  assert.deepEqual(readdirSync(dir), [path.basename(file)]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).sort(), [
    'decidedAt',
    'enabled',
    'noticeVersion',
    'schemaVersion',
  ]);
  const next = start();
  assert.deepEqual(next.trace.snapshot(), { enabled: true, entries: [] });
  next.trace.begin('foo', 'foo', false, 'freeform');
  assert.deepEqual(next.setEnabled(false), { enabled: false, entries: [] });
  const off = start();
  assert.equal(off.trace.snapshot().enabled, false);
  off.setEnabled(true);
  assert.equal(start().trace.snapshot().enabled, true);
});

test('invalid or obsolete preferences do not authorize logging', (t) => {
  const { start, file } = setup(t);
  writeFileSync(file, '{invalid');
  assert.equal(start().trace.snapshot().enabled, false);
  start().setEnabled(true);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...saved, noticeVersion: 0 }));
  assert.equal(start().trace.snapshot().enabled, false);
});

test('a failed save never starts logging', (t) => {
  const { file, start } = setup(t);
  start().setEnabled(false);
  const trace = new CommandTrace();
  const prefs = tracePreferences(file, trace);
  assert.throws(() => prefs.setEnabled(true));
  assert.equal(trace.snapshot().enabled, false);
});

test('a report cannot include commands issued later or after disabling and restarting the log', () => {
  const trace = new CommandTrace();
  trace.setEnabled(true);
  trace.begin('one', 'one', true, 'freeform');
  const report = trace.captureForReport();
  trace.begin('two', 'two', true, 'freeform');
  assert.deepEqual(
    report.snapshot().entries.map((row) => row.recognized),
    ['one'],
  );
  trace.setEnabled(false);
  trace.setEnabled(true);
  assert.equal(report.snapshot(), undefined);
});
