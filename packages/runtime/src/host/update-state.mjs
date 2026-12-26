// SPDX-License-Identifier: GPL-3.0-only
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { installationLeaseActive } from './installation-lease.mjs';

function record(file, maximum) {
  for (let cursor = path.resolve(file); ; cursor = path.dirname(cursor)) {
    const info = lstatSync(cursor);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1))
      throw new Error('Linked update metadata');
    if (cursor === path.dirname(cursor)) break;
  }
  const descriptor = openSync(file, 'r');
  try {
    if (fstatSync(descriptor).size > maximum) throw new Error('Update metadata exceeds its limit');
    return JSON.parse(readFileSync(descriptor, 'utf8').replace(/^\uFEFF/, ''));
  } finally {
    closeSync(descriptor);
  }
}

// A terminal journal is committed only after installation or rollback, including
// dependency repair. Never infer success from age, version or a dead worker alone.
// This check is read-only: the updater owns receipt cleanup under its own lock.
export function updateBlocksStartup(root, { checkLease = true } = {}) {
  try {
    const active = path.join(root, '.runtime/updates/active.json');
    if (existsSync(active)) {
      const { id, schemaVersion } = record(active, 65536);
      if (schemaVersion !== 1 || !/^[a-f0-9-]{36}$/u.test(id ?? '')) return true;
      const journal = record(
        path.join(root, '.runtime/updates/backups', id, 'journal.json'),
        2 * 1024 ** 2,
      );
      if (
        journal.schemaVersion !== 1 ||
        journal.id !== id ||
        !['complete', 'rolled-back'].includes(journal.phase)
      )
        return true;
    }
    const setup = path.join(root, '.runtime/installer/setup-active.json');
    if (existsSync(setup)) {
      const { id, schemaVersion } = record(setup, 65536);
      if (
        schemaVersion !== 1 ||
        !/^setup-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id ?? '')
      )
        return true;
      const journal = record(
        path.join(root, '.runtime/installer/backups', id, 'journal.json'),
        4 * 1024 ** 2,
      );
      if (
        journal.schemaVersion !== 1 ||
        journal.id !== id ||
        !['committed', 'reverted'].includes(journal.phase)
      )
        return true;
    }
    return checkLease && installationLeaseActive(path.join(root, '.runtime/installer'));
  } catch {
    return true;
  }
}
