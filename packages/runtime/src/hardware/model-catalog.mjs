// SPDX-License-Identifier: GPL-3.0-only
import { PROFILES, selectProfile, meetsProfileRam } from './profiles.mjs';
import { profileRamRequirement } from './memory-budget.mjs';

/** Optional model choices are not automatic hardware recommendations. */
export const MODEL_CHOICES = Object.freeze([
  ...PROFILES.map((profile) => ({ ...profile, family: 'Qwen3.5' })),
  {
    id: 'qwen4-35b-a3b',
    family: 'Qwen4',
    model: 'qwen4:35b-a3b',
    alias: 'qwen4:35b-a3b',
    quantization: 'UD-IQ2_M',
    ramGiB: 32,
    recommendedVramGiB: 12,
    contextTokens: 8192,
    contextLimit: 32768,
    cpuThreads: 12,
    voice: 'optional',
    capabilities: [],
    experimental: true,
    description: 'More capable replies; uses more memory than the smaller models.',
  },
  {
    id: 'ministral-3-3b',
    family: 'Ministral 3',
    model: 'ministral-3:3b',
    alias: 'ministral-3:3b',
    ramGiB: 16,
    recommendedVramGiB: 6,
    contextTokens: 32768,
    contextLimit: 262144,
    cpuThreads: 4,
    voice: 'optional',
    capabilities: ['tools', 'vision'],
    experimental: true,
    description: 'Alternative vision and tool model. Character and tool reliability can differ.',
  },
  {
    id: 'gemma4-e2b',
    family: 'Gemma 4',
    model: 'gemma4:e2b',
    alias: 'gemma4:e2b',
    ramGiB: 24,
    recommendedVramGiB: 12,
    contextTokens: 32768,
    contextLimit: 131072,
    cpuThreads: 4,
    voice: 'optional',
    capabilities: ['tools', 'vision', 'thinking'],
    experimental: true,
    description:
      'Alternative multimodal model. Download size and memory use exceed its active parameter count.',
  },
  {
    id: 'lfm3-1.7b-qad',
    family: 'LFM3',
    model: 'lfm3:1.7b-qad',
    alias: 'lfm3:1.7b-qad',
    ramGiB: 8,
    recommendedVramGiB: 3,
    contextTokens: 32768,
    contextLimit: 32768,
    cpuThreads: 8,
    voice: 'optional',
    capabilities: ['tools', 'thinking'],
    experimental: true,
    description: 'A balance between memory use, speed and conversation quality.',
  },
  {
    id: 'lfm3-1.7b',
    family: 'LFM3 Q4_K_M',
    model: 'lfm3:1.7b',
    alias: 'lfm3:1.7b',
    ramGiB: 8,
    recommendedVramGiB: 3,
    contextTokens: 32768,
    contextLimit: 32768,
    cpuThreads: 8,
    voice: 'optional',
    capabilities: ['tools', 'thinking'],
    experimental: true,
    description: 'A balance between memory use, speed and conversation quality.',
  },
  {
    id: 'lfm3-vl-2b',
    family: 'LFM3-VL',
    model: 'lfm3-vl:2b',
    alias: 'lfm3-vl:2b',
    ramGiB: 12,
    recommendedVramGiB: 4,
    contextTokens: 32768,
    contextLimit: 32768,
    cpuThreads: 8,
    voice: 'optional',
    capabilities: ['tools', 'vision', 'thinking'],
    experimental: true,
    description: 'Alternative vision and tool model. Character and tool reliability can differ.',
  },
]);

export function selectModelChoice(id, hardware) {
  if (PROFILES.some((profile) => profile.id === id)) return selectProfile(id, hardware);
  const choice = MODEL_CHOICES.find((profile) => profile.id === id);
  if (!choice) throw new Error('Unknown language model.');
  if (!meetsProfileRam(hardware.ramBytes / 2 ** 30, profileRamRequirement(choice, hardware)))
    throw new Error('This model needs more system RAM.');
  return {
    ...choice,
    cpuThreads: Math.max(
      1,
      Math.min(choice.cpuThreads, Math.floor((hardware.cpuThreads ?? 1) / 2) || 1),
    ),
  };
}
