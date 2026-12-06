// SPDX-License-Identifier: GPL-3.0-only
const steps = [
  {
    id: 'overview',
    target: '#portrait-panel',
    fallbackTarget: '#avatar-viewport, #handle',
    title: 'Hey, I’m {character}',
    description:
      'This is my main window. The portrait shows what I’m doing. The toolbar has the model switcher and window controls.',
  },
  {
    id: 'type',
    target: '.composer',
    fallbackTarget: '#input-dock',
    title: 'Send me a message',
    description:
      'Type a message and press Enter or click the send arrow. Shift+Enter starts a new line.',
  },
  {
    id: 'voice',
    target: '#input-microphone',
    fallbackTarget: '#microphone-toggle, .composer',
    title: 'Talk to me',
    description:
      'Enable Voice input, then click the mic beside the send arrow. With the toolbar mic on, say “Hey, {name}” to start listening.',
  },
  {
    id: 'replies',
    target: '#history-toggle',
    fallbackTarget: '#subtitle-stage, #handle',
    title: 'Find my replies',
    description:
      'My latest reply appears in a bubble by the portrait. Open the conversation history to read past messages or use the speaker to hear replies.',
  },
  {
    id: 'settings',
    target: '#settings-open',
    fallbackTarget: '#quick-actions',
    section: 'general',
    title: 'Make me yours',
    description:
      'The gear opens Settings. Use “?” for a tour of the current tab or “i” for help with a particular control.',
    actionLabel: 'Open Settings',
  },
  {
    id: 'models',
    target: '#inference-picker',
    fallbackTarget: '#inference-label, #handle',
    panel: 'inference',
    title: 'See which model I’m using',
    description:
      'Open the model switcher to see which model is active and switch between a local model and your saved API connections.',
  },
  {
    id: 'local',
    target: '#inference-picker [data-settings="models"]',
    fallbackTarget: '#inference-label, #handle',
    panel: 'inference',
    section: 'models',
    title: 'Run a model on this computer',
    description:
      'Pick a language model that suits your hardware and select Use local model. Missing model files will download automatically.',
    actionLabel: 'Language model',
  },
  {
    id: 'api',
    target: '#inference-picker [data-settings="api"]',
    fallbackTarget: '#inference-label, #handle',
    panel: 'inference',
    section: 'api',
    title: 'Connect an API provider',
    description:
      'Add an API connection with your provider, model ID and API key. Save and select Use connection to send chat requests to that provider.',
    actionLabel: 'API connections',
  },
  {
    id: 'characters',
    target: '#settings-open',
    fallbackTarget: '#quick-actions',
    section: 'characters',
    title: 'Switch characters',
    description:
      'Open Characters to choose who appears and speaks. Each character keeps a separate conversation history and memories.',
    actionLabel: 'Characters',
  },
];

const labels = {
  kicker: 'CapriCore // Guide',
  beginnerTitle: 'Getting started',
  beginnerDescription:
    'Meet your character, learn how to talk to them and choose a language model.',
  close: 'Close guide',
  back: 'Back',
  next: 'Next',
  skip: 'Skip step',
  finish: 'Finish',
  statusUnavailable: 'Could not open Settings. You can still use the gear.',
};
const counter = 'Step {current} of {total}';

// Voice input needs a recognizer that only the Windows installer provides.
export function guideContent(
  text,
  character = 'Capri',
  name = character,
  { voiceInput = true } = {},
) {
  return {
    ...Object.fromEntries(Object.entries(labels).map(([field, source]) => [field, text(source)])),
    stepLabel: (current, total) => text(counter, { current, total }),
    steps: steps
      .filter((step) => voiceInput || step.id !== 'voice')
      .map((step) => ({
        ...step,
        title: text(step.title, { character }),
        description: text(step.description, { name }),
        actionLabel: step.actionLabel && text(step.actionLabel),
      })),
  };
}
