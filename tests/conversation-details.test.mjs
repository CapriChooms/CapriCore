// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempDisposableSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ContextSampler } from '../apps/desktop/context-usage.mjs';
import { syncChatSearch } from '../apps/desktop/main/memory-sources.mjs';
import { SkillSettings } from '../apps/desktop/main/skill-settings.mjs';
import { messageClock } from '../apps/desktop/renderer/conversation-details.mjs';
import { applyLocalContextPolicy } from '../packages/runtime/src/config/context-policy.mjs';

test('past chat search preserves manual sources, saves the choice, and respects a disabled index', () => {
  using fixture = mkdtempDisposableSync(join(tmpdir(), 'chat-sources-'));
  const config = join(fixture.path, 'openclaw.json');
  const prefs = join(fixture.path, 'skills.json');
  const read = () => JSON.parse(readFileSync(config, 'utf8'));
  const skill = new SkillSettings(prefs);
  const id = 'capri.owner-memory';
  const base = { memory: { search: { rememberAcrossConversations: true, model: 'keep' } } };
  writeFileSync(config, JSON.stringify(base));
  assert.equal(syncChatSearch(config, skill.snapshot()[id]).active, false);
  assert.deepEqual(read(), base);
  base.memory.search.sources = ['sessions', 'memory'];
  writeFileSync(config, JSON.stringify(base));
  assert.equal(syncChatSearch(config, skill.snapshot()[id]).active, true);
  assert.deepEqual(read(), base);
  assert.throws(() => skill.set({ id: 'capri.computer', searchPastChats: true }));
  assert.throws(() => skill.set({ id, searchPastChats: 'yes' }));
  skill.set({ id, enabled: true, searchPastChats: false });
  syncChatSearch(config, skill.snapshot()[id]);
  assert.deepEqual(read().memory.search.sources, ['memory']);
  skill.set({ id, searchPastChats: true });
  const saved = new SkillSettings(prefs).snapshot()[id];
  assert.ok(syncChatSearch(config, saved).active);
  assert.deepEqual(read().memory.search.sources, ['memory', 'sessions']);
  assert.equal(read().memory.search.model, 'keep');
  const overridden = {
    ...base,
    agents: { entries: { capri: { memory: { search: { sources: ['memory'] } } } } },
  };
  writeFileSync(config, JSON.stringify(overridden));
  assert.ok(syncChatSearch(config, saved).active);
  assert.deepEqual(read().agents.entries.capri.memory.search.sources, ['memory', 'sessions']);
  assert.deepEqual(read().memory, base.memory);
  assert.equal(syncChatSearch(config, { ...saved, enabled: false }).active, false);
  writeFileSync(
    config,
    JSON.stringify({ memory: { search: { rememberAcrossConversations: false } } }),
  );
  assert.deepEqual(syncChatSearch(config, saved), { supported: false, active: false });
  assert.equal(read().memory.search.sources, undefined);
});

test('the clock formats the actual instant and omits invalid legacy dates', () => {
  const node = {};
  const format = messageClock();
  format(node, '2026-12-25T23:04:59.000Z');
  assert.equal(
    node.textContent,
    new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
      new Date(node.dateTime),
    ),
  );
  assert.ok(node.title && !node.hidden);
  format(node, 'invalid');
  assert.ok(node.hidden);
});

test('summary count is independent of request usage and only aligned pressure estimates are displayed', async () => {
  const budget = {
    model: 'one',
    sessionId: 's',
    contextTokenBudget: 32768,
    effectiveReserveTokens: 8192,
    estimatedPromptTokens: 12288,
  };
  const session = {
    model: 'one',
    sessionId: 's',
    totalTokensFresh: true,
    totalTokens: 33,
    compactionCount: 2,
    contextBudgetStatus: budget,
  };
  const sampler = new ContextSampler({
    rpc: { call: async () => ({ session }) },
    sessionKey: 'one',
    model: 'one',
    contextTokens: 32768,
  });
  assert.equal((await sampler.sample()).usedTokens, 33);
  assert.deepEqual(sampler.conversationStatus(), { summaries: 2, percent: 50 });
  for (const delta of [
    { sessionId: 'old' },
    { model: 'old' },
    { effectiveReserveTokens: 32768 },
    { estimatedPromptTokens: -1 },
    { contextTokenBudget: 65536 },
  ]) {
    sampler.invalidate();
    session.contextBudgetStatus = { ...budget, ...delta };
    await sampler.sample();
    assert.deepEqual(sampler.conversationStatus(), { summaries: 2, percent: null });
  }
  sampler.invalidate();
  assert.deepEqual(sampler.conversationStatus(), { summaries: 0, percent: null });
});

test('background note saving starts earlier without overriding explicit settings', () => {
  const policy = (memoryFlush) =>
    applyLocalContextPolicy({ agents: { defaults: { compaction: { memoryFlush } } } }, 32768)
      .memoryFlush;
  assert.equal(policy().softThresholdTokens, 6144);
  assert.deepEqual(policy({ enabled: false }), { enabled: false });
  assert.deepEqual(policy({ softThresholdTokens: 2000 }), { softThresholdTokens: 2000 });
});

test('OpenClaw queries past chats only when opted in, independently of indexing', async () => {
  const { r: resolveIndex } =
    await import('../node_modules/openclaw/dist/memory-search-2Svg9oOQ.mjs');
  using fixture = mkdtempDisposableSync(join(tmpdir(), 'chat-index-'));
  const config = join(fixture.path, 'openclaw.json');
  writeFileSync(
    config,
    JSON.stringify({ memory: { search: { rememberAcrossConversations: true } } }),
  );
  for (const searchPastChats of [undefined, true, false]) {
    syncChatSearch(config, { enabled: true, searchPastChats });
    const policy = resolveIndex(JSON.parse(readFileSync(config, 'utf8')), 'capri');
    assert.deepEqual(policy.sources, ['memory', 'sessions']);
    assert.deepEqual(policy.searchSources, searchPastChats ? ['memory', 'sessions'] : ['memory']);
  }
});
