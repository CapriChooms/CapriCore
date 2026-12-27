// SPDX-License-Identifier: GPL-3.0-only
import { spokenTitle } from './navigation.mjs';
import { browserSearchUrl } from '../browser-search-state.mjs';
import {
  applicationAliases,
  applicationNameKey,
  desktopTarget,
  namedDestination,
} from './desktop.mjs';
import { romanizeSteamTitle } from '../steam-library.mjs';
import { addressLabel, equivalentLabels } from './targets.mjs';
import { controlLabel } from './control-request.mjs';
import { maskLiterals, unquote, wholeLiteral } from './literals.mjs';
import { nativeAppNames } from '../known-applications.mjs';

// The model selects a capability, never an executable, URL, keystroke or
// element id. Resolve operands from this utterance only. Keep the original
// goal for the verified agent when a single action cannot represent it.
// Case conversion can change string length. Match against the original
// utterance and keep original offsets, including scripts without spaces.
const words = new Intl.Segmenter('und', { granularity: 'word' });
function wholeMatch(text, pattern) {
  let segments;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!wholeLiteral(text, start, end)) continue;
    segments ??= words.segment(text);
    if (segments.containing(start)?.index !== start) continue;
    if (end < text.length && segments.containing(end)?.index !== end) continue;
    // Keep an object boundary even through Unicode normalization. An
    // ellipsis expands to three full stops and becomes a clause separator.
    return { value: match[0], outside: text.slice(0, start) + ' \uFFFC ' + text.slice(end) };
  }
}
function operand(goal, value) {
  if (!value || value.length >= goal.length || /[\p{Cc}\p{Cf}]/u.test(value)) return;
  return wholeMatch(goal, new RegExp(RegExp.escape(value), 'giu'));
}
const literal = (goal, value) => operand(goal, value)?.value;

// Inspect the structure *outside* a complete operand. A conjunction in a
// button caption or search term need not introduce a second step. Mask only
// exact spans in the transcript, never a generated draft or an inferred task.
export function instructionOutsideOperands(goal, { intent, target, reply }) {
  if (intent === 'search' || intent === 'write') goal = operand(goal, reply)?.outside ?? goal;
  if (['search', 'write', 'draft', 'launch', 'activate'].includes(intent) && target)
    goal = operand(goal, unquote(target))?.outside ?? goal;
  return goal;
}

function spokenLabel(goal, target) {
  if (!target) return;
  const exact = literal(goal, unquote(target));
  if (exact) return exact;
  const label = controlLabel(target);
  if (label && label !== target) {
    const bare = literal(goal, label);
    if (bare) return bare;
  }
  const matches = equivalentLabels(label)
    .filter((alias) => alias.length > 1)
    .map((alias) => literal(goal, alias))
    .filter(Boolean);
  return matches.length === 1 ? matches[0] : undefined;
}
const fallback = { kind: 'task' };
const unsupported = { kind: 'notice', key: 'noAction' };
// ASR splits brand names and acronyms differently from the model. Accept
// only entire adjacent words with exactly the same letters and digits.
function joinedName(goal, target) {
  goal = maskLiterals(goal);
  if (!/^[\p{L}\d ]{3,80}$/u.test(target)) return;
  const expected = applicationNameKey(target);
  if (expected.length < 3) return;
  for (const word of goal.matchAll(/[\p{L}\d]+/gu)) {
    let value = '';
    const tail = goal.slice(word.index);
    for (const part of tail.matchAll(/ *[\p{L}\d]+/gu)) {
      if (part.index !== value.length) break;
      value += part[0];
      const actual = applicationNameKey(value);
      if (!expected.startsWith(actual)) break;
      if (actual === expected && value.length < goal.length) return target;
    }
  }
}
const sound = (word) => romanizeSteamTitle(word).replace(/c(?=[aou])/gu, 'k');
export function appQueries(name, applications) {
  const known = applications?.availableApps?.() ?? [];
  if (known.some((app) => app.name?.toLowerCase() === name.toLowerCase())) return [name];
  if (!/^[а-яё]{5,32}$/iu.test(name)) {
    if (!/^[\p{L}\d ]{3,80}$/u.test(name)) return [name];
    const key = applicationNameKey(name);
    const same = known.filter(
      (app) => app.launch && app.name && applicationNameKey(app.name) === key,
    );
    return same.length === 1 ? [name, same[0].name] : [name];
  }
  const candidates = [
    ...nativeAppNames,
    ...known.filter((app) => app.launch).map((app) => app.name),
  ];
  const matches = new Map();
  for (const candidate of candidates) {
    if (candidate && /^[a-z]+$/iu.test(candidate) && sound(candidate) === sound(name))
      matches.set(candidate.toLowerCase(), candidate);
  }
  return matches.size === 1 ? [...matches.values(), name] : [name];
}
// ASR and the controller can spell the same name in different alphabets.
// Accept equivalent whole names, never a partial or fuzzy executable match.
function spokenApp(goal, target) {
  if (!/^[a-z]{5,32}$/iu.test(target)) return;
  const words = goal.match(/[\p{L}\d]+/gu) ?? [];
  return words.find(
    (word) => /^[а-яё]+$/iu.test(word) && sound(word) === sound(target) && literal(goal, word),
  );
}
// A model may translate an app name. Resolve both sides through the same
// installed aliases, requiring a complete name in the owner's own words.
function spokenAlias(goal, target) {
  for (const alias of applicationAliases(target)) {
    const name = literal(goal, alias);
    if (name) return name;
  }
}
const sites = {
  youtube: /you\s?tube|yt|ютью?б\p{L}*|ютуб\p{L}*/giu,
  google: /google|гугл\p{L}*/giu,
};

const searchServices = (text) =>
  text ? Object.keys(sites).filter((key) => wholeMatch(text, sites[key])) : [];
export function searchService(text) {
  const found = searchServices(text);
  return found.length === 1 ? found[0] : null;
}

// An invented target must not be repaired into a different action. With
// a valid target only a verbatim operand from this utterance is usable.
export function spokenEntry(goal, { intent, target, reply }) {
  const entry = operand(goal, reply);
  if (intent === 'search') {
    const services = searchServices(goal);
    // A real topic but no named service needs the original task. Do not
    // inherit a provider guessed by the interpreter as an explicit URL.
    if (!services.length && entry) return { value: entry.value, site: null };
    const site = searchService(target);
    if (!site || services.length !== 1 || services[0] !== site) return null;
    return { site, value: entry && searchService(entry.outside) === site ? entry.value : null };
  }
  if (intent === 'write') {
    const field = entry && spokenLabel(entry.outside, target);
    if (!field && !spokenLabel(goal, target)) return null;
    return { field, value: field ? entry.value : null };
  }
  return null;
}

export function modelAction(goal, { intent, target, reply }) {
  switch (intent) {
    case 'selectTitle': {
      const title = literal(goal, target);
      const name = title && spokenTitle(title);
      return name ? { kind: 'navigation', steps: [{ kind: 'tab', name }] } : fallback;
    }
    case 'back':
    case 'forward':
    case 'reload':
      return { kind: intent };
    case 'launch': {
      const translated = spokenApp(goal, target);
      const name =
        literal(goal, target) ??
        (translated && target) ??
        joinedName(goal, target) ??
        spokenAlias(goal, target);
      // When the model supplies an unrelated app, only the owner's
      // complete, single noun can be used for a catalog-only lookup.
      if (!name) {
        const label =
          /^(?:open|launch|start|запусти|открой) (?:the |my |мне )?([\p{L}\d]{3,48})[.!]?$/iu.exec(
            goal.trim(),
          )?.[1];
        return label ? { kind: 'destination', destination: { queries: [label] } } : unsupported;
      }
      if (
        /[\\/:@=]|(?:^|\s)--?\w/u.test(goal) ||
        !/^[\p{L}\p{N}][\p{L}\p{N} +#.-]{0,78}[\p{L}\p{N}+#]$/u.test(name)
      )
        return unsupported;
      // Matching a single word is insufficient when the owner's full
      // destination is available. Preserve any section, edition or extra
      // qualifier for the task agent, which sees the original request.
      const label = desktopTarget(goal)?.label;
      if (
        label &&
        ![name, translated, ...applicationAliases(name)].some(
          (candidate) =>
            candidate && applicationNameKey(candidate) === applicationNameKey(unquote(label)),
        )
      )
        return fallback;
      const destination = namedDestination(name);
      return destination
        ? { kind: 'destination', destination }
        : { kind: 'task', applicationName: name };
    }
    case 'search': {
      const query = spokenEntry(goal, { intent, target, reply });
      if (!query?.site || !query.value) return fallback;
      return {
        kind: 'destination',
        destination: { url: browserSearchUrl(query.value, query.site) },
      };
    }
    case 'activate': {
      // Ground translated captions in the owner's own words, even if the
      // interpreter returned the UI language instead of the speech language.
      const label = spokenLabel(goal, target);
      return label ? { kind: 'invoke', label, review: true, semantic: true } : unsupported;
    }
    case 'write':
    case 'draft': {
      const entry =
        intent === 'draft'
          ? { value: reply, field: spokenLabel(goal, target) }
          : spokenEntry(goal, { intent, target, reply });
      // A generated draft is only a preview. The exact field, page and
      // value must be confirmed. No Enter, submission or follow-up step.
      if (!entry?.value || entry.value === goal || /[\p{Cc}\p{Cf}]/u.test(entry.value))
        return unsupported;
      const field = entry.field;
      if (!field) return unsupported;
      const label = addressLabel(field) ? 'address bar' : field;
      const text = entry.value;
      return {
        kind: 'set',
        label,
        text,
        review: true,
        semantic: true,
        ...(intent === 'draft' && { draft: true }),
      };
    }
  }
}
