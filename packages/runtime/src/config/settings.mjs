import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from '../host/paths.mjs';
import {
  EXPERIMENTAL_COMPANION_CONTEXT,
  MIN_COMPANION_CONTEXT,
  isManagedCapriModel,
} from './context-policy.mjs';
import { deviceSettingsFile, readModelDevices } from '../model-device-settings.mjs';
import { cpuExecutionProfile } from '../hardware/cpu-execution.mjs';
import overridesContract from '../../../../config/core.local.schema.json' with { type: 'json' };

const fields = overridesContract.properties;
const patterns = Object.fromEntries(
  Object.entries(fields)
    .filter(([, rule]) => rule.pattern)
    .map(([field, rule]) => [field, new RegExp(rule.pattern, 'u')]),
);
const bounded = (value, { minimum, maximum, type }) =>
  (type === 'integer' ? Number.isInteger(value) : Number.isFinite(value)) &&
  value >= minimum &&
  value <= maximum;
const validString = (value, name) => {
  const { minLength = 0, maxLength = Infinity } = fields[name];
  return (
    typeof value === 'string' &&
    value.length >= minLength &&
    value.length <= maxLength &&
    (!patterns[name] || patterns[name].test(value))
  );
};

export function generationParams(value = { temperature: 0.85, repeat_last_n: 512 }) {
  if (
    !value ||
    !bounded(value.temperature, fields.generation.properties.temperature) ||
    !bounded(value.repeat_last_n, fields.generation.properties.repeat_last_n)
  )
    throw new Error('Invalid local generation settings');
  return { temperature: value.temperature, repeat_last_n: value.repeat_last_n };
}
export function reasoningBudget(value = 64) {
  if (!bounded(value, fields.reasoningBudget)) throw new Error('Invalid local reasoning budget');
  return value;
}
export function validateCoreSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Core settings must be an object');
  const result = structuredClone(value);
  if (result.modelSetupRequired !== undefined && typeof result.modelSetupRequired !== 'boolean')
    throw new Error('Invalid model setup state');
  if (
    !validString(result.name, 'name') ||
    !result.name.trim() ||
    !validString(result.sessionKey, 'sessionKey')
  )
    throw new Error('Invalid assistant identity');
  for (const key of ['gatewayPort', 'ollamaPort'])
    if (!bounded(result[key], fields[key])) throw new Error('Invalid ' + key);
  if (result.gatewayPort === result.ollamaPort) throw new Error('Service ports must be different');
  for (const key of ['model', 'embeddingModel', 'agentId'])
    if (!validString(result[key], key)) throw new Error('Invalid ' + key);
  if (!bounded(result.contextTokens, fields.contextTokens))
    throw new Error('Unsupported local context size');
  if (result.experimentalContext !== undefined && typeof result.experimentalContext !== 'boolean')
    throw new Error('Invalid experimental context setting');
  if (result.experimentalContext && result.contextTokens !== EXPERIMENTAL_COMPANION_CONTEXT)
    result.experimentalContext = false;
  if (isManagedCapriModel(result.model) && !result.experimentalContext)
    result.contextTokens = Math.max(MIN_COMPANION_CONTEXT, result.contextTokens);
  if (typeof result.preloadModels !== 'boolean' || !bounded(result.keepAlive, fields.keepAlive))
    throw new Error('Invalid model residency settings');
  for (const key of ['nodeVersion', 'openclawVersion'])
    if (!validString(result[key], key)) throw new Error('Invalid ' + key);
  if (result.llamaVersion !== undefined && !validString(result.llamaVersion, 'llamaVersion'))
    throw new Error('Invalid llama.cpp version');
  if (result.cpuThreads !== undefined && !bounded(result.cpuThreads, fields.cpuThreads))
    throw new Error('Invalid CPU thread budget');
  if (result.acceleration !== undefined && !fields.acceleration.enum.includes(result.acceleration))
    throw new Error('Invalid acceleration preference');
  result.generation = generationParams(result.generation);
  result.reasoningBudget = reasoningBudget(result.reasoningBudget);
  if (
    result.modelCapabilities !== undefined &&
    (!Array.isArray(result.modelCapabilities) ||
      result.modelCapabilities.some(
        (capability) => !fields.modelCapabilities.items.enum.includes(capability),
      ))
  )
    throw new Error('Invalid model capabilities');
  if (
    result.modelContextLimit !== undefined &&
    (!bounded(result.modelContextLimit, fields.modelContextLimit) ||
      result.contextTokens > result.modelContextLimit)
  )
    throw new Error('Invalid model context limit');
  return result;
}
export function loadCoreSettings(directory = path.join(root, 'config')) {
  const read = (file) => {
    const bytes = readFileSync(file);
    if (bytes.length > 65536) throw new Error('Core settings exceed limit');
    const value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Core settings must be a JSON object');
    return value;
  };
  const base = read(path.join(directory, 'core.json')),
    file = path.join(directory, 'core.local.json'),
    local = existsSync(file) ? read(file) : {};
  return cpuExecutionProfile(
    validateCoreSettings({
      ...base,
      ...local,
      ...(existsSync(deviceSettingsFile(path.dirname(directory)))
        ? {
            acceleration:
              readModelDevices(path.dirname(directory)).language === 'cpu' ? 'cpu' : 'auto',
          }
        : {}),
      generation: { ...base.generation, ...local.generation },
    }),
  );
}
export const settings = Object.freeze(loadCoreSettings());
