// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';

class Element {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, hidden: false });
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  get valueAsNumber() {
    return Number(this.value);
  }
}
globalThis.document = {
  createElement: (tag) => new Element(tag),
  createTextNode: (text) => ({ text }),
};
const { LocalLoadControls } = await import('../apps/desktop/renderer/local-load-controls.mjs');
const ui = { text: (value) => value };
const value = (overrides) => ({
  enabled: true,
  percent: 85,
  state: 'idle',
  gpuAvailable: false,
  warning: null,
  ...overrides,
});

test('the load limit is hidden where the platform cannot apply it', () => {
  const controls = new LocalLoadControls({ api: {}, ui, value: value({ supported: false }) });
  assert.equal(controls.element.hidden, true);
  assert.equal(controls.enabled.disabled, true);
  assert.equal(controls.status.textContent, 'Load control requires Windows.');
});

test('a supported limit stays visible and reports a CPU-only limit while active', () => {
  const controls = new LocalLoadControls({
    api: {},
    ui,
    value: value({ supported: true, state: 'active' }),
  });
  assert.equal(controls.element.hidden, false);
  assert.equal(controls.enabled.disabled, false);
  assert.equal(controls.range.disabled, false);
  assert.equal(controls.status.textContent, 'GPU usage is unavailable. CPU limit only.');
});
