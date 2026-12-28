// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { createDecoder } from 'libopus-wasm';
import { mobileAudio, OPUS, PCM } from '../apps/desktop/main/mobile/audio.mjs';
import { listenMobile } from '../apps/desktop/main/mobile/host.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';

const signal = new AbortController().signal;
function speech(samples) {
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(10000 * Math.sin(i / 11)), i * 2);
  return pcm;
}

test('Opus covers the exact duration, including partial frames, with one continuous encoder', async () => {
  for (const n of [1, 324, 325, 479, 480, 481, 2400, 24000, 51001]) {
    const pcm = speech(n);
    const chunks = [pcm.subarray(0, 170), pcm.subarray(170, 3904), pcm.subarray(3904)].filter(
      (x) => x.length,
    );
    let skip = 156,
      bytes = 4;
    const decoder = await createDecoder({ sampleRate: 24000, channels: 1 });
    const output = [];
    try {
      for await (const { format, block } of mobileAudio(chunks, OPUS, signal)) {
        assert.equal(format, OPUS);
        assert.ok(block.length <= 402 && (block.length - 2) % 80 === 0);
        let valid = block.readUInt16BE();
        bytes += 4 + block.length;
        for (let i = 2; i < block.length; i += 80) {
          const samples = decoder.decode(block.subarray(i, i + 80));
          assert.equal(samples.length, 480);
          const take = Math.min(480 - skip, valid);
          assert.ok(take > 0);
          output.push(...samples.subarray(skip, skip + take));
          skip = 0;
          valid -= take;
        }
        assert.equal(valid, 0);
      }
    } finally {
      decoder.free();
    }
    assert.equal(output.length, n);
    if (n >= 24000) {
      assert.ok(bytes < pcm.length / 11);
      const error = output.reduce(
        (sum, value, i) => sum + (value - pcm.readInt16LE(i * 2)) ** 2,
        0,
      );
      assert.ok(Math.sqrt(error / n) < 2800);
    }
  }
});

test('Legacy and unavailable codecs use the original PCM without regenerating speech', async () => {
  for (const accept of [undefined, 'unknown', OPUS]) {
    const pcm = speech(480);
    let calls = 0,
      opened = 0;
    async function* source() {
      calls++;
      yield pcm;
    }
    const result = await Array.fromAsync(
      mobileAudio(source(), accept, signal, async () => {
        opened++;
        throw Error('Codec unavailable');
      }),
    );
    assert.equal(opened, accept === OPUS ? 1 : 0);
    assert.equal(calls, 1);
    assert.deepEqual(result, [{ format: PCM, block: pcm }]);
  }
});

test('Aborting mid-sentence frees Opus and stops pulling speech', async () => {
  const control = new AbortController();
  let freed = false,
    closed = false;
  async function* sentences() {
    try {
      yield speech(9600);
      assert.fail('requested another sentence');
    } finally {
      closed = true;
    }
  }
  const stream = mobileAudio(sentences(), OPUS, control.signal, async () => ({
    encode: () => Buffer.alloc(80),
    free() {
      freed = true;
    },
  }));
  assert.equal((await stream.next()).value.block.length, 402);
  control.abort();
  await assert.rejects(stream.next(), { name: 'AbortError' });
  assert.ok(freed && closed);
  for (const bad of [Buffer.alloc(0), Buffer.alloc(3), Buffer.alloc(2160002)])
    await assert.rejects(Array.fromAsync(mobileAudio([bad], OPUS, signal)));
});

test('Paired HTTPS negotiates Opus for live and cached speech, and keeps old peers working', async (t) => {
  const ip = '10.0.2.2',
    identity = portableIdentity(ip),
    client = portableIdentity('10.0.2.3');
  const pcm = speech(24000);
  const calls = [];
  const sync = {
    capabilities: () => ['voice'],
    async *audio(id, signal, cached) {
      calls.push([id, cached]);
      yield pcm;
    },
  };
  const host = await listenMobile({ ip, bind: '127.0.0.1', identity, sync, confirm: () => true });
  t.after(host.close);
  const post = (path, body, format) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: host.port,
          path: '/v1/' + path,
          method: 'POST',
          agent: false,
          ca: identity.tls.cert,
          ...client.tls,
          checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
          headers: {
            'content-type': 'application/json',
            ...(format ? { 'X-Capri-Accept-Format': format } : {}),
          },
        },
        (res) => {
          const parts = [];
          res.on('data', (data) => parts.push(data));
          res.on('error', reject);
          res.on('end', () =>
            resolve({
              code: res.statusCode,
              format: res.headers['x-capri-format'],
              data: Buffer.concat(parts),
            }),
          );
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ v: 1, ...body }));
    });
  assert.equal((await post('audio', { id: 'demo' }, OPUS)).code, 403);
  assert.equal((await post('pair', { nonce: host.invitation.split('|')[4] })).code, 200);
  const legacy = await post('audio', { id: 'demo' });
  assert.equal(legacy.format, PCM);
  assert.deepEqual(legacy.data.subarray(4, -4), pcm);
  for (const cached of [false, true]) {
    const { code, format, data } = await post('audio', { id: 'demo', cached }, OPUS);
    assert.equal(code, 200);
    assert.equal(format, OPUS);
    let pos = 0,
      n = 0;
    while (data.readUInt32BE(pos)) {
      const size = data.readUInt32BE(pos);
      assert.ok(size >= 82 && size <= 402);
      n += data.readUInt16BE(pos + 4);
      pos += 4 + size;
    }
    assert.equal(n, 24000);
    assert.equal(pos + 4, data.length);
    assert.ok(data.length < 4400);
  }
  assert.deepEqual(calls, [
    ['demo', false],
    ['demo', false],
    ['demo', true],
  ]);
});
