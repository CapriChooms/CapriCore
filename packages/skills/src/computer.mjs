// SPDX-License-Identifier: GPL-3.0-only
import { isRecord, noInput, SKILL_API_VERSION } from '../../skill-sdk/src/index.mjs';
import { REASONING_BUDGETS } from './settings-catalog.mjs';

const boolean = (value) => typeof value === 'boolean';
const accessState = (value) => isRecord(value) && boolean(value.enabled);
const taskState = (value) => isRecord(value) && boolean(value.active);
const taskResult = (value) =>
  isRecord(value) && boolean(value.ok) && typeof value.status === 'string';
const ticket = (value) =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);
// Window handles, UI Automation IDs, keystrokes and voice transcripts from
// other clients cannot cross the local Settings boundary.
function realtimeInput(value) {
  if (!isRecord(value)) return false;
  const keys = (...allowed) =>
    Object.keys(value).every((key) => key === 'op' || allowed.includes(key));
  switch (value.op) {
    case 'status':
    case 'desktop':
    case 'windows':
      return keys();
    case 'start':
      return (
        keys('windowId', 'mode', 'voice', 'useModel') &&
        ticket(value.windowId) &&
        ['background', 'guide', 'live'].includes(value.mode) &&
        boolean(value.voice) &&
        boolean(value.useModel)
      );
    case 'command':
      return (
        keys('sessionId', 'text') &&
        ticket(value.sessionId) &&
        typeof value.text === 'string' &&
        value.text.trim().length > 0 &&
        value.text.length <= 8000 &&
        !/[\p{Cc}\p{Cf}]/u.test(value.text)
      );
    case 'pause':
    case 'resume':
    case 'stop':
      return keys('sessionId') && ticket(value.sessionId);
    case 'confirm':
    case 'cancel':
      return keys('sessionId', 'id') && ticket(value.sessionId) && ticket(value.id);
    default:
      return false;
  }
}
const taskInput = (value) =>
  isRecord(value) &&
  Object.keys(value).every((key) =>
    ['goal', 'previousTask', 'ownerRequestedCall', 'planningEffort', 'legacy'].includes(key),
  ) &&
  (value.legacy === undefined || boolean(value.legacy)) &&
  typeof value.goal === 'string' &&
  value.goal.trim().length > 0 &&
  value.goal.length <= 8000 &&
  !value.goal.includes('\0') &&
  (value.previousTask === undefined || isRecord(value.previousTask)) &&
  (value.ownerRequestedCall === undefined || boolean(value.ownerRequestedCall)) &&
  (value.planningEffort === undefined ||
    (typeof value.planningEffort === 'string' &&
      Object.hasOwn(REASONING_BUDGETS, value.planningEffort)));

export const computerSkill = {
  manifest: {
    id: 'capri.computer',
    apiVersion: SKILL_API_VERSION,
    version: '1.1.0',
    requires: ['access', 'requests', 'agent', 'isApplicationAccessEnabled', 'realtime'],
    ui: { sectionId: 'computer', labelKey: 'Computer control' },
    commands: {
      accessStatus: {
        input: noInput,
        output: accessState,
        sources: ['host', 'companion', 'settings'],
      },
      setAccess: { input: boolean, output: accessState, sources: ['companion', 'settings'] },
      requestAccess: { input: boolean, output: accessState, sources: ['tool'] },
      run: { input: taskInput, output: taskResult, sources: ['tool'] },
      realtime: { input: realtimeInput, output: taskState, sources: ['settings'] },
      status: { input: noInput, output: taskState, sources: ['host', 'companion', 'settings'] },
      diagnostics: { input: noInput, output: taskState, sources: ['host'] },
    },
  },
  create({ ports: { access, requests, agent, isApplicationAccessEnabled, realtime } }) {
    const commands = {
      accessStatus: () => ({ ...access.snapshot(), paused: !isApplicationAccessEnabled() }),
      setAccess: (enabled, signal) => access.configure(enabled, { signal }),
      requestAccess: (enabled, signal) => requests.configure(enabled, { signal }),
      realtime: (input, signal) => realtime.invoke(input, signal),
      run: ({ goal, previousTask, ownerRequestedCall, planningEffort, legacy }, signal) =>
        requests.execute(goal, {
          signal,
          ...(legacy && { legacy: true }),
          previousTask,
          ownerRequestedCall,
          planningEffort,
        }),
      status: () => agent.snapshot(),
      diagnostics: () => agent.diagnostics(),
    };
    return {
      invoke: (command, input, { signal }) => commands[command](input, signal),
    };
  },
};
