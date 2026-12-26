// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';

export const signature = (view) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        window: view.window,
        scene: view.scene,
        steamLibrary: view.steamLibrary,
        steamListKey: view.steamListKey,
        targets: view.targets?.map(({ targetId, ...value }) => value),
      }),
    )
    .digest('hex');

// Focus, hover and transient target IDs can change without opening a new page,
// submitting a form or making any other progress toward the owner's goal.
const pointerView = (view) => ({
  ...view,
  scene: null,
  targets: view.targets?.map(({ focused, hovered, position, ...target }) => target),
});
export const pointerTarget = (target) =>
  target && [
    target.role,
    target.automationId,
    target.surface,
    target.untrustedLabel,
    target.position,
  ];

// Receipts last for one owner task. A new observation can change a target
// handle, focus, title or tooltip without changing the state we requested.
export class PointerHistory {
  clicks = new Set();
  switches = new Map();

  inspect({ view, step, selected, previous, progress }) {
    const window = view.window?.windowId;
    if (!selected || !['click', 'move_pointer'].includes(step.action)) return {};
    const button = [step.button ?? 'left', step.clickCount ?? 1];
    const key = JSON.stringify([step.action, pointerTarget(selected), ...button]);
    const screen = signature(pointerView(view));
    const sameScreen = this.last?.screen === screen;
    const repeated = this.last?.key === key && previous?.ok && previous.action === step.action;
    if (step.action !== 'click' || !window) return { key, screen, sameScreen, repeated };
    const { role, automationId, position, untrustedLabel, toggled, selected: active } = selected;
    const target =
      automationId && position ? [role, automationId, position] : pointerTarget(selected);
    const click = JSON.stringify([window, target, ...button]);
    const delivered = this.clicks.has(click);
    const base = [window, view.window.processId, view.window.startedAtTicks, role, automationId];
    const toggle = Number.isInteger(toggled) || /CheckBox$/u.test(role);
    const tab = /TabItem$/u.test(role) && button[0] === 'left' && button[1] === 1;
    const stateKey = toggle
      ? JSON.stringify([...base, view.window.untrustedTitle, untrustedLabel])
      : tab
        ? JSON.stringify([...base, position ?? untrustedLabel])
        : null;
    // A selected tab already has the desired state. Returning to it
    // after changing tabs is legitimate, even within the same checkpoint.
    const last = stateKey && this.switches.get(stateKey);
    const blocked = last != null && progress() <= last && (toggle || active === true);
    return {
      key,
      screen,
      sameScreen,
      repeated,
      click,
      delivered,
      revisited: delivered && previous?.windowId !== window,
      stateKey,
      blocked: blocked && (toggle ? 'toggle' : 'selection'),
    };
  }

  record(receipt, succeeded, progress) {
    this.last = succeeded && receipt.key ? { key: receipt.key, screen: receipt.screen } : null;
    if (!succeeded || !receipt.click) return;
    this.clicks.add(receipt.click);
    if (receipt.stateKey) this.switches.set(receipt.stateKey, progress());
  }
}
