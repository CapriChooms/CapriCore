// SPDX-License-Identifier: GPL-3.0-only
import { closeSync, openSync, readdirSync, readFileSync, statSync, writeSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const UNIX_HOST = 3 << 8;
const UTF8_NAMES = 0x0800;
const LIMIT = 0xffffffff;

/** Files below a folder as sorted `/`-separated relative names. */
export function listFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .sort();
}

/** Scripts with a shebang stay executable after extraction on Linux and macOS. */
export function unixMode(bytes) {
  return bytes.length > 1 && bytes[0] === 0x23 && bytes[1] === 0x21 ? 0o755 : 0o644;
}

function dosTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * Writes a ZIP whose entry names always use `/` and whose entries record Unix
 * permissions, whatever the host. Windows' ZipFile.CreateFromDirectory writes `\`
 * separators that Linux and macOS extractors keep as part of the file name.
 */
export function writeZip(destination, folder, names = listFiles(folder), { limit = LIMIT } = {}) {
  const central = [];
  let offset = 0;
  const handle = openSync(destination, 'w');
  const write = (buffer) => {
    writeSync(handle, buffer);
    offset += buffer.length;
  };
  try {
    for (const name of names) {
      if (!name || name.includes('\\') || name.startsWith('/') || name.split('/').includes('..'))
        throw new Error('Invalid ZIP entry name: ' + name);
      const file = path.join(folder, ...name.split('/'));
      const bytes = readFileSync(file);
      const deflated = deflateRawSync(bytes, { level: 9 });
      const stored = deflated.length >= bytes.length;
      const data = stored ? bytes : deflated;
      const encoded = Buffer.from(name, 'utf8');
      const { time, date } = dosTime(statSync(file).mtime);
      if (offset > limit || bytes.length > limit || data.length > limit)
        throw new Error('The archive is too large for a ZIP without ZIP64.');
      const fields = {
        method: stored ? 0 : 8,
        time,
        date,
        crc: crc32(bytes),
        compressed: data.length,
        size: bytes.length,
      };
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(UTF8_NAMES, 6);
      local.writeUInt16LE(fields.method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(fields.crc, 14);
      local.writeUInt32LE(fields.compressed, 18);
      local.writeUInt32LE(fields.size, 22);
      local.writeUInt16LE(encoded.length, 26);
      central.push({ ...fields, encoded, offset, mode: unixMode(bytes) });
      write(local);
      write(encoded);
      write(data);
    }
    const start = offset;
    for (const entry of central) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(UNIX_HOST | 20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(UTF8_NAMES, 8);
      header.writeUInt16LE(entry.method, 10);
      header.writeUInt16LE(entry.time, 12);
      header.writeUInt16LE(entry.date, 14);
      header.writeUInt32LE(entry.crc, 16);
      header.writeUInt32LE(entry.compressed, 20);
      header.writeUInt32LE(entry.size, 24);
      header.writeUInt16LE(entry.encoded.length, 28);
      header.writeUInt32LE(((0o100000 | entry.mode) << 16) >>> 0, 38);
      header.writeUInt32LE(entry.offset, 42);
      write(header);
      write(entry.encoded);
    }
    if (central.length > 0xffff || offset > limit)
      throw new Error('The archive is too large for a ZIP without ZIP64.');
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    write(end);
  } finally {
    closeSync(handle);
  }
  return { entries: central.length, bytes: offset };
}
