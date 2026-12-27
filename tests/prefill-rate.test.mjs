// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrefillRate, UNKNOWN_PROMPT_TOKENS } from '../apps/desktop/prefill-rate.mjs';
import { conversationBudget } from '../apps/desktop/conversation-budget.mjs';

const base = { model: 'capri-qwen3.5:2b', contextTokens: 32768, timeoutMs: 300000 };
const cpu = { residentBytes: 2 ** 30, residentGpuBytes: 0 };

test('observed prompt speed is averaged only from measured prompt sizes', () => {
  const rate = new PrefillRate();
  rate.observe({ promptTokens: 1000, source: 'gateway-usage', elapsedMs: 1000 });
  rate.observe({ promptTokens: 10000, source: 'default', elapsedMs: 1000 });
  rate.observe({ promptTokens: 10000, source: 'gateway-usage', elapsedMs: 0 });
  rate.observe();
  assert.equal(rate.tokensPerSecond, null);
  rate.observe({ promptTokens: 10000, source: 'gateway-usage', elapsedMs: 100000 });
  assert.equal(rate.tokensPerSecond, 100);
  rate.observe({ promptTokens: 6000, source: 'gateway-estimate', elapsedMs: 200000 });
  assert.equal(rate.tokensPerSecond, 65);
});

test('a missed first-text deadline lowers the expected speed', () => {
  const rate = new PrefillRate();
  rate.missed({ deadlineMs: 0 });
  assert.equal(rate.tokensPerSecond, null);
  rate.missed({ source: 'default', deadlineMs: 120000 });
  assert.equal(rate.tokensPerSecond, (UNKNOWN_PROMPT_TOKENS / 120) * 0.8);
  rate.missed({ promptTokens: 12000, source: 'gateway-usage', deadlineMs: 120000 });
  assert.equal(rate.tokensPerSecond, Math.min((UNKNOWN_PROMPT_TOKENS / 120) * 0.8, 80));
  rate.missed({ promptTokens: 30000, source: 'gateway-usage', deadlineMs: 120000 });
  assert.equal(rate.tokensPerSecond, Math.min((UNKNOWN_PROMPT_TOKENS / 120) * 0.8, 80, 200));
});

test('the first-text deadline follows the measured speed up to the turn budget', () => {
  const session = {
    model: base.model,
    sessionId: 's',
    totalTokens: 10000,
    totalTokensFresh: true,
  };
  // Without a measurement the planning assumption and the 150 s cap still apply.
  assert.equal(conversationBudget({ ...base, ...cpu, session }).firstTextTimeoutMs, 120000);
  assert.equal(conversationBudget({ ...base, ...cpu }).firstTextTimeoutMs, 120000);
  // 10k prompt tokens at 50 tokens/s need 215 s including delivery.
  assert.equal(
    conversationBudget({ ...base, ...cpu, session, prefillTokensPerSecond: 50 }).firstTextTimeoutMs,
    215000,
  );
  // A measured slow machine plans for a tool-sized prompt before the size is known.
  assert.equal(
    conversationBudget({ ...base, ...cpu, prefillTokensPerSecond: 50 }).firstTextTimeoutMs,
    179000,
  );
  // Very slow prefill is still bounded by the turn budget less delivery time.
  assert.equal(
    conversationBudget({ ...base, ...cpu, session, prefillTokensPerSecond: 20 }).firstTextTimeoutMs,
    270000,
  );
  // A fast measurement never shortens the planning minimum.
  assert.equal(
    conversationBudget({ ...base, ...cpu, session, prefillTokensPerSecond: 5000 })
      .firstTextTimeoutMs,
    120000,
  );
});

test('mid-sized prompts use the local observation after a deadline, not just above 4K', () => {
  const rate = new PrefillRate();
  for (const promptTokens of [2048, 3762, 4096]) {
    const session = { model: base.model, totalTokens: promptTokens };
    const plan = (speed) =>
      conversationBudget({ ...base, ...cpu, session, prefillTokensPerSecond: speed });
    const first = plan(null);
    assert.equal(first.firstTextTimeoutMs, 120000);
    rate.missed({ ...first, deadlineMs: first.firstTextTimeoutMs });
    const next = plan(rate.tokensPerSecond);
    assert.ok(next.firstTextTimeoutMs >= 165000, 'the same prompt needs a longer next attempt');
    assert.ok(next.firstTextTimeoutMs <= base.timeoutMs - 30000);
    assert.equal(plan(2000).firstTextTimeoutMs, 120000);
  }
  const short = { model: base.model, totalTokens: 256 };
  assert.equal(
    conversationBudget({ ...base, session: short, prefillTokensPerSecond: 1 }).firstTextTimeoutMs,
    30000,
  );
});

test('impossible duration and usage values cannot poison a valid local measurement', () => {
  const rate = new PrefillRate();
  const observation = { source: 'gateway-usage', promptTokens: 3000, elapsedMs: 30000 };
  rate.observe(observation);
  for (const invalid of [NaN, Infinity, -Infinity, -1, 0, '4096']) {
    rate.observe({ ...observation, promptTokens: invalid });
    rate.observe({ ...observation, elapsedMs: invalid });
    rate.missed({ ...observation, deadlineMs: invalid });
    assert.equal(rate.tokensPerSecond, 100);
  }
});
