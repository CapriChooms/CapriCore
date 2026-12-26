import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { root, resourceRoot, requireExecutable } from '../host/paths.mjs';
import { nodePath, llamaPath, openclawPath } from '../host/executables.mjs';
import { bundledLlamaPath, LEGACY_LLAMA_VERSION, llamaBundleReady } from '../host/llama-bundle.mjs';
import { settings } from '../config/settings.mjs';
import { isQwen4Model } from '../config/context-policy.mjs';
import { runtime, initialize, headers } from '../context.mjs';
import {
  launch,
  managedProcessAsync,
  managedProcesses,
  stopProcess,
  requiresPrivacyRestart,
} from '../host/processes.mjs';
import { request } from '../http.mjs';
import { applyOpenClawCompatibility } from './openclaw-compat.mjs';
import { waitForOwnedService } from '../host/readiness.mjs';
import { gpuBudget } from '../hardware/gpu-budget.mjs';
import { initializeLlamaAdminToken } from './llama-admin.mjs';
import { applyDependencySecurityPatches } from './dependency-security.mjs';
import { migrateGatewayStorage } from './gateway-storage.mjs';
import { migrateLanguageDevice, probeLanguageDevices } from '../hardware/model-devices.mjs';
import { readModelDevices, modelsShareDevice } from '../model-device-settings.mjs';

export async function stopManaged(name) {
  await stopProcess(name);
  if (name === 'llama') await Promise.all(['llama-chat', 'llama-embedding'].map(stopProcess));
}

let startingLlama;
const run = promisify(execFile);

const qwen4InstallMessage = (platform) =>
  platform === 'win32'
    ? 'Qwen4 requires llama.cpp b13030 or newer. Run CapriCore Setup in the existing installation folder, then restart CapriCore.'
    : platform === 'darwin'
      ? 'Qwen4 requires llama.cpp b13030 or newer. Update CapriCore to a build with this runtime.'
      : 'Qwen4 requires llama.cpp b13030 or newer. Update llama-server for this Linux distribution, then restart CapriCore.';

/** Fail before downloading a large model the active local executable cannot load. */
export async function ensureQwen4Runtime(
  model,
  { signal, executable = llamaPath, platform = process.platform, execute = run } = {},
) {
  if (!isQwen4Model(model)) return;
  signal?.throwIfAborted();
  let cause;
  if (executable)
    try {
      const { stdout, stderr } = await execute(executable, ['--version'], {
        timeout: 8000,
        maxBuffer: 32768,
        windowsHide: true,
        signal,
      });
      // Older nightlies used `version: 12317 (<hash>)`. Newer builds report
      // the release version alongside the monotonically increasing build ID.
      const version = /^\s*version:\s+(?:[^\r\n]*?\(build (\d+)\b|(?:b)?(\d+)\s+(?:\(|$))/im.exec(
        `${stdout ?? ''}\n${stderr ?? ''}`,
      );
      if (Number(version?.[1] ?? version?.[2]) >= 13030) return;
    } catch (error) {
      signal?.throwIfAborted();
      cause = error;
    }
  throw Object.assign(new Error(qwen4InstallMessage(platform), { cause }), {
    code: 'CAPRI_LLAMA_QWEN4_RUNTIME',
  });
}

export async function checkLinuxLlama(executable, { signal, execute = run } = {}) {
  try {
    await execute(executable, ['--version'], { timeout: 4500, maxBuffer: 32768, signal });
  } catch (error) {
    signal?.throwIfAborted();
    const libc = /\bGLIBC_[0-9.]+['` ]* not found/i.test(error.stderr ?? '');
    throw Object.assign(
      new Error(
        libc
          ? 'This llama.cpp binary needs a newer glibc. Install a llama-server build for this Linux distribution.'
          : 'llama-server could not start. Check that it is executable and built for this Linux distribution.',
        { cause: error },
      ),
      { code: libc ? 'CAPRI_LLAMA_LINUX_GLIBC' : 'CAPRI_LLAMA_BUNDLE_INCOMPLETE' },
    );
  }
}

export function startLlama(rt, options) {
  startingLlama ??= startLocalLlama(rt, options).finally(() => {
    startingLlama = null;
  });
  return startingLlama;
}

async function startLocalLlama(
  rt = runtime(),
  {
    signal,
    voiceExpected = false,
    voiceReady = false,
    voiceDevice,
    surviveLauncher = false,
    onStarted,
  } = {},
) {
  signal?.throwIfAborted();
  await ensureQwen4Runtime(settings.model, { signal });
  const bundledVersion = [settings.llamaVersion, LEGACY_LLAMA_VERSION].find((version) =>
    [root, resourceRoot].some((directory) => llamaPath === bundledLlamaPath(directory, version)),
  );
  if (!llamaPath || (bundledVersion && !llamaBundleReady(llamaPath)))
    throw Object.assign(
      new Error('The llama.cpp runtime is missing or incomplete. Run Capri Setup to repair it.'),
      { code: 'CAPRI_LLAMA_BUNDLE_INCOMPLETE' },
    );
  initialize(rt);
  initializeLlamaAdminToken();
  const preferences = readModelDevices(root);
  const configuration = createHash('sha256')
    .update(
      JSON.stringify([
        'authenticated-admin-v1',
        llamaPath,
        settings.model,
        settings.embeddingModel,
        settings.contextTokens,
        settings.keepAlive,
        settings.cpuThreads,
        settings.acceleration,
        settings.generation,
        settings.reasoningBudget,
      ]),
    )
    .digest('hex')
    .slice(0, 16);
  // A running service from the previous version may still own this port.
  const owned = await managedProcesses(['ollama', 'llama'], { signal });
  if (owned.has('ollama')) await stopProcess('ollama', { expected: owned.get('ollama') });
  let marker = owned.get('llama');
  if (
    marker &&
    ((marker.deviceKey ?? 'auto') !== preferences.language || requiresPrivacyRestart(marker))
  ) {
    await stopManaged('llama');
    marker = null;
  }
  const health = async () => {
    const packet = await request(`${rt.ollamaUrl}/api/version`, { timeout: 1500, signal });
    return packet.engine === 'llama.cpp' &&
      packet.version === (bundledVersion ?? settings.llamaVersion) &&
      packet.configuration === configuration
      ? packet
      : null;
  };
  const current = marker ? await health().catch(() => null) : null;
  signal?.throwIfAborted();
  if (current) return current;
  if (marker) await stopManaged('llama');
  const occupied = await fetch(`${rt.ollamaUrl}/api/version`, {
    redirect: 'error',
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(1500)]),
  }).catch(() => null);
  signal?.throwIfAborted();
  if (occupied) {
    await occupied.body?.cancel();
    throw Object.assign(
      new Error(`Local inference port ${settings.ollamaPort} is already in use.`),
      {
        code: 'CAPRI_SERVICE_PORT_OCCUPIED',
      },
    );
  }
  if (process.platform === 'linux') await checkLinuxLlama(llamaPath, { signal });
  const id = preferences.language;
  // The official Intel Mac release includes a CPU-only llama.cpp. A profile
  // brought over from another machine can still contain a selected accelerator.
  const forceCpu =
    id === 'cpu' ||
    id.startsWith('npu-') ||
    (process.platform === 'darwin' && process.arch === 'x64' && Boolean(bundledVersion));
  const explicit = id !== 'auto' && !forceCpu;
  const device = explicit
    ? migrateLanguageDevice(id, await probeLanguageDevices(llamaPath)).find(
        (entry) => entry.id === id && entry.available,
      )
    : null;
  signal?.throwIfAborted();
  const budget = gpuBudget({
    ...settings,
    voiceExpected:
      voiceExpected && modelsShareDevice(preferences.language, voiceDevice ?? preferences.voice),
    voiceReady,
  });
  const expected = await launch(
    'llama',
    nodePath,
    [path.join(root, 'packages/runtime/bin/llama-host.mjs')],
    rt,
    {
      env: {
        CAPRI_LLAMA_PATH: llamaPath,
        CAPRI_LLAMA_BUNDLE_VERSION: bundledVersion ?? settings.llamaVersion,
        CAPRI_LLAMA_DEVICE: device
          ? `${device.backend === 'metal' ? 'MTL' : 'Vulkan'}${device.ordinal}`
          : explicit
            ? 'unavailable'
            : '',
        CAPRI_LLAMA_FORCE_CPU: forceCpu ? '1' : '0',
        CAPRI_LLAMA_CONFIGURATION: configuration,
        CAPRI_LLAMA_RESERVE_MIB: String(budget.overheadBytes / 1024 ** 2),
      },
      deviceKey: id,
      lifeline: true,
      surviveLauncher,
    },
  );
  onStarted?.(expected);
  return waitForOwnedService(health, {
    name: 'llama',
    label: 'llama.cpp',
    expected,
    signal,
    timeout: 15000,
  });
}

const timedOutGateways = new Map();
// An already-running gateway must understand the foreground-context request field.
const gatewayPolicy = 'managed-permissions-v2';

export async function startGateway(rt = runtime(), { signal, surviveLauncher = false } = {}) {
  signal?.throwIfAborted();
  requireExecutable(nodePath, 'Node.js');
  if (!existsSync(openclawPath))
    throw Object.assign(new Error('OpenClaw is missing. Repair Capri with the installer.'), {
      code: 'CAPRI_GATEWAY_RUNTIME_MISSING',
    });
  const scope = createHash('sha256')
    .update(JSON.stringify([rt.stateDir, rt.workspace, rt.sessionKey]))
    .digest('hex');
  let owner = await managedProcessAsync(rt.logPrefix, { signal });
  if (
    owner &&
    (requiresPrivacyRestart(owner) ||
      owner.args?.[2] !== gatewayPolicy ||
      owner.args?.[3] !== scope)
  ) {
    await stopProcess(rt.logPrefix, { expected: owner });
    owner = await managedProcessAsync(rt.logPrefix, { signal });
  }
  initialize(rt);
  const patchOptions = { verifyOnly: root !== resourceRoot };
  const security = applyDependencySecurityPatches(resourceRoot, patchOptions);
  if (security.changed && owner) {
    await stopProcess(rt.logPrefix, { expected: owner });
    owner = await managedProcessAsync(rt.logPrefix, { signal });
  }
  try {
    applyOpenClawCompatibility(resourceRoot, { verifyOnly: true });
  } catch (error) {
    if (patchOptions.verifyOnly || error.code !== 'CAPRI_OPENCLAW_PATCH_REQUIRED') throw error;
    if (owner) {
      await stopProcess(rt.logPrefix, { expected: owner });
      owner = await managedProcessAsync(rt.logPrefix, { signal });
    }
    signal?.throwIfAborted();
    applyOpenClawCompatibility(resourceRoot);
    applyOpenClawCompatibility(resourceRoot, { verifyOnly: true });
  }
  signal?.throwIfAborted();
  const timedOut = timedOutGateways.get(rt.logPrefix);
  if (owner && timedOut && owner.pid === timedOut.pid && owner.startedAt === timedOut.startedAt) {
    // Reconnect should replace a service that missed its readiness deadline.
    // The saved identity prevents stopping a replacement started in the meantime.
    await stopProcess(rt.logPrefix, { expected: timedOut });
    signal?.throwIfAborted();
    owner = await managedProcessAsync(rt.logPrefix, { signal });
  }
  timedOutGateways.delete(rt.logPrefix);
  // Probe occupancy without credentials. Never send a new installation's token
  // to an unrelated process that happens to own the default port.
  if (!owner) {
    const occupied = await fetch(`${rt.gatewayUrl}/readyz`, {
      redirect: 'error',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(1500)])
        : AbortSignal.timeout(1500),
    }).catch(() => null);
    if (occupied) {
      await occupied.body?.cancel();
      throw Object.assign(
        new Error(
          `Gateway port ${rt.gatewayPort} is occupied by another installation. Choose a free local port.`,
        ),
        { code: 'CAPRI_SERVICE_PORT_OCCUPIED' },
      );
    }
    await migrateGatewayStorage(rt, { signal });
    signal?.throwIfAborted();
    owner = await launch(
      rt.logPrefix,
      nodePath,
      [
        path.join(root, 'packages/runtime/bin/gateway-host.mjs'),
        rt.logPrefix,
        gatewayPolicy,
        scope,
      ],
      rt,
      {
        lifeline: true,
        surviveLauncher,
        ...(rt.remote?.enabled && { env: { CAPRI_REMOTE_PROXY_TOKEN: rt.remoteProxyToken } }),
      },
    );
  }
  const readiness = { name: rt.logPrefix, expected: owner, signal };
  try {
    const models = await waitForOwnedService(
      async () => {
        await request(`${rt.gatewayUrl}/startupz`, { timeout: 3000, signal });
        await request(`${rt.gatewayUrl}/readyz`, { timeout: 3000, signal });
        return request(`${rt.gatewayUrl}/v1/models`, {
          headers: headers(rt),
          timeout: 3000,
          signal,
        });
      },
      { ...readiness, label: 'OpenClaw' },
    );
    await waitForOwnedService(
      async () => {
        const value = await request(`${rt.gatewayUrl}/tools/invoke`, {
          method: 'POST',
          headers: headers(rt),
          timeout: 10000,
          signal,
          body: JSON.stringify({
            tool: 'session_status',
            args: {},
            sessionKey: rt.sessionKey ?? settings.sessionKey,
          }),
        });
        return value?.ok && value.result?.details?.agentId === settings.agentId;
      },
      { ...readiness, timeout: 180000, label: 'Capri agent admission' },
    );
    return models;
  } catch (error) {
    if (error.code === 'CAPRI_SERVICE_STARTUP_TIMEOUT') timedOutGateways.set(rt.logPrefix, owner);
    throw error;
  }
}
