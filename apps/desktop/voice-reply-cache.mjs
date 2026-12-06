// SPDX-License-Identifier: GPL-3.0-only

export const DEFAULT_REPLY_CACHE_SIZE = 8;
export const MAX_REPLY_CACHE_SIZE = 20;
const MAX_REPLY_BYTES = 16 * 1024 ** 2;
const MAX_CACHE_BYTES = 32 * 1024 ** 2;

export function validateReplyCacheSize(count) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_REPLY_CACHE_SIZE)
    throw new Error('Invalid number of cached replies.');
  return count;
}

export class VoiceReplyCache {
  constructor(limit) {
    this.replies = new Map();
    this.bytes = 0;
    this.setLimit(limit);
  }
  setLimit(count) {
    this.limit = validateReplyCacheSize(count);
    this.prune();
  }
  collect(turn, packet) {
    if (!this.limit || !turn.cache) return;
    turn.cache.bytes += packet.pcm.byteLength;
    if (turn.cache.bytes > MAX_REPLY_BYTES) {
      turn.cache = null;
      return;
    }
    turn.cache.packets.push(packet);
  }
  remember(id, { packets, bytes }, recent) {
    this.prune(recent);
    if (!this.limit || !packets.length || (recent && !recent.includes(id))) return;
    this.remove(id);
    this.replies.set(id, { packets, bytes });
    this.bytes += bytes;
    this.prune(recent);
  }
  get(id) {
    return this.replies.get(id)?.packets;
  }
  remove(id) {
    this.bytes -= this.replies.get(id)?.bytes ?? 0;
    this.replies.delete(id);
  }
  prune(recent) {
    if (recent) for (const id of this.replies.keys()) if (!recent.includes(id)) this.remove(id);
    while (this.replies.size > this.limit || this.bytes > MAX_CACHE_BYTES)
      this.remove(
        recent ? recent.find((id) => this.replies.has(id)) : this.replies.keys().next().value,
      );
  }
  clear() {
    this.replies.clear();
    this.bytes = 0;
  }
}
