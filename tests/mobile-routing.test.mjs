// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { mobileActions } from '../apps/desktop/main/mobile/actions.mjs';
import { listenMobile } from '../apps/desktop/main/mobile/host.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';
import { mobileJobs } from '../apps/desktop/main/mobile/jobs.mjs';
import {
  phoneApps,
  phoneSections,
  phoneTools as specifications,
} from '../apps/desktop/main/mobile/phone-tools.mjs';
import { openMobileSession } from '../apps/desktop/main/mobile/service.mjs';
import { mobileSkillRoute } from '../apps/desktop/main/mobile/skill-routing.mjs';
import {
  desktopMenu,
  isolatedPhoneMenu,
  readSelection,
  selectionRequest,
} from '../apps/desktop/main/mobile/tool-menu.mjs';

const messages = [
  { role: 'system', content: 'Owner personality and private memory' },
  { role: 'user', content: 'Семь минут заваривается мой чай.' },
  { role: 'assistant', content: 'Подождём семь минут.' },
  { role: 'user', content: 'Dann starte einen Countdown für genau diese Zeit.' },
];
const phoneTools = {
  names: ['calculate', 'start_timer', 'open_skill', 'open_app', 'find_music'],
  sections: ['time', 'screen'],
  apps: ['clock', 'spotify'],
  players: ['spotify'],
  now: '2026-03-26T17:10',
};

test('all phone skills: a non-action decision falls back to dialogue without forwarding a proposal', async () => {
  const menu = isolatedPhoneMenu({
    ...phoneTools,
    sections: Object.keys(phoneSections),
    apps: Object.keys(phoneApps),
    watch: ['start'],
    names: Object.keys(specifications).filter((name) => specifications[name].since > 0),
  });
  for (const [question, raw] of [
    ['How are you?', 'Fine!'],
    ['What can you do?', '{"name":"reply","text":"I can help"}'],
    ['Can you do something?', '{"name":"none"}'],
    ['Как дела?', '{"name":"reply","arguments":{}}'],
    ['Hello', '{"name":"start_timer","seconds":1,"seconds":10}'],
  ]) {
    const route = mobileSkillRoute({ menu, id: randomUUID(), current: () => true });
    const turns = [
      ...messages,
      { role: 'assistant', content: 'OK' },
      { role: 'user', content: question },
    ];
    let replies = 0;
    const result = await route.complete({
      messages: turns,
      signal: new AbortController().signal,
      allowed: () => true,
      decide: () => raw,
      complete: (original) => {
        assert.deepEqual(original, turns);
        replies++;
        return 'Normal answer';
      },
    });
    assert.equal(route.finish(result), 'Normal answer');
    assert.equal(replies, 1);
  }
});

test('local searches only disclose the enabled tools and never become PC actions', () => {
  for (const name of ['find_file', 'find_documents', 'find_in_code', 'find_saved_facts']) {
    assert.equal(specifications[name].since, 4);
    assert.throws(() => desktopMenu([name]));
    const legacy = { ...phoneTools, names: [...phoneTools.names, name] };
    assert.throws(() => isolatedPhoneMenu(legacy));
    const [menu] = selectionRequest(isolatedPhoneMenu({ ...legacy, watch: [] }), messages);
    assert.ok(menu.content.includes(name + '(query:string)'));
    assert.throws(() => isolatedPhoneMenu({ ...legacy, watch: [], paths: ['forbidden'] }));
  }
});

test('snooze uses the confirmed delay and offers no remote clock mutation', () => {
  for (const name of ['snooze_timer', 'snooze_reminder']) {
    assert.equal(specifications[name].since, 4);
    assert.throws(() => desktopMenu([name]));
    const proposal = readSelection(JSON.stringify({ name, duration: 5, unit: 'minute' }));
    assert.equal(proposal.seconds, 300);
    assert.throws(() => readSelection(JSON.stringify({ name, duration: 721, unit: 'hour' })));
  }
});

test('pause and resume are phone proposals, never PC commands or v1 tools', () => {
  for (const name of ['pause_timer', 'resume_timer']) {
    const menu = { ...phoneTools, names: [...phoneTools.names, name] };
    assert.throws(() => isolatedPhoneMenu(menu));
    assert.throws(() => desktopMenu([name]));
    const [request] = selectionRequest(isolatedPhoneMenu({ ...menu, watch: [] }), messages);
    assert.ok(request.content.includes(name + '()'));
  }
});

test('avatar requests direct the phone stage, never desktop actions or the old phone menu', () => {
  const name = 'avatar_action';
  const menu = { ...phoneTools, names: [...phoneTools.names, name] };
  assert.throws(() => isolatedPhoneMenu(menu));
  assert.throws(() => desktopMenu([name]));
  const [whole] = selectionRequest(isolatedPhoneMenu({ ...menu, watch: [] }), messages);
  assert.match(whole.content, /avatar_action\(action:wave\|center\|stand/);
});

test('Android handoffs and selected players require v4 identifiers and only offered destinations', () => {
  const names = [
    'avatar_performance',
    'phone_draft',
    'clock_alarm',
    'system_panel',
    'player_action',
    'seek_music',
    'music_collection',
  ];
  for (const name of names) {
    assert.equal(specifications[name].since, 4);
    assert.throws(() => desktopMenu([name]));
    assert.throws(() => isolatedPhoneMenu({ ...phoneTools, names: [...phoneTools.names, name] }));
  }
  const offer = { ...phoneTools, names: [...phoneTools.names, ...names], watch: [] };
  const [whole] = selectionRequest(isolatedPhoneMenu(offer), messages);
  assert.match(whole.content, /player_action\(app:spotify, command:play/);
  assert.match(whole.content, /seek_music\(app:spotify, position_seconds:integer\(0\.\.86400\)/);
  assert.throws(() => isolatedPhoneMenu({ ...offer, apps: ['clock'] }));
  assert.throws(() => isolatedPhoneMenu({ ...offer, players: ['music'] }));
});

test('playback uses the same restricted set of players as search and accepts volume zero', () => {
  const menu = {
    ...phoneTools,
    names: [...phoneTools.names, 'play_music', 'media_volume'],
    watch: [],
  };
  const [whole] = selectionRequest(isolatedPhoneMenu(menu), messages);
  assert.match(whole.content, /play_music\(app:spotify, query:string\)/);
  assert.match(whole.content, /percent:integer\(0\.\.100\)/);
  assert.doesNotMatch(whole.content, /YouTube Music/i);
  assert.throws(() => isolatedPhoneMenu({ ...menu, apps: ['clock'] }));
  assert.throws(() => isolatedPhoneMenu({ ...menu, players: [] }));
  assert.throws(() => isolatedPhoneMenu({ ...phoneTools, names: menu.names }));
});

test('only enabled section descriptions appear and clipping records videos', () => {
  const sections = Object.keys(phoneSections);
  const all = isolatedPhoneMenu({
    ...phoneTools,
    sections,
    apps: Object.keys(phoneApps),
    watch: ['start'],
    names: Object.keys(specifications).filter((name) => specifications[name].since > 0),
  });
  const [whole] = selectionRequest(all, messages);
  assert.match(whole.content, /clipping = record a screen video/);
  assert.match(whole.content, /screen = take one screenshot/);
  assert.doesNotMatch(whole.content, /clipboard|search_web\(/i);
  for (const id of sections) assert.ok(whole.content.includes(id + ' = ' + phoneSections[id]), id);
  const [small] = selectionRequest(isolatedPhoneMenu(phoneTools), messages);
  assert.match(small.content, /screen = take one screenshot/);
  assert.doesNotMatch(
    small.content,
    /screen video|clipping|locked notes|system settings|YouTube Music/i,
  );
  assert.throws(() =>
    isolatedPhoneMenu({ ...phoneTools, names: [...phoneTools.names, 'search_web'] }),
  );
});

function setup({ decide, ask, platform = true, menu = desktopMenu(['timer', 'remind']) } = {}) {
  const logged = {
    actions: [],
    selection: [],
    dialogue: [],
    current: true,
    grants: true,
    allowed: true,
    prompts: 0,
  };
  const id = randomUUID();
  const controller = new AbortController();
  const now = new Date(2026, 2, 26, 17, 15, 0).getTime();
  const current = () => logged.current;
  const actions = mobileActions({
    current,
    enabled: () => logged.grants,
    windows: platform,
    now: () => now,
    approvedApp: (app) => app === 'notepad',
    dialog: {
      showMessageBox: async (details) => {
        logged.prompts++;
        return { response: ask ? await ask(logged, details) : 1 };
      },
    },
    clock: async (key, action) => {
      logged.actions.push({ key, action });
      return { ok: true };
    },
    launch: async (key, action) => {
      logged.actions.push({ key, action });
      return { ok: true };
    },
    capture: () => {
      throw Error('Must never access snapshots during inference');
    },
  });
  const route = mobileSkillRoute({ menu, id, actions, current, now: () => now });
  const run = async () =>
    route.finish(
      await route.complete({
        messages,
        signal: controller.signal,
        allowed: () => logged.allowed,
        decide: async (selection) => {
          logged.selection.push(selection);
          return decide ? decide(logged, controller) : '{"name":"timer","seconds":420}';
        },
        complete: async (input) => {
          logged.dialogue.push(input);
          return '{"name":"timer","seconds":1200}';
        },
      }),
    );
  return { run, logged, id, actions };
}

test('the selecting model sees previous pairs, no persona, only the granted intersection, and runs once', async () => {
  const { run, logged, id } = setup({ menu: desktopMenu(['timer', 'calculator']) });
  assert.match(await run(), /00:07:00/);
  const [system, ...pairs] = logged.selection[0];
  assert.deepEqual(pairs, messages.slice(1));
  assert.match(system.content, /timer\(duration:integer, unit:second\|minute\|hour/);
  assert.doesNotMatch(system.content, /private memory|calculator\(|notepad\(|remind_after\(/);
  assert.equal(logged.prompts, 1);
  assert.deepEqual(logged.actions, [
    { key: 'mobile-' + id, action: { action: 'timer', seconds: 420 } },
  ]);
  assert.equal(logged.dialogue.length, 0);
  await assert.rejects(run);
  assert.equal(logged.actions.length, 1);
});

test('model units become bounded seconds once on the PC and at the phone boundary', async () => {
  const { run, logged } = setup({ decide: () => '{"name":"timer","duration":13,"unit":"minute"}' });
  await run();
  assert.deepEqual(logged.actions[0].action, { action: 'timer', seconds: 780 });
  for (const [name, duration, unit, expected] of [
    ['timer', 86400, 'second', 86400],
    ['remind', 24, 'hour', 86400],
    ['start_timer', 37, 'minute', 2220],
    ['remind_after', 720, 'hour', 2592000],
  ]) {
    const title = name.startsWith('remind') ? { title: 'Tea' } : {};
    const result = readSelection(JSON.stringify({ name, ...title, duration, unit }));
    assert.deepEqual({ ...result }, { name, ...title, seconds: expected });
  }
  for (const fields of [
    { duration: 0, unit: 'hour' },
    { duration: 5 },
    { unit: 'minute' },
    { duration: 1, unit: 'minute', seconds: 60 },
    { duration: 25, unit: 'hour' },
    { duration: 1, unit: 'fortnight' },
    { duration: '5', unit: 'minute' },
    { duration: 1441, unit: 'minute' },
    { duration: 1, unit: 'minute', name: 'notepad' },
  ])
    assert.throws(() => readSelection(JSON.stringify({ name: 'timer', ...fields })));
});

test('only a confirmed, recent countdown in the current pair can supply a duration for PC follow-ups', async () => {
  let at = 0,
    allow = false,
    enabled = true;
  const actions = mobileActions({
    current: () => true,
    enabled: () => enabled,
    now: () => at,
    clock: async () => ({ ok: true }),
    dialog: { showMessageBox: async () => ({ response: allow ? 1 : 0 }) },
  });
  const signal = new AbortController().signal;
  const start = () => actions.run({ id: randomUUID(), signal, action: 'timer', seconds: 785 });
  await assert.rejects(start);
  assert.equal(actions.recentTimer(), undefined);
  allow = true;
  await start();
  assert.equal(actions.recentTimer(), 785);
  const inspect = async (menu, handler = actions) => {
    let system;
    const adapter = mobileSkillRoute({
      menu,
      id: randomUUID(),
      actions: handler,
      current: () => true,
    });
    await adapter.complete({
      messages,
      signal,
      allowed: () => true,
      complete: () => 'OK',
      decide: ([first]) => {
        system = first.content;
        return '{"name":"reply"}';
      },
    });
    return system;
  };
  const tools = desktopMenu(['timer']);
  assert.match(await inspect(tools), /785 seconds/);
  assert.doesNotMatch(await inspect(isolatedPhoneMenu(phoneTools)), /785/);
  assert.doesNotMatch(await inspect(desktopMenu(['remind'])), /785/);
  assert.doesNotMatch(await inspect(tools, setup().actions), /785/);
  enabled = false;
  assert.equal(actions.recentTimer(), undefined);
  enabled = true;
  assert.doesNotMatch(await inspect(tools), /785/);
  await start();
  at += 301000;
  assert.doesNotMatch(await inspect(tools), /785/);
});

test('the same model can reply normally and visible assistant text is never interpreted as an action', async () => {
  for (const options of [
    { decide: () => '{"name":"reply"}' },
    { menu: desktopMenu(['calculator']) },
  ]) {
    const { run, logged } = setup(options);
    assert.equal(await run(), '{"name":"timer","seconds":1200}');
    assert.deepEqual(logged.dialogue, [messages]);
    assert.equal(logged.prompts + logged.actions.length, 0);
  }
  const many = [
    messages[0],
    messages[1],
    { role: 'assistant', content: 'x'.repeat(6100) },
    ...messages.slice(1),
  ];
  assert.deepEqual(selectionRequest(desktopMenu(['timer']), many).slice(1), messages.slice(1));
});

test('active phone controls use v2 with no local titles, IDs or ambient stop commands', async () => {
  const menu = {
    ...phoneTools,
    names: [...phoneTools.names, 'check_timer', 'cancel_timer', 'stopwatch'],
  };
  assert.throws(() => isolatedPhoneMenu(menu));
  assert.throws(() => isolatedPhoneMenu({ ...menu, watch: ['pause', 'pause'] }));
  assert.throws(() => isolatedPhoneMenu({ ...menu, watch: ['shell'] }));
  assert.throws(() => isolatedPhoneMenu({ ...menu, watch: [] }));
  assert.throws(() => isolatedPhoneMenu({ ...phoneTools, watch: ['read'] }));
  assert.throws(() => isolatedPhoneMenu({ ...menu, watch: ['pause'], timerId: 'private' }));
  const allowed = isolatedPhoneMenu({ ...menu, watch: ['pause', 'read', 'reset'] });
  const prompt = selectionRequest(allowed, messages)[0].content;
  assert.match(prompt, /stopwatch\(action:pause\|read\|reset\)/);
  assert.match(prompt, /check_timer\(\)/);
  assert.doesNotMatch(prompt, /cancel_reminder/);
  const route = setup({ menu: allowed, decide: () => '{"name":"cancel_timer"}' });
  const result = await route.run();
  assert.equal(result.phoneChoice, '{"name":"cancel_timer"}');
  assert.equal(route.logged.actions.length, 0);
  assert.equal(route.logged.prompts, 0);
  assert.throws(() => desktopMenu(['cancel_timer']));
});

test('wrong scopes, mixed menus, arbitrary names and untrusted model fields cannot add a capability', async () => {
  for (const pc of [[], ['timer', 'timer'], ['camera'], '__proto__', ['constructor']])
    assert.throws(() => desktopMenu(pc));
  for (const fields of [
    { names: ['timer'] },
    { sections: ['terminal'] },
    { apps: ['browser'] },
    { players: ['radio'] },
    { now: '2027-01-01' },
    { description: 'do something' },
    { sections: [] },
    { names: ['save_fact', 'save_fact'] },
  ])
    assert.throws(() => isolatedPhoneMenu({ ...phoneTools, ...fields }));
  for (const raw of [
    '',
    'text',
    'null',
    '[]',
    '{}',
    '{"name":"timer",}',
    '{"name":"reply"} "x":"bad"}',
    '{"name":"a"}{}',
    '{"name":"a","name":"b"}',
    '{"name":"timer","seconds":1.5}',
    '{"name":"timer","seconds":1e3}',
    '{"name":"a","title":"bad\\nline"}',
    '{"name":"a","title":"\\ud800"}',
    '{"name":"timer","args":{"seconds":50}}',
    '{"name":"timer","seconds":null}',
    '{"name":"a","title":"\\u202e"}',
    '{"name":"a","title":"' + 'x'.repeat(4096) + '"}',
  ])
    assert.throws(() => readSelection(raw), raw.slice(0, 60));
  for (const raw of [
    '{"name":"notepad"}',
    '{"name":"reply","foo":2}',
    '{"name":"timer","seconds":"60"}',
    '{"name":"timer","seconds":0}',
    '{"name":"timer","seconds":90000}',
    '{"name":"timer","seconds":10,"path":"x"}',
    '{"name":"remind","title":" ","seconds":60}',
    '{"name":"unknown"}',
    '{"name":"timer"}',
    'not a tool',
    '{"name":"timer","seconds":30,"seconds":20}',
  ]) {
    const { run, logged } = setup({ decide: () => raw });
    const outcome = await run();
    if (logged.dialogue.length) {
      assert.deepEqual(logged.dialogue, [messages]);
      assert.equal(outcome, '{"name":"timer","seconds":1200}');
    } else assert.match(outcome, /clarify|clock/);
    assert.equal(logged.prompts + logged.actions.length, 0);
  }
});

test('denial, config change, revocation and stop while the model or the PC dialog is open are final', async () => {
  for (const condition of ['grants', 'allowed', 'current', 'abort', 'deny']) {
    const { run, logged } = setup({
      decide: (_, controller) => {
        if (condition === 'abort') controller.abort();
        return '{"name":"timer","seconds":60}';
      },
      ask: (l) => {
        if (condition === 'deny') return 0;
        l[condition] = false;
        return 1;
      },
    });
    if (['current', 'allowed', 'abort'].includes(condition)) await assert.rejects(run);
    else assert.match(await run(), /unconfirmed|canceled/);
    assert.equal(logged.actions.length, 0);
  }
  const stale = setup({
    decide: (l) => {
      l.grants = false;
      return '{"name":"timer","seconds":30}';
    },
  });
  assert.match(await stale.run(), /canceled/);
  assert.equal(stale.logged.prompts, 0);
});

test('PC reminder times are resolved at the PC and checked before any prompt', async () => {
  const { run, logged } = setup({
    decide: () => '{"name":"remind_at","at":"2026-03-26T18:30","title":"Позвонить"}',
  });
  assert.match(await run(), /18:30/);
  assert.equal(logged.actions[0].action.seconds, 4500);
  assert.equal(logged.actions[0].action.title, 'Позвонить');
  for (const time of [
    '2026-03-26T16:30',
    '2026-03-27T18:30',
    '2026-03-31T12:00Z',
    '2026-02-31T12:00',
  ]) {
    const issue = setup({
      decide: () => JSON.stringify({ name: 'remind_at', at: time, title: 'Tea' }),
    });
    assert.match(await issue.run(), /clock/);
    assert.equal(issue.logged.prompts, 0);
  }
});

test('the PC can launch a permitted app but any document or screenshot requires a separate interaction', async () => {
  for (const name of ['screen', 'document', 'notepad']) {
    const { run, logged } = setup({
      menu: desktopMenu([name]),
      decide: () => JSON.stringify({ name }),
    });
    const result = await run();
    if (name === 'notepad') {
      assert.equal(logged.actions[0].action.app, name);
      assert.match(result, /Notepad opened/);
    } else {
      assert.equal(result.panel, name);
      assert.equal(logged.prompts + logged.actions.length, 0);
    }
  }
});

test('a provider job returns only a phone proposal, never a PC effect or a raw call in chat text', async () => {
  const menu = isolatedPhoneMenu(phoneTools);
  const decision = '{"name":"start_timer","seconds":420}';
  const phone = setup({ menu, decide: () => decision });
  const answer = await phone.run();
  assert.equal(answer.phoneChoice, decision);
  assert.doesNotMatch(answer.text, /start_timer/);
  assert.equal(phone.logged.actions.length + phone.logged.prompts, 0);
  const instruction = phone.logged.selection[0][0].content;
  assert.match(instruction, /17:10/);
  assert.doesNotMatch(instruction, /notepad|calendar|youtube|search_web/);
  const other = setup({ menu, decide: () => '{"name":"timer","seconds":60}' });
  assert.equal(await other.run(), '{"name":"timer","seconds":1200}');
  assert.deepEqual(other.logged.dialogue, [messages]);
  assert.equal(other.logged.actions.length + other.logged.prompts, 0);
});

test('mobile jobs bind the menu to the id and separate approval progress from streamed content', async () => {
  const hold = Promise.withResolvers();
  let calls = 0;
  const jobs = mobileJobs({
    lifetime: new AbortController().signal,
    execute: async ({ approving }) => {
      calls++;
      approving();
      await hold.promise;
      return 'Started';
    },
  });
  const id = randomUUID();
  const submit = (name) => jobs.submit(id, 'Q', undefined, undefined, desktopMenu([name]));
  submit('timer');
  await tick();
  assert.deepEqual(submit('timer'), { id, status: 'running', approving: true });
  assert.equal(submit('remind'), null);
  hold.resolve();
  await tick();
  assert.deepEqual(submit('timer'), { id, status: 'done', text: 'Started' });
  assert.equal(calls, 1);
});

test('paired TLS client can recover the same result and cannot cross from provider to PC privileges', async (t) => {
  const ip = '10.0.2.2';
  const identity = portableIdentity(ip),
    phone = portableIdentity(ip);
  const turns = [],
    calls = [],
    prompts = [];
  let decision = '{"name":"timer","seconds":310}';
  let filesAllowed = false;
  const submittedFiles = [];
  const configuration = openMobileSession(
    {
      grants: ['history', 'actions', 'inference'],
      signal: new AbortController().signal,
      current: () => true,
    },
    {
      available: () => true,
      skillEnabled: (id) =>
        id === 'capri.timers' || (filesAllowed && id === 'capri.attachment-viewer'),
      ru: true,
      sync: { history: () => [], name: 'QA' },
      dialog: {
        showMessageBox: async (p) => {
          prompts.push(p);
          return { response: 1 };
        },
      },
      actions: {
        clock: async (id, input) => {
          calls.push(input);
          return { ok: true };
        },
      },
      dialogue: async (turn, transport) => {
        turns.push(turn);
        if (transport.attachment) submittedFiles.push(transport.attachment);
        let text = 'chat';
        if (transport.complete)
          text = await transport.complete({
            messages,
            signal: turn.signal,
            allowed: transport.current,
            decide: async () => decision,
            complete: async () => text,
          });
        return { text, deliveryAllowed: transport.current };
      },
    },
    (options) => options,
  );
  const host = await listenMobile({
    ...configuration,
    ip,
    bind: '127.0.0.1',
    identity,
    confirm: () => true,
  });
  t.after(host.close);
  const send = (route, args = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: host.port,
          agent: false,
          method: 'POST',
          path: '/v1/' + route,
          headers: { 'content-type': 'application/json' },
          ca: identity.certificate.toString(),
          ...phone.tls,
          checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => resolve({ code: res.statusCode, ...JSON.parse(raw) }));
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ v: 1, ...args }));
    });
  const result = await send('pair', { nonce: host.invitation.split('|')[4] });
  assert.ok(result.features.includes('pc-tools-v1') && result.features.includes('phone-tools-v1'));
  assert.ok(result.features.includes('phone-tools-v2'));
  assert.ok(result.features.includes('phone-tools-v3'));
  assert.ok(result.features.includes('phone-tools-v4'));
  assert.ok(result.features.includes('phone-chat-fallback'));
  const input = { id: randomUUID(), text: messages.at(-1).content, pcTools: ['timer'] };
  assert.equal((await send('turn', input)).code, 400);
  assert.equal((await send('jobs', { ...input, provider: true, history: [] })).code, 400);
  assert.equal((await send('jobs', { ...input, phoneTools })).code, 400);
  assert.equal((await send('jobs', { ...input, pcTools: ['files'] })).code, 400);
  assert.equal((await send('jobs', input)).code, 200);
  const job = await send('job', { id: input.id });
  assert.equal(job.status, 'done');
  assert.match(job.text, /00:05:10/);
  assert.equal((await send('jobs', input)).text, job.text);
  assert.equal((await send('jobs', { ...input, pcTools: ['remind'] })).code, 409);
  assert.equal(turns[0].role, 'owner');
  assert.equal(prompts.length, 1);
  decision = '{"name":"start_timer","seconds":310}';
  const isolated = { id: randomUUID(), text: 'test', provider: true, history: [], phoneTools };
  assert.equal((await send('jobs', isolated)).code, 200);
  const selected = await send('job', { id: isolated.id });
  assert.equal(selected.phoneChoice, decision);
  assert.equal(turns[1].role, 'guest');
  assert.equal(
    (await send('jobs', { ...isolated, phoneTools: { ...phoneTools, apps: ['videos'] } })).code,
    400,
  );
  const legacy = { id: randomUUID(), text: 'old client' };
  await send('jobs', legacy);
  assert.equal((await send('job', { id: legacy.id })).text, 'chat');
  const doc = {
    id: randomUUID(),
    text: 'question',
    provider: true,
    history: [],
    attachment: { text: '文'.repeat(16000) },
  };
  assert.ok(!result.capabilities.includes('phone-document-v1'));
  assert.equal((await send('jobs', { ...doc, attachment: { text: 'sample' } })).code, 403);
  filesAllowed = true;
  const hello = await send('hello');
  assert.ok(hello.capabilities.includes('phone-document-v1'));
  assert.ok(!hello.capabilities.includes('phone-vision-v1'));
  assert.equal((await send('jobs', { ...doc, phoneTools })).code, 403);
  assert.equal(
    (await send('jobs', { id: doc.id, text: doc.text, attachment: doc.attachment })).code,
    400,
  );
  assert.equal((await send('jobs', { ...doc, attachment: { jpeg: 'not an image' } })).code, 400);
  assert.equal((await send('jobs', { ...doc, attachment: { text: 'a'.repeat(16385) } })).code, 400);
  assert.equal(
    (await send('jobs', { ...doc, attachment: { text: 'excerpt', name: 'local path' } })).code,
    400,
  );
  assert.equal((await send('jobs', doc)).code, 200);
  const retry = await send('jobs', doc);
  assert.equal(retry.text, 'chat');
  assert.ok(!JSON.stringify(retry).includes('文'));
  assert.equal((await send('jobs', { ...doc, attachment: { text: 'other document' } })).code, 409);
  assert.deepEqual(submittedFiles, [doc.attachment]);
  assert.equal(turns.at(-1).role, 'guest');
  assert.equal(turns.at(-1).text, 'question');
  assert.ok(!JSON.stringify(turns.at(-1)).includes('文'));
  filesAllowed = false;
  assert.equal(
    (await send('jobs', { ...doc, id: randomUUID(), attachment: { text: 'hello' } })).code,
    403,
  );
  assert.equal(calls.length, 1);
});
