// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { discordObservation } from '../apps/desktop/discord-application.mjs';
import { nativeNavigation } from '../apps/desktop/realtime/visible-control.mjs';
import { recoverTabView } from '../apps/desktop/realtime/window-command.mjs';
import { desktopDestination } from '../apps/desktop/realtime/desktop.mjs';
import { desktopCommand } from '../apps/desktop/realtime/routing.mjs';
import { prepareOrigin } from '../apps/desktop/realtime/turn-origin.mjs';
import { exactTarget, directVoiceInput } from '../apps/desktop/realtime/targets.mjs';

const row = (label, group = 'Channels', role = 'Hyperlink', y = 20) => ({
  role: 'ControlType.' + role,
  untrustedLabel: label,
  untrustedAncestors: [group],
  targetId: label,
  position: { x: 3, y },
});
const view = (...targets) => ({ window: { applicationKind: 'discord' }, targets });
test('Discord sidebar decorations are not part of a navigation name or permission to write', () => {
  const decorated = 'unread, general (text channel)';
  const other = 'general-en (text channel), Private Channel (locked)';
  const list = view(
    row(decorated),
    row(other),
    row(decorated, 'Messages'),
    row('general (voice channel)'),
  );
  for (const [goal, label] of [
    ['Open general channel', 'general'],
    ['Click on the general', 'the general'],
    ['Click on the general chat', 'general chat'],
  ])
    assert.equal(nativeNavigation(list, goal, label)?.untrustedLabel, decorated);
  assert.equal(nativeNavigation(list, 'click general en', 'general en')?.untrustedLabel, other);
  assert.equal(discordObservation(list).targets[1].kind, null);
  assert.equal(
    nativeNavigation(
      view(row(decorated), row('general (text channel)')),
      'Click general',
      'general',
    ),
    undefined,
  );
  assert.equal(nativeNavigation(list, 'Click general rule', 'general rule'), undefined);
  assert.equal(
    nativeNavigation(
      view(row('unread, general (voice channel), Private Channel (locked)')),
      'Click general',
      'general',
    ),
    undefined,
  );
});
test('Discord settings and visible server positions are grounded outside message content', () => {
  const icon = (name, y) => row(name, 'Servers', 'Image', y);
  const list = view(
    row('User Settings', 'User status and settings', 'Button'),
    row('User Settings', 'Messages', 'Button'),
    icon('B', 20),
    icon('C', 30),
    icon('A', 10),
    row('Chat', 'Messages', 'Image', 11),
  );
  assert.equal(nativeNavigation(list, 'Click Settings', 'Settings')?.kind, 'settings');
  assert.equal(nativeNavigation(list, 'Нажми настройки', 'настройки')?.kind, 'settings');
  assert.equal(
    nativeNavigation(
      list,
      'Click on the settings of my Discord account',
      'settings of my discord account',
    )?.kind,
    'settings',
  );
  assert.equal(nativeNavigation(list, 'click server settings', 'settings'), undefined);
  const pick = () =>
    nativeNavigation(list, 'Click on the third Discord server', 'third Discord server');
  assert.equal(pick()?.name, 'C');
  assert.equal(nativeNavigation(list, 'Click the third server', 'second server'), undefined);
  list.targets.push(icon('D', 20));
  assert.equal(pick(), undefined);
});
test('named services launch independently of the current UI tree without stealing longer requests', () => {
  assert.equal(desktopDestination('Open Google Translate.')?.url, 'https://translate.google.com/');
  assert.equal(desktopDestination('Open YouTube music.')?.url, 'https://music.youtube.com/');
  for (const s of [
    'Open YouTube Music tab',
    'Open Google Translate and translate this',
    'Open Google Translate settings',
    'Open YouTube Music if possible',
  ])
    assert.equal(desktopDestination(s), undefined);
});
test('login spellings use the same guarded native action and never become a low-risk visual shortcut', () => {
  const target = { label: 'Log in', role: 'Button', actions: ['invoke'] };
  const page = { controls: [target], foreground: true };
  assert.equal(exactTarget(page, { kind: 'invoke', label: 'login' }), target);
  for (const label of ['Login', 'Log in', 'Sign in', 'Войти'])
    assert.equal(directVoiceInput({ operation: 'invoke' }, { role: 'Button', label }, page), false);
});
test('slow native discovery can yield to a pinned lookup, never across a tab or focus change', async (t) => {
  const budget = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => budget.signal);
  for (const mode of ['native', 'browser', 'switch']) {
    const active = {
      ok: true,
      foreground: true,
      windowId: '4',
      processId: '5',
      startedAtTicks: '6',
      executable: mode === 'browser' ? 'chrome.exe' : 'editor.exe',
    };
    const pending = Promise.withResolvers();
    const stages = [];
    const s = {
      ticket: { stage: (code) => stages.push(code) },
      capability: { valid: () => true },
      scope: { matchesWindow: () => true },
      observation: {
        readState: async () => {
          if (mode === 'browser') pending.reject(Error('No page binding'));
          return active;
        },
      },
      instant: { view: () => pending.promise },
      turn: {
        checkForeground: async () => {
          if (mode === 'switch')
            throw Object.assign(Error(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        },
      },
    };
    using source = prepareOrigin(s, new AbortController().signal, false);
    const result = source.nativeTarget(true);
    budget.abort();
    if (mode === 'switch') await assert.rejects(result, { code: 'COMPUTER_FOREGROUND_CHANGED' });
    else if (mode === 'browser') assert.equal(await result, undefined);
    else {
      assert.equal((await result).binding.windowId, active.windowId);
      assert.deepEqual(stages, ['originReadTimeout']);
    }
  }
});

test('missing origin and actual foreground change remain distinct', async () => {
  for (const changed of [false, true]) {
    const s = {
      observation: {},
      scope: {},
      instant: {
        view: async () => {
          throw Object.assign(Error(), { code: 'COMPUTER_TARGET_STALE' });
        },
      },
      turn: {
        checkForeground: async () => {
          if (changed) throw Object.assign(Error(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        },
      },
    };
    using source = prepareOrigin(s, new AbortController().signal, false);
    await assert.rejects(source.adopt(), {
      code: changed ? 'COMPUTER_FOREGROUND_CHANGED' : 'COMPUTER_APPLICATION_UNAVAILABLE',
    });
  }
});
test('a stale tab read can only retry against the foreground browser and stable focus', async () => {
  const active = {
    windowId: '10',
    processId: '23',
    startedAtTicks: '345',
    executable: 'chrome.exe',
    foreground: true,
    foregroundId: '10',
  };
  const background = { ...active, windowId: '11', foreground: false };
  for (const drift of [false, true]) {
    let reads = 0;
    const s = {
      scope: {},
      voiceAuthority: () => true,
      observation: { pin() {} },
      turn: {
        checkForeground: async () => {
          if (drift && reads) throw Object.assign(Error(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        },
      },
      instant: {
        view: async (binding, signal, detail) => {
          assert.equal(binding, active);
          assert.equal(detail, 'snapshot');
          reads++;
          return active;
        },
      },
    };
    const control = {
      bridge: async (cmd) => {
        assert.equal(cmd.action, 'computer_realtime_list');
        return { ok: true, windows: [background, active] };
      },
    };
    const result = recoverTabView(
      s,
      control,
      desktopCommand('Next tab'),
      new AbortController().signal,
    );
    if (drift) await assert.rejects(result, { code: 'COMPUTER_FOREGROUND_CHANGED' });
    else assert.equal(await result, active);
    assert.equal(reads, 1);
  }
});

test('named tab recovery verifies the same tab after focusing exactly one browser', async () => {
  for (const mode of ['ok', 'duplicate', 'changed', 'multiple', 'relative', 'revoked']) {
    const browser = {
      windowId: '11',
      processId: '23',
      startedAtTicks: '345',
      executable: 'chrome.exe',
      stamp: 'a'.repeat(64),
      foregroundId: '20',
    };
    let writes = 0,
      allowed = true;
    const tab = { browserTab: true, id: '1', label: 'Projects - Example', role: 'TabItem' };
    const s = {
      scope: {},
      voiceAuthority: () => allowed,
      turn: { checkForeground: async () => {} },
      observation: { pin: async () => async () => {} },
      capability: {
        waitForSpeech: async () => {
          if (mode === 'revoked') allowed = false;
        },
      },
      instant: {
        view: async () => ({
          ...browser,
          foreground: !!writes,
          controls:
            mode === 'duplicate'
              ? [tab, { ...tab, id: '2' }]
              : [{ ...tab, id: mode === 'changed' && writes ? '2' : '1' }],
        }),
      },
    };
    const control = {
      requireSession: () => ({ steps: 0, maxSteps: 10 }),
      bridge: async (cmd) => {
        if (cmd.action === 'computer_realtime_list')
          return { ok: true, windows: mode === 'multiple' ? [browser, browser] : [browser] };
        assert.equal(cmd.operation, 'focusBrowser');
        writes++;
        return { ok: true, verified: true };
      },
    };
    const command = desktopCommand(mode === 'relative' ? 'Next tab' : 'Open the Projects tab');
    const result = recoverTabView(s, control, command, new AbortController().signal);
    if (mode === 'changed') await assert.rejects(result, { code: 'COMPUTER_FOREGROUND_CHANGED' });
    else assert.equal(!!(await result), mode === 'ok', mode);
    assert.equal(writes, Number(['ok', 'changed'].includes(mode)));
  }
});
