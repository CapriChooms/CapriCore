// SPDX-License-Identifier: GPL-3.0-only
import voiceRuntime from '../../../../config/voice-runtime.json' with { type: 'json' };

const { minimumBuild, models } = voiceRuntime.amdWindows;
const supportedModels = new Set(models.map((model) => model.replace(/\s+/g, '').toUpperCase()));
const amdModel = (name) =>
  String(name ?? '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/^(?:AMD)?(?:RADEON(?:\(TM\)|[®™])?)?/, '');
const currentWindows = (hardware) =>
  hardware.platform === 'win32' && Number(String(hardware.osRelease).split('.')[2]) >= minimumBuild;
const supportedRadeon = (hardware) =>
  hardware.gpus?.some((gpu) => supportedModels.has(amdModel(gpu.name))) === true;

export const SPEECH_GPU_UNSUPPORTED =
  'Voice needs NVIDIA CUDA or a supported AMD ROCm GPU on Windows 11 (experimental). This PC can still use text replies and microphone recognition. Integrated graphics and Intel voice acceleration are not supported.';
export const SPEECH_ROCM_GPU_UNSUPPORTED =
  'Capri’s ROCm voice runtime requires a compatible Radeon GPU. Choose a CPU voice model or Voice API.';
export const SPEECH_ROCM_WINDOWS_UNSUPPORTED =
  'ROCm voice acceleration on this Radeon requires Windows 11. Choose a CPU voice model or Voice API.';

export function voiceRocmSupported(hardware) {
  return currentWindows(hardware) && supportedRadeon(hardware);
}

export function windowsVoiceBackend(hardware) {
  if (hardware.gpus?.some((gpu) => /nvidia/i.test(gpu.vendor ?? gpu.name ?? ''))) return 'cuda';
  if (voiceRocmSupported(hardware)) return 'rocm';
  return null;
}

export function windowsVoiceGpuError(hardware) {
  if (windowsVoiceBackend(hardware)) return null;
  if (
    hardware.platform === 'win32' &&
    hardware.gpus?.some(({ vendor, name }) => vendor === 'amd' || /\b(?:amd|radeon)\b/i.test(name))
  ) {
    return supportedRadeon(hardware)
      ? Object.assign(new Error(SPEECH_ROCM_WINDOWS_UNSUPPORTED), {
          code: 'CAPRI_VOICE_ROCM_WINDOWS_UNSUPPORTED',
        })
      : Object.assign(new Error(SPEECH_ROCM_GPU_UNSUPPORTED), {
          code: 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
        });
  }
  return Object.assign(new Error(SPEECH_GPU_UNSUPPORTED), { code: 'CAPRI_VOICE_GPU_UNSUPPORTED' });
}
