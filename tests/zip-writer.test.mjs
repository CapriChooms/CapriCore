// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { listFiles, unixMode, writeZip } from '../tools/release/zip-writer.mjs';

function readZip(file) {
  const bytes = readFileSync(file);
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const local = bytes.readUInt32LE(at + 42);
    const method = bytes.readUInt16LE(at + 10);
    const compressed = bytes.readUInt32LE(at + 20);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + compressed);
    entries.push({
      name,
      host: bytes.readUInt8(at + 5),
      flags: bytes.readUInt16LE(at + 8),
      mode: bytes.readUInt32LE(at + 38) >>> 16,
      crc: bytes.readUInt32LE(at + 16),
      content: method === 8 ? inflateRawSync(data) : Buffer.from(data),
    });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return entries;
}

function fixture(t) {
  const folder = mkdtempDisposableSync(path.join(tmpdir(), 'capri-zip-'));
  t.after(() => folder.remove());
  const source = path.join(folder.path, 'source');
  mkdirSync(path.join(source, 'apps/desktop'), { recursive: true });
  writeFileSync(path.join(source, 'start-capri.sh'), '#!/usr/bin/env bash\necho hi\n');
  writeFileSync(
    path.join(source, 'apps/desktop/action-broker.mjs'),
    'export const a = 1;\n'.repeat(50),
  );
  writeFileSync(path.join(source, 'apps/desktop/ä.json'), '{}');
  writeFileSync(path.join(source, 'empty.txt'), '');
  return { folder: folder.path, source };
}

test('source ZIP entries use forward slashes and keep Unix modes', (t) => {
  const { folder, source } = fixture(t);
  const zip = path.join(folder, 'source.zip');
  assert.deepEqual(listFiles(source), [
    'apps/desktop/action-broker.mjs',
    'apps/desktop/ä.json',
    'empty.txt',
    'start-capri.sh',
  ]);
  assert.deepEqual(writeZip(zip, source).entries, 4);
  const entries = readZip(zip);
  assert.deepEqual(
    entries.map(({ name, host, mode, flags }) => [name, host, mode.toString(8), flags]),
    [
      ['apps/desktop/action-broker.mjs', 3, '100644', 0x800],
      ['apps/desktop/ä.json', 3, '100644', 0x800],
      ['empty.txt', 3, '100644', 0x800],
      ['start-capri.sh', 3, '100755', 0x800],
    ],
  );
  for (const entry of entries) {
    const original = readFileSync(path.join(source, ...entry.name.split('/')));
    assert.deepEqual(entry.content, original);
    assert.equal(entry.crc, crc32(original));
  }
});

test('ZIP writing rejects unsafe entry names', (t) => {
  const { folder, source } = fixture(t);
  for (const name of ['', '../x', '/abs', 'a\\b'])
    assert.throws(() => writeZip(path.join(folder, 'bad.zip'), source, [name]), /Invalid ZIP/);
  assert.equal(unixMode(Buffer.from('#')), 0o644);
  assert.equal(unixMode(Buffer.from('#!')), 0o755);
});

test('ZIP timestamps before 1980 are clamped to the DOS epoch', async (t) => {
  const { folder, source } = fixture(t);
  const { utimesSync } = await import('node:fs');
  const old = path.join(source, 'empty.txt');
  utimesSync(old, new Date(1970, 0, 2), new Date(1970, 0, 2));
  writeZip(path.join(folder, 'old.zip'), source, ['empty.txt']);
  const bytes = readFileSync(path.join(folder, 'old.zip'));
  assert.equal(bytes.readUInt16LE(12) >> 9, 0, 'year field is 1980');
});

test('archives beyond the classic ZIP limits are refused instead of written corrupt', (t) => {
  const { folder, source } = fixture(t);
  const names = ['apps/desktop/action-broker.mjs', 'start-capri.sh'];
  assert.throws(
    () => writeZip(path.join(folder, 'big.zip'), source, names, { limit: 100 }),
    /ZIP64/,
  );
  assert.throws(
    () => writeZip(path.join(folder, 'big.zip'), source, ['empty.txt'], { limit: 70 }),
    /ZIP64/,
  );
});
