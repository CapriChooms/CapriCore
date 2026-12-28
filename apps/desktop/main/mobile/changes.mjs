// SPDX-License-Identifier: GPL-3.0-only
// One instance per authenticated phone. Keep only the hashes and positions of
// the last projection, never a second copy of the owner's messages or notes.
import { createHash } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');

export function phoneSnapshots(sync) {
  let previous;
  return (cursor) => {
    const next = sync.snapshot(cursor, { phone: true });
    if (next.cursor === cursor) return next;
    const context = hash(JSON.stringify([next.character, next.capabilities]));
    const base =
      previous && previous.cursor === cursor && previous.context === context ? previous : undefined;
    const record = { cursor: next.cursor, context };
    if (next.history) {
      const rows = next.history.value;
      // Some old archives contain repeated turn IDs. Their display order may
      // differ after de-duplication, so never use them as a positional base.
      if (new Set(rows.map((row) => row.id)).size === rows.length) {
        const ids = new Map();
        const values = rows.map((row, index) => {
          const key = hash(JSON.stringify(row));
          ids.set(key, index);
          return base?.ids?.get(key) ?? row;
        });
        record.ids = ids;
        if (values.some(Number.isInteger)) {
          next.history = { revision: next.history.revision, base: cursor, value: values };
        }
      }
    }
    if (next.memory) {
      record.memory = next.memory.revision;
      if (base && record.memory && base.memory === record.memory)
        next.memory = { revision: record.memory, base: cursor };
    }
    previous = record;
    return next;
  };
}

// A provider may revise its most recent words. Only append when the phone
// has exactly the same prefix at the same UTF-16 boundary.
export function progressSince(receipt, { offset, prefix }) {
  if (
    receipt?.status !== 'running' ||
    !receipt.partial ||
    offset > receipt.partial.length ||
    hash(receipt.partial.slice(0, offset)) !== prefix
  )
    return receipt;
  return { id: receipt.id, status: 'running', offset, suffix: receipt.partial.slice(offset) };
}
