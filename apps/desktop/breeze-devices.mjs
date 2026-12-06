// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { modelDevice } from '../../packages/runtime/src/hardware/model-devices.mjs';
import {
  deviceSelectionId,
  readModelDevices,
} from '../../packages/runtime/src/model-device-settings.mjs';
import {
  assertPrivatePath,
  writePrivateBytesAtomic,
} from '../../packages/runtime/src/safe-file.mjs';
import { prepareNativeHelper } from './native-helper.mjs';

const execute = promisify(execFile);
const validSelection = (value) =>
  value === 'auto' || value === 'cpu' || (deviceSelectionId(value) && value.startsWith('vulkan:'));

function preferenceFile(root) {
  const file = path.join(root, 'data/desktop/breeze-device.json');
  assertPrivatePath(file);
  return file;
}

function preferenceBytes(file) {
  if (!existsSync(file)) return null;
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 4096)
    throw new Error('Breeze device settings are unavailable.');
  return readFileSync(file);
}

export function readBreezeDevice(root, legacyVoice) {
  const bytes = preferenceBytes(preferenceFile(root));
  if (!bytes) return (legacyVoice ?? readModelDevices(root).voice) === 'cpu' ? 'cpu' : 'auto';
  let value;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Invalid Breeze device settings.');
  }
  if (
    value?.schemaVersion !== 1 ||
    Object.keys(value).length !== 2 ||
    !validSelection(value.device)
  )
    throw new Error('Invalid Breeze device settings.');
  return value.device;
}

export function saveBreezeDevice(root, device) {
  if (!validSelection(device)) throw new Error('Invalid Breeze device selection.');
  const file = preferenceFile(root);
  const previous = preferenceBytes(file);
  writePrivateBytesAtomic(file, Buffer.from(JSON.stringify({ schemaVersion: 1, device }) + '\n'));
  return () => {
    if (previous) writePrivateBytesAtomic(file, previous);
    else unlinkSync(preferenceFile(root));
  };
}

export function breezeRuntimeEnvironment(temp = process.env.TEMP) {
  const env = temp ? { TEMP: temp, TMP: temp } : {};
  for (const key of ['SystemRoot', 'WINDIR', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA'])
    if (process.env[key]) env[key] = process.env[key];
  return env;
}

export async function probeBreezeDevices(root, { signal } = {}) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return [];
  signal?.throwIfAborted();
  try {
    const helper = await prepareNativeHelper(root, 'breeze-vulkan');
    const { stdout } = await execute(helper, [], {
      env: breezeRuntimeEnvironment(),
      windowsHide: true,
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 32768,
      signal,
    });
    const entries = JSON.parse(stdout);
    if (!Array.isArray(entries) || entries.length > 64) return [];
    return entries.flatMap(({ ordinal, name, uuid }) => {
      if (!/^[\da-f]{32}$/u.test(uuid) || /^0+$/u.test(uuid)) return [];
      const device = modelDevice('vulkan', ordinal, name);
      if (!device) return [];
      const id = modelDevice('vulkan', ordinal, uuid).id;
      return [{ ...device, id }];
    });
  } catch {
    signal?.throwIfAborted();
    return [];
  }
}

// Breeze reports the masked physical adapter first and the actual backend
// after loading the model. The latter distinguishes a GPU from CPU fallback.
export function breezeUsedVulkanDevice(result, device) {
  if (!/^backend: Vulkan0, sample rate: \d+\s*$/m.test(result?.stdout ?? '')) return false;
  const match = /^ggml_vulkan: 0 = (.{1,256}) \([^)]+\) \| uma: /m.exec(result?.stderr ?? '');
  return match?.[1] === device.name;
}
