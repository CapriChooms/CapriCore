// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAC_SMALL_CONTEXT_TOKENS,
  accelerationReason,
  recommendProfile,
} from '../packages/runtime/src/hardware/profiles.mjs';

const GiB = 2 ** 30;
const host = (platform, ram) => ({ platform, ramBytes: ram * GiB, cpuThreads: 6, gpus: [] });

test('doctor recommends the 16K context that CapriCore.app uses on 8 GiB Macs', () => {
  const small = recommendProfile(host('darwin', 8));
  assert.equal(small.profile.id, 'minimal');
  assert.equal(small.profile.contextTokens, MAC_SMALL_CONTEXT_TOKENS);
  assert.equal(MAC_SMALL_CONTEXT_TOKENS, 16384);
  assert.ok(small.reasons.includes('Macs with 8 GiB or less use a 16K context.'));
  // The shared profile table is not modified.
  assert.equal(recommendProfile(host('darwin', 8)).profile.contextTokens, 16384);
});

test('larger Macs and other platforms keep the profile context', () => {
  assert.equal(recommendProfile(host('darwin', 16)).profile.contextTokens, 32768);
  assert.equal(recommendProfile(host('linux', 8)).profile.contextTokens, 32768);
  assert.equal(recommendProfile(host('win32', 8)).profile.contextTokens, 32768);
  assert.equal(
    recommendProfile(host('darwin', 16)).reasons.some((r) => r.includes('16K')),
    false,
  );
});

test('the acceleration reason names the runtime each platform ships', () => {
  assert.match(accelerationReason('darwin'), /^llama\.cpp .*Metal/u);
  assert.match(accelerationReason('linux'), /^llama\.cpp .*Vulkan/u);
  assert.match(accelerationReason('win32'), /^Ollama /u);
  assert.match(accelerationReason(undefined), /^Ollama /u);
  for (const platform of ['darwin', 'linux'])
    assert.doesNotMatch(recommendProfile(host(platform, 16)).reasons.join(' '), /Ollama/u);
  assert.match(recommendProfile(host('win32', 16)).reasons.join(' '), /Ollama/u);
});

test('unsupported memory still returns no profile on every platform', () => {
  for (const platform of ['darwin', 'linux', 'win32'])
    assert.equal(recommendProfile(host(platform, 4)).supported, false);
});
