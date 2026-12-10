// SPDX-License-Identifier: GPL-3.0-only
const steps = [
  {
    id: 'overview',
    target: '#portrait-panel',
    fallbackTarget: '#avatar-viewport, #handle',
    title: 'Hey, I’m {character}',
    description:
      'This is my main window. The label above the portrait shows whether I’m ready, listening or replying. Use the toolbar to open Settings and switch models.',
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
      'In Voice input, install a speech recognition model and choose your microphone. Click the mic beside the send arrow to speak now. With the toolbar mic on, you can also say “Hey, {name}”.',
  },
  {
    id: 'replies',
    target: '#history-toggle',
    fallbackTarget: '#subtitle-stage, #handle',
    title: 'Find my replies',
    description:
      'My latest reply appears in a bubble by the portrait. Open Conversation history to read past messages. With Spoken replies set up, you can use the speaker in the bubble to hear a reply again.',
  },
  {
    id: 'settings',
    target: '#settings-open',
    fallbackTarget: '#quick-actions',
    section: 'general',
    title: 'Make me yours',
    description:
      'Click the gear to open Settings. Click “?” for help with the whole tab or “i” beside a setting to learn what it does.',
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
      'In Language model, start with a smaller model if memory is limited. Select Use local model to download any missing files and switch to it. Once downloaded, a local model can answer without the internet.',
    actionLabel: 'Language model',
  },
  {
    id: 'api',
    target: '#inference-picker [data-settings="api"]',
    fallbackTarget: '#inference-label, #handle',
    panel: 'inference',
    section: 'api',
    title: 'Connect to a model service',
    description:
      'An API connection sends your messages to a service that runs the model. Enter the server address and the exact model ID. Add a key if the service requires one, then save, test and select Use connection.',
    actionLabel: 'API connections',
  },
  {
    id: 'characters',
    target: '#settings-open',
    fallbackTarget: '#quick-actions',
    section: 'characters',
    title: 'Switch characters',
    description:
      'Open Characters and select who you want to talk with. If the character is missing, choose Install and enable. Characters have separate chat histories, saved memories and voice settings.',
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
