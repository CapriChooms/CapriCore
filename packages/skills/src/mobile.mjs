// SPDX-License-Identifier: GPL-3.0-only
import { isRecord, noInput, SKILL_API_VERSION } from '../../skill-sdk/src/index.mjs';

export const permissions = Object.freeze([
  'history',
  'memory',
  'settings',
  'voice',
  'actions',
  'inference',
  'clockAlerts',
]);
const problems = ['mobile-route', 'mobile-start'];

const validGrants = (value) =>
  Array.isArray(value) &&
  value.length <= permissions.length &&
  new Set(value).size === value.length &&
  Array.from(value).every((key) => permissions.includes(key));

export function grantsFor(value) {
  if (!validGrants(value)) throw Error('Invalid sharing options');
  return Object.freeze([...value]);
}

const validStart = (value) =>
  isRecord(value) &&
  Object.keys(value).length === 2 &&
  value.network === 'relay' &&
  validGrants(value.grants);
const validStatus = (value) =>
  isRecord(value) &&
  Object.keys(value).every((key) =>
    ['active', 'opening', 'paired', 'network', 'grants', 'problem'].includes(key),
  ) &&
  [value.active, value.opening, value.paired].every((flag) => typeof flag === 'boolean') &&
  !(value.active && value.opening) &&
  (!value.paired || value.active) &&
  validGrants(value.grants) &&
  (value.active || value.opening
    ? value.network === 'relay'
    : value.network === undefined && !value.grants.length) &&
  (value.problem === undefined || problems.includes(value.problem));

const sources = ['host', 'settings'];

export const mobileSkill = {
  manifest: {
    id: 'capri.mobile',
    version: '1.0.0',
    apiVersion: SKILL_API_VERSION,
    requires: ['open', 'clearGuests'],
    commands: {
      start: { input: validStart, output: validStatus, sources },
      snapshot: { input: noInput, output: validStatus, sources },
      stop: { input: noInput, output: validStatus, sources },
    },
    events: { changed: validStatus },
    ui: { sectionId: 'mobile', labelKey: 'Mobile connection' },
  },
  create({ ports, emit }) {
    // The host handle holds a private invitation. Only expose display state to clients.
    let session;
    const snapshot = () => ({
      active: Boolean(session?.host),
      opening: Boolean(session && !session.host),
      paired: session?.host?.paired === true,
      ...(session ? { network: session.network } : {}),
      grants: session?.grants ?? [],
    });
    function stop(selected = session) {
      if (!selected || selected !== session) return snapshot();
      session = undefined;
      selected.parent.removeEventListener('abort', selected.stop);
      selected.controller.abort();
      try {
        selected.host?.close();
      } finally {
        ports.clearGuests();
        emit('changed', snapshot());
      }
      return snapshot();
    }
    async function start({ network, grants }, { signal: parent }) {
      if (session) return snapshot();
      const selected = {
        network,
        grants: grantsFor(grants),
        parent,
        controller: new AbortController(),
        stop: () => stop(selected),
      };
      session = selected;
      parent.addEventListener('abort', selected.stop, { once: true });
      const current = () => session === selected && selected.host?.paired === true;
      const changed = () => {
        if (session === selected) emit('changed', snapshot());
      };
      changed();
      if (session !== selected) return snapshot();
      try {
        const host = await ports.open({
          network,
          grants: selected.grants,
          signal: selected.controller.signal,
          current,
          onClose: selected.stop,
          onChange: changed,
        });
        // A slow network setup may finish after another pairing started.
        if (session !== selected) host?.close();
        else if (!host) stop(selected);
        else {
          selected.host = host;
          changed();
        }
        return snapshot();
      } catch (error) {
        if (session !== selected) return snapshot();
        stop(selected);
        return {
          ...snapshot(),
          problem: problems.includes(error?.message) ? error.message : 'mobile-start',
        };
      }
    }
    return {
      invoke(command, input, operation) {
        if (command === 'start') return start(input, operation);
        if (command === 'stop') return stop();
        return snapshot();
      },
      dispose: () => stop(),
    };
  },
};
