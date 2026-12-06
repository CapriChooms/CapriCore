// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerAgent } from '../apps/desktop/computer-agent.mjs';

const home = 'https://music.youtube.com/';
const browser = 'chrome.exe';
const view = (address, focused = false, title = 'YouTube Music') => ({
  window: {
    windowId: 'music-window',
    browserExecutable: browser,
    untrustedTitle: title,
  },
  targets: address ? [{ browserAddress: true, focused, untrustedValue: address }] : [],
});

function fixture({ observe, beforeBegin = () => {} }) {
  const controller = new AbortController();
  const actions = [];
  let dispatches = 0;
  const control = {
    session: null,
    async begin() {
      await beforeBegin();
      this.session = { controller };
      actions.push('consent');
    },
    requireSession() {
      assert.equal(this.session?.controller, controller);
      controller.signal.throwIfAborted();
    },
    async stop() {
      this.session = null;
      actions.push('stop');
    },
    async execute(args) {
      this.requireSession();
      assert.equal(args.action, 'observe', 'Opening a known site needs no clicks or typing');
      assert.equal(args.vision, false, 'The native browser address is sufficient');
      actions.push('observe');
      return observe(dispatches);
    },
  };
  const agent = new ComputerAgent({
    control,
    applications: {
      findApplications() {
        assert.fail('YouTube Music is a website, not a Windows application name');
      },
      async execute(_id, args, approval) {
        assert.deepEqual(args, { action: 'open_url', query: 'Default browser', url: home });
        return approval.propose({
          execute: async () => {
            control.requireSession();
            dispatches++;
            actions.push('open');
            return {
              ok: true,
              navigationRequested: true,
              windowVerified: false,
              browserExecutable: browser,
            };
          },
        });
      },
    },
    plan: () => assert.fail('No model plan is needed to open the exact requested home page'),
    language: () => 'en',
  });
  return { agent, control, actions };
}

test('opening yt music waits for control access and verifies the default browser', async () => {
  const consent = Promise.withResolvers();
  const requested = Promise.withResolvers();
  let checked = 0;
  const f = fixture({
    beforeBegin() {
      requested.resolve();
      return consent.promise;
    },
    observe(dispatched) {
      if (!dispatched) return view('');
      // The Shell receipt succeeded. A loading tab still has no browser address.
      return ++checked === 1 ? view('') : view(home);
    },
  });
  const resultPromise = f.agent.run('open yt music');
  await requested.promise;
  assert.deepEqual(f.actions, []);
  consent.resolve();

  const result = await resultPromise;
  assert.equal(result.status, 'completed');
  assert.equal(result.verified, true);
  assert.equal(result.steps, 1);
  assert.match(result.summary, /YouTube Music/);
  assert.equal(checked, 2);
  assert.equal(f.actions.filter((action) => action === 'open').length, 1);
  assert.equal(f.actions[0], 'consent');
  assert.equal(f.actions.at(-1), 'stop');
  assert.equal(f.control.session, null);
});

const consentPage = `https://consent.youtube.com/m?continue=${encodeURIComponent(home)}`;

test('opening YouTube Music reports a pending cookie choice without clicking', async () => {
  const f = fixture({ observe: () => view(consentPage, false, 'Before you continue') });
  const result = await f.agent.run('open yt music');

  assert.equal(result.status, 'needs_user');
  assert.match(result.summary, /cookie consent/);
  assert.equal(result.steps, 1);
  assert.deepEqual(f.actions, ['consent', 'open', 'observe', 'stop']);
  assert.equal(f.agent.diagnostics().lastOutcome.reason, 'needs_user');
});

for (const [label, observation] of [
  ['a lookalike origin', view('https://music.youtube.com.example.invalid/')],
  ['a different YouTube subdomain', view('https://www.music.youtube.com/')],
  ['an unsubmitted address', view(home, true)],
  ['a network interstitial at the requested address', view(home, false, 'Важная информация')],
  ['an unsubmitted consent address', view(consentPage, true)],
  [
    'a consent redirect for an unrelated page',
    view('https://consent.youtube.com/m?continue=https%3A%2F%2Fwww.youtube.com%2F'),
  ],
]) {
  test(`opening YouTube Music does not accept a Shell receipt or ${label}`, async () => {
    const owner = new AbortController();
    let checked = 0;
    const f = fixture({
      observe(dispatched) {
        if (!dispatched) return view('');
        checked++;
        // Let the verification consume this observation before cancelling its wait.
        setImmediate(() => owner.abort());
        return observation;
      },
    });

    await assert.rejects(
      f.agent.run('Use my PC to open YouTube Music.', { signal: owner.signal }),
      { name: 'AbortError' },
    );
    assert.equal(checked, 1);
    assert.equal(f.actions.filter((action) => action === 'open').length, 1);
    assert.equal(f.agent.diagnostics().lastOutcome.reason, 'cancelled');
    assert.equal(f.control.session, null);
  });
}
