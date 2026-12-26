import { findWakePhrase } from './wake-phrase.mjs';

export const CLIP_SAVED_REPLY = 'Clipped it.';

/** Deliberate commands only; questions, quotations and negations stay ordinary conversation. */
export function clipIntent(value, address) {
  if (typeof value !== 'string' || value.length > 200 || /["“”«»`]/u.test(value)) return false;
  const wake = findWakePhrase(value, false, address);
  if (wake && value.slice(0, wake.start).trim()) return false;
  const text = (wake?.body ?? value)
    .trim()
    .replace(/[.!?,;:]+$/u, '')
    .trim();
  const command = text
    .toLowerCase()
    .replace(/^(?:please|пожалуйста)[, ]+/u, '')
    .replace(/[, ]+(?:please|пожалуйста)$/u, '');
  if (
    /^(?:clip\s+(?:that|this|it)|(?:save|make)\s+(?:(?:a|the|this)\s+)?clip|(?:сделай|сохрани|запиши)\s+(?:этот\s+)?клип|(?:за)?клипни(?:\s+это)?|guarda (?:un |el )?clip|speichere (?:den )?clip|enregistre (?:le )?clip)$/u.test(
      command,
    )
  )
    return 'video';
  return /^(?:(?:take|save)\s+(?:a\s+)?(?:screenshot|screen\s+shot)|(?:сделай|сохрани)\s+(?:скрин(?:шот)?|снимок экрана))$/u.test(
    command,
  )
    ? 'screenshot'
    : false;
}

export function isClipCommand(value, address) {
  return Boolean(clipIntent(value, address));
}
