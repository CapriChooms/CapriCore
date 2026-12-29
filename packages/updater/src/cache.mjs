// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, readdirSync, rmdirSync, rmSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { noLinks, readJson } from '../../installer/src/policy.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';

const day = 24 * 60 * 60 * 1000;
const retention = 14 * day;
const setupBackups = '.runtime/installer/backups';
const cacheLimit = 1024 ** 3;
const pendingFile = '.runtime/updates/prepared-artifacts.json';
const staged = /^staged\/release-[a-zA-Z0-9]{6}$/u;
const download =
  /^downloads\/(?:(?:gitlab|github-release)\/)?[a-f0-9]{64}(?:\.exe|-[a-f0-9]{24}\.exe(?:\.part)?|\.zip(?:\.part|\.source-[a-f0-9]{24}\.part)?)$/u;
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';

/** Callers hold the installation lease through prepare, retention and cleanup. */
export function rememberPreparedUpdate(root, prepared, now = Date.now()) {
  const updates = path.join(root, '.runtime/updates');
  const paths = [prepared?.archive, prepared?.executable, prepared?.source]
    .filter((name) => typeof name === 'string')
    .map((name) => path.relative(updates, name).split(path.sep).join('/'))
    .filter((name) => staged.test(name) || download.test(name));
  if (!paths.length) return;
  const file = path.join(root, pendingFile);
  noLinks(file);
  writeJsonAtomic(file, { schemaVersion: 1, savedAt: now, paths });
}

function entries(at) {
  noLinks(at);
  return existsSync(at) ? readdirSync(at, { withFileTypes: true }) : [];
}

function discard(folder, name, directory = false) {
  const target = path.resolve(folder, name);
  if (path.dirname(target) !== path.resolve(folder)) throw new Error('Invalid artifact path');
  noLinks(target);
  if (directory) rmSync(target, { recursive: true, force: false });
  else unlinkSync(target);
}

function pruneBackups(root, relative, idPattern, terminal, activeId, now) {
  const setup = relative === setupBackups;
  const folder = path.join(root, relative);
  const committed = [];
  for (const entry of entries(folder)) {
    if (!entry.isDirectory() || !idPattern.test(entry.name) || entry.name === activeId) continue;
    const directory = path.join(folder, entry.name);
    try {
      const journal = path.join(directory, 'journal.json');
      noLinks(journal);
      const status = readJson(journal, 4 * 1024 ** 2);
      if (
        status.schemaVersion !== 1 ||
        status.id !== entry.name ||
        (setup && !Array.isArray(status.entries)) ||
        !terminal.includes(status.phase)
      )
        continue;
      committed.push({
        name: entry.name,
        updated: lstatSync(journal).mtimeMs,
        phase: status.phase,
      });
    } catch {
      // An unknown or damaged journal may be needed for manual recovery.
    }
  }
  committed.sort((a, b) => b.updated - a.updated);
  const newest = committed.find(({ phase }) => phase === terminal[0]);
  // Setup can replace gigabytes per run. Reserve one of its two slots for
  // the latest successful install, even after several consecutive rollbacks.
  const keep = new Set(committed.slice(0, 2));
  if (newest && !keep.has(newest)) {
    if (setup) keep.delete(committed[1]);
    keep.add(newest);
  }
  let failure;
  for (const backup of committed) {
    if (keep.has(backup) || (!setup && now - backup.updated < retention)) continue;
    try {
      // Keep the journal until all payloads are gone so locked files can be retried.
      const directory = path.join(folder, backup.name);
      for (const entry of entries(directory)) {
        if (entry.name !== 'journal.json') discard(directory, entry.name, entry.isDirectory());
      }
      discard(directory, 'journal.json');
      rmdirSync(directory);
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

function readActiveId(root, name) {
  const pending = path.join(root, name);
  noLinks(pending);
  if (!existsSync(pending)) return undefined;
  const record = readJson(pending);
  if (record.schemaVersion !== 1 || typeof record.id !== 'string')
    throw new Error('Invalid active update receipt');
  return record.id;
}

export function pruneSetupBackups(root) {
  pruneBackups(
    root,
    setupBackups,
    new RegExp(`^setup-${uuid}$`, 'u'),
    ['committed', 'reverted'],
    readActiveId(root, '.runtime/installer/setup-active.json'),
  );
}

export function pruneUpdateCache(root, now = Date.now()) {
  pruneSetupBackups(root);
  pruneBackups(
    root,
    '.runtime/updates/backups',
    new RegExp(`^${uuid}$`, 'u'),
    ['complete', 'rolled-back'],
    readActiveId(root, '.runtime/updates/active.json'),
    now,
  );
  const pending = path.join(root, pendingFile);
  const protectedPaths = new Set();
  noLinks(pending);
  if (existsSync(pending)) {
    const { schemaVersion, savedAt, paths } = readJson(pending);
    if (
      schemaVersion !== 1 ||
      !Number.isSafeInteger(savedAt) ||
      !Array.isArray(paths) ||
      paths.some((name) => typeof name !== 'string' || (!staged.test(name) && !download.test(name)))
    )
      throw new Error('Invalid prepared artifact receipt');
    if (now - savedAt < retention) for (const name of paths) protectedPaths.add(name);
  }
  const base = path.join(root, '.runtime/updates');
  const candidates = [];
  for (const relative of ['staged', 'downloads', 'downloads/gitlab', 'downloads/github-release']) {
    const folder = path.join(base, relative);
    for (const entry of entries(folder)) {
      const name = relative + '/' + entry.name;
      const directory = staged.test(name) && entry.isDirectory();
      if (!directory && !(download.test(name) && entry.isFile())) continue;
      const info = lstatSync(path.join(folder, entry.name));
      // A linked cache entry is not exclusively ours to prune.
      if (!directory && info.nlink !== 1) continue;
      candidates.push({
        folder,
        entry: entry.name,
        directory,
        size: directory ? 0 : info.size,
        updated: info.mtimeMs,
        protected: protectedPaths.has(name),
        partial: name.endsWith('.part'),
      });
    }
  }
  candidates.sort((a, b) => a.updated - b.updated);
  let bytes = candidates.reduce((sum, item) => sum + item.size, 0);
  for (const item of candidates) {
    if (item.protected) continue;
    const age = now - item.updated;
    // Recent resumable bytes survive even under pressure. Stages are derived
    // from a separately verified archive and are removed after the same expiry.
    if (age >= retention || (age >= day && bytes > cacheLimit && !item.partial)) {
      discard(item.folder, item.entry, item.directory);
      bytes -= item.size;
    }
  }
}
