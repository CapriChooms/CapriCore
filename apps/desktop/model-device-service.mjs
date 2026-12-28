// SPDX-License-Identifier: GPL-3.0-only
import {
  readModelDevices,
  saveModelDevices,
} from '../../packages/runtime/src/model-device-settings.mjs';
import {
  probeLanguageDevices,
  migrateLanguageDevice,
  probeVoiceDevices,
  resolveModelDevice,
} from '../../packages/runtime/src/hardware/model-devices.mjs';
import { probeHardware } from '../../packages/runtime/src/hardware/probe.mjs';
import { installedBreezeTts } from '../../packages/installer/src/breeze-tts-install.mjs';
import { probeBreezeDevices, readBreezeDevice, saveBreezeDevice } from './breeze-devices.mjs';
import {
  compatibleVoiceDevice,
  selectedJohnnyVoiceModel,
  selectedVoiceModel,
  voiceRuntimes,
} from './voice-catalog-service.mjs';
import { createHash } from 'node:crypto';

const basic = () => [
  { id: 'auto', name: 'Automatic', available: true },
  { id: 'cpu', name: 'CPU', available: true },
];
const normalize = (name) =>
  name
    .replace(/^(?:NVIDIA|AMD)\s+/i, '')
    .replace(/\((?:TM|R)\)|[®™]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
export class ModelDeviceService {
  constructor({
    root,
    ollama,
    config = {},
    hardware = probeHardware,
    languageProbe = probeLanguageDevices,
    voiceProbe = probeVoiceDevices,
    breezeProbe = probeBreezeDevices,
    breezeInstalled = installedBreezeTts,
    npuSetup,
  }) {
    Object.assign(this, {
      root,
      ollama,
      config,
      hardware,
      languageProbe,
      voiceProbe,
      breezeProbe,
      breezeInstalled,
      npuSetup,
    });
  }
  current() {
    return readModelDevices(this.root, {
      language: this.config.acceleration === 'cpu' ? 'cpu' : 'auto',
    });
  }
  currentBreeze(current = this.current()) {
    return readBreezeDevice(this.root, current.voice);
  }
  async refresh(language = 'en', characterId = 'capri') {
    const key = `${characterId}:${language}`;
    if (this.pending) {
      if (this.pendingKey === key) return this.pending;
      await this.pending.catch(() => {});
      return this.refresh(language, characterId);
    }
    this.pendingKey = key;
    this.pending = this.inspect(language, characterId).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  async inspect(language, characterId) {
    // Device discovery is independent of voice readiness. Missing/incompatible
    // voice selections must not prevent choosing a language-model device.
    let model,
      runtimes = [];
    try {
      if (characterId === 'johnny') model = selectedJohnnyVoiceModel(this.root, language);
      else if (characterId === 'capri') model = selectedVoiceModel(this.root, language);
      if (model)
        runtimes = voiceRuntimes(this.root, model).filter(({ backend }) => backend !== 'cpu');
    } catch {
      /* CPU/Automatic remain selectable; unsupported voice GPUs stay marked. */
    }
    const qwen = model?.backend === 'qwen3-tts';
    const breeze = model?.backend === 'breeze-tts';
    const voiceInventory = breeze
      ? Promise.resolve().then(() =>
          this.breezeInstalled(this.root) ? this.breezeProbe(this.root) : [],
        )
      : Promise.allSettled(
          runtimes.map(({ python, env }) =>
            Promise.resolve().then(() => this.voiceProbe(this.root, python, { env, qwen })),
          ),
        ).then((values) =>
          values.flatMap((value) => (value.status === 'fulfilled' ? value.value : [])),
        );
    const inventories = await Promise.allSettled([
      Promise.resolve().then(() => this.languageProbe(this.ollama)),
      voiceInventory,
      Promise.resolve().then(() => this.hardware()),
      Promise.resolve().then(() => this.npuSetup?.options() ?? []),
    ]);
    const [llm, voice, hardware, npu] = inventories.map((result, index) =>
      result.status === 'fulfilled' ? result.value : index === 2 ? { gpus: [] } : [],
    );
    const canInstallCuda =
      qwen &&
      hardware.platform === 'win32' &&
      hardware.arch === 'x64' &&
      !runtimes.some(({ backend }) => backend === 'cuda');
    const cudaNames =
      hardware.cudaDeviceNames ??
      (hardware.gpus ?? []).filter(({ cudaCandidate }) => cudaCandidate).map(({ name }) => name);
    const complete = (devices, role) => [
      ...basic(),
      ...devices,
      ...(hardware.gpus ?? [])
        .filter(
          (gpu, index, list) =>
            !devices.some((device) => normalize(device.name) === normalize(gpu.name)) &&
            list.findIndex((row) => normalize(row.name) === normalize(gpu.name)) === index,
        )
        .map((gpu) => {
          const name = normalize(gpu.name);
          const voiceSetup =
            role === 'voice' &&
            canInstallCuda &&
            cudaNames.filter((candidate) => normalize(candidate) === name).length === 1;
          const digest = createHash('sha256')
            .update(voiceSetup ? name : gpu.name)
            .digest('hex')
            .slice(0, 16);
          return {
            id: (voiceSetup ? 'setup-cuda:' : 'unavailable:') + digest,
            name: gpu.name,
            available: false,
            ...(voiceSetup ? { backend: 'cuda', voiceSetup: 'cuda' } : {}),
            reason: voiceSetup
              ? 'CapriCore will install NVIDIA acceleration in the background.'
              : role === 'voice'
                ? 'This GPU is not available in the installed voice runtime.'
                : 'This GPU is not available in the installed language model runtime.',
          };
        }),
    ];
    const current = this.current();
    return (this.value = {
      current: breeze ? { ...current, voice: this.currentBreeze(current) } : current,
      voiceModel: model?.id ?? null,
      voiceBackend: model?.backend ?? null,
      voiceFallback: Boolean(
        model && compatibleVoiceDevice(this.root, model, current.voice) !== current.voice,
      ),
      options: {
        language: [...complete(migrateLanguageDevice(current.language, llm), 'language'), ...npu],
        voice: complete(voice, 'voice'),
      },
    });
  }
  async validate(value, language = 'en', characterId = 'capri') {
    const roles = Object.keys(value ?? {});
    if (!roles.length || roles.some((key) => !['language', 'voice'].includes(key)))
      throw Error('Invalid model device selection.');
    // Recheck at the moment of saving: hot-unplugged/stale choices cannot be committed.
    const catalog = await this.refresh(language, characterId);
    let voiceSetup;
    for (const role of roles) {
      const options = catalog.options[role];
      const preparing =
        role === 'voice' && options.find(({ id, voiceSetup }) => id === value[role] && voiceSetup);
      if (preparing) {
        voiceSetup = {
          backend: preparing.voiceSetup,
          modelId: catalog.voiceModel,
          language,
          name: preparing.name,
        };
        continue;
      }
      const npu = options.find(({ id, npuSetup }) => id === value[role] && npuSetup);
      if (npu && !npu.available) throw new Error(npu.reason);
      resolveModelDevice(value[role], options);
    }
    const current = this.current();
    const selected = {
      language: value.language ?? current.language,
      voice: voiceSetup ? current.voice : (value.voice ?? current.voice),
    };
    if (voiceSetup) return { ...selected, voiceSetup };
    if (catalog.voiceBackend === 'breeze-tts' && Object.hasOwn(value, 'voice'))
      return { ...selected, voice: current.voice, breezeVoice: value.voice };
    return selected;
  }
  async resolveVoiceSetup({ backend, modelId, language, name }, characterId) {
    await this.pending?.catch(() => {});
    const catalog = await this.refresh(language, characterId);
    const matches = catalog.options.voice.filter(
      (device) => device.backend === backend && normalize(device.name) === normalize(name),
    );
    if (catalog.voiceModel !== modelId || matches.length !== 1 || !matches[0].available)
      throw new Error(
        'The selected GPU is unavailable or its device order changed. Choose an available device in Language model settings.',
      );
    return matches[0].id;
  }
  save({ breezeVoice, ...shared }) {
    const restoreShared = saveModelDevices(this.root, shared);
    if (breezeVoice === undefined) return restoreShared;
    let restoreBreeze;
    try {
      restoreBreeze = saveBreezeDevice(this.root, breezeVoice);
    } catch (error) {
      restoreShared();
      throw error;
    }
    return () => {
      try {
        restoreBreeze();
      } finally {
        restoreShared();
      }
    };
  }
}
