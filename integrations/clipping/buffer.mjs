// SPDX-License-Identifier: GPL-3.0-only
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function room(folder, bytes) {
  const stat = await statfs(folder);
  if (stat.bavail * stat.bsize < bytes + 128 * 1024 ** 2) throw Error('space');
}

// Incrementally split the producer's fragmented MP4, including headers split across reads.
// Only complete, independently decodable keyframe fragments enter the replay buffer.
export async function* boxes(stream) {
  const header = Buffer.alloc(8);
  let used = 0,
    box;
  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length;) {
      const current = box ?? header;
      const count = Math.min(current.length - used, chunk.length - i);
      chunk.copy(current, used, i, i + count);
      used += count;
      i += count;
      if (used !== current.length) continue;
      if (!box) {
        const length = header.readUInt32BE();
        if (length < 8 || length > 48 * 1024 ** 2) throw Error('capture');
        box = Buffer.allocUnsafe(length);
        header.copy(box);
        if (length > 8) continue;
      }
      yield { name: box.toString('ascii', 4, 8), data: box };
      box = undefined;
      used = 0;
    }
  }
  if (used) throw Error('capture');
}

function child(data, type) {
  for (let i = 8; i + 8 <= data.length;) {
    const size = data.readUInt32BE(i);
    if (size < 8 || i + size > data.length) throw Error('capture');
    if (data.toString('ascii', i + 4, i + 8) === type) return data.subarray(i, i + size);
    i += size;
  }
  throw Error('capture');
}

// The encoder maps video as track 1, with no B-frames and a 90 kHz clock.
function timing(moof) {
  const traf = child(moof, 'traf');
  const tfhd = child(traf, 'tfhd');
  if (tfhd.readUInt32BE(12) !== 1) throw Error('capture');
  const tfdt = child(traf, 'tfdt');
  const ticks = tfdt[8] === 1 ? Number(tfdt.readBigUInt64BE(12)) : tfdt.readUInt32BE(12);
  const trun = child(traf, 'trun');
  const count = trun.readUInt32BE(12);
  if (!Number.isSafeInteger(ticks) || count < 1 || count > 4096) throw Error('capture');
  const flags = trun.readUIntBE(9, 3);
  const fields = [256, 512, 1024, 2048].filter((n) => flags & n).length;
  let offset = 16 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0);
  let duration = 0;
  if (flags & 256) {
    for (let i = 0; i < count; i++, offset += fields * 4) duration += trun.readUInt32BE(offset);
  } else {
    const defaults = tfhd.readUIntBE(9, 3);
    if (!(defaults & 8)) throw Error('capture');
    duration = count * tfhd.readUInt32BE(16 + (defaults & 1 ? 8 : 0) + (defaults & 2 ? 4 : 0));
  }
  if (duration <= 0 || duration > 90000 * 3) throw Error('slow');
  return { start: ticks / 90000, end: (ticks + duration) / 90000 };
}

export async function* fragments(stream) {
  let header, init, moof, previous;
  for await (const { name, data } of boxes(stream)) {
    if (name === 'ftyp') header = data;
    else if (name === 'moov' && header) init = Buffer.concat([header, data]);
    else if (name === 'moof' && !moof && init) moof = data;
    else if (name === 'mdat' && moof) {
      const { start, end } = timing(moof);
      if (previous !== undefined && Math.abs(start - previous) > 0.001) throw Error('capture');
      previous = end;
      yield { init, start, end, data: Buffer.concat([moof, data]) };
      moof = undefined;
    } else if (name !== 'mfra' && name !== 'free') throw Error('capture');
  }
}

// A crash can leave encrypted segments with no decryption key. Reclaim only
// our own known layout for a process that the OS confirms no longer exists.
export async function reclaimBuffers(parent) {
  for (const dir of await readdir(parent, { withFileTypes: true })) {
    const match = /^buffer-([1-9]\d{0,9})-[A-Za-z0-9]{6}$/.exec(dir.name);
    if (!match || !dir.isDirectory() || dir.isSymbolicLink()) continue;
    try {
      process.kill(Number(match[1]), 0);
      continue;
    } catch (error) {
      if (error.code !== 'ESRCH') continue;
    }
    const folder = path.join(parent, dir.name);
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      if (entries.some((f) => !f.isFile() || !/^[1-9]\d*\.gcm$/.test(f.name))) continue;
      for (const f of entries) await rm(path.join(folder, f.name), { force: true });
      await rmdir(folder);
    } catch {
      /* A concurrent instance may already have reclaimed this cache. */
    }
  }
}

export class ReplayBuffer {
  entries = [];
  bytes = 0;
  sequence = 0;
  constructor(seconds, limit) {
    this.seconds = seconds;
    this.limit = limit;
  }

  async useDisk(parent) {
    await mkdir(parent, { recursive: true, mode: 0o700 });
    await reclaimBuffers(parent);
    await room(parent, this.limit * 2);
    this.dir = await mkdtemp(path.join(parent, 'buffer-' + process.pid + '-'));
    this.key = randomBytes(32);
  }

  async push({ init, start, end, data }) {
    const item = { start, end, size: data.length };
    if (item.size > this.limit) throw Error('storage');
    if (this.dir) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', this.key, iv);
      const encrypted = cipher.update(data);
      cipher.final();
      item.file = path.join(this.dir, String(++this.sequence) + '.gcm');
      item.iv = iv;
      item.tag = cipher.getAuthTag();
      await writeFile(item.file, encrypted, { flag: 'wx', mode: 0o600 });
    } else item.data = data;
    this.init = init;
    this.entries.push(item);
    this.bytes += item.size;
    // Keep an extra GOP for a save waiting on the fragment that contains the command.
    while (
      this.entries.length > 1 &&
      (this.entries[0].start < end - this.seconds - 1 || this.bytes > this.limit)
    ) {
      const old = this.entries.shift();
      this.bytes -= old.size;
      old.expired = true;
      if (old.file && !old.pinned) await rm(old.file, { force: true });
    }
    return Math.min(this.seconds, end - this.entries[0].start);
  }

  // Exactly one export at a time. Pin the snapshot before any asynchronous I/O.
  snapshot(cut = this.entries.at(-1)?.end, seconds = this.seconds) {
    const entries = this.entries.filter(
      (item) => item.start >= cut - Math.min(seconds, this.seconds) - 0.00001 && item.start < cut,
    );
    if (!entries.length) throw Error('warming');
    const init = this.init;
    const key = this.key;
    for (const entry of entries) entry.pinned = true;
    return {
      seconds: Math.min(cut, entries.at(-1).end) - entries[0].start,
      bytes: entries.reduce((bytes, entry) => bytes + entry.size, init.length),
      async *chunks(signal) {
        signal.throwIfAborted();
        yield init;
        for (const entry of entries) {
          signal.throwIfAborted();
          if (!entry.file) {
            yield entry.data;
            continue;
          }
          const cipher = createDecipheriv('aes-256-gcm', key, entry.iv);
          cipher.setAuthTag(entry.tag);
          const data = cipher.update(await readFile(entry.file));
          cipher.final();
          signal.throwIfAborted();
          yield data;
        }
      },
      async release() {
        for (const entry of entries) {
          entry.pinned = false;
          if (entry.file && entry.expired) await rm(entry.file, { force: true });
        }
      },
    };
  }
  async close() {
    this.entries.length = 0;
    this.bytes = 0;
    this.key?.fill(0);
    if (this.dir) await rm(this.dir, { recursive: true, force: true, maxRetries: 4 });
  }
}
