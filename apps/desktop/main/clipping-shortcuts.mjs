// SPDX-License-Identifier: GPL-3.0-only
export const defaultClippingShortcuts = Object.freeze({
  toggleReplay: '',
  saveClip: 'CommandOrControl+Alt+F10',
  toggleRecording: '',
  clips: Object.freeze([]),
});

const modifiers = new Map([
  ['commandorcontrol', 'CommandOrControl'],
  ['cmdorctrl', 'CommandOrControl'],
  ['command', 'Command'],
  ['cmd', 'Command'],
  ['control', 'Control'],
  ['ctrl', 'Control'],
  ['alt', 'Alt'],
  ['option', 'Alt'],
  ['shift', 'Shift'],
  ['super', 'Super'],
  ['meta', 'Super'],
  ['win', 'Super'],
]);
const modifierOrder = ['CommandOrControl', 'Command', 'Control', 'Alt', 'Shift', 'Super'];
const namedKeys = new Map(
  [
    'Plus',
    'Space',
    'Tab',
    'Backspace',
    'Delete',
    'Insert',
    'Return',
    'Escape',
    'Up',
    'Down',
    'Left',
    'Right',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    'PrintScreen',
    'VolumeUp',
    'VolumeDown',
    'VolumeMute',
    'MediaNextTrack',
    'MediaPreviousTrack',
    'MediaStop',
    'MediaPlayPause',
    'numadd',
    'numsub',
    'nummult',
    'numdiv',
    'numdec',
    ...Array.from({ length: 10 }, (_, n) => 'num' + n),
  ].map((key) => [key.toLowerCase(), key]),
);
namedKeys.set('enter', 'Return');
namedKeys.set('esc', 'Escape');

function platformModifier(key, platform) {
  if (key === 'CommandOrControl') return platform === 'darwin' ? 'Command' : 'Control';
  return key;
}

function accelerator(value, platform) {
  if (typeof value !== 'string' || value.length > 80) throw Error('shortcuts');
  if (!value.trim()) return { text: '', id: '' };
  const parts = value.split('+').map((part) => part.trim());
  const key = parts.pop();
  const functionKey = /^f([1-9]|1\d|2[0-4])$/i.test(key);
  const name =
    /^[a-z0-9!@#$%^&*(){}\[\]:;"'<>,.?/\\~`_=-]$/i.test(key) || functionKey
      ? key.toUpperCase()
      : namedKeys.get(key.toLowerCase());
  const selected = parts.map((part) => modifiers.get(part.toLowerCase()));
  const resolved = selected.map((modifier) => platformModifier(modifier, platform));
  if (
    !name ||
    selected.some((modifier) => !modifier) ||
    new Set(resolved).size !== resolved.length ||
    (!selected.length && !functionKey && !/^(?:Media|Volume|PrintScreen)/.test(name))
  )
    throw Error('shortcuts');
  const asText = (values) =>
    [...modifierOrder.filter((modifier) => values.includes(modifier)), name].join('+');
  return { text: asText(selected), id: asText(resolved) };
}

export function validateClippingShortcuts(value, platform = process.platform) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    !Object.keys(value).every((key) => Object.hasOwn(defaultClippingShortcuts, key)) ||
    !Array.isArray(value.clips) ||
    value.clips.length > 600
  )
    throw Error('shortcuts');
  const seen = new Set([accelerator('CommandOrControl+Shift+Space', platform).id]);
  function read(value) {
    const binding = accelerator(value, platform);
    if (binding.id && seen.has(binding.id)) throw Error('shortcuts');
    if (binding.id) seen.add(binding.id);
    return binding.text;
  }
  return {
    toggleReplay: read(value.toggleReplay),
    saveClip: read(value.saveClip),
    toggleRecording: read(value.toggleRecording),
    clips: value.clips.map((clip) => {
      if (!Number.isInteger(clip?.seconds) || clip.seconds < 1 || clip.seconds > 600)
        throw Error('shortcuts');
      const key = read(clip.accelerator);
      if (!key) throw Error('shortcuts');
      return { seconds: clip.seconds, accelerator: key };
    }),
  };
}
