// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../../packages/runtime/src/atomic-json.mjs';

// Bump on material changes to what is recorded, shared or retained.
const noticeVersion = 1;

export function tracePreferences(state, trace) {
  const file = path.join(state, 'voice-control-privacy.json');
  let choice;
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (
      saved?.schemaVersion === 1 &&
      typeof saved.enabled === 'boolean' &&
      Number.isInteger(saved.noticeVersion) &&
      typeof saved.decidedAt === 'string' &&
      Number.isFinite(Date.parse(saved.decidedAt))
    )
      choice = saved;
  } catch {
    // Missing or unreadable preferences cannot authorize logging.
  }
  trace.setEnabled(choice?.noticeVersion === noticeVersion && choice.enabled);

  function setEnabled(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid command logging preference.');
    const next = { schemaVersion: 1, noticeVersion, enabled, decidedAt: new Date().toISOString() };
    // Stop immediately even if the disk is full. Never enable on a failed write.
    try {
      writeJsonAtomic(file, next);
    } catch (error) {
      trace.setEnabled(false);
      throw error;
    }
    choice = next;
    return trace.setEnabled(enabled);
  }

  return { setEnabled };
}
