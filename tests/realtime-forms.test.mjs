// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { desktopCommand } from '../apps/desktop/realtime/routing.mjs';
import {
  formMatcher,
  locateInteraction,
  needsLookup,
  prepareForm,
  previewForm,
  revealRequest,
  runForm,
  unchangedForm,
} from '../apps/desktop/realtime/forms.mjs';

const fingerprint = (s) => createHash('sha256').update(s).digest('hex');
const signal = new AbortController().signal;
const model = { name: 'active' };
const named = (label, id = label) => ({
  role: 'Edit',
  label,
  id,
  empty: true,
  actions: ['set'],
  webContent: true,
});
const sample = () => ({
  foreground: true,
  stamp: 'window',
  controls: [
    { ...named('City', 'toolbar'), webContent: false },
    { role: 'Document', label: 'Form', id: 'page', webContent: true, actions: [] },
    named('City'),
    named('Project'),
    {
      role: 'CheckBox',
      label: 'Include details',
      actions: ['toggle'],
      webContent: true,
      toggled: 0,
      id: 'show',
    },
  ],
});

const request = 'Set City to Denver and then set Project to Spring Flowers';
const fields = desktopCommand(request).steps;
const map = (view, opts = {}) => prepareForm(view, fields, { signal, model, ...opts });

test('a condition on a single checkbox is idempotent and can never authorize a later change', async () => {
  const one = sample();
  const box = one.controls.at(-1);
  const command = desktopCommand('If the checkbox is unchecked, turn it on');
  const options = {
    signal,
    model,
    language: 'en',
    valid: () => true,
    read: async () => structuredClone(one),
    apply: async () => assert.fail('an observation must not turn into a write'),
  };
  const first = await locateInteraction(one, command, options);
  assert.equal(first.form.review, true);
  assert.equal(first.form.proposed, false);
  box.toggled = 1;
  const { form } = await locateInteraction(one, command, options);
  assert.equal(form.review, false);
  assert.equal(form.checkOnly, true);
  const check = () => runForm(form, { ...options, view: one });
  assert.equal((await check()).verified, true);
  box.toggled = 0;
  assert.equal((await check()).reason, 'changed');
  one.controls.push({ ...box, id: 'other', label: 'On vacation' });
  const ambiguous = await locateInteraction(one, command, options);
  assert.equal(ambiguous.reason, 'ambiguous');
});

test('role-first, verb-first and quoted instructions share one field parser and one name lookup', async () => {
  const request = desktopCommand(
    'Введи в поле город Казань, а в поле проект введи Север. Потом покажи предварительный просмотр',
  );
  assert.deepEqual(
    request.steps.map(({ label, text }) => [label, text]),
    [
      ['город', 'Казань'],
      ['проект', 'Север'],
    ],
  );
  const view = sample();
  const button = {
    id: 'button',
    label: 'Preview',
    role: 'Button',
    webContent: true,
    actions: ['invoke'],
  };
  view.controls.push(button);
  const { form } = await locateInteraction(view, request, {
    signal,
    model,
    voice: true,
    valid: () => true,
    read: async () => structuredClone(view),
    match: async ({ labels, choices }) => {
      assert.deepEqual(labels, ['город', 'проект', 'предварительный просмотр']);
      assert.deepEqual(choices, ['City', 'Project', 'Include details', 'Preview']);
      return [0, 1, 3];
    },
  });
  assert.equal(form.guide.target.id, 'button');
  assert.equal(form.guide.command.label, 'Preview');
  assert.ok(form.review);
  assert.deepEqual(
    form.actions.map((a) => a.op.operation),
    ['set', 'set'],
  );
  button.label = 'Submit';
  assert.equal(unchangedForm(form, view), false);
  assert.equal(
    desktopCommand('In field City enter "Wind and Rain" and in field Project enter Flower').steps[0]
      .text,
    'Wind and Rain',
  );
  assert.equal(desktopCommand('Set Project to "unfinished and click submit'), null);
  assert.equal(desktopCommand('Scroll down, then come back'), null);
});
test('parse finite form commands preserving quoted separators and input case', () => {
  assert.equal(fields.length, 2);
  assert.deepEqual(
    fields.map((c) => c.text),
    ['Denver', 'Spring Flowers'],
  );
  assert.deepEqual(
    desktopCommand(
      'Set City to New York. Then fill in the project name with Blue Planet',
    ).steps.map((s) => s.text),
    ['New York', 'Blue Planet'],
  );
  assert.deepEqual(
    desktopCommand(
      'Заполни поле город текстом Самара, затем заполни поле проект текстом Весенний сад',
    ).steps.map((s) => s.text),
    ['Самара', 'Весенний сад'],
  );
  assert.equal(
    desktopCommand('Set Project to "up and then set City to Bergen"').text,
    'up and then set City to Bergen',
  );
  assert.equal(
    desktopCommand('Set Project to "A, B and C" then check Include details').steps[0].text,
    'A, B and C',
  );
  assert.equal(desktopCommand(request + ' and click Delete'), null);
  assert.equal(desktopCommand('Set Project to New Account then submit'), null);
  assert.equal(desktopCommand('Do not set City to Denver and then set Project to Spring'), null);
  assert.equal(desktopCommand(Array(9).fill('set City to Paris').join(' and ')), null);
  const literal = desktopCommand(
    'Set Project to "Go and open Mail", then set City to "A and click Submit"',
  );
  assert.deepEqual(
    literal.steps.map((s) => s.text),
    ['Go and open Mail', 'A and click Submit'],
  );
  assert.equal(desktopCommand('Set City to Tokyo and disable Include details').steps[1].desired, 0);
  assert.equal(desktopCommand('Set City to Tokyo, then click Submit'), null);
  assert.equal(desktopCommand('Set City to Nice and stop'), null);
  for (const [action, desired] of [
    ['tick', 1],
    ['untick', 0],
    ['поставь галочку', 1],
    ['сними флажок', 0],
    ['coche', 1],
    ['desmarca', 0],
  ]) {
    const plan = desktopCommand(
      'Go to the first tab, fill Project with North, and ' + action + ' Include details',
    );
    assert.deepEqual(plan.follow.command.steps, [
      { kind: 'set', label: 'Project', text: 'North' },
      { kind: 'toggle', label: 'Include details', desired },
    ]);
    assert.equal(
      desktopCommand('Next tab then ' + action + ' Include details').follow.command.desired,
      desired,
    );
    const value = 'North, and ' + action + ' Include details';
    assert.equal(desktopCommand('Fill Project with “' + value + '”').text, value);
  }
});
test('only reveal an exact missing form field on a unique scrollable page', () => {
  const view = sample(),
    doc = view.controls[1];
  Object.assign(doc, { actions: ['scroll'], scroll: 100 });
  assert.equal(revealRequest(view, fields), null);
  view.controls = view.controls.filter((c) => c.id !== 'Project');
  const result = revealRequest(view, fields);
  assert.equal(result.op.controlId, doc.id);
  assert.equal(result.op.revealField, 'Project');
  for (const flag of [{ foreground: false }, { loading: true }, { sensitive: true }])
    assert.equal(revealRequest({ ...view, ...flag }, fields), null);
  view.controls.push({ ...doc, id: 'other' });
  assert.equal(revealRequest(view, fields), null);
});
test('all fields must exist uniquely on the same form before the first write', async () => {
  for (const transform of [
    (v) => v.controls.push(named('City', 'duplicate')),
    (v) => v.controls.splice(3, 1),
    (v) => {
      v.sensitive = true;
    },
    (v) => {
      v.loading = true;
    },
    (v) => {
      v.foreground = false;
    },
    (v) => {
      v.controls[3].truncated = true;
    },
    (v) => {
      v.controls[3].actions = [];
    },
  ]) {
    const view = sample();
    transform(view);
    assert.equal(await map(view), null);
  }
  assert.equal(await prepareForm(sample(), [fields[0], fields[0]], { signal }), null);
  const view = sample(),
    form = await map(view);
  assert.equal(form.review, false);
  assert.equal(form.actions[0].field.id, 'City');
  assert.equal((await map(view, { voice: true })).review, true);
  view.controls[3].empty = false;
  assert.equal((await map(view)).review, true);
  assert.deepEqual(previewForm(form), [
    { label: 'City', operation: 'set', text: 'Denver' },
    { label: 'Project', operation: 'set', text: 'Spring Flowers' },
  ]);
});
test('reviewing translated fields never shares values with the selected model', async () => {
  const values = { город: 'City', проект: 'Project' };
  const commands = desktopCommand(
    'Заполни поле город текстом Самара, затем заполни поле проект текстом Весенний сад',
  ).steps;
  const view = sample();
  const match = formMatcher({
    url: 'http://127.0.0.1:4177',
    fetchImpl: async (_url, { body }) => {
      assert.doesNotMatch(body, /Самара|Весенний|toolbar|fingerprint/);
      assert.equal(JSON.parse(body).model, model.name);
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(values) } }],
      });
    },
  });
  const setup = () => prepareForm(view, commands, { signal, model, match });
  const plan = await setup();
  assert.ok(plan.proposed && plan.review);
  assert.equal(plan.actions[0].op.text, 'Самара');
  assert.equal(plan.actions[0].field.label, 'City');
  for (const bad of ['', 'City', 'Not a field', 'Include details']) {
    values.проект = bad;
    assert.equal(await setup(), null);
  }
});

const exercise = async (mutate = () => {}, steps = fields) => {
  let view = sample();
  const plan = await prepareForm(view, steps, { signal, model });
  const input = [];
  const result = await runForm(plan, {
    signal,
    view,
    language: 'en',
    read: async () => view,
    valid: () => true,
    apply: async (op, field) => {
      input.push(op.controlId);
      view = structuredClone(view);
      const target = view.controls.find((c) => c.id === field.id);
      if (op.operation === 'set') {
        target.empty = false;
        target.version = fingerprint(op.text);
      } else target.toggled = op.desired;
      mutate(view, input.length);
      return { verified: true, steps: 1 };
    },
  });
  return { result, input };
};
test('check every result and final state, stop on a stale form without replaying writes', async () => {
  const { result, input } = await exercise(
    undefined,
    desktopCommand(request + ' and check Include details').steps,
  );
  assert.deepEqual(input, ['City', 'Project', 'show']);
  assert.ok(result.verified);
  for (const mutate of [
    (view) => {
      view.controls[1].id = 'changed';
    },
    (view) => {
      view.controls[2].version = 'wrong';
    },
    (view) => {
      view.controls[3].version = 'edited';
    },
    (view) => {
      view.foreground = false;
    },
    (view) => {
      view.sensitive = true;
    },
    (view) => {
      view.controls[3].id = 'gone';
    },
  ]) {
    const failed = await exercise(mutate);
    assert.equal(failed.result.verified, false);
    assert.deepEqual(failed.input, ['City']);
  }
  const reset = await exercise((v, n) => {
    if (n === 2) v.controls[2].version = 'reset';
  });
  assert.equal(reset.result.verified, false);
  assert.equal(reset.input.length, 2);
});
test('stale or cancelled owner approval has no effect, existing values are left alone', async () => {
  const view = sample();
  view.controls[2].empty = false;
  view.controls[2].version = fingerprint('Denver');
  const plan = await map(view);
  assert.equal(unchangedForm(plan, view), true);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(runForm(plan, { signal: ac.signal, view }), { name: 'AbortError' });
  view.controls[3].label = 'Other';
  assert.equal(unchangedForm(plan, view), false);
});

test('spoken field roles and omitted repeated verbs preserve the exact values', async () => {
  for (const [goal, city, project] of [
    [
      'Enter New York in the City field and type “Blue and Gold” into the field Project',
      'New York',
      'Blue and Gold',
    ],
    [
      'Set the City field to Paris then fill in the "Project" field with “My Case”',
      'Paris',
      'My Case',
    ],
    [
      'Введи в поле City Нижний Новгород, а в поле Project «Ветер и снег»',
      'Нижний Новгород',
      'Ветер и снег',
    ],
    ['Заполни поле City: Казань, затем заполни поле Project Новый дом', 'Казань', 'Новый дом'],
    [
      'Set City to "A: B  and   C" and in field Project "if ✨ then click Save"',
      'A: B  and   C',
      'if ✨ then click Save',
    ],
  ]) {
    const command = desktopCommand(goal);
    assert.equal(command?.kind, 'form', goal);
    const plan = await prepareForm(sample(), command.steps, { signal });
    assert.deepEqual(
      plan?.actions.map(({ op }) => [op.controlId, op.text]),
      [
        ['City', city],
        ['Project', project],
      ],
      goal,
    );
  }
  const view = sample();
  view.controls.push(named('City field', 'literal'));
  const plan = await prepareForm(view, [desktopCommand('Enter Seoul in the City field')], {
    signal,
  });
  assert.equal(plan.actions[0].field.id, 'literal');
});

test('a fragment, a partial caption or a statement about a field is not a write', async () => {
  for (const goal of [
    'В поле Город уже есть ошибка?',
    'In field City show me John',
    'Set City to Seattle and in field Project enter',
  ])
    assert.equal(desktopCommand(goal), null, goal);
  for (const goal of [
    'Set "City field" to Seattle',
    'Enter Sonoma into the Cit field',
    'Введи Казань в поле City code',
  ])
    assert.equal(await prepareForm(sample(), [desktopCommand(goal)], { signal }), null, goal);
});

test('neither a model nor an alternative split can choose among ambiguous fields', async () => {
  const view = sample();
  view.controls.push(named('City:', 'duplicate'), named('City code'));
  const match = async () => assert.fail('an exact ambiguity cannot be translated away');
  assert.equal(await map(view, { match }), null);
  const command = desktopCommand('Введи в поле City code 123 и в поле Project введи Summer');
  assert.equal(await prepareForm(view, command.steps, { signal, match, model }), null);
  assert.ok(needsLookup(command.steps[0], view));
  view.controls.push(named('Name'), named('Nom'));
  assert.equal(
    await prepareForm(view, [desktopCommand('Set Имя to Ira')], { signal, match, model }),
    null,
  );
});

test('fresh UIA observations must still identify completed fields uniquely', async () => {
  for (const mutate of [
    (view) => view.controls.push(named('City:', 'duplicate')),
    (view) => {
      view.controls[2].webContent = false;
    },
    (view) => {
      view.modal = true;
    },
  ]) {
    const failed = await exercise(mutate);
    assert.equal(failed.result.verified, false);
    assert.match(failed.result.summary, /Fields verified: 0\/2/u);
    assert.deepEqual(failed.input, ['City']);
  }
  const steps = desktopCommand(request + ' and check Include details').steps;
  const changed = await exercise((v, n) => {
    if (n === 3) v.controls.at(-1).role = 'Button';
  }, steps);
  assert.equal(changed.result.verified, false);
  assert.match(changed.result.summary, /Fields verified: 2\/3/u);
});

test('a new literal field cannot replace an alias after approval', async () => {
  const view = sample();
  view.controls.push(named('Name'));
  const plan = await prepareForm(view, [desktopCommand('Set Имя to Ira')], { signal });
  assert.ok(unchangedForm(plan, view));
  view.controls.push(named('Имя'));
  assert.equal(unchangedForm(plan, view), false);
});

test('a late field gets a bounded refresh before translation or scrolling, bound to the same form', async () => {
  const command = desktopCommand(request);
  const locate = async (before, after) => {
    let reads = 0;
    const result = await locateInteraction(before, command, {
      signal,
      model,
      valid: () => true,
      read: async () => {
        reads++;
        return after;
      },
      apply: async () => assert.fail('no speculative scroll'),
      match: async () => assert.fail('no model guess'),
    });
    assert.equal(reads, before === after ? 0 : 1);
    return result;
  };
  const partial = sample(),
    ready = sample();
  partial.controls.splice(3, 1);
  Object.assign(partial.controls[1], { actions: ['scroll'], scroll: 100 });
  assert.ok((await locate(ready, ready)).form);
  assert.ok((await locate(partial, ready)).form);
  assert.ok((await locate({ ...ready, controls: [ready.controls[1]] }, ready)).form);
  assert.ok((await locate({ ...ready, loading: true }, ready)).form);
  assert.equal((await locate(partial, { ...ready, documentKey: 'other' })).reason, 'changed');
  ready.controls[2].id = 'replacement';
  assert.equal((await locate(partial, ready)).reason, 'changed');
});

test('cancelling while a form is loading never reads a new screen or replays an action', async () => {
  const controller = new AbortController();
  const pending = locateInteraction({ ...sample(), loading: true }, desktopCommand(request), {
    signal: controller.signal,
    valid: () => true,
    read: () => assert.fail('unexpected read after cancellation'),
    apply: () => assert.fail('unexpected action after cancellation'),
  });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
