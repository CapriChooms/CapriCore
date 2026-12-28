// SPDX-License-Identifier: GPL-3.0-only
import { setImmediate as yieldToHost } from 'node:timers/promises';

export const PCM = 'pcm16le-24000-mono-v1';
export const OPUS = 'opus-24000-mono-v1';
const samples = 480; // 20 ms at 24 kHz
const packetBytes = 80; // 32 kbit/s CBR
const lookahead = 156;
const maxPackets = 5;

async function openEncoder() {
  const { createEncoder, Application, Signal } = await import('libopus-wasm');
  const encoder = await createEncoder({
    sampleRate: 24000,
    channels: 1,
    frameSize: samples,
    application: Application.Audio,
    bitrate: 32000,
    vbr: false,
    signal: Signal.Voice,
    complexity: 6,
  });
  if (encoder.getLookahead() !== lookahead) {
    encoder.free();
    throw Error('Unsupported Opus delay');
  }
  return encoder;
}

// Keep one encoder across sentences. Only pad at EOF, after flushing the
// codec delay. Each block specifies the audible samples at 24 kHz.
async function* compressed(source, encoder, signal) {
  let carry = Buffer.alloc(0);
  let skip = lookahead;
  const frame = new Int16Array(samples);
  const bytes = Buffer.from(frame.buffer);
  const emit = (pcm, valid) => {
    const count = pcm.length / bytes.length;
    const block = Buffer.alloc(2 + count * packetBytes);
    block.writeUInt16BE(valid);
    for (let i = 0; i < count; i++) {
      pcm.copy(bytes, 0, i * bytes.length, (i + 1) * bytes.length);
      const packet = encoder.encode(frame);
      if (packet.length !== packetBytes) throw Error('Unexpected Opus packet size');
      block.set(packet, 2 + i * packetBytes);
    }
    return block;
  };
  let total = 0;
  for await (const chunk of source) {
    signal.throwIfAborted();
    total += chunk.length;
    if (!chunk.length || chunk.length % 2 || chunk.length > 2160000 || total > 8640000)
      throw Error('Invalid mobile speech length');
    const pcm = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    let offset = 0;
    while (pcm.length - offset >= bytes.length) {
      const n = Math.min(maxPackets, Math.floor((pcm.length - offset) / bytes.length));
      const end = offset + n * bytes.length;
      yield emit(pcm.subarray(offset, end), n * samples - skip);
      skip = 0;
      offset = end;
      // Let Electron handle UI, revocation and cancellation during long sentences.
      await yieldToHost(undefined, { signal });
    }
    carry = Buffer.from(pcm.subarray(offset));
  }
  signal.throwIfAborted();
  if (!total) return;
  const tail = carry.length / 2 + lookahead;
  const padded = Buffer.alloc(Math.ceil(tail / samples) * bytes.length);
  carry.copy(padded);
  yield emit(padded, tail - skip);
}

export async function* mobileAudio(source, accept, signal, create = openEncoder) {
  signal.throwIfAborted();
  // A legacy peer or missing codec must not cause a second TTS request.
  let encoder;
  if (accept === OPUS) {
    try {
      encoder = await create();
    } catch {
      /* use PCM before starting the stream */
    }
  }
  try {
    signal.throwIfAborted();
    const format = encoder ? OPUS : PCM;
    const blocks = encoder ? compressed(source, encoder, signal) : source;
    for await (const block of blocks) {
      signal.throwIfAborted();
      yield { format, block };
    }
  } finally {
    encoder?.free();
  }
}
