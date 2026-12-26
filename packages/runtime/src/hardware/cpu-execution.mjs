// SPDX-License-Identifier: GPL-3.0-only
import { availableParallelism } from 'node:os';
export const PROFILE_CPU_DEFAULTS = Object.freeze({
  minimal: 2,
  balanced: 4,
  desktop: 4,
  quality: 8,
});

const ADAPTIVE_CPU_LIMIT = 8;

function halfHostThreads(logicalThreads = 1) {
  return Math.max(1, Math.floor(logicalThreads / 2) || 1);
}

export function profileCpuThreads(profile, logicalThreads) {
  const ceiling = profile.id === 'minimal' ? ADAPTIVE_CPU_LIMIT : profile.cpuThreads;
  return Math.min(ceiling, halfHostThreads(logicalThreads));
}

/** Built-in profiles have conservative thread defaults for small computers.
 * CPU execution scales to half the host, capped at eight. Non-default thread
 * counts, GPU execution, model choice and context capacity stay unchanged.
 */
export function cpuExecutionProfile(config, logicalThreads = availableParallelism()) {
  const preset = PROFILE_CPU_DEFAULTS[config.resourceProfile];
  if (
    config.acceleration !== 'cpu' ||
    !Number.isInteger(preset) ||
    (config.cpuThreads !== undefined && config.cpuThreads !== preset)
  )
    return config;
  const threads = Math.min(ADAPTIVE_CPU_LIMIT, halfHostThreads(logicalThreads));
  return config.cpuThreads === threads ? config : { ...config, cpuThreads: threads };
}
