// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { writeJsonAtomic } from '../../../packages/runtime/src/atomic-json.mjs';

// The preference is shared. Each character keeps a separate index and session.
// Preserve manual source lists until an owner explicitly changes this preference.
export function syncChatSearch(file, preference) {
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const search = config.memory?.search;
  const agent = config.agents?.entries?.capri?.memory?.search;
  const policy = agent?.sources ? agent : search;
  const sources = policy?.sources ?? ['memory'];
  const indexed =
    (agent?.rememberAcrossConversations ?? search?.rememberAcrossConversations) ||
    (agent?.experimental?.sessionMemory ?? search?.experimental?.sessionMemory);
  const supported = Boolean(policy && indexed && (agent?.enabled ?? search?.enabled) !== false);
  const manual = Array.isArray(sources) && sources.includes('sessions');
  if (typeof preference?.searchPastChats !== 'boolean')
    return { supported, active: supported && manual };
  const active = supported && preference.enabled === true && preference.searchPastChats;
  if (policy && manual !== active) {
    policy.sources = active ? ['memory', 'sessions'] : ['memory'];
    writeJsonAtomic(file, config);
  }
  return { supported, active };
}
