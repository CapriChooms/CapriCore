// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  exportCharacterArchive,
  unpackCharacterArchive,
} from '../packages/characters/src/archive.mjs';
import {
  characterCatalog,
  characterTarget,
  verifySignedCharacterCatalog,
} from '../packages/characters/src/catalog.mjs';
import {
  isCharacterDirectory,
  isCharacterId,
  isCharacterPath,
  validateInventory,
} from '../packages/characters/src/contracts.mjs';
import { hasLegacyCapriProfile, migrateLegacyCapri } from '../packages/characters/src/migrate.mjs';
import { openCharacterStore } from '../packages/characters/src/store.mjs';
import { makeArtSource } from '../packages/characters/src/sources.mjs';
import { CharacterManager } from '../apps/desktop/main/character-manager.mjs';
import { setupCharacterCatalog } from '../packages/installer/src/character-selection.mjs';
import { beginSetup, recoverSetup } from '../packages/installer/src/setup-transaction.mjs';

const revision = '1.0.0';
const version = '1.4.0-experimental.1';
const json = (value) => Buffer.from(JSON.stringify(value));
const digest = (value) => createHash('sha256').update(value).digest('hex');
const scratch = () =>
  mkdtempDisposableSync(path.join(realpathSync(tmpdir()), 'capricore-character-test-'));

async function fixture(root, channel = 'experimental') {
  const compatibility = { revision, channel, minimumCore: '1.4.0-0', beforeCore: '2.0.0' };
  const art = { characterId: 'lucy', directory: 'Lucy', revision };
  const voice = { ...art, voiceId: 'demo-voice' };
  const body = {
    schemaVersion: 1,
    id: art.characterId,
    directory: art.directory,
    revision,
  };
  const artFiles = [
    {
      name: 'pack.json',
      bytes: json({
        ...body,
        kind: 'art',
        rigFormat: 'sprite-2d-v1',
        rig: 'Rig/rig.json',
        portrait: 'Portraits/demo.png',
        personality: 'Personality/default.md',
        voiceCatalog: 'voice-catalog.json',
      }),
    },
    { name: 'Rig/rig.json', bytes: json({}) },
    { name: 'Portraits/demo.png', bytes: Buffer.from('test asset') },
    { name: 'Personality/default.md', bytes: Buffer.from('demo response') },
    { name: 'voice-catalog.json', bytes: json({}) },
  ];
  const voiceFiles = [
    {
      name: 'pack.json',
      bytes: json({
        ...body,
        kind: 'voice',
        voiceId: voice.voiceId,
        language: 'en',
        engineId: 'chatterbox-turbo',
        voiceProfile: 'voice-profile.json',
      }),
    },
    { name: 'voice-profile.json', bytes: json({}) },
  ];
  async function archive(file, files) {
    const disk = path.join(root, file);
    const artifact = {
      file,
      url: 'https://github.com/CapriChooms/Capri/releases/download/v' + version + '/' + file,
      ...(await exportCharacterArchive(disk, files)),
    };
    return { disk, artifact };
  }
  const artArchive = await archive('lucy-1.0.0.tar.gz', artFiles);
  const voiceArchive = await archive('demo-voice-1.0.0.tar.gz', voiceFiles);
  assert.equal(
    readFileSync(artArchive.disk)[9],
    10,
    'gzip OS metadata must be platform independent',
  );
  const catalog = {
    schemaVersion: 1,
    sequence: 3,
    characters: [
      {
        id: 'lucy',
        portrait: 'lucy',
        name: 'Lucy',
        directory: 'Lucy',
        accessTier: 'free',
        revisions: [{ ...compatibility, artifact: artArchive.artifact }],
        voices: [
          {
            ...compatibility,
            id: voice.voiceId,
            name: 'Demo voice',
            language: 'en',
            engineId: 'chatterbox-turbo',
            artifact: voiceArchive.artifact,
          },
        ],
      },
    ],
  };
  return { catalog, art, voice, artArchive, voiceArchive };
}

test('the public catalog ships the Capri art pack and both voices for stable 1.4 releases', () => {
  assert.deepEqual(
    characterCatalog.characters.map(({ id }) => id),
    ['capri'],
  );
  const selection = { characterId: 'capri' };
  assert.ok(characterTarget(characterCatalog, selection, { version }).artifact.bytes > 0);
  for (const core of ['1.4.0', '1.4.1', '1.4.2']) {
    const revision = characterTarget(characterCatalog, selection, { version: core });
    assert.match(
      revision.artifact.url,
      /^https:\/\/github\.com\/CapriChooms\/CapriCore\/releases\//u,
    );
    assert.equal(characterCatalog.characters[0].voices.length, 2);
    assert.ok(characterCatalog.characters[0].voices.every((entry) => entry.channel === 'stable'));
  }
});

test('a local-only character can be selected before its archive is available', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  delete artArchive.artifact.url;
  artArchive.artifact.localOnly = true;
  const store = openCharacterStore(temporary.path, {
    catalog,
    version,
    fetchImpl: () => assert.fail('A local package must never trigger a download'),
  });
  let selected;
  let pickerCalls = 0;
  const manager = new CharacterManager({
    store,
    pickLocalArchive(filename) {
      pickerCalls++;
      assert.equal(filename, artArchive.artifact.file);
      return selected;
    },
  });
  assert.equal(manager.snapshot().entries[0].localArchiveFile, artArchive.artifact.file);
  assert.equal((await manager.request({ action: 'plan', ...art })).downloadBytes, 0);
  const request = { ...art, action: 'install', activate: true };
  await assert.rejects(manager.request(request), /Confirm/);
  assert.equal(pickerCalls, 0);
  await manager.request({ ...request, confirmed: true, archive: artArchive.disk });
  assert.equal(pickerCalls, 1);
  assert.equal(manager.snapshot().operation.phase, 'cancelled');
  assert.equal(store.resolveActive(), null);
  selected = path.join(temporary.path, 'wrong.tar.gz');
  const corrupt = readFileSync(artArchive.disk);
  corrupt[0] ^= 0xff;
  writeFileSync(selected, corrupt);
  await assert.rejects(manager.request({ ...request, confirmed: true }), /checksum/);
  assert.equal(store.resolveActive(), null);
  selected = artArchive.disk;
  await manager.request({ ...request, confirmed: true });
  assert.equal(manager.snapshot().active.characterId, art.characterId);
  assert.equal(manager.snapshot().entries[0].installed, true);
});

test('a broken automatically discovered archive falls back to the pinned download', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const bytes = readFileSync(artArchive.disk);
  const truncated = bytes.subarray(0, 10);
  const staleArchive = path.join(temporary.path, 'cached', artArchive.artifact.file);
  mkdirSync(path.dirname(staleArchive));
  writeFileSync(staleArchive, truncated);
  let downloads = 0;
  const store = openCharacterStore(path.join(temporary.path, 'install'), {
    catalog,
    version,
    fetchImpl: async (url) => {
      downloads++;
      assert.equal(String(url), artArchive.artifact.url);
      return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
    },
  });
  await assert.rejects(store.install(art, { acceptDownload: true, archive: staleArchive }), {
    code: 'CHARACTER_INVALID_ARCHIVE',
  });
  assert.equal(downloads, 0);

  const stages = new Set();
  const manager = new CharacterManager({
    store,
    localArchive: () => staleArchive,
    pickLocalArchive: () => assert.fail('A downloadable character never opens the file picker'),
    notify: ({ operation }) => stages.add(operation.stage),
  });
  assert.equal(manager.snapshot().entries[0].localArchiveFile, undefined);
  const result = await manager.request({
    action: 'install',
    ...art,
    confirmed: true,
    activate: true,
  });
  assert.equal(result.active.characterId, art.characterId);
  assert.equal(downloads, 1);
  assert.ok(stages.has('downloading') && stages.has('verifying') && stages.has('installed'));
  assert.deepEqual(readFileSync(staleArchive), truncated);
  assert.equal(store.resolveActive().inventorySha256, artArchive.artifact.inventorySha256);
});

test('inventory rejects traversal, disabled file types, case aliases and reserved names', () => {
  assert.equal(isCharacterDirectory('Sample-Character', 'sample-character'), true);
  for (const id of ['con', 'aux', 'lpt1', 'com2']) {
    assert.equal(isCharacterId(id), false);
    assert.equal(isCharacterDirectory(id[0].toUpperCase() + id.slice(1), id), false);
  }
  for (const name of [
    '../escape.png',
    '/absolute.png',
    'C:/absolute.png',
    'Sprites\\face.png',
    'Sprites/face.png:more',
    'Sprites/CON.png',
    'Sprites/x./face.png',
    'evil.py',
    'weights.pt',
  ])
    assert.equal(isCharacterPath(name), false, name);
  const one = (path) => ({ path, bytes: 1, sha256: '0'.repeat(64) });
  for (const paths of [
    ['face.png', 'FACE.png'],
    ['Sprites/one.png', 'sprites/two.png'],
    ['Sprites.json', 'Sprites.json/final.png'],
    ['Files.Manifest.json'],
  ])
    assert.throws(() => validateInventory(paths.map(one)), { code: 'CHARACTER_INVALID_INVENTORY' });
});

test('fresh inspection and refusing an install never contact the network or initialize the registry', async () => {
  using temporary = scratch();
  const { catalog, art } = await fixture(temporary.path);
  const target = path.join(temporary.path, 'install');
  const store = openCharacterStore(target, {
    catalog,
    version,
    fetchImpl: () => assert.fail('No network before consent'),
  });
  assert.equal(store.snapshot().initialized, false);
  assert.equal(store.resolveActive(), null);
  assert.ok(store.prepare(art).requiredFreeBytes > store.prepare(art).bytes);
  await assert.rejects(store.install(art), { code: 'CHARACTER_CONSENT_REQUIRED' });
  assert.equal(existsSync(target), false);
  await store.deactivate();
  assert.equal(openCharacterStore(target, { catalog, version }).snapshot().initialized, true);
  assert.equal(store.resolveActive(), null);
});

test('a cataloged non-Capri character can supply its own assets and personality', () => {
  using temporary = scratch();
  const root = path.join(temporary.path, 'assets/character-sources/next-character');
  const persona = 'The author controls this character’s presentation.\n';
  for (const [name, data] of [
    ['Rig/rig.json', '{"kind":"mannequin"}'],
    ['Portraits/neutral.webp', 'test asset'],
    ['Personality/default.md', persona],
  ]) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  const source = makeArtSource(
    {
      characterId: 'next-character',
      name: 'Next Character',
      directory: 'Next-Character',
      revision,
    },
    temporary.path,
  );
  const byName = new Map(source.map(({ name, bytes }) => [name, bytes.toString()]));
  assert.equal(JSON.parse(byName.get('pack.json')).name, 'Next Character');
  assert.equal(byName.get('Personality/default.md'), persona);
  assert.deepEqual(JSON.parse(byName.get('voice-catalog.json')).voices, []);
});

test('installs art and independent voice, activates and removes only known paths', async () => {
  using temporary = scratch();
  const { catalog, art, voice, artArchive, voiceArchive } = await fixture(temporary.path);
  const target = path.join(temporary.path, 'install');
  const store = openCharacterStore(target, { catalog, version });
  await store.install(art, { acceptDownload: true, archive: artArchive.disk });
  await store.install(voice, { acceptDownload: true, archive: voiceArchive.disk });
  assert.equal(store.snapshot().characters[0].voices[0].installed, true);
  assert.equal(store.resolve(voice).manifest.kind, 'voice');
  await store.activate(art);
  const installed = store.resolveActive();
  assert.equal(installed.manifest.id, 'lucy');
  assert.equal(installed.root, path.join(target, 'Characters/Lucy/revisions/1.0.0'));
  await assert.rejects(store.remove(art), { code: 'CHARACTER_ACTIVE' });
  await store.deactivate();
  const outside = path.join(installed.root, 'note.txt');
  writeFileSync(outside, 'keep');
  await assert.rejects(store.remove(art), { code: 'CHARACTER_UNKNOWN_FILES' });
  assert.equal(readFileSync(outside, 'utf8'), 'keep');
  unlinkSync(outside);
  await store.remove(art);
  assert.equal(store.resolve(art), null);
  assert.equal(store.resolve(voice).manifest.voiceId, 'demo-voice');
  await store.remove(voice);
  assert.equal(store.resolve(voice), null);
  const reopened = openCharacterStore(target, { catalog, version });
  assert.equal(reopened.voiceRemoved(voice), true);
  await reopened.install(voice, { acceptDownload: true, archive: voiceArchive.disk });
  assert.equal(store.voiceRemoved(voice), false);
});

test('repairs damaged and missing metadata with the original pinned inventory', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const store = openCharacterStore(path.join(temporary.path, 'install'), { catalog, version });
  const options = { acceptDownload: true, archive: artArchive.disk };
  await store.install(art, options);
  const installed = store.resolve(art);
  writeFileSync(path.join(installed.root, 'pack.json'), '{}');
  unlinkSync(path.join(installed.root, 'files.manifest.json'));
  assert.throws(() => store.resolve(art));
  await store.install(art, options);
  assert.equal(store.resolve(art).manifest.id, 'lucy');
});

test('Setup repairs an incomplete unregistered pack only when every remaining file matches', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const root = path.join(temporary.path, 'install');
  const options = { acceptDownload: true, archive: artArchive.disk };
  const store = openCharacterStore(root, { catalog, version });
  await store.install(art, options);
  const revision = store.resolve(art).root;
  const file = path.join(revision, 'pack.json');
  const receipt = path.join(root, 'data/characters.json');
  unlinkSync(receipt);
  unlinkSync(file);
  await store.install(art, options);
  assert.equal(store.resolve(art).manifest.id, 'lucy');
  unlinkSync(receipt);
  writeFileSync(file, 'owner content');
  await assert.rejects(store.install(art, options), { code: 'CHARACTER_UNKNOWN_FILES' });
  assert.equal(readFileSync(file, 'utf8'), 'owner content');
});

test('Setup accepts an empty revision and reclaims an exact pack after its receipt is lost', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const root = path.join(temporary.path, 'install');
  const revision = path.join(root, 'Characters/Lucy/revisions/1.0.0');
  const registry = path.join(root, 'data/characters.json');
  const store = openCharacterStore(root, { catalog, version });
  const options = { acceptDownload: true, archive: artArchive.disk };
  mkdirSync(revision, { recursive: true });
  await store.install(art, options);
  unlinkSync(registry);
  unlinkSync(artArchive.disk);
  await store.install(art, options);
  assert.equal(store.resolve(art).manifest.id, 'lucy');

  unlinkSync(registry);
  writeFileSync(path.join(revision, 'note.txt'), 'preserve this');
  await assert.rejects(store.install(art, options), { code: 'CHARACTER_UNKNOWN_FILES' });
  assert.equal(readFileSync(path.join(revision, 'note.txt'), 'utf8'), 'preserve this');
});

test('Setup rollback keeps verified art and voice receipts without changing the prior selection', async (t) => {
  using temporary = scratch();
  // Setup checks the running core's channel. Use packs supported on both channels.
  const { catalog, art, voice, artArchive, voiceArchive } = await fixture(temporary.path, 'stable');
  setupCharacterCatalog.characters.push(catalog.characters[0]);
  t.after(() => setupCharacterCatalog.characters.pop());
  const root = path.join(temporary.path, 'install');
  const store = openCharacterStore(root, { catalog, version });
  const install = (selection, archive) =>
    store.install(selection, { acceptDownload: true, archive: archive.disk });

  const first = await beginSetup(root);
  await install(art, artArchive);
  await install(voice, voiceArchive);
  await store.activate(art);
  await first.rollback();
  assert.equal(store.resolveActive(), null);
  assert.equal(store.snapshot().initialized, false);
  assert.equal(store.resolve(art).manifest.id, art.characterId);
  assert.equal(store.resolve(voice).manifest.voiceId, voice.voiceId);

  await store.activate(art);
  const registry = path.join(root, 'data/characters.json');
  const before = JSON.parse(readFileSync(registry));
  writeFileSync(
    registry,
    json({ ...before, installed: before.installed.filter((i) => !i.voiceId) }),
  );
  await beginSetup(root);
  unlinkSync(voiceArchive.disk);
  await install(voice, voiceArchive);
  await store.deactivate();
  assert.equal(await recoverSetup(root), true);
  assert.equal(await recoverSetup(root), false);
  assert.deepEqual(JSON.parse(readFileSync(registry)), before);
});

test('Setup rollback never claims changed files left in an unregistered revision', async (t) => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path, 'stable');
  setupCharacterCatalog.characters.push(catalog.characters[0]);
  t.after(() => setupCharacterCatalog.characters.pop());
  const root = path.join(temporary.path, 'install');
  const store = openCharacterStore(root, { catalog, version });
  const operation = await beginSetup(root);
  await store.install(art, { acceptDownload: true, archive: artArchive.disk });
  const file = path.join(store.resolve(art).root, 'pack.json');
  writeFileSync(file, 'owner content');
  await operation.rollback();
  assert.equal(store.resolve(art), null);
  assert.equal(readFileSync(file, 'utf8'), 'owner content');
});

test('recovers an interrupted voice removal and suppresses legacy fallback afterward', async () => {
  using temporary = scratch();
  const { catalog, voice, voiceArchive } = await fixture(temporary.path);
  const root = path.join(temporary.path, 'install');
  const store = openCharacterStore(root, { catalog, version });
  await store.install(voice, { acceptDownload: true, archive: voiceArchive.disk });
  const folder = store.resolve(voice).root;
  const registry = path.join(root, 'data/characters.json');
  const data = JSON.parse(readFileSync(registry, 'utf8'));
  const transaction = '52222222-2222-4222-8222-222222222222';
  const staging = path.join(root, '.runtime/characters/transfers', transaction);
  mkdirSync(staging);
  renameSync(folder, path.join(staging, 'previous'));
  writeFileSync(
    registry,
    json({
      ...data,
      pending: { kind: 'remove', transaction, item: data.installed[0] },
    }),
  );
  await openCharacterStore(root, { catalog, version }).recover();
  assert.equal(store.resolve(voice), null);
  assert.equal(store.voiceRemoved(voice), true);
  assert.equal(existsSync(staging), false);
});

test('verified network input still checks access, release host and archive bytes', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const target = path.join(temporary.path, 'install');
  const bytes = readFileSync(artArchive.disk);
  let fetched = 0;
  const fetchImpl = async () => {
    fetched++;
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
  };
  const paid = structuredClone(catalog);
  paid.characters[0].accessTier = 'paid';
  const blocked = openCharacterStore(target, { catalog: paid, version, fetchImpl });
  await assert.rejects(blocked.install(art, { acceptDownload: true }), {
    code: 'CHARACTER_ENTITLEMENT_REQUIRED',
  });
  assert.equal(fetched, 0);
  const store = openCharacterStore(target, { catalog, version, fetchImpl });
  const manager = new CharacterManager({
    store,
    sourceRoot: path.join(temporary.path, 'another-character-source'),
    hasLocalSource: () => false,
    pickLocalArchive: () => assert.fail('A downloadable character must not prompt for an archive'),
  });
  assert.equal((await manager.request({ action: 'plan', ...art })).downloadBytes, bytes.length);
  await manager.request({ action: 'install', ...art, confirmed: true, activate: true });
  assert.deepEqual(store.snapshot().active, {
    characterId: art.characterId,
    revision: art.revision,
  });
  assert.equal(fetched, 1);
  const cache = path.join(
    target,
    '.runtime/characters/downloads',
    artArchive.artifact.sha256 + '.zip',
  );
  assert.equal(existsSync(cache), true);
  const wrong = path.join(temporary.path, 'wrong.tar.gz');
  writeFileSync(wrong, Buffer.alloc(bytes.length));
  await assert.rejects(store.install(art, { acceptDownload: true, archive: wrong, repair: true }), {
    code: 'CHARACTER_INVALID_ARCHIVE',
  });
  assert.equal(store.resolve(art).manifest.id, 'lucy');
  await manager.request({ action: 'remove', ...art, confirmed: true });
  assert.equal(existsSync(cache), false);
});

test('two clients cannot install against the same package registry concurrently', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const root = path.join(temporary.path, 'install');
  const seenRequest = Promise.withResolvers();
  const transport = Promise.withResolvers();
  const first = openCharacterStore(root, {
    catalog,
    version,
    async fetchImpl() {
      seenRequest.resolve();
      await transport.promise;
      return new Response(readFileSync(artArchive.disk));
    },
  });
  const second = openCharacterStore(root, { catalog, version });
  const install = first.install(art, { acceptDownload: true });
  await seenRequest.promise;
  try {
    await assert.rejects(
      second.install(art, {
        acceptDownload: true,
        archive: artArchive.disk,
      }),
      /Another installation process/,
    );
    assert.equal(second.resolve(art), null);
  } finally {
    transport.resolve();
    await install;
  }
  assert.equal(second.snapshot().characters[0].installed.length, 1);
});

test('a confirmed retry resumes only the exact pinned archive partial', async () => {
  using temporary = scratch();
  const { catalog, art, artArchive } = await fixture(temporary.path);
  const root = path.join(temporary.path, 'install');
  const bytes = readFileSync(artArchive.disk);
  const offset = 96;
  const downloads = path.join(root, '.runtime/characters/downloads');
  mkdirSync(downloads, { recursive: true });
  writeFileSync(
    path.join(downloads, artArchive.artifact.sha256 + '.zip.part'),
    bytes.subarray(0, offset),
  );
  let requests = 0;
  const store = openCharacterStore(root, {
    catalog,
    version,
    fetchImpl(_url, options) {
      requests++;
      assert.equal(new Headers(options.headers).get('Range'), 'bytes=' + offset + '-');
      return new Response(bytes.subarray(offset), {
        status: 206,
        headers: {
          'content-range': 'bytes ' + offset + '-' + (bytes.length - 1) + '/' + bytes.length,
        },
      });
    },
  });
  await store.install(art, { acceptDownload: true });
  assert.equal(requests, 1);
  assert.equal(store.resolve(art).manifest.id, art.characterId);
});

test('even a trusted hash cannot authorize a linked tar entry', async () => {
  using temporary = scratch();
  const { art, artArchive } = await fixture(temporary.path);
  const tar = gunzipSync(readFileSync(artArchive.disk));
  tar[156] = 50;
  tar.fill(32, 148, 156);
  const checksum = tar.subarray(0, 512).reduce((sum, byte) => sum + byte, 0);
  tar.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
  const archive = gzipSync(tar);
  const file = path.join(temporary.path, 'unexpected.tar.gz');
  writeFileSync(file, archive);
  const output = path.join(temporary.path, 'unpack');
  await assert.rejects(
    unpackCharacterArchive(file, output, {
      ...art,
      artifact: { ...artArchive.artifact, bytes: archive.length, sha256: digest(archive) },
    }),
    { code: 'CHARACTER_INVALID_ARCHIVE' },
  );
  assert.equal(existsSync(path.join(output, 'files.manifest.json')), false);
});

test('catalog verification rejects unsigned, expired, older and wrong-channel metadata', async () => {
  using temporary = scratch();
  const { catalog } = await fixture(temporary.path);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const now = Date.UTC(2030, 1, 4);
  const raw = json({ ...catalog, expires: '2030-02-05T00:00:00.000Z', channel: 'experimental' });
  const signature = sign(null, raw, privateKey);
  const verify = (extra) =>
    verifySignedCharacterCatalog(raw, signature, publicKey, { experimental: true, now, ...extra });
  assert.equal(verify({}).sequence, 3);
  for (const context of [
    { now: now + 24 * 60 * 60 * 1000 },
    { minimumSequence: 4 },
    { experimental: false },
  ])
    assert.throws(() => verify(context), { code: 'CHARACTER_CATALOG_STALE' });
  assert.throws(
    () =>
      verifySignedCharacterCatalog(Buffer.concat([raw, Buffer.from(' ')]), signature, publicKey),
    { code: 'CHARACTER_INVALID_SIGNATURE' },
  );
});

test('legacy migration leaves historical profile readable and does not download missing art', async () => {
  using temporary = scratch();
  const store = openCharacterStore(temporary.path, {
    version,
    fetchImpl: () => assert.fail('Migration must not download'),
  });
  const identity = path.join(temporary.path, '.capri-install.json');
  assert.equal(hasLegacyCapriProfile(temporary.path), false);
  assert.equal((await migrateLegacyCapri(temporary.path, { store })).status, 'not-found');
  writeFileSync(identity, '{}');
  assert.equal((await migrateLegacyCapri(temporary.path, { store })).status, 'artwork-unavailable');
  assert.equal(store.snapshot().initialized, false);
  assert.equal(readFileSync(identity, 'utf8'), '{}');
  await store.deactivate();
  assert.equal((await migrateLegacyCapri(temporary.path, { store })).status, 'already-configured');
});
