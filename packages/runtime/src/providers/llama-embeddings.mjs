// SPDX-License-Identifier: GPL-3.0-only

// Non-causal inputs must fit the physical batch, regardless of context length.
export const EMBEDDING_BATCH_TOKENS = 2048;

export function isEmbeddingBatchError(error) {
  return (
    typeof error?.message === 'string' &&
    /^input \(\d+ tokens\) is too large to process\. increase the physical batch size \(current batch size: \d+\)$/i.test(
      error.message.trim(),
    )
  );
}

function tooLarge() {
  throw Object.assign(new Error('Split the local memory input into smaller entries.'), {
    status: 413,
  });
}

function invalid() {
  throw new Error('Invalid local embedding result.');
}

// Tokenize on the same worker as inference. Keep complete tokens (including
// Unicode byte pieces) and repeat only the model's own start/end markers.
async function split(content, request) {
  const tokenize = async (add_special) => {
    const { tokens } = await request('/tokenize', { content, add_special, parse_special: true });
    if (!Array.isArray(tokens) || !tokens.every((id) => Number.isSafeInteger(id) && id >= 0))
      invalid();
    return tokens;
  };
  const full = await tokenize(true);
  if (full.length <= EMBEDDING_BATCH_TOKENS) return { parts: [full], extra: 0 };
  const plain = await tokenize(false);
  const extra = full.length - plain.length;
  if (extra < 0 || extra > 16) invalid();
  let start = 0;
  while (start <= extra && !plain.every((id, i) => full[start + i] === id)) start++;
  if (start > extra) invalid();
  const prefix = full.slice(0, start);
  const suffix = full.slice(start + plain.length);
  const count = Math.ceil(plain.length / (EMBEDDING_BATCH_TOKENS - extra));
  const size = Math.ceil(plain.length / count);
  const parts = [];
  for (let i = 0; i < plain.length; i += size) {
    parts.push([...prefix, ...plain.slice(i, i + size), ...suffix]);
  }
  return { parts, extra };
}

// One output vector per source is part of both memory APIs. Preserve short
// entries and pool long ones by token count in the same unit-length space.
function pool(rows, weights) {
  if (rows.length === 1) return rows[0];
  const sum = rows[0].map((_, i) => rows.reduce((s, row, j) => s + row[i] * weights[j], 0));
  const norm = Math.sqrt(sum.reduce((s, x) => s + x * x, 0));
  if (!Number.isFinite(norm) || norm === 0) invalid();
  return sum.map((x) => x / norm);
}

export async function embedLocalText(model, source, request) {
  const embed = (input) => request('/v1/embeddings', { model, input });
  let failure;
  try {
    return await embed(source);
  } catch (error) {
    if (error.rejection !== 'embedding_batch') throw error;
    failure = error;
  }

  // Bound fallback work even for a request with many entries. Keep the
  // worker lease and abort signal until all source rows are accounted for.
  const texts = Array.isArray(source) ? source : [source];
  if (texts.length > 256 || texts.reduce((n, s) => n + Buffer.byteLength(s), 0) > 1024 * 1024)
    tooLarge();
  const input = [],
    groups = [];
  let total = 0;
  for (const text of texts) {
    const { parts, extra } = await split(text, request);
    const offset = input.length;
    input.push(...parts);
    const weights = parts.map((row) => row.length - extra);
    total += weights.reduce((n, x) => n + x, 0);
    if (total > 65536) tooLarge();
    groups.push({ offset, weights });
  }
  if (input.length === texts.length) throw failure;
  const packet = await embed(input);
  if (!Array.isArray(packet?.data) || packet.data.length !== input.length) invalid();
  const rows = new Array(input.length);
  const dimensions = packet.data[0]?.embedding?.length;
  for (const { index, embedding } of packet.data) {
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= input.length ||
      rows[index] ||
      !Array.isArray(embedding) ||
      !dimensions ||
      embedding.length !== dimensions ||
      !embedding.every(Number.isFinite)
    )
      invalid();
    rows[index] = embedding;
  }
  const data = groups.map(({ offset, weights }, index) => ({
    object: 'embedding',
    index,
    embedding: pool(rows.slice(offset, offset + weights.length), weights),
  }));
  return { ...packet, data };
}
