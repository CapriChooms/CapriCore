// SPDX-License-Identifier: GPL-3.0-only
import {
  closeSync,
  constants,
  createReadStream,
  createWriteStream,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
} from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { fetchArtifact, fileHash } from '../../installer/src/download.mjs';
import { characterArtifactUrl } from './catalog.mjs';
import {
  MAX_CHARACTER_BYTES,
  MAX_CHARACTER_FILES,
  MAX_METADATA_BYTES,
  PACK_SCHEMA,
  characterError,
  checkedCharacterPath,
  checkCharacterPathLinks,
  inventoryFile,
  packageFile,
  validateInventory,
  validatePackManifest,
} from './contracts.mjs';

const blockSize = 512;
const emptyBlock = Buffer.alloc(blockSize);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const trailingBytes = (size) => (blockSize - (size % blockSize)) % blockSize;
const corrupt = (message, cause) => characterError('CHARACTER_INVALID_ARCHIVE', message, cause);

function checkInput(filename, limit) {
  checkCharacterPathLinks(filename);
  const info = lstatSync(filename);
  if (!info.isFile() || info.size < 1 || info.size > limit)
    throw corrupt('Invalid character asset size or file type');
  return info.size;
}

export function characterFileDigest(filename, expectedBytes, { capture = false } = {}) {
  if (checkInput(filename, expectedBytes) !== expectedBytes)
    throw corrupt('Character asset size differs from its inventory');
  const fd = openSync(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size !== expectedBytes)
      throw corrupt('Character asset changed while opening');
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(
      capture ? expectedBytes : Math.min(256 * 1024, expectedBytes),
    );
    let offset = 0;
    while (offset < expectedBytes) {
      const count = readSync(
        fd,
        buffer,
        0,
        Math.min(buffer.length, expectedBytes - offset),
        offset,
      );
      if (!count) throw corrupt('Character asset ended early');
      hash.update(buffer.subarray(0, count));
      offset += count;
    }
    const after = fstatSync(fd);
    if (after.size !== info.size || after.mtimeMs !== info.mtimeMs)
      throw corrupt('Character asset changed while verifying');
    return { sha256: hash.digest('hex'), ...(capture && { buffer }) };
  } finally {
    closeSync(fd);
  }
}

export function readCharacterMetadata(filename) {
  const bytes = checkInput(filename, MAX_METADATA_BYTES);
  const result = characterFileDigest(filename, bytes, { capture: true });
  try {
    return { ...result, data: JSON.parse(result.buffer.toString('utf8')) };
  } catch (error) {
    throw corrupt('Invalid character metadata', error);
  }
}

/** Validate inventory even for selective repair and removal, then optionally attest payload bytes. */
export function inspectCharacterFiles(
  root,
  expected,
  { verifyBytes = true, exact = true, readPackage = true } = {},
) {
  const inventory = readCharacterMetadata(path.join(root, inventoryFile));
  if (
    inventory.data?.schemaVersion !== PACK_SCHEMA ||
    (expected.artifact?.inventorySha256 ?? expected.inventorySha256) !== inventory.sha256
  )
    throw corrupt('Character package inventory checksum mismatch');
  const files = inventory.data.files;
  const bytes = validateInventory(files, expected.artifact?.unpackedBytes ?? MAX_CHARACTER_BYTES);
  if (expected.artifact?.unpackedBytes && bytes !== expected.artifact.unpackedBytes)
    throw corrupt('Character package size does not match catalog');

  let manifest;
  if (readPackage) {
    manifest = readCharacterMetadata(path.join(root, packageFile));
    if (manifest.sha256 !== files.find((entry) => entry.path === packageFile)?.sha256)
      throw corrupt('Character package metadata checksum mismatch');
    validatePackManifest(manifest.data, expected, files);
  }

  if (verifyBytes)
    for (const entry of files) {
      const known = checkedCharacterPath(root, entry.path);
      if (characterFileDigest(known, entry.bytes).sha256 !== entry.sha256)
        throw corrupt('Character asset checksum mismatch');
    }
  if (exact) ensureExactTree(root, files);
  return { manifest: manifest?.data, inventorySha256: inventory.sha256, files, bytes };
}

// Loss of the registry alone is not proof of ownership. For an interrupted
// install require the catalog-pinned inventory and authenticate every byte
// still on disk. A changed file or an unexpected path blocks replacement.
export function isIncompleteCharacterPack(root, expected) {
  const { files } = inspectCharacterFiles(root, expected, {
    verifyBytes: false,
    readPackage: false,
  });
  let missing = false;
  for (const entry of files) {
    const filename = checkedCharacterPath(root, entry.path);
    try {
      if (characterFileDigest(filename, entry.bytes).sha256 !== entry.sha256) return false;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing = true;
    }
  }
  return missing;
}

/** Existing receipts own only paths in the verified inventory. */
export function ensureExactTree(root, files) {
  const allowed = new Set([inventoryFile, ...files.map(({ path: name }) => name)]);
  const directories = new Set();
  for (const file of allowed) {
    for (let name = path.posix.dirname(file); name !== '.'; name = path.posix.dirname(name))
      directories.add(name);
  }
  function visit(directory, prefix) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory() && directories.has(name)) {
        visit(path.join(directory, entry.name), name + '/');
      } else if (entry.isFile() && allowed.has(name)) {
        checkCharacterPathLinks(path.join(directory, entry.name));
      } else {
        throw characterError(
          'CHARACTER_UNKNOWN_FILES',
          'Character folder contains files outside its receipt',
        );
      }
    }
  }
  checkCharacterPathLinks(root);
  visit(root, '');
}

function readOctal(buffer, start, length) {
  const field = buffer
    .subarray(start, start + length)
    .toString('latin1')
    .replace(/[\x00 ]+$/g, '');
  if (!/^[0-7]{1,11}$/.test(field)) throw corrupt('Invalid archive number');
  return parseInt(field, 8);
}

function tarEntry(header) {
  const size = readOctal(header, 124, 12);
  const checksum = readOctal(header, 148, 8);
  let sum = 0;
  for (let i = 0; i < header.length; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
  if (
    checksum !== sum ||
    header.subarray(257, 263).toString() !== 'ustar\0' ||
    header.subarray(345, 500).some((byte) => byte !== 0) ||
    (header[156] !== 0 && header[156] !== 48)
  )
    throw corrupt('Character package contains an invalid file header');
  const nameBytes = header.subarray(0, 100);
  const end = nameBytes.indexOf(0);
  if (end !== -1 && nameBytes.subarray(end).some((byte) => byte !== 0))
    throw corrupt('Character package contains an invalid file name');
  const name = (end === -1 ? nameBytes : nameBytes.subarray(0, end)).toString('latin1');
  return { name, size };
}

async function* tarFile(name, bytes) {
  const header = Buffer.alloc(blockSize);
  header.write(name, 0, 100, 'ascii');
  header.write('0000644\0', 100, 'ascii');
  header.write('0000000\0', 108, 'ascii');
  header.write('0000000\0', 116, 'ascii');
  header.write(bytes.length.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
  header.write('00000000000\0', 136, 'ascii');
  header.fill(32, 148, 156);
  header[156] = 48;
  header.write('ustar\0' + '00', 257, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
  yield header;
  yield bytes;
  if (trailingBytes(bytes.length)) yield emptyBlock.subarray(0, trailingBytes(bytes.length));
}

/** Emit deterministic USTAR gzip with sorted files, an exact inventory and zero timestamps. */
export async function exportCharacterArchive(output, list) {
  const sorted = [...list].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const files = sorted.map(({ name, bytes }) => ({
    path: name,
    bytes: bytes.length,
    sha256: sha256(bytes),
  }));
  const unpackedBytes = validateInventory(files);
  const inventory = Buffer.from(
    JSON.stringify({ schemaVersion: PACK_SCHEMA, files }, null, 2) + '\n',
  );
  if (inventory.length > MAX_METADATA_BYTES) throw corrupt('Character inventory exceeds its limit');
  async function* tar() {
    yield* tarFile(inventoryFile, inventory);
    for (const { name, bytes } of sorted) yield* tarFile(name, bytes);
    yield emptyBlock;
    yield emptyBlock;
  }
  async function* canonicalGzip(chunks) {
    // zlib's gzip header otherwise records the build host's filesystem type.
    // Preserve the catalog's fixed OS byte without changing the deflate stream.
    let osByte = 9;
    for await (const chunk of chunks) {
      if (osByte >= 0 && osByte < chunk.length) chunk[osByte] = 10;
      osByte -= chunk.length;
      yield chunk;
    }
  }
  checkCharacterPathLinks(output);
  await pipeline(
    Readable.from(tar()),
    createGzip({ level: 9 }),
    canonicalGzip,
    createWriteStream(output, { flags: 'wx' }),
  );
  const bytes = checkInput(output, MAX_CHARACTER_BYTES);
  return {
    bytes,
    unpackedBytes,
    sha256: await fileHash(output),
    inventorySha256: sha256(inventory),
  };
}

/** No archive-defined links, metadata, folders or executable code are ever materialized. */
export async function unpackCharacterArchive(archive, destination, target, { signal } = {}) {
  const { artifact } = target;
  signal?.throwIfAborted();
  if (
    checkInput(archive, artifact.bytes) !== artifact.bytes ||
    (await fileHash(archive, signal)) !== artifact.sha256
  )
    throw corrupt('Character archive checksum differs from its catalog');
  checkCharacterPathLinks(destination);
  mkdirSync(destination, { recursive: false, mode: 0o700 });

  const input = createReadStream(archive, { signal });
  const stream = createGunzip();
  input.once('error', (error) => stream.destroy(error));
  input.pipe(stream);
  const iterator = stream[Symbol.asyncIterator]();
  let current = Buffer.alloc(0);
  let ended = false;
  const read = async (length) => {
    const chunks = [];
    while (length > 0) {
      signal?.throwIfAborted();
      if (!current.length) {
        const next = await iterator.next();
        if (next.done) {
          ended = true;
          if (chunks.length) throw corrupt('Character archive ended before its expected size');
          return null;
        }
        current = next.value;
      }
      const count = Math.min(length, current.length);
      chunks.push(current.subarray(0, count));
      current = current.subarray(count);
      length -= count;
    }
    return chunks.length > 1 ? Buffer.concat(chunks) : (chunks[0] ?? Buffer.alloc(0));
  };
  try {
    let available;
    let count = 0;
    async function* fileData(size, hash) {
      let remaining = size;
      while (remaining) {
        const chunk = await read(Math.min(remaining, 256 * 1024));
        if (!chunk) throw corrupt('Character archive ended in a file');
        remaining -= chunk.length;
        hash.update(chunk);
        yield chunk;
      }
    }

    while (true) {
      const header = await read(blockSize);
      if (!header) throw corrupt('Character archive is missing its end');
      if (header.equals(emptyBlock)) break;
      const { name, size } = tarEntry(header);
      const file = checkedCharacterPath(destination, name);
      let expected;
      if (count === 0) {
        if (name !== inventoryFile || size < 1 || size > MAX_METADATA_BYTES)
          throw corrupt('Character archive must start with its inventory');
        expected = artifact.inventorySha256;
      } else {
        const entry = available.get(name);
        if (!entry || size !== entry.bytes)
          throw corrupt('Character archive contains an unknown file or size');
        expected = entry.sha256;
        available.delete(name);
      }
      if (++count > MAX_CHARACTER_FILES + 1) throw corrupt('Too many character archive entries');
      mkdirSync(path.dirname(file), { recursive: true });
      const hash = createHash('sha256');
      await pipeline(
        Readable.from(fileData(size, hash)),
        createWriteStream(file, { flags: 'wx', mode: 0o600 }),
        { signal },
      );
      if (hash.digest('hex') !== expected)
        throw corrupt('Character archive entry checksum mismatch');
      const padding = await read(trailingBytes(size));
      if (!padding || padding.some((byte) => byte !== 0))
        throw corrupt('Invalid character archive padding');

      if (count === 1) {
        const inventory = readCharacterMetadata(file);
        if (
          inventory.data?.schemaVersion !== PACK_SCHEMA ||
          validateInventory(inventory.data.files, artifact.unpackedBytes) !== artifact.unpackedBytes
        )
          throw corrupt('Invalid character archive inventory');
        available = new Map(inventory.data.files.map((entry) => [entry.path, entry]));
      }
    }
    if (
      !available ||
      available.size !== 0 ||
      !(await read(blockSize))?.equals(emptyBlock) ||
      (await read(1)) !== null
    )
      throw corrupt('Character archive does not match its inventory');
    return inspectCharacterFiles(destination, target, { verifyBytes: false });
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error.code?.startsWith('CHARACTER_')) throw error;
    throw corrupt('Could not extract the character archive', error);
  } finally {
    if (!ended) stream.destroy();
    input.destroy();
  }
}

export function downloadCharacterArchive(artifact, folder, options = {}) {
  const { fetchImpl = fetch, ...rest } = options;
  return fetchArtifact(artifact, folder, {
    ...rest,
    fetchImpl: (url, config) => fetchImpl(characterArtifactUrl(url), config),
  });
}
