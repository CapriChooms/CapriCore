// SPDX-License-Identifier: GPL-3.0-only
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertPrivatePath } from '../safe-file.mjs';
import { processStartedAt } from './processes.mjs';

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
// Occupy the historical lock pathname. A legacy writer cannot open or
// stale-reclaim a directory as its regular lock file.
const leaseFolder = (cache) => path.join(cache, 'install.lock.json');
const recordName = (id) => `owner-${id}.json`;
const validPid = (pid) => Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;
const conflict = () => new Error('Another installation process is working on this folder');

function readRecord(file) {
  assertPrivatePath(file);
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 65536) throw new Error('Invalid installer lease record');
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
}

function alive(pid) {
  if (!validPid(pid)) throw new Error('Invalid installer lease process ID');
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

function readOwner(directory) {
  assertPrivatePath(directory);
  let names;
  try {
    names = readdirSync(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!names.length) return null;
  if (names.length !== 1 || !/^owner-[a-f0-9-]{36}\.json$/u.test(names[0]))
    throw new Error('Invalid installer lease directory');
  let owner;
  try {
    owner = readRecord(path.join(directory, names[0]));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (
    owner.schemaVersion !== 1 ||
    !idPattern.test(owner.id ?? '') ||
    names[0] !== recordName(owner.id) ||
    !validPid(owner.pid) ||
    !/^\d{1,32}$/u.test(owner.startedAt ?? '')
  )
    throw new Error('Invalid installer lease owner');
  return owner;
}

function ownerIsActive(owner) {
  if (!owner || !alive(owner.pid)) return false;
  const startedAt = processStartedAt(owner.pid);
  if (!startedAt) throw new Error('Could not verify the installer lease owner');
  return startedAt === owner.startedAt;
}

function retire(directory, owner) {
  if (owner)
    try {
      unlinkSync(path.join(directory, recordName(owner.id)));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  // Only an empty directory can be removed. A second contender cannot
  // remove a successor that already published its own nonce.
  try {
    rmdirSync(directory);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}

export function installationLeaseActive(cache) {
  const file = leaseFolder(cache);
  if (!existsSync(file)) return false;
  assertPrivatePath(file);
  const info = lstatSync(file);
  if (info.isDirectory()) return ownerIsActive(readOwner(file));
  if (info.isFile() && info.size === 0) return Date.now() - info.mtimeMs < 30000;
  return alive(readRecord(file).pid);
}

export function acquireInstallationLease(cache) {
  const directory = leaseFolder(cache);
  assertPrivatePath(directory);
  mkdirSync(cache, { recursive: true });
  const legacyLock = () => lstatSync(directory, { throwIfNoEntry: false })?.isFile() === true;
  if (legacyLock()) throw conflict();
  const owner = {
    schemaVersion: 1,
    id: randomUUID(),
    pid: process.pid,
    startedAt: processStartedAt(process.pid),
  };
  if (!owner.startedAt) throw new Error('Could not verify the installer process identity');
  const prepared = path.join(cache, 'lease-' + owner.id);
  mkdirSync(prepared);
  try {
    writeFileSync(path.join(prepared, recordName(owner.id)), JSON.stringify(owner), {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    });
    for (let attempt = 0; attempt < 4; attempt++) {
      if (legacyLock()) throw conflict();
      const current = readOwner(directory);
      if (ownerIsActive(current)) throw conflict();
      retire(directory, current);
      try {
        renameSync(prepared, directory);
      } catch (error) {
        if (!existsSync(directory)) throw error;
        if (!['ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES'].includes(error.code)) throw error;
        continue;
      }
      return () => retire(directory, owner);
    }
    throw conflict();
  } finally {
    retire(prepared, owner);
  }
}
