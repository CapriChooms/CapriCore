// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { RealtimeComputer } from '../apps/desktop/realtime/session.mjs';
import { desktopInterpreter, parseIntent } from '../apps/desktop/realtime/intent.mjs';
import {
  DesktopMicrophone,
  liveDecoder,
  liveLanguage,
} from '../apps/desktop/realtime/microphone.mjs';
import { MicrophoneService } from '../apps/desktop/microphone-service.mjs';
import {
  startDesktopRequest,
  desktopDestination,
  launchDestination,
} from '../apps/desktop/realtime/desktop.mjs';
import { desktopTask } from '../apps/desktop/realtime/task.mjs';
import { manageWindow } from '../apps/desktop/realtime/window-command.mjs';
import { activateVisible, nativeChannel } from '../apps/desktop/realtime/visible-control.mjs';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { computerSkill } from '../packages/skills/src/computer.mjs';
import { diagnosticState } from '../apps/desktop/diagnostics/state.mjs';

const signal = () => new AbortController().signal;
test('desktop starts only from whole local commands or the one-click owner operation', () => {
  for (const value of [
    'Capri, start voice control.',
    'Actuate voice control.',
    'Please switch on voice control.',
    'Johnny, start real-time computer control',
    'Капри, включи голосовое управление',
    'Запусти управление компьютером в реальном времени!',
    'Active le contrôle en temps réel',
  ])
    assert.ok(startDesktopRequest(value), value);
  for (const value of [
    'Do not start voice control',
    'Do not actuate voice control.',
    'Type "actuate voice control"',
    'Switch on voice control and click OK',
    'What is voice control?',
    'напиши включи голосовое управление',
    'Start live control and send this',
    'Start voice control\n',
  ])
    assert.equal(startDesktopRequest(value), false);
  const api = computerSkill.manifest.commands.realtime;
  assert.deepEqual(api.sources, ['settings']);
  assert.ok(api.input({ op: 'desktop' }));
  assert.ok(!api.input({ op: 'desktop', windowId: '1234' }));
});
function fixture(t, options = {}) {
  let allowed = true,
    callbacks;
  const inputs = [],
    requests = [];
  let window = {
    ok: true,
    foreground: true,
    executable: 'chrome.exe',
    windowId: '10',
    processId: '23',
    startedAtTicks: '345',
    stamp: 'a'.repeat(64),
    controls: [
      { role: 'TabItem', id: '1', selected: true },
      { role: 'TabItem', id: '2', selected: false },
    ],
    untrustedTitle: 'Private tab',
  };
  const control = {
    beginRealtime: async (realtime) => {
      control.session = { controller: new AbortController(), realtime, steps: 0, maxSteps: 80 };
    },
    requireSession: () => control.session,
    bridge: async (cmd) => {
      requests.push(cmd);
      if (cmd.action === 'computer_realtime_list' && cmd.scope === 'lifecycle')
        return { ok: true, windows: [{ ...window, foregroundId: window.windowId }] };
      assert.equal(cmd.action, 'computer_realtime_view');
      return structuredClone(window);
    },
    execute: async (op, signal, { realtimeView, capability }) => {
      signal.throwIfAborted();
      assert.ok(capability.matches(realtimeView));
      assert.ok(capability.valid());
      inputs.push([window.windowId, op.keys]);
      window.untrustedTitle += '-two';
      for (const tab of window.controls)
        if (tab.role === 'TabItem' && !tab.webContent) tab.selected = !tab.selected;
      return { ok: true, undisturbed: true, windowId: window.windowId };
    },
    stop: async () => {
      control.session = null;
    },
  };
  const rt = new RealtimeComputer({
    allowed: () => allowed,
    control,
    bindDesktopVoice: async (opts) => {
      callbacks = opts;
      return () => {};
    },
    wait: async () => {},
    reader: () => ({ read: async () => structuredClone(window), close() {} }),
    ...options,
  });
  t.after(() => rt.stop());
  return {
    rt,
    control,
    inputs,
    requests,
    window,
    deny: () => {
      allowed = false;
    },
    speech: (id) => callbacks.onSpeech(id),
    final: (id, text) => {
      callbacks.onEvent(text ? 'command' : 'empty', id);
      if (text) return callbacks.onText(text);
    },
    say: (text) => {
      callbacks.onSpeech();
      return callbacks.onText(text);
    },
  };
}
test('one bounded voice session summary survives a duplicate start and contains no speech', async (t) => {
  const events = [];
  const f = fixture(t, { auditSession: (turn, counts) => events.push({ turn, counts }) });
  await f.rt.invoke({ op: 'desktop' });
  await f.final(1, 'Next tab');
  await f.rt.invoke({ op: 'desktop' });
  await f.rt.stop();
  await f.rt.stop();
  assert.equal(events.length, 1);
  assert.equal(events[0].counts.ready, true);
  assert.equal(events[0].counts.command, 1);
  assert.doesNotMatch(JSON.stringify(events), /Next tab/i);
});

test('only an actual launch spends the last live input, even with multiple catalog checks', async (t) => {
  const writes = [];
  const f = fixture(t, {
    applications: {
      availableApps: () => [],
      findApplications: async (name) => (name === 'Steam' ? [{ id: 's', name, launch: true }] : []),
      execute: async (_, action, approvals, signal) => {
        await approvals.beforeInput(signal);
        return approvals.propose({
          execute: async () => {
            const commit = await approvals.beforeInput(signal);
            writes.push(action.appId);
            commit?.();
            return { ok: true, launched: true, windowVerified: true };
          },
        });
      },
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const session = f.control.requireSession();
  session.maxSteps = 1;
  await f.say('Open Firefox');
  assert.equal(session.steps, 0);
  await f.say('Open Steam');
  assert.deepEqual(writes, ['s']);
  assert.equal(session.steps, 1);
});

test('a short native strip is refreshed before choosing a tab, without replay or planner fallback', async (t) => {
  for (const result of ['complete', 'partial', 'other group', 'new selection']) {
    let snapshots = 0;
    const writes = [];
    const f = fixture(t);
    const w = f.window;
    w.executable = 'editor.exe';
    w.controls = ['a', 'b', 'c'].map((id) => ({
      role: 'TabItem',
      tabGroup: 'editor',
      id,
      label: id,
      selected: id === 'b',
      actions: ['select'],
    }));
    const { bridge } = f.control;
    f.control.bridge = async (command) => {
      const sample = await bridge(command);
      if (command.action !== 'computer_realtime_view' || writes.length) return sample;
      if (command.detail === 'snapshot') snapshots++;
      if (!snapshots || result === 'partial') {
        sample.tabStripIncomplete = true;
        sample.controls.pop();
      } else if (result === 'other group') {
        for (const tab of sample.controls) tab.tabGroup = 'another';
      } else if (result === 'new selection') {
        for (const tab of sample.controls) tab.selected = tab.id === 'a';
      }
      return sample;
    };
    f.control.execute = async (command) => {
      writes.push([command.operation, command.controlId]);
      for (const tab of w.controls) tab.selected = tab.id === command.controlId;
      return { ok: true, undisturbed: true, windowId: w.windowId };
    };
    await f.rt.invoke({ op: 'desktop' });
    const status = await f.say('Next tab');
    assert.equal(snapshots, 1, result);
    assert.deepEqual(writes, result === 'complete' ? [['select', 'c']] : [], result);
    assert.equal(status.result?.verified === true, result === 'complete', result);
    await f.rt.stop();
  }
});

for (const change of ['none', 'title', 'tab', 'document', 'observer', 'missing']) {
  test('queued field input follows the verified tab and document: ' + change, async (t) => {
    let verified = false;
    const writes = [];
    const switchBack = () => {
      for (const item of f.window.controls)
        if (item.role === 'TabItem') item.selected = item.id === '1';
    };
    const f = fixture(t, {
      reader: () => ({
        async read() {
          if (change === 'observer' && verified) switchBack();
          const sample = structuredClone(f.window);
          if (change === 'missing' && verified)
            sample.controls = sample.controls.filter((c) => c.role !== 'TabItem');
          return sample;
        },
        close() {},
      }),
    });
    const w = f.window;
    w.controls.push({
      role: 'Edit',
      label: 'City',
      id: 'City',
      empty: true,
      version: '1',
      actions: ['set'],
    });
    w.documentKey = '1'.repeat(64);
    const { bridge, execute } = f.control;
    f.control.bridge = async (request) => {
      if (request.action === 'computer_realtime_view' && verified) {
        if (change === 'tab') switchBack();
        if (change === 'document') w.documentKey = '3'.repeat(64);
        if (change === 'title') {
          w.untrustedTitle = 'New unread count';
          w.stamp = 'f'.repeat(64);
        }
      }
      const sample = await bridge(request);
      if (sample.controls?.find((item) => item.selected)?.id === '2') verified = true;
      return sample;
    };
    f.control.execute = async (op, ...rest) => {
      if (op.keys) {
        w.documentKey = '2'.repeat(64);
        return execute(op, ...rest);
      }
      writes.push(w.controls.find((item) => item.selected).id);
      Object.assign(w.controls.at(-1), {
        empty: false,
        version: createHash('sha256').update('Seattle').digest('hex'),
      });
      return { ok: true, undisturbed: true, windowId: '10' };
    };
    await f.rt.invoke({ op: 'desktop' });
    const [a, b] = await Promise.all([f.say('Next tab'), f.say('Set City to Seattle')]);
    assert.equal(a.result?.verified, true);
    const stable = ['none', 'title'].includes(change);
    assert.deepEqual(writes, stable ? ['2'] : []);
    assert.equal(b.result?.verified === true, stable);
    if (!stable) {
      // Independent commands get a new foreground scope.
      verified = false;
      if (change === 'missing') switchBack();
      assert.equal((await f.say('Set City to Seattle')).result?.verified, true);
      assert.equal(writes.length, 1);
    }
  });
}
test('asking about a navigation request quotes it only locally, without another screen read or replay', async (t) => {
  let clock = 100;
  const f = fixture(t, {
    now: () => clock,
    model: () => selected,
    interpret: async ({ previous }) => {
      assert.equal(previous, undefined);
      return { intent: 'recall', reply: 'Next tab' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const request = 'Предыдущая вкладка';
  await f.say(request);
  const count = f.requests.length;
  assert.equal((await f.say('What was my last command?')).summary, '«' + request + '»');
  assert.equal(f.requests.length, count);
  assert.equal(f.inputs.length, 1);
  assert.doesNotMatch(JSON.stringify(f.rt.diagnostics()), /Предыдущая вкладка/);
  clock += 46000;
  assert.doesNotMatch((await f.say('Повтори, что я спросил?')).summary, /Предыдущая вкладка/);
  assert.equal(f.inputs.length, 1);
});
test('a change to any reviewed field invalidates the whole pending voice command', async (t) => {
  const f = fixture(t, { model: () => selected });
  f.window.controls.push(
    ...['City', 'Project'].map((label) => ({
      role: 'Edit',
      label,
      id: label,
      empty: true,
      version: '1',
      actions: ['set'],
    })),
  );
  const { sessionId } = await f.rt.invoke({ op: 'desktop' });
  const review = await f.say('Set City to Seattle and then set Project to Spring');
  assert.equal(review.phase, 'confirm');
  assert.equal(review.confirmation.fields.length, 2);
  f.rt.changed(f.rt.session, structuredClone(f.window));
  assert.equal(f.rt.snapshot().confirmation.id, review.confirmation.id);
  f.window.controls.at(-1).version = '2';
  f.rt.changed(f.rt.session, structuredClone(f.window));
  assert.equal(f.rt.snapshot().phase, 'changed');
  assert.ok(!f.rt.snapshot().confirmation);
  await f.rt.invoke({ op: 'confirm', sessionId, id: review.confirmation.id });
  assert.deepEqual(f.inputs, []);
});
test('spoken selection resolves one decorated native tab without a planner and verifies selection', async (t) => {
  let requests = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => {
      requests++;
      return { intent: 'task' };
    },
    task: async () => {
      requests++;
      return { ok: false };
    },
  });
  for (const [i, row] of f.window.controls.entries())
    Object.assign(row, {
      browserTab: true,
      actions: ['select'],
      label: i ? 'Live set – YouTube Music' : 'Home',
    });
  await f.rt.invoke({ op: 'desktop' });
  const result = await f.say('Select YouTube music.');
  assert.equal(requests, 0);
  assert.equal(result.phase, 'completed');
  assert.equal(f.inputs.length, 1);
  assert.equal(f.window.controls[1].selected, true);
});

test('duplicate title components cannot be disambiguated by an unrelated planner', async (t) => {
  let requests = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => {
      requests++;
      return { intent: 'task' };
    },
    task: async () => {
      requests++;
      return { ok: false };
    },
  });
  for (const row of f.window.controls)
    Object.assign(row, { browserTab: true, actions: ['select'], label: row.id + ' | Studio' });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Select Studio.');
  assert.equal(requests, 0);
  assert.equal(f.inputs.length, 0);
});

test('a tab prefix uses the native strip and an explicit page action still requires review', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async () => assert.fail('must not pass the page action to an unrelated planner'),
  });
  for (const row of f.window.controls)
    Object.assign(row, { browserTab: true, actions: ['select'], label: row.id });
  f.window.controls.push(
    {
      role: 'TabItem',
      webContent: true,
      browserTab: false,
      id: 'page-tab',
      actions: ['select'],
      selected: true,
    },
    { role: 'Button', webContent: true, id: 'send', label: 'Send', actions: ['invoke'] },
  );
  const calls = [];
  const execute = f.control.execute;
  f.control.execute = async (op, ...args) => {
    calls.push(op);
    return execute(op, ...args);
  };
  const { sessionId } = await f.rt.invoke({ op: 'desktop' });
  const review = await f.say('Next tab then click Send');
  assert.deepEqual(
    calls.map((op) => op.operation),
    ['select'],
  );
  assert.equal(review.phase, 'confirm');
  assert.equal(review.confirmation.label, 'Send');
  await f.rt.invoke({ op: 'cancel', sessionId, id: review.confirmation.id });
  await f.say("Next tab, but don't actually do that");
  assert.equal(calls.length, 1);
});
test('a timed-out subtask reports a deadline without ending live control', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async () => {
      throw Object.assign(Error('private message'), { code: 'COMPUTER_TASK_TIMEOUT' });
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const work = f.say('Organise my test playlist');
  assert.equal((await work).phase, 'taskTimeout');
  assert.equal(f.inputs.length, 0);
  assert.match(JSON.stringify(f.rt.diagnostics()), /COMPUTER_RT_TASK_TIMEOUT/);
  assert.equal((await f.say('Next tab')).phase, 'completed');
});
test('an explicit screen read clears previous free-form context without forwarding the screen to the classifier', async (t) => {
  const history = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ previous }) => {
      history.push(previous);
      return { intent: 'answer', reply: 'A generic answer' };
    },
    advise: async () => ({ text: 'A document title' }),
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Explain how to navigate tabs.');
  assert.equal((await f.say('Read the current document.')).phase, 'guiding');
  await f.say('Have you heard of this city?');
  assert.deepEqual(history, [undefined, undefined]);
});
test('ordered bursts of final speech do not cancel the previous input or overlap writers', async (t) => {
  const f = fixture(t);
  await f.rt.invoke({ op: 'desktop' });
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  const perform = f.control.execute;
  f.control.execute = async (...args) => {
    started.resolve();
    await gate.promise;
    return perform(...args);
  };
  const a = f.say('Next tab');
  await started.promise;
  const rest = ['Следующая вкладка', 'Onglet suivant', 'Previous tab'].map(f.say);
  assert.equal(f.requests.length, 1);
  gate.resolve();
  const results = await Promise.all([a, ...rest]);
  assert.ok(results.every((x) => x.result?.verified));
  assert.deepEqual(
    f.inputs.map(([, keys]) => keys.join('+')),
    ['CTRL+TAB', 'CTRL+TAB', 'CTRL+TAB', 'CTRL+SHIFT+TAB'],
  );
  assert.match(JSON.stringify(f.rt.diagnostics()), /COMPUTER_RT_QUEUED/);
});
test('a change of foreground or an unverified input stops the rest of a burst', async (t) => {
  const f = fixture(t);
  await f.rt.invoke({ op: 'desktop' });
  let views = 0;
  const read = f.control.bridge;
  f.control.bridge = async (cmd) => {
    if (++views === 3) f.window.windowId = '43';
    return read(cmd);
  };
  const result = await Promise.all(['Next tab', 'Next tab', 'Next tab'].map(f.say));
  assert.deepEqual(
    result.map((x) => x.phase),
    ['completed', 'changed', 'changed'],
  );
  assert.equal(f.inputs.length, 1);
  let sends = 0;
  f.control.execute = async () => ({ ok: ++sends > 0 });
  await Promise.all(['Next tab', 'Next tab', 'Next tab'].map(f.say));
  assert.equal(sends, 1);
});
test('pause and stop outrank waiting commands, including a stalled model', async (t) => {
  const gate = Promise.withResolvers();
  const f = fixture(t, { model: () => selected, interpret: () => gate.promise });
  await f.rt.invoke({ op: 'desktop' });
  const first = f.say('Where could I find this app?');
  const waiting = f.say('Next tab');
  assert.ok((await f.say('Пауза')).paused);
  await waiting;
  gate.resolve({ intent: 'nextTab', reply: '' });
  await first;
  assert.equal(f.inputs.length, 0);
  assert.equal((await f.say('Resume')).paused, false);
  await Promise.all(['Next tab', 'Next tab', 'Stop'].map(f.say));
  assert.equal(f.inputs.length, 0);
  assert.equal(f.rt.active, false);
});
test('a noisy spoken stop is local, unambiguous and takes priority even when paused', async (t) => {
  const f = fixture(t);
  await f.rt.invoke({ op: 'desktop' });
  assert.ok((await f.say('Pause')).paused);
  await f.say('What is the phrase "stop voice control"?');
  assert.equal(f.rt.active, true);
  await f.say('Останове управление компьютером.');
  assert.equal(f.rt.active, false);
  assert.equal(f.requests.length, 0);
});
test('no initial target or list, two active apps, missing foreground, pause/resume and revocation', async (t) => {
  const f = fixture(t);
  const state = await f.rt.invoke({ op: 'desktop' });
  assert.ok(state.ready && state.desktop && state.voice);
  assert.equal(f.requests.length, 0);
  assert.equal((await f.say('Переключи вкладки.')).result.verified, true);
  Object.assign(f.window, { executable: 'msedge.exe', windowId: '88', processId: '22' });
  assert.equal((await f.say('Capri, please go to the previous tab.')).result.verified, true);
  assert.deepEqual(f.inputs, [
    ['10', ['CTRL', 'TAB']],
    ['88', ['CTRL', 'SHIFT', 'TAB']],
  ]);
  assert.equal(f.requests.filter((x) => !x.windowId && x.scope === 'active').length, 2);
  f.window.foreground = false;
  assert.equal((await f.say('Switch tabs')).phase, 'needWindow');
  f.window.foreground = true;
  f.window.sensitive = true;
  assert.equal((await f.say('Switch tabs')).phase, 'sensitive');
  await f.say('Пауза');
  f.window.sensitive = false;
  assert.equal((await f.say('Next tab')).paused, true);
  assert.equal((await f.say('Resume')).paused, false);
  f.deny();
  assert.equal((await f.say('Next tab')).active, false);
  assert.equal(f.inputs.length, 2);
});
test('mail uses only exact installed matches or a fixed inbox URL and needs no source window', async (t) => {
  const apps = [],
    lookups = [];
  const applications = {
    findApplications: async (q, sig, opts) => {
      lookups.push(q);
      assert.ok(opts.exact);
      return q === 'Outlook' ? [{ id: 'installed' }] : [];
    },
    execute: async (id, args, approvals) =>
      approvals.propose({
        execute: () => {
          apps.push(args);
          return { ok: true, windowVerified: true, focused: true };
        },
      }),
  };
  const f = fixture(t, { applications });
  await f.rt.invoke({ op: 'desktop' });
  assert.ok((await f.say('Открой мне почту.')).result.verified);
  assert.ok((await f.say('Open my mail')).result.verified);
  assert.deepEqual(lookups, ['Outlook', 'Outlook']);
  assert.deepEqual(
    apps.map((x) => x.appId),
    ['installed', 'installed'],
  );
  assert.equal(f.requests.length, 0);
  applications.findApplications = async () => [];
  applications.execute = async (id, args) => {
    assert.equal(args.url, 'https://mail.google.com/');
    return { ok: true, navigationRequested: true };
  };
  assert.equal((await f.say('Открой почту')).result.verified, false);
  assert.ok(!desktopDestination('Open mail and send a message'));
  assert.ok(!desktopDestination('Open mailto:test@example.com'));
  const result = await launchDestination(
    { mail: true },
    {
      applications: { findApplications: async () => [{}, {}] },
      validate() {},
      signal: signal(),
      language: 'en',
    },
  );
  assert.equal(result.reason, 'chooseApp');
  assert.equal((await f.say('Останови управление компьютером')).active, false);
});
test('planner errors do not tear down the microphone and the diagnostic ring contains codes only', async (t) => {
  let model = { key: 'mock', name: 'test' };
  const f = fixture(t, {
    model: () => model,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async () => ({ ok: false, failure: { httpStatus: 502 } }),
  });
  await f.rt.invoke({ op: 'desktop' });
  const state = await f.say('Find this private example in the browser');
  assert.equal(state.phase, 'plannerUnavailable');
  assert.equal((await f.say('Next tab')).phase, 'completed');
  const report = JSON.stringify(diagnosticState(f.rt.diagnostics()));
  assert.match(report, /COMPUTER_RT_PLANNER_HTTP/);
  assert.match(report, /502/);
  assert.doesNotMatch(report, /private|example|omitted/i);
  model = null;
  assert.equal((await f.say('Find this in the browser')).phase, 'plannerUnavailable');
  assert.equal((await f.say('Next tab')).phase, 'completed');
  for (let i = 0; i < 42; i++) await f.say('Pause');
  assert.equal(f.rt.diagnostics().events.length, 32);
  model = { key: 'different', name: 'another provider' };
  assert.equal((await f.say('Resume')).active, false);
});
test(
  'cancellation interrupts a running desktop task without losing the parent indicator or reusing its targets',
  { timeout: 5000 },
  async () => {
    let registrations = 0,
      hidden = 0,
      removed = 0;
    const parent = new ComputerControl({
      allowed: () => true,
      canStart: () => false,
      registerEscape: () => ++registrations,
      unregisterEscape: () => removed++,
      showBorder: () => {},
      hideBorder: () => hidden++,
    });
    const cap = { desktop: true, mode: 'live', id: 'local', valid: () => true };
    await parent.beginRealtime(cap, signal());
    const owner = parent.session;
    const ac = new AbortController();
    try {
      const entered = Promise.withResolvers();
      parent.bridge = async (_command, { signal }) => {
        entered.resolve(signal);
        return new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        );
      };
      const task = desktopTask(parent, cap, 'Open a test app', ac.signal, {
        plan: async () => {
          throw Error('no plan');
        },
        applications: {},
      });
      const bridgeSignal = await Promise.race([
        entered.promise,
        task.then(() => assert.fail('Task did not observe the desktop')),
      ]);
      assert.equal(bridgeSignal.aborted, false);
      ac.abort();
      await assert.rejects(task);
      assert.equal(bridgeSignal.aborted, true);
      assert.equal(parent.session, owner);
      assert.ok(owner.steps > 0);
      assert.deepEqual([registrations, hidden, removed], [1, 0, 0]);
      await assert.rejects(desktopTask(parent, cap, 'Open app', ac.signal, {}));
    } finally {
      await parent.stop();
    }
    assert.equal(removed, 1);
  },
);
function micSetup(t, now) {
  const worker = Object.assign(new EventEmitter(), { send: async () => {}, close() {} });
  const mic = new MicrophoneService({
    worker,
    now,
    config: { language: 'en', autoSend: false, wakeWord: { enabled: true } },
    emit: () => {},
    submit: async () => assert.fail('unexpected chat'),
  });
  t.after(() => mic.close());
  return { mic, worker };
}
test('voice start is local even with auto-send off and respects the initial wake phrase', async (t) => {
  const { mic, worker } = micSetup(t);
  let starts = 0;
  mic.localControl = (text) => {
    if (!startDesktopRequest(text)) return false;
    starts++;
    return true;
  };
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  const say = (utterance, text, final = true) =>
    worker.emit('transcript', { sessionId, utterance, text, final });
  say(0, 'Start voice control');
  say(1, 'Capri, start voice control', false);
  assert.equal(starts, 0);
  say(1, 'Capri, start voice control.');
  say(1, 'Capri, start voice control.');
  assert.equal(starts, 1);
  mic.enableSystemAudioReview(sessionId, true);
  say(2, 'Capri, start voice control.');
  assert.equal(starts, 1);
});
test('autostart owns only the capture it started, accepts final speech once and restores wake on an existing microphone', async (t) => {
  const { mic, worker } = micSetup(t);
  let starts = 0;
  const commands = [];
  const binder = new DesktopMicrophone({
    mic,
    available: () => true,
    emit: ({ ticket }) => {
      starts++;
      void binder.start(ticket, () => mic.start()).then((result) => mic.confirm(result.sessionId));
    },
  });
  const opts = { onSpeech() {}, onLost() {}, onText: (t) => commands.push(t) };
  const ac = new AbortController();
  await binder.bind({ ...opts, signal: ac.signal });
  const sessionId = mic.capture.id;
  const event = { sessionId, utterance: 0, text: 'personal name', final: true };
  worker.emit('transcript', event);
  worker.emit('activity', { sessionId, utterance: 1, phase: 'speech' });
  worker.emit('transcript', { ...event, utterance: 1, final: false });
  for (let i = 0; i < 2; i++) worker.emit('transcript', { ...event, utterance: 1 });
  assert.deepEqual(commands, ['personal name']);
  const report = JSON.stringify(diagnosticState(mic.diagnostics()));
  assert.match(report, /ASR_ROUTE_COMMAND/);
  assert.match(report, /ASR_ROUTE_NO_ONSET/);
  assert.doesNotMatch(report, /personal/);
  ac.abort();
  assert.equal(mic.status, 'off');
  const id = (await mic.start()).sessionId;
  mic.confirm(id);
  const release = await binder.bind({ ...opts, signal: signal() });
  release();
  assert.equal(mic.status, 'listening');
  assert.equal(mic.capture.id, id);
  assert.equal(mic.snapshot().wakeState, 'waiting');
  assert.equal(starts, 1);
  mic.enableSystemAudioReview(id, true);
  await assert.rejects(binder.bind({ ...opts, signal: signal() }), { code: 'MIXED' });
});
test('overlapping ASR onsets retain finalized speech once and exclude late finals', async (t) => {
  const { mic, worker } = micSetup(t);
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  const received = [];
  const release = await mic.bindRealtime({
    onSpeech() {},
    onLost() {},
    onText: (t) => received.push(t),
    signal: signal(),
  });
  const begin = (utterance) => worker.emit('activity', { sessionId, utterance, phase: 'speech' });
  const end = (utterance, text) =>
    worker.emit('transcript', { sessionId, utterance, text, final: true });
  [1, 2, 2, 3].forEach(begin);
  end(1, 'Next tab');
  end(2, '');
  end(3, 'Назад');
  end(1, 'dup');
  begin(4);
  begin(5);
  end(5, 'Stop');
  end(4, 'late');
  end(6, 'no onset');
  assert.deepEqual(received, ['Next tab', 'Назад', 'Stop']);
  release();
});
test('slow ASR rejects playback at onset, accepts the next owner command and always honors stop', async (t) => {
  let time = 0;
  const { mic, worker } = micSetup(t, () => time);
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  const heard = [],
    phases = [];
  const release = await mic.bindRealtime({
    onSpeech() {},
    onLost() {},
    onText: (text) => heard.push(text),
    onEvent: (phase) => phases.push(phase),
    signal: signal(),
  });
  const begin = (utterance) => worker.emit('activity', { sessionId, utterance, phase: 'speech' });
  const end = (utterance, text) =>
    worker.emit('transcript', { sessionId, utterance, text, final: true });
  const play = (text) => mic.playback({ sessionId, speaking: !!text, text });
  play('Next tab');
  begin(1);
  play('');
  time += 11000;
  begin(2);
  play('Next tab');
  end(1, 'Next Tab');
  end(2, 'Next tab');
  play('Stop');
  begin(3);
  end(3, 'Stop');
  assert.deepEqual(phases.slice(-3), ['echo', 'command', 'command']);
  assert.deepEqual(heard, ['Next tab', 'Stop']);
  release();
});
test('delayed renderer cannot start the microphone after stop', async (t) => {
  const { mic } = micSetup(t);
  let ticket;
  const binder = new DesktopMicrophone({
    mic,
    available: () => true,
    emit: (event) => (ticket = event.ticket),
  });
  const ac = new AbortController();
  const pending = binder.bind({ signal: ac.signal });
  ac.abort();
  await assert.rejects(pending);
  await assert.rejects(binder.start(ticket, () => mic.start()));
  assert.equal(mic.status, 'off');
});

const selected = { key: 'current', name: 'selected-profile', remote: true, vision: false };

function trackedDesktop(t, options) {
  let epoch = 0;
  const f = fixture(t, {
    model: () => selected,
    fullAccess: () => true,
    input: () => ({ close() {} }),
    observation: () => ({
      close() {},
      pin: async () => {
        const token = epoch;
        return async () => {
          if (epoch !== token)
            throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        };
      },
    }),
    ...options,
  });
  return { ...f, switchBack: () => (epoch += 2) };
}

test('a slow page probe cannot delay a spoken reply or outlive the interpreter', async (t) => {
  const pending = Promise.withResolvers();
  const f = trackedDesktop(t, {
    interpret: async () => ({ intent: 'answer', reply: 'Here is an answer.' }),
  });
  let reading;
  f.control.bridge = (cmd, { signal }) => {
    if (cmd.detail === 'instant') reading = signal;
    return pending.promise;
  };
  await f.rt.invoke({ op: 'desktop' });
  try {
    const state = await Promise.race([
      f.say('Which months have 31 days?'),
      new Promise((resolve) => setTimeout(resolve, 750).unref()),
    ]);
    assert.equal(state?.phase, 'answered');
    assert.equal(reading?.aborted, true);
  } finally {
    pending.resolve(structuredClone(f.window));
  }
});

test('a semantic command cannot silently move to a new tab during interpretation', async (t) => {
  for (const change of [true, false]) {
    const f = trackedDesktop(t, {
      interpret: async () => {
        await new Promise((resolve) => setImmediate(resolve));
        if (change) for (const row of f.window.controls) row.selected = !row.selected;
        return { intent: 'nextTab', reply: '' };
      },
    });
    await f.rt.invoke({ op: 'desktop' });
    const result = await f.say('Advance the browser workspace');
    assert.equal(f.inputs.length, change ? 0 : 1);
    if (change) assert.equal(result.phase, 'changed');
    await f.rt.stop();
  }
});

test('a late task cannot silently adopt a different window, tab or document', async (t) => {
  for (const intent of ['task', 'windowTask']) {
    for (const change of ['window', 'round trip', 'tab', 'document', 'title']) {
      const requested = Promise.withResolvers();
      const answer = Promise.withResolvers();
      let dispatched = 0;
      const f = trackedDesktop(t, {
        interpret: () => {
          requested.resolve();
          return answer.promise;
        },
        task: async () => {
          dispatched++;
          return { ok: true, verified: true };
        },
      });
      f.window.documentId = 'doc-1';
      await f.rt.invoke({ op: 'desktop' });
      const work = f.say('Organise my test playlist');
      await requested.promise;
      await new Promise((resolve) => setImmediate(resolve));
      if (change === 'window') f.window.windowId = '12';
      if (change === 'round trip') f.switchBack();
      if (change === 'tab') for (const row of f.window.controls) row.selected = !row.selected;
      if (change === 'document') f.window.documentId = 'doc-2';
      if (change === 'title') f.window.untrustedTitle += ' (1)';
      answer.resolve({ intent, reply: '' });
      const status = await work;
      const expected = change === 'title' ? 1 : 0;
      assert.equal(dispatched, expected, intent + ': ' + change);
      if (!expected) assert.equal(status.phase, 'changed');
      await f.rt.stop();
    }
  }
});

test('an unrestricted task rechecks its source at first input without locking subsequent actions to it', async (t) => {
  for (const early of [true, false]) {
    const writes = [];
    const f = trackedDesktop(t, {
      interpret: async () => ({ intent: 'task', reply: '' }),
      task: async (_goal, _cap, signal, _prev, scope) => {
        if (early) f.window.documentId = 'doc-2';
        const commit = await scope.beforeInput?.(signal);
        writes.push('first');
        commit?.();
        f.switchBack();
        f.window.windowId = '12';
        await scope.beforeInput?.(signal);
        writes.push('second');
        return { ok: true, verified: true };
      },
    });
    f.window.documentId = 'doc-1';
    await f.rt.invoke({ op: 'desktop' });
    const state = await f.say('Organise my test playlist');
    assert.deepEqual(writes, early ? [] : ['first', 'second']);
    if (early) assert.equal(state.phase, 'changed');
    await f.rt.stop();
  }
});

test('a missing guide target stays read-only even with live voice authority', async (t) => {
  const calls = [];
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    interpret: async () => {
      calls.push('route');
      return { intent: 'nextTab', reply: '' };
    },
    advise: async ({ allowProposal }) => {
      calls.push(allowProposal ? 'write' : 'read');
      return { text: 'Not visible.', proposal: 'invoke' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const text of ['Where is the Continue button?', 'Покажи, где кнопка Дальше.']) {
    await f.say(text);
    assert.deepEqual(f.inputs, [], text);
    assert.deepEqual(calls.splice(0), ['read'], text);
    assert.equal(f.rt.snapshot().phase, 'guiding');
  }
});

test('guidance never falls through to a desktop action when observation is unavailable', async (t) => {
  let interpreted = 0;
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    interpret: async () => {
      interpreted++;
      return { intent: 'task', reply: '' };
    },
  });
  f.control.bridge = async () => {
    throw Error('Window disappeared.');
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Point to the Save button.');
  assert.equal(interpreted, 0);
  assert.equal(f.rt.snapshot().phase, 'needWindow');
  assert.equal(f.inputs.length, 0);
});
test('a condition cannot be discarded by window management or a fallback to the task planner', async (t) => {
  const tasks = [];
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    interpret: async () => ({ intent: 'task', target: '', reply: '' }),
    task: async (goal) => tasks.push(goal),
  });
  f.window.executable = 'editor.exe';
  f.window.controls = [];
  await f.rt.invoke({ op: 'desktop' });
  for (const goal of [
    'If you see the word "Ready" on this page, go to the last tab.',
    'Когда появится кнопка «Готово», перейди на следующую вкладку.',
  ]) {
    const state = await f.say(goal);
    assert.equal(tasks.length, 0, goal);
    assert.equal(state.result?.reason, 'conditionUnknown', goal);
  }
  const before = f.requests.length;
  for (const goal of ['Close Chrome if ready', 'Сверни окно если видно кнопку']) {
    const state = await f.say(goal);
    assert.equal(tasks.length, 0, goal);
    assert.equal(state.phase, 'answered', goal);
    assert.equal(f.requests.length, before, goal);
  }
  assert.equal(f.inputs.length, 0);
});
const response = (intent, reply = '') =>
  Response.json({
    done: true,
    done_reason: 'stop',
    message: { content: JSON.stringify({ intent, reply }) },
  });
test('standalone spoken arithmetic uses the enabled calculator without touching a window or asking a model to guess', async (t) => {
  const prompts = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ goal, previous }) => {
      prompts.push({ goal, previous });
      return { intent: 'answer', reply: 'model reply' };
    },
  });
  let enabled = true;
  f.control.calculateInWindowAllowed = () => enabled;
  await f.rt.invoke({ op: 'desktop' });
  for (const [command, expected] of [
    ['Сколько будет сорок два умножить на восемь?', '336'],
    ['What is the difference between thirty five and twelve?', '23'],
    ['Wie viel ist 42 mal 8?', '336'],
    ['¿Cuánto es 17 por 11?', '187'],
    ['What is 2 + 3 * 5?', '17'],
  ]) {
    const state = await f.say(command);
    assert.equal(state.phase, 'answered', command);
    assert.equal(state.summary, expected, command);
  }
  assert.equal(prompts.length, 0);
  assert.equal((await f.say('What was the result?')).summary, 'model reply');
  assert.match(JSON.stringify(prompts[0].previous), /17/);
  enabled = false;
  assert.equal((await f.say('What is 42 * 8?')).summary, 'model reply');
  assert.equal(prompts.length, 2);
  assert.deepEqual(f.requests, []);
  assert.deepEqual(f.inputs, []);
});
test('non-scripted speech in any script reaches the selected profile without reading the desktop; transient context expires', async (t) => {
  let at = 10000;
  const prompts = [],
    spoken = [];
  const voices = [];
  const interpret = desktopInterpreter({
    url: 'http://127.0.0.1:7654',
    fetchImpl: async (url, options) => {
      assert.equal(url.href, 'http://127.0.0.1:7654/api/chat');
      const body = JSON.parse(options.body);
      assert.equal(body.model, selected.name);
      assert.equal(body.stream, false);
      prompts.push(JSON.parse(body.messages[1].content));
      return response('answer', 'Una semana tiene siete días.');
    },
  });
  let model = null;
  const f = fixture(t, {
    interpret,
    model: () => model,
    speak: async (text, signal) => {
      voices.push(signal);
      spoken.push(text);
    },
    now: () => at,
  });
  await f.rt.invoke({ op: 'desktop' });
  assert.equal((await f.say('Тест')).phase, 'plannerOnly');
  model = selected;
  const texts = [
    'Me gustaría saber cuántos días tiene una semana.',
    'それは何週間ですか？',
    'كم يوماً؟',
    'अभी बताओ',
  ];
  for (const [index, text] of texts.entries()) {
    if (index === 2) at += 46000;
    const state = await f.say(text);
    assert.equal(state.phase, 'answered');
    assert.equal(state.summary, spoken.at(-1));
    assert.equal(prompts.at(-1).utterance, text);
  }
  assert.equal(prompts[1].previous.request, texts[0]);
  assert.equal(prompts[2].previous, undefined);
  assert.equal(spoken.length, 4);
  assert.deepEqual(
    voices.map((item) => item.aborted),
    [true, true, true, false],
  );
  assert.equal(f.requests.length, 0);
  assert.equal(f.inputs.length, 0);
  const diag = JSON.stringify(diagnosticState(f.rt.diagnostics()));
  assert.match(diag, /COMPUTER_RT_INTENT_ANSWER/);
  assert.doesNotMatch(diag, /semana|何週間|Private tab/);
  await f.rt.stop();
  assert.equal(voices.at(-1).aborted, true);
});
test('whole cross-app task, unresolved button and clarification go to the agent without generated arguments', async (t) => {
  const executed = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ goal }) =>
      goal === 'Ambiguous'
        ? { intent: 'clarify', reply: 'Which app?' }
        : { intent: 'task', reply: '' },
    task: async (goal, cap, signal, previous) => {
      assert.ok(cap.valid());
      executed.push({ goal, previous });
      return { ok: true, summary: 'done', verified: true, reason: 'completed', steps: 1 };
    },
  });
  const state = await f.rt.invoke({ op: 'desktop' });
  await f.say('Ambiguous');
  for (const text of [
    'В Блокноте, пожалуйста.',
    'У меня просьба — запусти браузер и затем посчитай сумму.',
    'Open Mail and then find the invoices.',
    'Click something not listed',
    '请打开计算器，然后计算十二乘以八。',
  ]) {
    assert.equal((await f.say(text)).phase, 'completed', text);
    assert.equal(executed.at(-1).goal, text);
  }
  assert.equal(executed[0].previous.goal, 'Ambiguous');
  assert.equal(executed[0].previous.clarificationQuestion, 'Which app?');
  const text = 'Vergleiche bitte ' + 'ä'.repeat(1400);
  await f.rt.invoke({ op: 'command', sessionId: state.sessionId, text });
  assert.equal(executed.at(-1).goal, text);
  assert.equal(executed.length, 6);
  assert.equal(f.inputs.length, 0);
});
test('follow-up context carries the verified result and never leaks an unverified request into a new task', async (t) => {
  const history = [];
  const executed = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ previous }) => {
      history.push(previous);
      return { intent: 'task', reply: '' };
    },
    task: async (goal, cap, signal, previous) => {
      executed.push(previous);
      const verified = executed.length === 1;
      return {
        ok: verified,
        verified,
        steps: 1,
        summary: verified ? '35*12 = 420' : 'Not completed',
      };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Open the calculator and multiply 35 by 12.');
  await f.say('Use that result for a comparison.');
  await f.say('Show the current result.');
  assert.equal(history[0]?.reply, '35*12 = 420');
  assert.equal(history[0]?.outcome, 'verified');
  assert.deepEqual(history[1], { outcome: 'unverified' });
  assert.equal(executed[2], undefined);
});

test('a screen question consults the active app read-only, navigation is rechecked, and background speech takes no action', async (t) => {
  let intent = 'screen',
    answers = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent, reply: '' }),
    advise: async ({ view, allowProposal, followLanguage }) => {
      assert.equal(allowProposal, false);
      assert.equal(followLanguage, true);
      assert.equal(view.windowId, '10');
      answers++;
      return { text: 'Tout va bien.' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  assert.equal((await f.say('Tu vois ce message ?')).summary, 'Tout va bien.');
  assert.equal(answers, 1);
  f.window.sensitive = true;
  assert.equal((await f.say('この表示を説明して')).phase, 'sensitive');
  assert.equal(answers, 1);
  f.window.sensitive = false;
  intent = 'ignore';
  const n = f.requests.length;
  await f.say('noise');
  assert.equal(f.requests.length, n);
  intent = 'nextTab';
  f.window.windowId = '28';
  assert.equal((await f.say('A la pestaña de al lado por favor')).phase, 'completed');
  assert.deepEqual(f.inputs, [['28', ['CTRL', 'TAB']]]);
});
test('switching directions in a different language does not replay the preceding tab request', async (t) => {
  const context = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ previous }) => {
      context.push(previous);
      // Reproduce a small local model confusing next and previous.
      return { intent: 'nextTab', reply: '' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Давай перейдём к следующей вкладке, пожалуйста.');
  await f.say('Would you mind taking me back to the previous tab, please?');
  assert.deepEqual(context, [undefined, undefined]);
  assert.match(JSON.stringify(f.rt.diagnostics()), /COMPUTER_RT_TAB_DIRECTION_CORRECTED/);
  assert.deepEqual(f.inputs, [
    ['10', ['CTRL', 'TAB']],
    ['10', ['CTRL', 'SHIFT', 'TAB']],
  ]);
});
test('a late model can read the screen and handle tabs outside the browser without sending browser keys', async (t) => {
  let model = null;
  const tasks = [];
  const f = fixture(t, {
    model: () => model,
    advise: async () => ({ text: 'Editor' }),
    task: async (goal) => {
      tasks.push(goal);
      return { ok: true, steps: 1, verified: true, summary: 'OK' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  model = selected;
  f.window.executable = 'notepad.exe';
  assert.equal((await f.say('What do you see?')).summary, 'Editor');
  await f.say('Next tab');
  assert.deepEqual(tasks, ['Next tab']);
  f.window.sensitive = true;
  assert.equal((await f.say('Next tab')).phase, 'sensitive');
  assert.equal(tasks.length, 1);
  assert.equal(f.inputs.length, 0);
});
test('a premature description from the router is discarded before reading the active window', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: desktopInterpreter({
      url: 'http://127.0.0.1:7654',
      fetchImpl: async () => response('screen', 'An invisible error dialog'),
    }),
    advise: async ({ view, allowProposal }) => {
      assert.equal(allowProposal, false);
      assert.equal(view.windowId, '10');
      return { text: 'Una ventana del navegador.' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const result = await f.say('Me puedes explicar lo que ves en mi pantalla?');
  assert.equal(result.summary, 'Una ventana del navegador.');
  assert.equal(f.inputs.length, 0);
});
test('routing cannot inject an OS command or replay an action, even after a failed schema request', async (t) => {
  assert.throws(() => desktopInterpreter({ url: 'https://remote.test' }));
  for (const packet of [
    { intent: 'task', reply: '', url: 'file:///bad' },
    { intent: 'task', reply: 'run' },
    { intent: 'execute', reply: '' },
    { intent: 'answer', reply: '' },
  ])
    assert.equal(parseIntent({ done: true, message: { content: JSON.stringify(packet) } }), null);
  const calls = [];
  const interpret = desktopInterpreter({
    url: 'http://127.0.0.1:7654',
    fetchImpl: async (_, options) => {
      calls.push(JSON.parse(options.body));
      return calls.length === 1 ? new Response('', { status: 422 }) : response('task');
    },
  });
  let actions = 0;
  const f = fixture(t, {
    interpret,
    model: () => selected,
    task: async () => {
      actions++;
      return { ok: true, summary: 'OK' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Trouve le calendrier');
  assert.ok(calls[0].format);
  assert.ok(!calls[1].format);
  assert.equal(actions, 1);
  assert.match(JSON.stringify(f.rt.diagnostics()), /422/);
});
test('a superseded model result cannot start a task after Escape or another command', async (t) => {
  const late = Promise.withResolvers();
  let actions = 0;
  const f = fixture(t, {
    interpret: () => late.promise,
    model: () => selected,
    task: async () => {
      actions++;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const pending = f.say('Podrías abrir la carpeta');
  await f.say('Stop');
  late.resolve({ intent: 'task', reply: '' });
  await pending;
  assert.equal(actions, 0);
  assert.equal(f.rt.active, false);
});
test('auto detection cannot provide languages missing from the active ASR model', () => {
  const config = {
    language: 'auto',
    engine: 'cohere-transcribe-2.0-nano',
    preferred: { id: 'ru', recognizer: 'parakeet-v3' },
    supports: () => false,
    baseline: () => true,
    installed: () => true,
  };
  assert.deepEqual(liveDecoder(config), { language: 'auto-europe', useDefault: true });
  assert.deepEqual(liveDecoder({ ...config, baseline: (id) => id === 'auto' }), {
    language: 'auto',
    useDefault: true,
  });
  assert.equal(liveDecoder({ ...config, baseline: () => false }), null);
  assert.equal(liveDecoder({ ...config, supports: () => true }), null);
  assert.equal(liveDecoder({ ...config, language: 'off' }), null);
  assert.deepEqual(liveDecoder({ ...config, preferred: { id: 'hi', recognizer: 'whisper' } }), {
    language: 'auto',
    useDefault: true,
  });
});
test('a matching explicit speech language stays fixed for short spoken commands', () => {
  for (const [language, engine] of [
    ['en', 'parakeet-tdt-0.6b-v2'],
    ['fr', 'cohere-transcribe-2.0-nano'],
  ]) {
    const config = {
      language,
      engine,
      preferred: { id: language },
      supports: () => true,
      baseline: () => true,
      installed: () => true,
    };
    assert.equal(liveDecoder(config), null);
    assert.ok(liveDecoder({ ...config, preferred: { id: 'de' } }));
  }
});
test('temporary multilingual recognition uses existing models, restores the normal mic and never doubles PCM', async (t) => {
  const config = { language: 'en', engine: 'parakeet-tdt-0.6b-v2' };
  assert.equal(liveLanguage({ ...config, installed: () => true }), 'auto-europe');
  assert.equal(liveLanguage({ ...config, installed: (id) => id === 'auto' }), 'auto');
  assert.equal(liveLanguage({ ...config, installed: () => false }), null);
  assert.equal(liveLanguage({ ...config, language: 'auto', installed: () => true }), null);
  const { mic, worker } = micSetup(t);
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  let primary = 0,
    secondary = 0,
    closed = 0;
  worker.send = async (command) => {
    if (command.type === 'pcm') primary++;
  };
  const multi = Object.assign(new EventEmitter(), {
    language: 'auto-europe',
    send: async (cmd) => {
      if (cmd.type !== 'pcm') return;
      secondary++;
      const ev = { sessionId: cmd.sessionId, utterance: 0 };
      multi.emit('activity', { ...ev, phase: 'speech' });
      multi.emit('transcript', { ...ev, final: true, text: 'Переключи вкладки.' });
    },
    close() {
      closed++;
    },
  });
  const binder = new DesktopMicrophone({ mic, available: () => true, multilingual: () => multi });
  const commands = [];
  const ac = new AbortController();
  const release = await binder.bind({
    signal: ac.signal,
    onSpeech() {},
    onText: (t) => commands.push(t),
    onLost: () => assert.fail('unexpected mic loss'),
  });
  const packet = { sessionId, pcm: new Uint8Array(64) };
  await mic.audio({ ...packet, sequence: 0 });
  assert.deepEqual(commands, ['Переключи вкладки.']);
  assert.equal(mic.diagnostics().language, 'auto-europe');
  assert.deepEqual([primary, secondary], [0, 1]);
  ac.abort();
  release();
  await mic.audio({ ...packet, sequence: 1 });
  assert.deepEqual([primary, secondary, closed], [1, 1, 1]);
  assert.equal(mic.snapshot().wakeState, 'waiting');
  assert.equal(mic.diagnostics().language, 'en');
});

test('a whole named inbox request skips the planner, but a second task is never discarded', () => {
  for (const goal of [
    'Open Yandex Mail.',
    'Please open my Yandex inbox.',
    'Go to mail on Yandex',
    'Открой Яндекс Почту.',
    'Открой мне, пожалуйста, почту на Яндексе.',
    'Зайди в Яндекс почту.',
    'Перейди на почту Яндекса',
  ])
    assert.equal(desktopDestination(goal)?.url, 'https://mail.yandex.ru/', goal);
  for (const goal of [
    'Open Yandex Mail and tell me if I have unread messages.',
    'Do not open Yandex Mail',
    'Открой почту Яндекса и удали письмо',
    'Перейди в Яндекс',
    'Open Yandex Mail.exe',
    'Please open my Yandex inbox on a different profile',
    'Open my mail unless it is locked',
  ])
    assert.ok(!desktopDestination(goal), goal);
});

test('only an exact launchable catalog entry can take the shortcut', () => {
  const app = { name: 'Sound Forge', launch: true };
  const known = { availableApps: () => [app] };
  assert.deepEqual(desktopDestination('Launch Sound Forge', known), { queries: ['Sound Forge'] });
  assert.ok(!desktopDestination('Launch Sound', known));
  assert.ok(!desktopDestination('Launch Sound Forge.exe', known));
  assert.ok(!desktopDestination('Launch Sound Forge and edit the file', known));
  assert.ok(!desktopDestination('Launch Sound Forge', { availableApps: () => [app, app] }));
  assert.ok(
    !desktopDestination('Launch Sound Forge', { availableApps: () => [{ ...app, launch: false }] }),
  );
});

test('early pause hints never submit provisional audio or leak it to the next session', async (t) => {
  const { mic, worker } = micSetup(t);
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  const received = [],
    sent = [];
  worker.send = async (command) => sent.push(command);
  const release = await mic.bindRealtime({
    onSpeech() {},
    onLost() {},
    shortEndpoint: (text) => text === 'Next tab',
    onText: (text) => received.push(text),
    signal: signal(),
  });
  assert.equal(sent[0].adaptiveEndpoint, true);
  const endpoint = { sessionId, utterance: 1, revision: 2, text: 'Next tab' };
  worker.emit('endpoint', endpoint);
  worker.emit('activity', { sessionId, utterance: 1, phase: 'speech' });
  worker.emit('endpoint', { ...endpoint, text: 'Next tab and' });
  worker.emit('endpoint', { ...endpoint, sessionId: 'stale' });
  worker.emit('endpoint', endpoint);
  assert.deepEqual(received, []);
  worker.emit('transcript', { ...endpoint, text: 'Next tab and scroll down', final: true });
  worker.emit('endpoint', endpoint);
  release();
  worker.emit('endpoint', endpoint);
  assert.deepEqual(received, ['Next tab and scroll down']);
  assert.deepEqual(
    sent.filter((event) => event.type === 'short-endpoint'),
    [{ type: 'short-endpoint', sessionId, utterance: 1, revision: 2 }],
  );
});

test('a later command can supersede an unresolved screen read before the first second', async (t) => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let answered = 0;
  const f = fixture(t, {
    now: () => 10,
    model: () => selected,
    advise: async () => {
      answered++;
      return { text: 'old' };
    },
    reader: () => ({
      read: () => {
        started.resolve();
        return release.promise;
      },
      close() {},
    }),
  });
  await f.rt.invoke({ op: 'desktop' });
  const reading = f.say('Read the screen');
  await started.promise;
  const next = f.say('Next tab');
  try {
    // Let the new command drain. The previous native reader is still busy.
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(f.inputs, [['10', ['CTRL', 'TAB']]]);
  } finally {
    release.resolve(structuredClone(f.window));
    await Promise.all([reading, next]);
  }
  assert.equal(answered, 0);
  assert.ok((await next).result?.verified);
});

test('a screen request interrupts a long task and navigation waits for native cleanup', async (t) => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  let taskSignal;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async (_goal, _cap, signal) => {
      taskSignal = signal;
      started.resolve();
      await release.promise;
      return { ok: true, verified: true, summary: 'stale answer' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const work = f.say('Organise my test playlist');
  await started.promise;
  const abandoned = f.say('Read the screen');
  assert.equal(taskSignal.aborted, true);
  const next = f.say('Следующая вкладка');
  assert.equal(taskSignal.aborted, true);
  assert.equal(f.inputs.length, 0);
  release.resolve();
  await Promise.all([work, abandoned]);
  assert.ok((await next).result.verified);
  assert.deepEqual(f.inputs, [['10', ['CTRL', 'TAB']]]);
  assert.match(JSON.stringify(f.rt.diagnostics()), /VOICE_INTERRUPT/);
});

test('cancel task keeps voice ready and an old interpretation cannot start an action', async (t) => {
  const wait = Promise.withResolvers();
  let actions = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: () => wait.promise,
    task: async () => {
      actions++;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const first = f.say('Organise my test playlist');
  const state = await f.say('Отмени задачу');
  assert.equal(state.phase, 'cancelled');
  assert.ok(state.active);
  wait.resolve({ intent: 'task', reply: '' });
  await first;
  assert.equal(actions, 0);
  assert.ok((await f.say('Previous tab')).result.verified);
  assert.equal((await f.say('Cancel the current task')).phase, 'cancelled');
  assert.equal((await f.say('Stop')).active, false);
});

test('an in-progress spoken reply is cancelled by a new command, without cancelling the session', async (t) => {
  let reply;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'answer', reply: 'Answer' }),
    speak: (_text, signal) => {
      reply = signal;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('What is an atom?');
  assert.equal(reply.aborted, false);
  f.rt.interrupt(f.rt.session);
  assert.equal(reply.aborted, false);
  assert.ok((await f.say('Next tab')).result.verified);
  assert.equal(reply.aborted, true);
});

test('only whole spoken hostnames qualify for an immediate HTTPS launch', () => {
  for (const goal of [
    'Open example dot com.',
    'Go to example.com.',
    'Открой сайт example точка ком.',
    'Abre example punto com.',
  ])
    assert.equal(desktopDestination(goal)?.url, 'https://example.com/', goal);
  for (const goal of [
    'Open localhost',
    'Open 127.0.0.1',
    'Open file:///example.com',
    'Open example.com:90',
    'Open user@example.com',
    'Open example.com/test',
    'Open example.com and say hello',
    'Do not open example.com',
    'Open example.exe',
    'Open javascript:example.com',
    'Open xn--abc.com',
    'Open -bad.com',
    'Open https://example.com/?token=hello',
  ])
    assert.ok(!desktopDestination(goal), goal);
});

test('a temporary model failure preserves the schema and performs a single action', async (t) => {
  for (const fault of [502, 503, 504, 'ECONNRESET']) {
    const calls = [];
    const f = fixture(t, {
      model: () => selected,
      interpret: desktopInterpreter({
        url: 'http://127.0.0.1:7654',
        fetchImpl: async (_url, options) => {
          calls.push(options.body);
          if (calls.length === 1) {
            if (typeof fault === 'number') return new Response(null, { status: fault });
            throw Object.assign(Error('lost'), { cause: { code: fault } });
          }
          return Response.json({
            done: true,
            message: { content: JSON.stringify({ intent: 'task', reply: '' }) },
          });
        },
      }),
      task: async () => {
        actions++;
        return { ok: true, verified: true, summary: 'Done' };
      },
    });
    let actions = 0;
    await f.rt.invoke({ op: 'desktop' });
    await f.say('Organise my test playlist');
    assert.equal(actions, 1);
    assert.equal(calls.length, 2);
    assert.equal(calls[0], calls[1]);
  }
});

test('microphone watchdog distinguishes silent samples from a lost stream and detaches on release', async (t) => {
  const { mic } = micSetup(t);
  const { sessionId } = await mic.start();
  mic.confirm(sessionId);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  mic.now = () => Date.now();
  const losses = [];
  const release = await mic.bindRealtime({
    onSpeech() {},
    onText() {},
    onLost: (reason) => losses.push(reason),
    signal: signal(),
  });
  t.mock.timers.tick(6000);
  await mic.audio({ sessionId, sequence: 0, pcm: new Uint8Array(6400) });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(4000);
  assert.deepEqual(losses, []);
  t.mock.timers.tick(2001);
  assert.deepEqual(losses, ['micStalled']);
  release();
  t.mock.timers.tick(9000);
  assert.equal(losses.length, 1);
});

test('live undo is confined to an unchanged focused editable target and requires a changed value afterwards', async (t) => {
  const f = fixture(t);
  await f.rt.invoke({ op: 'desktop' });
  assert.equal((await f.say('Undo')).result?.reason, 'editFocus');
  assert.equal(f.inputs.length, 0);
  const field = { role: 'Edit', id: 'editor', version: 'a'.repeat(64), actions: ['set'] };
  f.window.focusId = field.id;
  f.window.controls.push(field);
  f.control.execute = async (input) => {
    f.inputs.push(input.keys);
    field.version = 'b'.repeat(64);
    return { ok: true };
  };
  assert.ok((await f.say('Отмени ввод')).result?.verified);
  assert.deepEqual(f.inputs, [['CTRL', 'Z']]);
  assert.equal((await f.say('Undo typing')).result?.verified, false);
  assert.equal(f.inputs.length, 2);
  f.window.sensitive = true;
  assert.equal((await f.say('Undo')).phase, 'sensitive');
  assert.equal(f.inputs.length, 2);
});

test('a merged voice hostname or uncertain spelling asks for clarification without dispatch', async (t) => {
  let plans = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => {
      plans++;
      return { intent: 'task', reply: '' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const text of [
    'OpenExample.com',
    'Открой сайт Экземпл Точка ком.',
    'Открой сайт Экземпл.ком',
  ]) {
    assert.equal((await f.say(text)).phase, 'answered');
  }
  assert.equal(plans, 0);
  assert.equal(f.inputs.length, 0);
  assert.equal(f.requests.length, 0);
});

test('only an explicitly unsent tab selection may refresh, once and on the identical strip', async (t) => {
  for (const reason of ['label', 'order', 'unknown', 'repeated']) {
    const f = fixture(t);
    for (const c of f.window.controls)
      Object.assign(c, { browserTab: true, actions: ['select'], label: c.id });
    const perform = f.control.execute;
    let attempts = 0;
    f.control.execute = async (...args) => {
      attempts++;
      if (attempts === 1 || reason === 'repeated') {
        if (reason === 'order') f.window.controls.reverse();
        f.window.controls[1].label += ' - extra info';
        throw Object.assign(Error('stale'), {
          code: 'COMPUTER_TARGET_STALE',
          ...(reason !== 'unknown' && { inputPerformed: false }),
        });
      }
      return perform(...args);
    };
    await f.rt.invoke({ op: 'desktop' });
    const state = await f.say('Next tab');
    assert.equal(state.result.verified, reason === 'label', reason);
    assert.equal(attempts, ['label', 'repeated'].includes(reason) ? 2 : 1, reason);
    assert.equal(f.inputs.length, reason === 'label' ? 1 : 0);
  }
});

test('a new free-form request preempts planning before a slow gateway can retry', async (t) => {
  const started = Promise.withResolvers();
  let actions = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: async ({ goal, previous }) => {
      assert.equal(previous, undefined);
      return goal.includes('playlist')
        ? { intent: 'task', reply: '' }
        : { intent: 'answer', reply: 'Новый ответ' };
    },
    task: async (_, capability, signal) => {
      started.resolve();
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      signal.throwIfAborted();
      actions++;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const first = f.say('Organise my test playlist');
  await started.promise;
  const second = await f.say('Какой сегодня день?');
  assert.equal(second.summary, 'Новый ответ');
  assert.equal(second.active, true);
  await first;
  assert.equal(actions, 0);
  assert.match(JSON.stringify(f.rt.diagnostics()), /VOICE_INTERRUPT/);
});

test('a stalled classifier cannot hold the next free-form command or replay after it', async (t) => {
  const late = Promise.withResolvers();
  let actions = 0;
  const f = fixture(t, {
    model: () => selected,
    interpret: ({ goal }) =>
      goal.includes('playlist') ? late.promise : { intent: 'answer', reply: 'Fresh' },
    task: () => {
      actions++;
    },
  });
  const { sessionId } = await f.rt.invoke({ op: 'desktop' });
  const slow = f.say('Organise my test playlist');
  const current = await f.rt.invoke({ op: 'command', sessionId, text: 'What is hashing?' });
  assert.equal(current.summary, 'Fresh');
  await slow;
  late.resolve({ intent: 'task', reply: '' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(actions, 0);
  assert.equal(f.rt.snapshot().summary, 'Fresh');
});

test('a delayed visual answer cannot cover a newer voice command', async (t) => {
  const late = Promise.withResolvers(),
    started = Promise.withResolvers();
  const f = fixture(t, {
    model: () => selected,
    advise: () => {
      started.resolve();
      return late.promise;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const slow = f.say('Read the current document.');
  await started.promise;
  const current = await f.say('Предыдущая вкладка');
  assert.equal(current.result?.verified, true);
  await slow;
  late.resolve({ text: 'Old observation' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.inputs, [['10', ['CTRL', 'SHIFT', 'TAB']]]);
  assert.equal(f.rt.snapshot().phase, 'completed');
});

test('while speaking, hold the old model decision until empty speech or replacement is known', async (t) => {
  for (const replace of [false, true]) {
    const result = Promise.withResolvers();
    let actions = 0;
    const f = fixture(t, {
      model: () => selected,
      interpret: () => result.promise,
      task: async () => {
        actions++;
        return { ok: true, verified: true, summary: 'Done', steps: 1 };
      },
    });
    await f.rt.invoke({ op: 'desktop' });
    const work = f.say('Organise my test playlist');
    f.speech(71);
    f.speech(72);
    result.resolve({ intent: 'task', reply: '' });
    f.final(71, '');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(actions, 0);
    await f.final(72, replace ? 'Next tab' : '');
    await work;
    assert.equal(actions, replace ? 0 : 1);
    assert.equal(f.inputs.length, replace ? 1 : 0);
  }
});

test('the selected model resolves a spoken application or site in one turn without reading the screen', async (t) => {
  const calls = [],
    actions = [],
    plans = [];
  const decisions = [
    { intent: 'launch', target: 'Krita', reply: '' },
    { intent: 'launch', target: 'Дискорд', reply: '' },
    { intent: 'search', target: 'YouTube', reply: 'jazz & bass' },
    { intent: 'launch', target: 'Stardew', reply: '' },
  ];
  const f = fixture(t, {
    model: () => selected,
    interpret: desktopInterpreter({
      url: 'http://127.0.0.1:7654',
      fetchImpl: async (_, options) => {
        const body = JSON.parse(options.body);
        calls.push(body.model);
        assert.equal(body.think, false);
        return Response.json({
          done: true,
          message: { content: JSON.stringify(decisions.shift()) },
        });
      },
    }),
    applications: {
      availableApps: () => [],
      findApplications: async (name, _, opts) => {
        assert.equal(opts.exact, true);
        return ['Krita', 'Discord'].includes(name) ? [{ id: 'local-' + name }] : [];
      },
      execute: async (_, args) => {
        actions.push(args);
        return { ok: true, windowVerified: true };
      },
    },
    task: async (goal, _cap, _signal, _prev, scope) => {
      plans.push([goal, scope.applicationName]);
      return { ok: true, verified: true, summary: 'OK' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const goal of [
    'Me gustaría usar Krita',
    'Давай-ка откроем Дискорд',
    'Sur YouTube cherche jazz & bass',
    'I feel like playing Stardew',
  ])
    await f.say(goal);
  assert.deepEqual(calls, Array(4).fill(selected.name));
  assert.deepEqual(
    actions.slice(0, 2).map((a) => a.appId),
    ['local-Krita', 'local-Discord'],
  );
  assert.equal(new URL(actions[2].url).searchParams.get('search_query'), 'jazz & bass');
  assert.deepEqual(plans, [['I feel like playing Stardew', 'Stardew']]);
  assert.deepEqual(f.requests, []);
  assert.ok(Number.isInteger(f.rt.diagnostics().lastIntentMs));
  assert.doesNotMatch(JSON.stringify(f.rt.diagnostics()), /Stardew|Krita|jazz/);
});

test('open-ended writing previews the model draft on the exact field and never presses Enter', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'draft', target: 'address bar', reply: 'Северное сияние' }),
  });
  f.window.controls.push({
    id: '3',
    role: 'Edit',
    label: 'Address and search bar',
    actions: ['set'],
    empty: true,
  });
  await f.rt.invoke({ op: 'desktop' });
  const state = await f.say('Напиши что-нибудь в адресной строке');
  assert.equal(state.phase, 'confirm');
  assert.equal(state.confirmation.text, 'Северное сияние');
  assert.deepEqual(f.inputs, []);
});

test('semantic actions cannot invent an app, inject parameters, discard constraints or leak drafts', async () => {
  const { modelRoute } = await import('../apps/desktop/realtime/routing.mjs');
  const route = (goal, intent, target, reply = '') =>
    modelRoute({
      goal,
      interpret: async () => ({ intent, target, reply }),
      valid: () => true,
      signal: signal(),
      onEvent() {},
    });
  for (const goal of [
    'Could you start Krita',
    'Do not open Blender',
    'Please open C:\\Programs\\Blender',
    'Launch Blender --debug',
  ])
    assert.equal((await route(goal, 'launch', 'Blender')).kind, 'notice', goal);
  assert.equal(
    (await route('Try Blender and then open Settings', 'launch', 'Blender')).kind,
    'task',
  );
  assert.equal(
    (await route('Find something on YouTube', 'search', 'YouTube', 'unrelated')).kind,
    'task',
  );
  assert.equal((await route('Put hello in Subject', 'write', 'Subject', 'goodbye')).kind, 'notice');
  assert.equal((await route('Go to the first tab', 'nextTab', '')).kind, 'notice');
  for (const packet of [
    { intent: 'launch', target: 'Editor', reply: '', args: '--admin' },
    { intent: 'draft', target: 'Title', reply: 'x\nsend' },
    { intent: 'search', target: 'YouTube', reply: '' },
  ])
    assert.equal(parseIntent({ done: true, message: { content: JSON.stringify(packet) } }), null);
});

test('spoken Steam titles can omit an edition number only if the library is unambiguous', async () => {
  const { matchSteamTitle } = await import('../apps/desktop/steam-library.mjs');
  const game = { appId: '1', name: 'Cyberpunk 2077' };
  const other = { appId: '2', name: 'Cyberpunk 2080' };
  const spoken = { spoken: true };
  for (const name of ['Cyberpunk', 'киберпанк']) {
    assert.equal(matchSteamTitle(name, [game]), null);
    assert.equal(matchSteamTitle(name, [game], spoken), game);
    assert.equal(matchSteamTitle(name, [game, other], spoken), null);
    assert.equal(matchSteamTitle(name + ' 2078', [game], spoken), null);
  }
  assert.equal(
    matchSteamTitle('Dungeons', [{ appId: '4', name: 'Dungeons 3' }], spoken)?.appId,
    '4',
  );
  assert.equal(matchSteamTitle('Cyber', [game], spoken), null);
});

test('spoken Steam names tolerate word breaks without guessing editions', async () => {
  const { matchSteamTitle } = await import('../apps/desktop/steam-library.mjs');
  const game = { appId: '23', name: 'Half-Life 2' };
  const other = { appId: '24', name: 'Half-Life 3' };
  const spoken = { spoken: true };
  for (const title of ['Half Life two', 'Half Life 2', 'Halflife 2']) {
    assert.equal(matchSteamTitle(title, [game, other], spoken), game);
    assert.equal(matchSteamTitle(title, [game, other]), null);
  }
  assert.equal(matchSteamTitle('Half Life two', [other], spoken), null);
  assert.equal(matchSteamTitle('Half Life 12', [{ ...game, name: 'Half-Life 1.2' }], spoken), null);
  assert.equal(matchSteamTitle('Half Life', [game, other], spoken), null);
  assert.equal(
    matchSteamTitle('Half Life 2', [game, { ...other, name: 'Halflife 2' }], spoken),
    null,
  );
  const sequel = { appId: '25', name: 'HELLDIVERS 2' };
  assert.equal(matchSteamTitle('Хеллдайверс два', [sequel], spoken), sequel);
  assert.equal(matchSteamTitle('Хеллдайверс три', [sequel], spoken), null);
});

test('retrying a generated draft cannot turn a link into a launch or change the field', async () => {
  for (const replacement of [
    { intent: 'launch', target: 'Editor', reply: '' },
    { intent: 'draft', target: 'Subject', reply: 'A good day' },
    { intent: 'draft', target: 'Title', reply: 'Moonlight' },
  ]) {
    const replies = [
      { intent: 'draft', target: 'Title', reply: 'https://example.com' },
      replacement,
    ];
    const decide = desktopInterpreter({
      url: 'http://127.0.0.1:7654',
      fetchImpl: async () =>
        Response.json({ done: true, message: { content: JSON.stringify(replies.shift()) } }),
    });
    const result = await decide({
      model: selected,
      language: 'en',
      goal: 'Suggest something for Title',
      signal: signal(),
    });
    assert.equal(replies.length, 0);
    assert.deepEqual(result, replacement.reply === 'Moonlight' ? replacement : null);
  }
});

test(
  'a fresh Play command takes over a long task, reads the new launcher and does not wait for another plan',
  { timeout: 5000 },
  async (t) => {
    const seen = [],
      phases = [];
    const started = Promise.withResolvers();
    const f = fixture(t, {
      model: () => selected,
      indicate: (value) => phases.push(value?.phase),
      interpret: async ({ goal }) =>
        /play|плей/iu.test(goal)
          ? {
              intent: 'activate',
              target: goal.includes('button') ? 'play button' : 'Play',
              reply: '',
            }
          : { intent: 'task', reply: '' },
      task: async (goal, cap, signal, prev, scope) => {
        if (!scope?.visible) {
          started.resolve();
          return new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          );
        }
        seen.push(scope.visible);
        return { ok: true, steps: 1, verified: true, summary: 'Button clicked.' };
      },
    });
    await f.rt.invoke({ op: 'desktop' });
    const first = f.say('Prepare a complicated report');
    await started.promise;
    Object.assign(f.window, { executable: 'REDlauncher.exe', windowId: '51', controls: [] });
    f.speech(42);
    assert.equal(phases.at(-1), 'listening');
    await f.final(42, 'Press Play');
    await first;
    await f.say('Нажми плей');
    await f.say('All right, now I want you to hit the play button.');
    assert.equal(seen.length, 3, JSON.stringify(f.rt.snapshot()));
    assert.ok(seen.every((v) => v.launcher && v.binding.windowId === '51'));
  },
);

test('a spoken write or named press missing from UIA can inspect the same window before giving up', async (t) => {
  const requests = [];
  const f = trackedDesktop(t, {
    observation: () => ({
      close() {},
      pin: async () => async () => {},
      readState: async () => f.window,
    }),
    model: () => ({ ...selected, vision: true }),
    interpret: async ({ goal }) =>
      goal.startsWith('In ')
        ? { intent: 'write', target: 'search bar', reply: 'hello' }
        : goal.startsWith('Hit')
          ? { intent: 'activate', target: 'Orion', reply: '' }
          : { intent: 'clarify', reply: 'Which control?' },
    task: async (goal, cap, signal, previous, options) => {
      await options.beforeInput?.(signal);
      requests.push(options.visible);
      return { ok: true, verified: true, summary: 'Done', steps: 1 };
    },
  });
  f.window.controls.forEach((c) => {
    c.actions = ['select'];
    c.browserTab = true;
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('In the search bar type hello');
  await f.say('Hit the Orion button.');
  await f.say('Click on the Oriyon.');
  await f.say('Open them.');
  assert.deepEqual(
    requests.map((r) => [r?.label, r?.entry, r?.binding.windowId]),
    [
      ['search bar', 'hello', '10'],
      ['Orion', undefined, '10'],
      ['Oriyon', undefined, '10'],
    ],
  );
  assert.equal(f.inputs.length, 0);
});

test('spoken address focus reaches the same observed field for activation and window task', async (t) => {
  const requests = [];
  const f = trackedDesktop(t, {
    observation: () => ({
      close() {},
      pin: async () => async () => {},
      readState: async () => f.window,
    }),
    model: () => ({ ...selected, vision: true }),
    interpret: async ({ goal }) =>
      goal.startsWith('Click')
        ? { intent: 'activate', target: 'address bar', reply: '' }
        : { intent: 'windowTask', target: '', reply: '' },
    task: async (goal, cap, signal, previous, options) => {
      await options.beforeInput?.(signal);
      requests.push(options.visible);
      return { ok: true, verified: true, summary: 'Focused', steps: 1 };
    },
  });
  f.window.controls.forEach((c) => {
    c.actions = ['select'];
    c.browserTab = true;
  });
  f.window.controls.push({
    id: 'address',
    role: 'Edit',
    label: 'Address and search bar',
    actions: ['set'],
    editable: true,
    browserAddress: true,
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Click on the address bar.');
  await f.say('Нажми на адресную строку.');
  assert.deepEqual(
    requests.map((r) => [r?.description, r?.entry, r?.binding.windowId]),
    [
      ['address bar', undefined, '10'],
      ['адресную строку', undefined, '10'],
    ],
  );
  assert.equal(f.inputs.length, 0);
});

test('a set-only edit matching a spoken click requests focus without changing its text', async (t) => {
  const requests = [];
  const f = trackedDesktop(t, {
    model: () => ({ ...selected, vision: true }),
    interpret: async () => ({ intent: 'activate', target: 'Subject', reply: '' }),
    task: async (goal, cap, signal, previous, options) => {
      requests.push(options.visible);
      return { ok: true, verified: true, summary: 'Focused', steps: 1 };
    },
  });
  f.window.controls.forEach((c) => {
    c.actions = ['select'];
    c.browserTab = true;
  });
  f.window.controls.push({
    role: 'Edit',
    label: 'Subject',
    id: 'editor',
    actions: ['set'],
    empty: false,
    webContent: true,
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Click on Subject');
  assert.deepEqual(
    requests.map((r) => [r?.label, r?.entry]),
    [['Subject', undefined]],
  );
  assert.equal(f.inputs.length, 0);
});

test('a translated native edit is still resolved before visual dictation', async (t) => {
  let matches = 0,
    screenshots = 0;
  const f = trackedDesktop(t, {
    model: () => ({ ...selected, vision: true }),
    interpret: async () => ({ intent: 'write', target: 'Subject', reply: 'hello' }),
    matchFields: async ({ choices }) => {
      matches++;
      return [choices.indexOf('Тема')];
    },
    task: async () => {
      screenshots++;
    },
  });
  f.window.controls.forEach((c) => {
    c.actions = ['select'];
    c.browserTab = true;
  });
  f.window.controls.push({
    role: 'Edit',
    label: 'Тема',
    id: 'editor',
    actions: ['set'],
    empty: true,
    webContent: true,
  });
  const writes = [];
  const execute = f.control.execute;
  f.control.execute = async (op, ...args) => {
    writes.push(op.controlId);
    return execute(op, ...args);
  };
  await f.rt.invoke({ op: 'desktop' });
  const result = await f.say('Put hello in Subject');
  assert.equal(matches, 1);
  assert.equal(screenshots, 0);
  assert.deepEqual(writes, ['editor']);
  // The fixture changes tabs on input. Never retry this write visually.
  assert.equal(result.result?.reason, 'uncertain');
});

test('unexposed named controls can use vision after confirmation, without granting a second window', async (t) => {
  const scopes = [];
  const f = fixture(t, {
    model: () => ({ ...selected, vision: true }),
    interpret: async () => ({ intent: 'activate', target: 'Preview', reply: '' }),
    task: async (_goal, _cap, _signal, _prev, scope) => {
      scopes.push(scope);
      return { ok: true, verified: true, summary: 'Clicked.' };
    },
  });
  const { sessionId } = await f.rt.invoke({ op: 'desktop' });
  const typed = (text) => f.rt.invoke({ op: 'command', sessionId, text });
  const request = await typed('Press Preview');
  assert.equal(request.confirmation?.label, 'Preview', JSON.stringify(request));
  assert.equal(scopes.length, 0);
  await f.rt.invoke({ op: 'confirm', sessionId: request.sessionId, id: request.confirmation.id });
  assert.equal(scopes.length, 1);
  assert.equal(scopes[0].visible.approved, true);
  assert.equal(scopes[0].visible.binding.windowId, '10');
  const second = await typed('Click Preview');
  f.window.stamp = 'b'.repeat(64);
  await f.rt.invoke({ op: 'confirm', sessionId: second.sessionId, id: second.confirmation.id });
  assert.equal(scopes.length, 1);
  await f.say('Press Preview');
  assert.equal(scopes.length, 2);
  assert.equal(scopes[1].visible.spoken, true);
});

test('local Steam dispatch uses one numeric URI, never replays input on cancellation and rejects non-numeric IDs', async () => {
  const { launchInstalledGame, pollSteam } = await import('../apps/desktop/steam-game-task.mjs');
  const controller = new AbortController();
  const game = { installed: true, appId: '1091500', name: 'Cyberpunk 2077' };
  const sent = [];
  const options = {
    signal: controller.signal,
    gameRunning: async () => false,
    phase: () => {},
    send: async (uri) => {
      sent.push(uri);
      return true;
    },
    waitFor: (fn, ms) => pollSteam(fn, ms, controller.signal),
    launchTimeout: 12000,
  };
  const invalid = await launchInstalledGame({ ...game, appId: '1091500/-args' }, options);
  assert.equal(invalid.status, 'steam_game_not_found');
  const task = launchInstalledGame(game, options);
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(task, { name: 'AbortError' });
  assert.deepEqual(sent, ['steam://rungameid/1091500']);
});

test('repeating a pending free-form voice request keeps the original classification, with an isolated trace per delivery', async (t) => {
  const { CommandTrace } = await import('../apps/desktop/diagnostics/command-trace.mjs');
  const commandTrace = new CommandTrace();
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  let calls = 0;
  const f = fixture(t, {
    model: () => selected,
    commandTrace,
    interpret: async () => {
      calls++;
      started.resolve();
      return gate.promise;
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  commandTrace.setEnabled(true);
  const phrase = 'Капри, а давай поработаем с таблицей';
  const first = f.say(phrase);
  await started.promise;
  const duplicate = f.say(phrase);
  gate.resolve({ intent: 'clarify', reply: 'Какой документ?' });
  await Promise.all([first, duplicate]);
  assert.equal(calls, 1);
  const [a, b] = commandTrace.snapshot().entries;
  assert.equal(a.recognized, phrase);
  assert.equal(a.intent, 'clarify');
  assert.equal(a.clarification, 'Какой документ?');
  assert.equal(a.route, 'clarify');
  assert.equal(a.phase, 'answered');
  assert.equal(b.phase, 'alreadyInterpreting');
  assert.doesNotMatch(JSON.stringify(f.rt.diagnostics()), /таблицей|документ/);
  assert.equal(f.inputs.length, 0);
});

test('semantic button suggestions show the exact translated label and require a fresh confirmed target', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'activate', target: 'предпросмотра', reply: '' }),
    matchFields: async ({ labels, choices }) => {
      assert.deepEqual(labels, ['предпросмотра']);
      assert.deepEqual(choices, ['Preview']);
      return [0];
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const button = {
    role: 'Button',
    label: 'Preview',
    id: '3',
    actions: ['invoke'],
    value: 'private value',
  };
  f.window.controls.push(button);
  const state = await f.say('Мне нужна кнопка предпросмотра');
  assert.equal(state.confirmation?.label, 'Preview', JSON.stringify(state));
  assert.equal(f.inputs.length, 0);
  button.label = 'Different';
  await f.rt.invoke({ op: 'confirm', sessionId: state.sessionId, id: state.confirmation.id });
  assert.equal(f.inputs.length, 0);
});

test('diagnostic decisions stay attached to the right turn when a slow classifier is interrupted', async (t) => {
  const { CommandTrace } = await import('../apps/desktop/diagnostics/command-trace.mjs');
  const commandTrace = new CommandTrace();
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  commandTrace.setEnabled(true);
  const f = fixture(t, {
    commandTrace,
    model: () => selected,
    interpret: async ({ goal }) => {
      if (goal.includes('playlist')) {
        started.resolve();
        return gate.promise;
      }
      return { intent: 'windowTask', reply: '' };
    },
    task: async (goal, cap, signal, previous, scope) => {
      scope.traceActions([{ action: 'observe', outcome: 'observed', label: 'sensitive title' }]);
      return { ok: false, steps: 0, reason: 'ambiguous', summary: 'private summary' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const first = f.say('Organise my test playlist');
  await started.promise;
  await f.say('Увеличь масштаб документа немного');
  await first;
  gate.resolve({ intent: 'launch', target: 'Late', reply: '' });
  await new Promise((resolve) => setImmediate(resolve));
  const [a, b] = commandTrace.snapshot().entries;
  assert.equal(a.phase, 'interrupted');
  assert.equal(a.intent, undefined);
  assert.equal(b.intent, 'windowTask');
  assert.equal(b.phase, 'review');
  assert.equal(b.resultCode, 'ambiguous');
  assert.deepEqual(b.actions, [{ action: 'observe', outcome: 'observed' }]);
  assert.doesNotMatch(JSON.stringify([a, b]), /sensitive title|private summary|Late/);
});

test('spoken app names tolerate wake punctuation and word breaks but not substitutions', async () => {
  const { modelRoute } = await import('../apps/desktop/realtime/routing.mjs');
  for (const [goal, target, allowed] of [
    ['Capri? Open Google Chrome.', 'Google Chrome', true],
    ['Open chat GPT.', 'ChatGPT', true],
    ['Abre Photo Shop', 'Photoshop', true],
    ['Открой Тест Про', 'ТестПро', true],
    ['Launch Studio Plus', 'StudioPro', false],
    ['Open Chat, GPT', 'ChatGPT', false],
  ]) {
    const route = await modelRoute({
      goal,
      interpret: async () => ({ intent: 'launch', target, reply: '' }),
      valid: () => true,
      signal: signal(),
      onEvent() {},
    });
    assert.equal(
      route.applicationName ?? route.destination?.queries?.[0],
      allowed ? target : undefined,
      JSON.stringify(route),
    );
  }
});

test('one spoken button needs no settings, sensitive clicks require a current, single-use voice decision', async (t) => {
  let now = 0;
  const f = fixture(t, { now: () => now });
  f.window.controls.push(
    { id: '3', role: 'Button', label: 'Preview', actions: ['invoke'] },
    { id: '4', role: 'Button', label: 'Delete', actions: ['invoke'] },
  );
  await f.rt.invoke({ op: 'desktop' });
  const preview = await f.say('Press Preview');
  assert.equal(f.inputs.length, 1, JSON.stringify(preview));
  const pending = await f.say('Press Delete');
  assert.equal(pending.confirmation?.label, 'Delete', JSON.stringify(pending));
  assert.equal(f.inputs.length, 1);
  const approved = await f.say('Confirm action.');
  assert.equal(f.inputs.length, 2, JSON.stringify(approved));
  await f.say('Confirm action.');
  await f.say('Press Delete');
  now += 21000;
  await f.say('подтверждаю действие');
  assert.equal(f.inputs.length, 2);
  await f.say('Press Delete');
  f.window.windowId = '51';
  await f.say('подтверждаю действие');
  assert.equal(f.inputs.length, 2);
});

test('repeating a command during the first analysis does not restart vision and a different command interrupts', async (t) => {
  const started = Promise.withResolvers();
  let calls = 0,
    clock = 100;
  const f = fixture(t, {
    now: () => clock,
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async (_goal, _cap, signal, _previous, scope) => {
      calls++;
      scope.trace('visionStart');
      clock += 500;
      scope.trace('visionReady');
      started.resolve();
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      );
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const first = f.say('Organise my test playlist');
  await started.promise;
  await f.say('Organise my test playlist');
  await f.say('Next tab');
  await first;
  assert.equal(calls, 1);
  assert.equal(f.inputs.length, 1);
  assert.deepEqual(f.rt.diagnostics().visionTimings, { samples: 1, totalMs: 500, maxMs: 500 });
  assert.doesNotMatch(JSON.stringify(f.rt.diagnostics()), /playlist/);
});
test('local structured intent prevents extra narration but keeps remote schema and host validation', async () => {
  const formats = [];
  const interpret = desktopInterpreter({
    url: 'http://127.0.0.1:8080',
    fetchImpl: async (_, opts) => {
      formats.push(JSON.parse(opts.body).format);
      return response('task');
    },
  });
  for (const remote of [false, true, undefined])
    await interpret({
      model: { name: 'model', remote },
      goal: 'Move the document',
      signal: signal(),
    });
  const branch = (intent) =>
    formats[0].anyOf.find((b) => b.properties.intent.enum.includes(intent));
  assert.equal(branch('task').properties.reply.const, '');
  assert.equal(branch('nextTab').properties.target.const, '');
  assert.equal(branch('write').properties.reply.type, 'string');
  assert.equal(branch('activate').properties.reply.const, '');
  assert.ok(formats[1].properties.intent.enum.includes('task'));
  assert.deepEqual(formats[2], formats[1]);
});

test('state requests without a native switch can describe a task, explicit fields stay local', async (t) => {
  const tasks = [];
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async (goal) => {
      tasks.push(goal);
      return { ok: true, verified: true, summary: 'done' };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Включи музыку');
  await f.say('Turn on night mode');
  await f.say('Enable "Export"');
  await f.say('Включи флажок Архив');
  assert.deepEqual(tasks, ['Включи музыку', 'Turn on night mode']);
});
test('reading a web document skips a detailed screenshot when native text supplies evidence', async (t) => {
  const evidence = 'The shuttle leaves tomorrow at eight.';
  let reads = 0;
  const f = fixture(t, {
    model: () => ({ ...selected, vision: true }),
    capture: async (_view, _signal, options) => {
      if (options?.format === 'png') reads++;
      return null;
    },
    advise: async ({ view }) => ({ text: evidence, evidence }),
  });
  f.window.controls.push({ id: '3', role: 'Text', label: evidence, webContent: true, actions: [] });
  await f.rt.invoke({ op: 'desktop' });
  const result = await f.say('Summarize this document');
  assert.equal(result.summary, evidence, JSON.stringify(result));
  assert.equal(f.rt.diagnostics().counts.document_text, 1);
  assert.equal(reads, 0);
});

test('full desktop voice grants only this turn and rechecks the exact target without a pending ticket', async (t) => {
  let full = true;
  const f = fixture(t, { fullAccess: () => full });
  f.window.controls.push({ id: '3', role: 'Button', label: 'Save', actions: ['invoke'] });
  const { sessionId } = await f.rt.invoke({ op: 'desktop' });
  const spoken = await f.say('Press Save');
  assert.equal(f.inputs.length, 1, JSON.stringify(spoken));
  assert.equal(spoken.confirmation, undefined);
  const typed = await f.rt.invoke({ op: 'command', sessionId, text: 'Press Save' });
  assert.equal(typed.confirmation?.label, 'Save');
  assert.equal(f.inputs.length, 1);
  full = false;
  assert.equal((await f.say('Press Save')).confirmation?.label, 'Save');
  assert.equal(f.inputs.length, 1);
});

test('voice rejects an identical tree after switching away and back, then rebinds on the next turn', async (t) => {
  let epoch = 0,
    targets = 0;
  const f = fixture(t, {
    fullAccess: () => true,
    input: () => ({ close() {} }),
    observation: () => ({
      close() {},
      pin: async () => {
        const before = epoch;
        return async () => {
          if (before !== epoch)
            throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        };
      },
    }),
    reader: () => ({
      read: async () => structuredClone(f.window),
      target: async () => {
        if (++targets === 1) epoch += 2;
        return { ...structuredClone(f.window), targeted: true };
      },
      close() {},
    }),
  });
  f.window.executable = 'Example.exe';
  f.window.controls = [
    { id: '3', role: 'Button', label: 'Save', actions: ['invoke'], probe: true },
  ];
  await f.rt.invoke({ op: 'desktop' });
  assert.equal((await f.say('Press Save')).phase, 'changed');
  assert.equal(f.inputs.length, 0);
  await f.say('Нажми Save');
  assert.equal(targets, 2);
  assert.equal(f.inputs.length, 1);
});

test('a different control after speech cannot inherit the original target', async (t) => {
  let reads = 0;
  const f = fixture(t, {
    fullAccess: () => true,
    reader: () => ({
      read: async () => ({
        ...structuredClone(f.window),
        controls: [
          ...structuredClone(f.window.controls),
          { id: ++reads === 1 ? '3' : '7', role: 'Button', label: 'Save', actions: ['invoke'] },
        ],
      }),
      close() {},
    }),
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Press Save');
  assert.equal(f.inputs.length, 0);
  assert.ok(reads > 1);
});

test('neither an acknowledgement nor an invented session action suspends the microphone', async (t) => {
  const f = fixture(t, {
    model: () => selected,
    interpret: async () => ({ intent: 'pause', reply: '' }),
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const text of ['Yeah.', 'Maybe later.', 'Ага.', 'Capri?', 'Джонни!']) {
    await f.say(text);
    assert.equal(f.rt.snapshot().paused, false);
    assert.equal(f.rt.snapshot().phase, 'ready');
  }
  await f.say('Pause.');
  assert.equal(f.rt.snapshot().paused, true);
});

test('a descriptive link cannot substitute a different number for a spoken identifier', async () => {
  const { matchesSpokenNumbers } = await import('../apps/desktop/realtime/sequence.mjs');
  assert.equal(matchesSpokenNumbers('C five hundred video', 'C500 review'), true);
  assert.equal(matchesSpokenNumbers('C five hundred video', 'C1500 review'), false);
  assert.equal(matchesSpokenNumbers('C пятьсот', 'обзор C600'), false);
  assert.equal(matchesSpokenNumbers('C 500', undefined), false);
});

test('a launch classification cannot discard the rest of a compound voice task', async () => {
  const { modelRoute } = await import('../apps/desktop/realtime/routing.mjs');
  for (const [goal, target] of [
    ['click uh counter strike two and update it', 'Counter-Strike 2'],
    ['Open Editor and format the document', 'Editor'],
    ['Открой Редактор и отформатируй документ', 'Редактор'],
  ]) {
    const result = await modelRoute({
      goal,
      interpret: async () => ({ intent: 'launch', target, reply: '' }),
      valid: () => true,
      signal: signal(),
      onEvent() {},
    });
    assert.deepEqual(result, { kind: 'task' });
  }
});

test('dismissing an app panel stays inside the foreground window', async (t) => {
  const tasks = [];
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    task: async (goal, cap, signal, previous, options) => {
      tasks.push(options.withinWindow);
      return { ok: true, steps: 1 };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Close the settings.');
  await f.say('Закрой меню.');
  assert.deepEqual(tasks, [true, true]);
  assert.equal(f.inputs.length, 0);
});

test('only the matching foreground window or selected browser tab receives a lifecycle command', async (t) => {
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    interpret: async () => ({ intent: 'previousTab', reply: '' }),
  });
  const calls = [];
  const base = f.control.bridge;
  f.control.bridge = async (cmd) => {
    if (cmd.action !== 'computer_realtime_window') return base(cmd);
    calls.push(cmd);
    return { ok: true, verified: true };
  };
  Object.assign(f.window.controls[0], { browserTab: true, label: 'News - Example' });
  Object.assign(f.window.controls[1], { browserTab: true, label: 'Other' });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Close Other tab.');
  await f.say('Close Team.');
  assert.equal(calls.length, 0);
  assert.equal(f.rt.snapshot().paused, false);
  await f.say('Close Example tab.');
  await f.say('Сверни окно.');
  assert.deepEqual(
    calls.map((c) => c.operation),
    ['closeTab', 'minimize'],
  );
  assert.equal(calls[0].controlId, '1');
  assert.equal(calls[0].realtimeStamp, f.window.stamp);
  assert.equal(f.inputs.length, 0);
});

test('current-window requests use verified identity without reading app content', async (t) => {
  const f = fixture(t, { fullAccess: () => true, reader: undefined });
  const calls = [];
  let active = true;
  f.control.bridge = async (cmd) => {
    calls.push(cmd);
    if (cmd.action === 'computer_realtime_list') {
      assert.equal(cmd.scope, 'lifecycle');
      return {
        ok: true,
        windows: [
          {
            ...f.window,
            executable: 'Discord.exe',
            foregroundId: active ? f.window.windowId : '991',
          },
        ],
      };
    }
    assert.equal(cmd.action, 'computer_realtime_window');
    return { ok: true, verified: true };
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Uh, close this window.');
  active = false;
  await f.say('Close this window.');
  const writes = calls.filter((cmd) => cmd.operation);
  assert.deepEqual(
    writes.map((cmd) => cmd.operation),
    ['close'],
  );
  assert.equal(writes[0].windowId, f.window.windowId);
  assert.equal(writes[0].realtimeStamp, f.window.stamp);
  assert.equal(writes[0].foregroundId, undefined);
});

test('a follow-up can close only the recent foreground app with the same hosted process', async (t) => {
  const f = fixture(t, {
    fullAccess: () => true,
    applications: {
      findApplications: async () => [{ id: 'editor', name: 'Notepad', launch: true }],
      execute: async () => ({
        ok: true,
        focused: true,
        windowVerified: true,
        windowId: '10',
        processId: 23,
        startedAtTicks: '345',
        provider: '31:120',
      }),
    },
  });
  const writes = [];
  const base = f.control.bridge;
  f.control.bridge = async (cmd) => {
    if (cmd.action !== 'computer_realtime_window') return base(cmd);
    writes.push(cmd);
    return { ok: true, verified: true };
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Open Notepad');
  f.window.provider = '31:121';
  await f.say('Close it');
  f.window.provider = '31:120';
  f.window.foreground = false;
  await f.say('Close it');
  assert.equal(writes.length, 0);
  f.window.foreground = true;
  await f.say('Close it');
  assert.deepEqual(
    writes.map((w) => [w.operation, w.provider]),
    [['close', '31:120']],
  );
});

test('spoken app names resolve before a cold catalog has been populated', async (t) => {
  const targets = [];
  const f = fixture(t, {
    fullAccess: () => true,
    applications: {
      availableApps: () => [],
      findApplications: async (name, signal, options) => {
        assert.equal(options.exact, true);
        return [{ id: name, name, launch: true }];
      },
      execute: async (_, a) => {
        targets.push(a.appId);
        return { ok: true, windowVerified: true, focused: true };
      },
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const phrase of [
    'Uh, open Discord.',
    'Открой Дискорд.',
    'Open up Discord.',
    'Could you please open the calculator app?',
    'Открой, пожалуйста, блокнот.',
    'Open the Notepad application.',
    'Open up the calculator.',
  ])
    await f.say(phrase);
  assert.deepEqual(targets, [
    'Discord',
    'Discord',
    'Discord',
    'Calculator',
    'Notepad',
    'Notepad',
    'Calculator',
  ]);
  assert.equal(desktopDestination('Open Discord and send a message'), undefined);
  assert.equal(desktopDestination('Open Notepad++ settings'), undefined);
});

test('explicit spoken searches preserve the whole query and never submit ambiguous tasks', async (t) => {
  const { spokenSearch } = await import('../apps/desktop/realtime/routing.mjs');
  const urls = [];
  const f = fixture(t, {
    fullAccess: () => true,
    applications: {
      execute: async (_, action) => {
        urls.push(new URL(action.url));
        return { ok: true, navigationRequested: true };
      },
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  for (const phrase of [
    'Search Google for solar eclipses.',
    'Could you look up Red Pandas on Google?',
    'Поищи в Гугле космические телескопы.',
    'Find "jazz and blues" on YouTube.',
    'Поищи в гугле, почему северное сияние бывает зелёным.',
    'Search on YouTube, for northern lights.',
    'Google the highest mountain in Europe.',
  ])
    await f.say(phrase);
  assert.deepEqual(
    urls.map((url) => [url.hostname, [...url.searchParams.values()][0]]),
    [
      ['www.google.com', 'solar eclipses'],
      ['www.google.com', 'Red Pandas'],
      ['www.google.com', 'космические телескопы'],
      ['www.youtube.com', 'jazz and blues'],
      ['www.google.com', 'почему северное сияние бывает зелёным'],
      ['www.youtube.com', 'northern lights'],
      ['www.google.com', 'the highest mountain in Europe'],
    ],
  );
  for (const phrase of [
    'Find Google Chrome',
    'Search Google for cats and open the first result',
    'Search on Google, open my mail',
    'Поищи в гугле, северное сияние, затем запусти игру',
    'Find "Google" in this page',
    'Search YouTube for Google',
    'Do not search Google for cats',
    'Look up planets',
    'Find cats on Google if the window is open',
    'Type "Search Google for examples"',
  ])
    assert.equal(spokenSearch(phrase), undefined, phrase);
});

test('spoken self corrections retain denials and a fabricated launch target cannot replace the spoken name', async () => {
  const { modelRoute } = await import('../apps/desktop/realtime/routing.mjs');
  const route = (goal) =>
    modelRoute({
      goal,
      interpret: async () => ({ intent: 'launch', target: 'Editor', reply: '' }),
      valid: () => true,
      signal: signal(),
      onEvent() {},
    });
  assert.equal(
    (await route('Never mind, now I want you to open the Editor.')).applicationName,
    'Editor',
  );
  assert.equal((await route('Never mind, do not open Editor.')).key, 'noAction');
  assert.equal((await route('Never open Editor.')).key, 'noAction');
  assert.deepEqual((await route('Open the Writer.')).destination.queries, ['Writer']);
});

test('a known, unambiguous spoken app skips classification and failed foreground delivery is not approval', async (t) => {
  const launches = [];
  const f = fixture(t, {
    fullAccess: () => true,
    model: () => selected,
    interpret: async () => assert.fail('expected a catalog hit'),
    applications: {
      availableApps: () => [{ id: 'editor', name: 'DraftEditor', launch: true }],
      findApplications: async (query) => (query === 'DraftEditor' ? [{ id: 'editor' }] : []),
      execute: async (_id, action, options) => {
        launches.push([action.appId, options.realtime]);
        return { ok: true, windowVerified: true, focused: false };
      },
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  const state = await f.say('Open uh Draft Editor.');
  assert.deepEqual(launches, [['editor', true]]);
  assert.equal(state.phase, 'answered');
  assert.equal(state.result.verified, false);
  assert.equal(state.confirmation, undefined);
});

test('full voice authority expires when an active task ends or the owner revokes access', async (t) => {
  let full = true,
    check;
  const f = fixture(t, {
    fullAccess: () => full,
    model: () => selected,
    interpret: async () => ({ intent: 'task', reply: '' }),
    task: async (_goal, _session, _signal, _previous, options) => {
      check = options.voiceAuthority;
      assert.ok(check());
      full = false;
      assert.equal(check(), false);
      full = true;
      return { ok: true, verified: true, summary: 'done', steps: 1 };
    },
  });
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Organize the views by date');
  assert.equal(check(), false);
});

test('spoken system app names bind the real process even without an app label', async (t) => {
  const { windowRequest } = await import('../apps/desktop/realtime/window-command.mjs');
  assert.equal(windowRequest('Task Manager.'), undefined);
  for (const phrase of ['Close Task Manager.', 'Закрой диспетчер задач.']) {
    const f = fixture(t, { fullAccess: () => true });
    const windows = [
      { ...f.window, executable: 'editor.exe', untrustedTitle: 'Task Manager', foregroundId: '10' },
      {
        ...f.window,
        executable: 'Taskmgr.exe',
        windowId: '14',
        foreground: false,
        foregroundId: '10',
      },
    ];
    const calls = [];
    f.control.bridge = async (cmd) => {
      if (cmd.action === 'computer_realtime_list') return { ok: true, windows };
      calls.push(cmd);
      return { ok: true, verified: true };
    };
    await f.rt.invoke({ op: 'desktop' });
    await f.say(phrase);
    assert.deepEqual(
      calls.map((c) => [c.operation, c.windowId]),
      [['close', '14']],
    );
  }
});

test('spoken app names bind the correct background window without trusting document titles', async (t) => {
  const f = fixture(t, { fullAccess: () => true });
  const list = [
    { ...f.window, executable: 'editor.exe', untrustedTitle: 'Google Chrome', foregroundId: '10' },
    { ...f.window, windowId: '14', foreground: false, foregroundId: '10' },
  ];
  const calls = [];
  f.control.bridge = async (cmd) => {
    if (cmd.action === 'computer_realtime_list') return { ok: true, windows: list };
    calls.push(cmd);
    return { ok: true, verified: true };
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Close Google Chrome.');
  assert.deepEqual(
    calls.map((c) => [c.action, c.operation, c.windowId, c.foregroundId]),
    [['computer_realtime_window', 'close', '14', '10']],
  );
  list.push({ ...list[1], windowId: '16' });
  await f.say('Close Google Chrome.');
  list.splice(1);
  await f.say('Close Google Chrome.');
  assert.equal(calls.length, 1);
});

test('restore and maximize follow a verified launch binding, including missed focus, only while fresh', async (t) => {
  let now = 100;
  const launched = {
    windowId: '66',
    processId: 121,
    startedAtTicks: '345',
    ok: true,
    windowVerified: true,
    focused: false,
  };
  const f = fixture(t, {
    now: () => now,
    fullAccess: () => true,
    applications: {
      availableApps: () => [{ id: 'editor', name: 'Editor', launch: true }],
      findApplications: async () => [{ id: 'editor' }],
      execute: async () => launched,
    },
  });
  const target = {
    ...f.window,
    ...launched,
    processId: '121',
    foreground: false,
    foregroundId: '10',
    executable: 'Editor.exe',
  };
  const calls = [];
  f.control.bridge = async (cmd) => {
    if (cmd.action === 'computer_realtime_list') return { ok: true, windows: [target, f.window] };
    calls.push(cmd);
    return { ok: true, verified: true };
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Open Editor.');
  await f.say('Maximize it.');
  await f.say('Разверни его.');
  await f.say('Restore Editor.');
  assert.deepEqual(
    calls.map((c) => [c.operation, c.windowId]),
    [
      ['maximize', '66'],
      ['maximize', '66'],
      ['restore', '66'],
    ],
  );
  target.startedAtTicks = '346';
  await f.say('Maximize it.');
  target.startedAtTicks = '345';
  now += 46000;
  await f.say('Maximize it.');
  assert.equal(calls.length, 3);
});

test('active voice mode is idempotent and a spoken account button uses native verification', async (t) => {
  let interpreted = 0,
    plans = 0;
  const f = trackedDesktop(t, {
    interpret: async () => {
      interpreted++;
      return { intent: 'activate', target: 'login', reply: '' };
    },
    task: async () => {
      plans++;
      return { ok: false };
    },
  });
  f.window.controls.push({ id: 'login', role: 'Button', label: 'Log in', actions: ['invoke'] });
  const execute = f.control.execute;
  const dispatched = [];
  f.control.execute = async (op, ...args) => {
    dispatched.push(op.controlId);
    return execute(op, ...args);
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('I want you to activate voice control.');
  assert.equal(interpreted, 0);
  const outcome = await f.say('Click login.');
  assert.equal(plans, 0);
  assert.equal(f.inputs.length, 1, JSON.stringify(outcome));
  assert.deepEqual(dispatched, ['login']);
});

test('voice scroll recovers both interpreter and direct reads without replaying input', async (t) => {
  for (const app of ['reader.exe', 'chrome.exe']) {
    let interpreted = 0,
      scroll = 65;
    const f = trackedDesktop(t, {
      observation: () => ({
        close() {},
        pin: async () => async () => {},
        readState: async () => ({ ...f.window, executable: app }),
      }),
      interpret: async () => {
        interpreted++;
        return { intent: 'scrollUp', target: '', reply: '' };
      },
    });
    const sample = () => ({
      ...f.window,
      executable: app,
      pointerX: 4,
      pointerY: 6,
      underPointer: true,
      wheelOnly: app === 'reader.exe',
      controls: [{ id: 'list', x: 1, y: 1, width: 40, height: 50, scroll }],
    });
    f.rt.reader = () => ({ read: async () => sample(), close() {} });
    f.control.bridge = async (cmd) => {
      if (!cmd.windowId) throw Object.assign(Error(), { code: 'COMPUTER_TARGET_STALE' });
      assert.equal(cmd.windowId, f.window.windowId);
      assert.equal(cmd.detail, app === 'reader.exe' ? 'wheel' : 'snapshot');
      return sample();
    };
    const writes = [];
    f.control.execute = async (op) => {
      writes.push(op.action);
      assert.ok(op.amount > 0);
      scroll -= 10;
      return { ok: true, undisturbed: true };
    };
    await f.rt.invoke({ op: 'desktop' });
    for (const text of ['Could you move a little higher in the list please?', 'Scroll up']) {
      const state = await f.say(text);
      assert.equal(state.result?.verified, true, JSON.stringify(state));
    }
    assert.equal(interpreted, 1);
    assert.deepEqual(writes, ['scroll', 'scroll']);
  }
});

test('a failed scroll read never authorizes other windows, sensitive surfaces or an input retry', async (t) => {
  for (const mode of [
    'epoch',
    'background',
    'private',
    'modal',
    'restart',
    'covered',
    'uncertain',
  ]) {
    let drift = false,
      writes = 0;
    const f = trackedDesktop(t, {
      observation: () => ({
        close() {},
        pin: async () => async () => {
          if (drift) throw Object.assign(Error(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        },
        readState: async () => ({
          ...f.window,
          executable: 'reader.exe',
          sensitive: mode === 'private',
        }),
      }),
    });
    f.control.bridge = async (cmd) => {
      if (!cmd.windowId) throw Object.assign(Error(), { code: 'COMPUTER_APPLICATION_UNAVAILABLE' });
      drift = mode === 'epoch';
      return {
        ...f.window,
        controls: [],
        wheelOnly: true,
        modal: mode === 'modal',
        foreground: mode !== 'background',
        underPointer: mode !== 'covered',
        startedAtTicks: mode === 'restart' ? '789' : f.window.startedAtTicks,
      };
    };
    f.control.execute = async () => {
      writes++;
      throw Object.assign(Error(), { code: 'COMPUTER_TARGET_STALE', inputPerformed: true });
    };
    await f.rt.invoke({ op: 'desktop' });
    await f.say('Scroll up');
    assert.equal(writes, mode === 'uncertain' ? 1 : 0, mode);
  }
});

test('voice fallback after an unavailable UI tree pins only a supported foreground window', async (t) => {
  const calls = [];
  let drift = false;
  let current = { executable: 'Discord.exe', applicationKind: 'discord' };
  const f = trackedDesktop(t, {
    model: () => ({ ...selected, vision: true }),
    observation: () => ({
      close() {},
      warm() {},
      pin: async () => async () => {
        if (drift) throw Object.assign(Error(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
      },
      readState: async () => ({ ...f.window, controls: undefined, ...current }),
    }),
    interpret: async ({ goal }) =>
      /play/i.test(goal)
        ? { intent: 'activate', target: 'Play', reply: '' }
        : { intent: 'windowTask', target: '', reply: '' },
    task: async (goal, cap, signal, previous, scope) => {
      await scope.beforeInput(signal);
      calls.push(scope.visible);
      return { ok: true, verified: true, status: 'completed', summary: 'Done', steps: 1 };
    },
  });
  f.control.bridge = async () => {
    throw Object.assign(Error(), { code: 'COMPUTER_TARGET_STALE' });
  };
  await f.rt.invoke({ op: 'desktop' });
  await f.say('Go to the development channel.');
  assert.equal(calls[0]?.channel, true);
  assert.equal(calls[0].binding.windowId, f.window.windowId);
  current = { executable: 'steamwebhelper.exe' };
  await f.say('Click the play.');
  assert.equal(calls[1]?.label, 'play');
  current = { executable: 'chrome.exe' };
  await f.say('Click Play');
  current = { executable: 'steam.exe', sensitive: true };
  await f.say('Click on Play');
  current = { executable: 'steam.exe' };
  drift = true;
  await f.say('Press Play');
  assert.equal(calls.length, 2);
});

test('native channel selection excludes messages, duplicate names and voice links and verifies one click', async () => {
  const binding = {
    windowId: '10',
    processId: '23',
    startedAtTicks: '345',
    applicationKind: 'discord',
  };
  const link = {
    targetId: 'a',
    role: 'ControlType.Hyperlink',
    untrustedLabel: 'development (text channel)',
    untrustedAncestors: ['Channels'],
  };
  const label = 'Go to the development channel.';
  const view = (targets, channel = 'general') => ({
    window: { ...binding, untrustedTitle: '#' + channel + ' | Server - Discord' },
    targets,
    observationId: 'abc',
  });
  for (const targets of [
    [link, link],
    [{ ...link, untrustedAncestors: ['Messages'] }],
    [{ ...link, untrustedLabel: 'development (voice channel)' }],
    [{ ...link, source: 'vision' }],
  ]) {
    assert.equal(nativeChannel(view(targets), label), undefined);
  }
  assert.equal(nativeChannel(view([link]), 'Open redevelopment channel'), undefined);
  assert.equal(nativeChannel(view([link]), label)?.targetId, 'a');
  assert.equal(nativeChannel(view([link]), 'Click development', 'development')?.targetId, 'a');
  assert.equal(nativeChannel(view([link]), 'Find a message about development'), undefined);
  const clipped = view([link]);
  clipped.window.controlsTruncated = true;
  assert.equal(nativeChannel(clipped, label), undefined);
  clipped.window.discordNavigationComplete = true;
  assert.equal(nativeChannel(clipped, label)?.targetId, 'a');
  const actions = [];
  const control = {
    begin: async () => {
      control.session = { controller: new AbortController(), target: binding };
    },
    execute: async (action) => {
      actions.push(action);
      return action.action === 'observe'
        ? view([link], actions.length > 1 ? 'development' : 'general')
        : { ok: true };
    },
  };
  const result = await activateVisible(
    control,
    { binding, label, channel: true, spoken: true },
    { waitForSpeech: async () => {} },
    signal(),
    'en',
    { operation: (_, args, run) => run() },
  );
  assert.equal(result.verified, true);
  assert.deepEqual(
    actions.map((action) => action.action),
    ['observe', 'click', 'observe'],
  );
  assert.ok(actions.every((action) => !action.vision));
});

test('unmatched spoken application names are reported without acting on a phonetic guess', async () => {
  const calls = [];
  const control = {
    bridge: async (cmd) => {
      calls.push(cmd.action);
      return {
        ok: true,
        windows: [
          {
            appName: 'Discord',
            executable: 'Discord.exe',
            windowId: '1',
            processId: '2',
            startedAtTicks: '3',
            stamp: 'a'.repeat(64),
            foreground: true,
            foregroundId: '1',
          },
        ],
      };
    },
  };
  for (const language of ['ru', 'en']) {
    const result = await manageWindow(
      {},
      control,
      { operation: 'close', name: 'discard' },
      signal(),
      language,
      0,
    );
    assert.equal(result.steps, 0);
    assert.match(result.summary, /discard/);
  }
  assert.deepEqual(calls, ['computer_realtime_list', 'computer_realtime_list']);
});
