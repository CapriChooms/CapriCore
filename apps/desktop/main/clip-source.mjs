// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';

export async function savedClip(file, tools, type = 'video/mp4') {
  const extension = type === 'video/mp4' ? '.mp4' : '.webm';
  if (!path.isAbsolute(file) || path.extname(file).toLowerCase() !== extension)
    throw Error('source');
  const actual = await realpath(file);
  const original = await lstat(file, { bigint: true });
  if (!original.isFile() || original.size <= 0n) throw Error('source');
  return {
    id: randomUUID(),
    file: actual,
    tools,
    type,
    date: Number(original.mtimeMs),
    size: Number(original.size),
    async verify(handle) {
      const now = handle
        ? await handle.stat({ bigint: true })
        : await lstat(actual, { bigint: true });
      if (!now.isFile() || ['dev', 'ino', 'size', 'mtimeNs'].some((k) => original[k] !== now[k]))
        throw Error('source');
    },
  };
}

// A single byte range lets Chromium seek without loading the entire recording.
export async function streamClip(source, request, signal, readers) {
  const size = source.size;
  const range = request.headers.get('range');
  let start = 0,
    end = size - 1;
  if (range !== null) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m?.[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    } else start = m?.[2] ? Math.max(0, size - Number(m[2])) : size;
    if (start > end)
      return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + size } });
  }
  const headers = {
    'content-type': source.type,
    'access-control-allow-origin': 'capri://desktop',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    'content-length': String(end - start + 1),
    ...(range && { 'content-range': 'bytes ' + start + '-' + end + '/' + size }),
  };
  const options = { headers, status: range ? 206 : 200 };
  if (source.bytes) {
    signal.throwIfAborted();
    return new Response(
      request.method === 'HEAD' ? null : source.bytes.subarray(start, end + 1),
      options,
    );
  }
  if (request.method === 'HEAD') {
    await source.verify();
    return new Response(null, options);
  }
  signal.throwIfAborted();
  const closed = Promise.withResolvers();
  readers?.add(closed.promise);
  const finish = () => {
    readers?.delete(closed.promise);
    closed.resolve();
  };
  let handle;
  try {
    handle = await open(source.file, 'r');
    handle.once('close', finish);
    await source.verify(handle);
    signal.throwIfAborted();
    const reader = handle.createReadStream({ start, end, signal });
    return new Response(
      Readable.toWeb(reader, {
        strategy: { highWaterMark: 256 * 1024, size: (chunk) => chunk.byteLength },
      }),
      options,
    );
  } catch (error) {
    if (handle) await handle.close();
    else finish();
    throw error;
  }
}
