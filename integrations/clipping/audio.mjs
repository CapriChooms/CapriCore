// SPDX-License-Identifier: GPL-3.0-only
// WASAPI packet end times are QPC-based. Lay both streams onto the same timeline
// rather than trusting device callback order or treating idle loopback as EOF.
const frames = 4800,
  frameBytes = 8,
  bytes = frames * frameBytes,
  framesPerMs = 48;
const sampleAt = (time) => Math.round(time * framesPerMs);

// Keep both channels on the same fractional position. The last output
// frame is exactly the last source frame, including across packet seams.
function retime(data, previous, count) {
  const output = Buffer.allocUnsafe(count * frameBytes);
  const source = new Float32Array(data.buffer, data.byteOffset, frames * 2);
  const target = new Float32Array(output.buffer, output.byteOffset, count * 2);
  for (let i = 0; i < count; i++) {
    const position = ((i + 1) * frames) / count - 1;
    const left = Math.floor(position);
    const fraction = position - left;
    for (let c = 0; c < 2; c++) {
      const a = left < 0 ? previous.readFloatLE(bytes - frameBytes + c * 4) : source[left * 2 + c];
      target[i * 2 + c] = fraction ? a + (source[(left + 1) * 2 + c] - a) * fraction : a;
    }
  }
  return output;
}

// Each endpoint has its own sample clock. Repositioning every 100 ms
// packet independently creates single-sample holes even with tiny QPC
// jitter. Anchor once, then follow sustained drift by slowly adjusting
// the sample rate. Re-anchor after a real interruption (e.g. idle loopback).
export function stereoClock() {
  let end, previous;
  let drift = 0;
  return (data, time) => {
    const measured = sampleAt(time);
    const error = end === undefined ? 0 : measured - (end + frames);
    let output = data;
    if (end === undefined || Math.abs(error) >= 30 * framesPerMs) {
      end = measured;
      drift = 0;
    } else {
      drift += (error - drift) * 0.1;
      // Ignore sub-millisecond offsets. Limit correction to about 0.1%.
      const adjust = Math.max(-5, Math.min(5, Math.trunc(drift / framesPerMs)));
      if (adjust) output = retime(data, previous, frames + adjust);
      end += frames + adjust;
      drift -= adjust;
    }
    previous = data;
    return { data: output, time: end / framesPerMs };
  };
}

export function stereoBlock(queue, end) {
  const block = Buffer.alloc(bytes);
  const until = sampleAt(end);
  const start = until - frames;
  for (const entry of queue) {
    const stop = sampleAt(entry.time);
    const shift = stop - entry.data.length / frameBytes - start;
    if (shift >= frames) break;
    if (stop <= start) continue;
    entry.data.copy(block, Math.max(0, shift) * frameBytes, Math.max(0, -shift) * frameBytes);
  }
  while (queue.length && sampleAt(queue[0].time) <= until) queue.shift();
  return block;
}
function interleave(a, b) {
  if (!b) return a;
  const output = Buffer.allocUnsafe(bytes * 2);
  // Copy the original float32 sample bits from the aligned stereo blocks.
  const first = new Uint32Array(a.buffer, a.byteOffset, frames * 2);
  const second = new Uint32Array(b.buffer, b.byteOffset, frames * 2);
  const dst = new Uint32Array(output.buffer, output.byteOffset, frames * 4);
  for (let i = 0; i < frames; i++) {
    dst[4 * i] = first[i * 2];
    dst[4 * i + 1] = first[i * 2 + 1];
    dst[4 * i + 2] = second[i * 2];
    dst[4 * i + 3] = second[i * 2 + 1];
  }
  return output;
}

export async function connectAudio(devices, native, { signal, failed }) {
  const queues = devices.map(() => []);
  const clocks = devices.map(() => stereoClock());
  let started = false;
  await Promise.all(
    devices.map(({ route }, i) =>
      native
        .capture(route, {
          signal,
          stereo: true,
          onError: () => failed(Error('audio')),
          onPacket(data, time) {
            if (!Number.isFinite(time) || data.length !== bytes) return failed(Error('audio'));
            queues[i].push(clocks[i](data, time));
            // Before the first video frame there is no consumer or shared time origin.
            // Retain a bounded pre-roll, then enforce backpressure once capture starts.
            if (queues[i].length > 25) {
              if (started) failed(Object.assign(Error('slow'), { code: 'CAPRI_CLIP_AUDIO_QUEUE' }));
              else queues[i].shift();
            }
          },
        })
        .catch(() => {
          throw Error('audio');
        }),
    ),
  );
  return (input, start) => {
    if (signal.aborted) return;
    started = true;
    for (const queue of queues) {
      while (queue.length && sampleAt(queue[0].time) <= sampleAt(start)) queue.shift();
    }
    const clock = performance.now() - (Date.now() - start);
    const packetMs = frames / framesPerMs;
    const packetBytes = bytes * devices.length;
    let next = packetMs;
    const timer = setInterval(() => {
      if (signal.aborted) return;
      const elapsed = performance.now() - clock;
      // Measure time still waiting on both sides of write(). Two stereo
      // sources produce twice the bytes for precisely the same 100 ms.
      const bufferedMs = (input.writableLength / packetBytes) * packetMs;
      if (elapsed - next + bufferedMs > 1800) {
        clearInterval(timer);
        const code =
          input.writableNeedDrain || bufferedMs > packetMs
            ? 'CAPRI_CLIP_AUDIO_PIPE'
            : 'CAPRI_CLIP_AUDIO_CLOCK';
        return failed(Object.assign(Error('slow'), { code }));
      }
      // Queue data only when FFmpeg can accept it. A false write result
      // still consumed this block. Resume at the next sample after drain.
      while (!input.writableNeedDrain && next + 115 <= elapsed) {
        const blocks = queues.map((queue) => stereoBlock(queue, start + next));
        next += packetMs;
        if (!input.write(interleave(...blocks))) break;
      }
    }, 25);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  };
}
