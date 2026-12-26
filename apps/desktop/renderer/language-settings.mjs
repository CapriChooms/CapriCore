import { INTERFACE_LOCALES } from './interface-translations.mjs';
export {
  INTERFACE_LOCALES,
  InterfaceLanguage,
  uiText,
  displayLanguage,
} from './interface-translations.mjs';
import catalog from '../../shared/languages.json' with { type: 'json' };

export const LINUX_VOICE_SETUP =
  'For local spoken replies on Linux, install eSpeak NG with your package manager, then select System voice · eSpeak NG in Voice models. You can also use Voice API.';
export const NON_WINDOWS_SPEECH_SETUP =
  'The automatic installer for Capri voices and microphone models is available on Windows. For spoken replies on this platform, use Voice API.';
export const NATIVE_RECOGNITION_SETUP =
  'Automatic installation of microphone models is available on Windows.';
export const canRecoverVoiceOnCpu = (code) =>
  [
    'CAPRI_VOICE_GPU_UNSUPPORTED',
    'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
    'CAPRI_VOICE_ROCM_WINDOWS_UNSUPPORTED',
  ].includes(code);

const recognitionInstallStages = {
  checking: 'Checking speech components…',
  python: 'Preparing speech installer…',
  recognition: 'Installing recognition and its models…',
  runtime: 'Preparing speech recognition…',
  dependencies: 'Installing recognition and its models…',
  'runtime-download': 'Downloading…',
  'runtime-install': 'Installing…',
  'weights-download': 'Downloading model…',
  verify: 'Checking model files…',
};

const recognitionModelNames = {
  'cohere-transcribe-2.0': 'Cohere Transcribe 2 (2B)',
  'cohere-transcribe-2.0-nano': 'Cohere Transcribe 2 Nano',
  'parakeet-tdt-0.6b-v2': 'Parakeet TDT 0.6B v2',
};

export function recognitionInstallStatus(
  { selection, recognitionStage, stage, currentFile },
  ui,
  modelName,
) {
  const step = recognitionStage ?? stage;
  const runtime = step === 'runtime-download' || step === 'runtime-install';
  const name = modelName ?? recognitionModelNames[selection?.recognitionModel];
  return [
    ui.text(recognitionInstallStages[step] ?? 'Installing the speech recognition model…'),
    runtime ? 'PyTorch' : name && ui.text(name),
    currentFile && currentFile !== 'PyTorch' ? currentFile : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function speechInstallProgress(progress, locale) {
  const { received, total, unit } = progress ?? {};
  if (!Number.isFinite(received) || received < 0 || !Number.isFinite(total) || total <= 0)
    return null;
  const transferred = Math.min(received, total);
  const value = transferred / total;
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  let text = percent.format(Math.floor((transferred * 100) / total) / 100);
  if (unit === 'bytes') {
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    const size = (bytes) =>
      bytes >= 1024 ** 3
        ? `${format.format(bytes / 1024 ** 3)} GiB`
        : `${format.format(bytes / 1024 ** 2)} MiB`;
    text += ` · ${size(transferred)} / ${size(total)}`;
  }
  return { value, text };
}

export const LANGUAGE_DEFAULTS = Object.freeze({
  interface: 'en',
  conversation: 'en',
  customConversation: '',
  recognition: 'follow',
  speech: 'follow',
  autoDetect: false,
});
export const LANGUAGE_PACKS = Object.freeze(
  catalog.map((item) =>
    Object.freeze({
      ...item,
      interfaceReady: INTERFACE_LOCALES.some((locale) => locale.id === item.id),
      conversationReady: true,
      recognitionReady: true,
      speechReady: item.speech,
    }),
  ),
);
export const languageName = (id) =>
  LANGUAGE_PACKS.find((item) => item.id === id)?.name ??
  (id === 'auto' ? 'automatically detected language' : id);
export function resolveLanguages(value) {
  const recognition =
    value.autoDetect || value.recognition === 'auto'
      ? 'auto'
      : value.recognition === 'follow'
        ? value.conversation === 'custom'
          ? 'auto'
          : value.conversation
        : value.recognition;
  const speech =
    value.speech === 'follow'
      ? LANGUAGE_PACKS.find((p) => p.id === value.conversation)?.speechReady
        ? value.conversation
        : 'off'
      : value.speech;
  return { ...value, recognition, speech };
}
export function validateLanguages(value) {
  if (
    !value ||
    !INTERFACE_LOCALES.some((p) => p.id === value.interface) ||
    typeof value.autoDetect !== 'boolean'
  )
    throw new Error('Invalid interface language');
  const customConversation = value.customConversation ?? '';
  if (
    typeof customConversation !== 'string' ||
    customConversation.length > 60 ||
    (customConversation && !/^[\p{L}\p{M} ()'-]+$/u.test(customConversation))
  )
    throw new Error('Enter a language name, without instructions or formatting.');
  if (value.conversation !== 'custom' && !LANGUAGE_PACKS.some((p) => p.id === value.conversation))
    throw new Error('Unknown conversation language');
  if (value.conversation === 'custom' && !customConversation.trim())
    throw new Error('Enter the conversation language name.');
  if (
    !['follow', 'auto', 'auto-europe', 'off', ...LANGUAGE_PACKS.map((p) => p.id)].includes(
      value.recognition,
    )
  )
    throw new Error('Unknown recognition language');
  if (
    !['follow', 'off', ...LANGUAGE_PACKS.filter((p) => p.speechReady).map((p) => p.id)].includes(
      value.speech,
    )
  )
    throw new Error('No voice model for this language.');
  const spoken = resolveLanguages(value).speech;
  if (spoken !== 'off' && spoken !== value.conversation)
    throw new Error(
      'Choose a voice matching the conversation language, or Use conversation language.',
    );
  const recognition = value.autoDetect ? 'auto' : value.recognition;
  return {
    interface: value.interface,
    conversation: value.conversation,
    customConversation: customConversation.trim(),
    recognition,
    speech: value.speech,
    autoDetect: recognition === 'auto',
  };
}

/** UI-only changes do not alter any model, capture or dialogue preference. */
export function languageBehaviorChanged(previous, next) {
  return ['conversation', 'customConversation', 'recognition', 'speech', 'autoDetect'].some(
    (key) => (previous[key] ?? LANGUAGE_DEFAULTS[key]) !== (next[key] ?? LANGUAGE_DEFAULTS[key]),
  );
}
