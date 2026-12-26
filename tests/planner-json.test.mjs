// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { computerPlanner, computerActionSchema } from '../apps/desktop/computer-planner.mjs';
import { cyberpunkSeriesTitleHint } from '../apps/desktop/cyberpunk-lore.mjs';
import { matchesPlannerSchema, nativePlannerFormatError } from '../apps/desktop/planner-json.mjs';

const nativeError =
  'llama-server chat error: map[code:500 message:The model produced output that does not match the expected peg-native format type:server_error]';
const rejected = () => Response.json({ error: nativeError }, { status: 500 });
const packet = (value, extra = {}) =>
  Response.json({ done: true, message: { content: JSON.stringify(value) }, ...extra });
const state = () => ({
  originalOwnerGoal: 'Open the synthetic QA application.',
  currentObservation: {
    window: { untrustedTitle: 'Synthetic QA' },
    targets: [{ targetId: 'live-1', untrustedLabel: 'QA button' }],
  },
  taskPlan: { revision: 0, completedCheckpoints: [], remainingCheckpoints: [] },
});
const step = () => ({
  action: 'launch',
  query: 'Notepad',
  summary: 'Open the requested application.',
  plan: [
    {
      id: 'open',
      label: 'Open application',
      successCriterion: 'The requested application is visible.',
    },
  ],
});
const planner = (fetchImpl) =>
  computerPlanner({ url: 'http://127.0.0.1:1234', model: 'fixture', fetchImpl });

test('a fragmented franchise title is a search hint without rewriting the owner goal', async () => {
  const goal =
    'Open Chrome, then uh Google Cyber Package Runners too and find the trailer on Netflix.';
  assert.equal(cyberpunkSeriesTitleHint(goal), 'Cyberpunk: Edgerunners 2');
  assert.equal(
    cyberpunkSeriesTitleHint('Look for the Cyber Punk Edge Runners trailer on Netflix.'),
    'Cyberpunk: Edgerunners',
  );
  assert.equal(cyberpunkSeriesTitleHint('Find the The Package trailer on Netflix.'), '');
  assert.equal(
    cyberpunkSeriesTitleHint('Search exactly for "Cyber Package Runners too" on Netflix.'),
    '',
  );
  const plan = planner(async (_url, { body }) => {
    const last = JSON.parse(body).messages.at(-1).content;
    assert.ok(last.includes(goal));
    assert.match(last, /POSSIBLE SPOKEN TITLE: Cyberpunk: Edgerunners 2/u);
    return packet(step());
  });
  await plan({ ...state(), originalOwnerGoal: goal, webAllowed: true });
});

test('a visible matching source takes precedence over unrelated results for a misheard title', async () => {
  const search = 'Cyber Package Runners Netflix trailer';
  const title = 'Trailer: Cyberpunk: Edgerunners 2';
  const plan = planner(async (_url, { body }) => {
    const schema = JSON.parse(body).format;
    const alternatives = schema.anyOf.map(({ properties }) => properties);
    assert.ok(!alternatives.some(({ action }) => action.const === 'finish'));
    assert.deepEqual(alternatives.find(({ action }) => action.const === 'click').targetId.enum, [
      title + ' [official]',
    ]);
    return packet({
      action: 'click',
      targetId: title + ' [official]',
      summary: 'Open the source.',
    });
  });
  const result = await plan({
    originalOwnerGoal: 'Google Cyber Package Runners too and find the trailer on Netflix.',
    webAllowed: true,
    currentObservation: {
      window: { windowId: '44', untrustedTitle: search + ' - Google Search' },
      targets: [
        {
          targetId: 'url',
          browserAddress: true,
          untrustedValue: 'https://www.google.com/search?q=' + encodeURIComponent(search),
        },
        {
          targetId: 'other',
          role: 'ControlType.Hyperlink',
          untrustedLabel: 'The Package — Netflix',
          untrustedValue: 'https://www.netflix.com/title/80175147',
        },
        {
          targetId: 'official',
          role: 'ControlType.Hyperlink',
          untrustedLabel: title,
          untrustedValue: 'https://www.netflix.com/title/81054853',
        },
      ],
    },
  });
  assert.equal(result.targetId, 'official');
});

const siteQuery = 'Cyberpunk: Edgerunners 2';
const siteSearch = (phase, fields = {}) => ({
  site: 'youtube',
  query: siteQuery,
  phase,
  ...fields,
});
const siteField = {
  targetId: 'site-field',
  untrustedLabel: 'Search on YouTube',
  browserSearch: true,
  editable: true,
  pageContent: true,
};
const omnibox = {
  targetId: 'omnibox',
  untrustedLabel: 'Address and search bar',
  browserAddress: true,
  editable: true,
  focused: true,
};
const actionFields = (view) =>
  Object.fromEntries(
    computerActionSchema(view, { type: 'string' }).anyOf.map(({ properties }) => [
      properties.action.const,
      properties,
    ]),
  );

test('a scoped YouTube goal pins the next route, field, and requested query', async () => {
  const entry = actionFields({
    siteSearch: siteSearch('open', { browser: 'Google Chrome' }),
  });
  assert.deepEqual(Object.keys(entry), ['open_url', 'observe', 'wait', 'ask_user']);
  assert.deepEqual(entry.open_url.query.enum, ['Google Chrome']);
  assert.deepEqual(entry.open_url.url.enum, ['https://www.youtube.com/']);

  const hidden = actionFields({
    siteSearch: siteSearch('find_control', { revealId: 'show' }),
    targets: [omnibox, { targetId: 'show', untrustedLabel: 'Search', pageContent: true }],
  });
  assert.deepEqual(Object.keys(hidden), ['click', 'observe', 'wait', 'ask_user']);
  assert.deepEqual(hidden.click.targetId.enum, ['show']);
  assert.equal(hidden.click.button.const, 'left');
  assert.equal(hidden.click.clickCount.const, 1);

  const originalOwnerGoal = 'Open YouTube and look for Cyberpunk: Edgerunners 2.';
  const plan = planner(async (_url, { body }) => {
    const request = JSON.parse(body);
    const fields = request.format.anyOf.find(
      ({ properties }) => properties.action.const === 'enter_text',
    ).properties;
    assert.match(request.format_hint, /enter_text/);
    assert.doesNotMatch(request.format_hint, /site-field/);
    assert.deepEqual(fields.targetId.enum, ['Search on YouTube [site-field]']);
    assert.deepEqual(fields.text.enum, [siteQuery]);
    assert.equal(fields.mode.const, 'replace');
    assert.ok(
      !request.format.anyOf.some(({ properties }) =>
        ['open_url', 'browser_input', 'browser_search', 'finish'].includes(properties.action.const),
      ),
    );
    const prompt = request.messages.at(-1).content;
    const compact = JSON.parse(prompt.slice(0, prompt.indexOf('\n\n')));
    assert.ok(prompt.includes(originalOwnerGoal));
    assert.equal(compact.actualSteps[0].action, 'open_url');
    assert.equal(compact.currentObservation.siteSearch.fieldId, 'Search on YouTube [site-field]');
    return packet({
      action: 'enter_text',
      targetId: 'Search on YouTube [site-field]',
      text: siteQuery,
      mode: 'replace',
      summary: 'Enter the YouTube search query.',
    });
  });
  const result = await plan({
    originalOwnerGoal,
    webAllowed: true,
    actualSteps: [{ action: 'open_url', url: 'https://www.youtube.com/', ok: true }],
    currentObservation: {
      window: { windowId: '44', untrustedTitle: 'YouTube' },
      targets: [omnibox, siteField],
    },
    siteSearch: siteSearch('type', { fieldId: siteField.targetId }),
  });
  assert.equal(result.targetId, siteField.targetId);
  assert.equal(result.text, siteQuery);
});

test('YouTube submit and completion require evidence from the named page', async () => {
  const submit = siteSearch('submit', {
    fieldId: siteField.targetId,
    submitId: 'search',
    enterKey: true,
  });
  const button = { targetId: 'search', untrustedLabel: 'Search', pageContent: true };
  const focusedField = { ...siteField, focused: true, untrustedValue: siteQuery };
  const fields = actionFields({
    siteSearch: submit,
    targets: [{ ...omnibox, focused: false }, focusedField, button],
  });
  assert.deepEqual(fields.click.targetId.enum, ['search']);
  assert.deepEqual(fields.press_keys.keys, {
    type: 'array',
    items: { const: 'ENTER' },
    minItems: 1,
    maxItems: 1,
  });
  assert.equal(fields.press_keys.holdMs.const, 0);

  const stale = actionFields({
    siteSearch: submit,
    targets: [
      { ...omnibox, untrustedValue: siteQuery },
      { ...siteField, untrustedValue: 'old query' },
      button,
    ],
  });
  assert.deepEqual(Object.keys(stale), ['observe', 'wait', 'ask_user']);
  const unfocused = actionFields({
    siteSearch: submit,
    targets: [omnibox, { ...siteField, untrustedValue: siteQuery }, button],
  });
  assert.equal(unfocused.press_keys, undefined);
  assert.ok(unfocused.click);
  const ambiguous = actionFields({ siteSearch: submit, targets: [omnibox, focusedField, button] });
  assert.equal(ambiguous.press_keys, undefined);

  const plan = planner(async () => assert.fail('An incomplete search cannot reach final review'));
  const blocked = await plan({ ...state(), siteSearch: siteSearch('verify') }, { review: true });
  assert.equal(blocked.action, 'continue');
  const missing = await plan(
    { ...state(), siteSearch: siteSearch('verify', { pageMissing: true }) },
    { review: true },
  );
  assert.match(missing.summary, /restore its window/u);
  const complete = actionFields({ siteSearch: siteSearch('complete'), targets: [siteField] });
  assert.ok(complete.finish);
  assert.equal(complete.browser_input, undefined);
  assert.equal(complete.browser_search, undefined);
  assert.ok(actionFields({ targets: [omnibox] }).browser_input);
});

test('the creator review sends only the topic and observed titles and verifies the returned index', async () => {
  const first = {
    name: 'Flight Channel',
    evidence: 'Flight Channel',
    videoTitle: 'War Thunder aviation for beginners',
    url: 'https://www.youtube.com/@FlightChannel',
  };
  const second = {
    name: 'City Builder',
    evidence: 'Go to channel City Builder',
    videoTitle: 'Road layout for beginners',
    url: 'https://www.youtube.com/@CityBuilder',
  };
  const state = {
    originalOwnerGoal: 'Find me a creator for War Thunder aviation on YouTube.',
    siteSearch: {
      site: 'youtube',
      query: 'War Thunder aviation',
      phase: 'complete',
      recommendation: 'creator',
    },
    youtubeCreatorCandidates: [first, second],
    currentObservation: {
      targets: [{ untrustedLabel: 'Unrelated toolbar and non-task browser state' }],
    },
    actualSteps: [{ text: 'Prior observations are not part of this choice' }],
  };
  let choice = 1;
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      const { messages, options, format } = JSON.parse(body);
      assert.equal(options.num_predict, 40);
      assert.deepEqual(format.properties.choice.enum, [0, 1, 2]);
      assert.deepEqual(JSON.parse(messages[1].content), {
        request: state.originalOwnerGoal,
        topic: 'War Thunder aviation',
        choices: [
          { choice: 1, name: first.name, videoTitle: first.videoTitle },
          { choice: 2, name: second.name, videoTitle: second.videoTitle },
        ],
      });
      assert.doesNotMatch(body, /youtube\.com\/@|Unrelated toolbar|Prior observations/);
      return Response.json({ done: true, message: { content: JSON.stringify({ choice }) } });
    },
  });
  assert.deepEqual(await planner(state, { review: true }), {
    action: 'finish',
    evidence: first.evidence,
    summary: first.name,
  });
  choice = 0;
  assert.equal((await planner(state, { review: true })).action, 'continue');
});

test('the initial outline has a separate required final deliverable and sends no desktop data', async () => {
  const requests = [];
  const goal = 'Find a signed installer and report where it can be downloaded.';
  const outcome = {
    label: 'Find verified download',
    successCriterion: 'The source offers the file.',
  };
  const plan = planner(async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return packet(requests.length <= 2 ? { milestones: step().plan } : { milestones: [], outcome });
  });
  const input = {
    originalOwnerGoal: goal,
    language: 'en',
    currentObservation: { private: 'not part of the initial plan request' },
  };
  await assert.rejects(plan.outline(input), /Invalid computer plan/);
  assert.deepEqual(await plan.outline(input), { milestones: [], outcome });
  assert.equal(requests.length, 3);
  for (const request of requests) {
    assert.deepEqual(JSON.parse(request.messages[1].content), {
      originalOwnerGoal: goal,
      language: 'en',
    });
    assert.deepEqual(request.tools, []);
  }
});

test('deep thinking uses the selected effort only for the initial task outline', async () => {
  const requests = [];
  const input = state();
  const plan = planner(async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return requests.length <= 2
      ? packet({
          milestones: [],
          outcome: { label: 'Open the app', successCriterion: 'The app is focused.' },
        })
      : packet(step());
  });
  await plan.outline(input, { planningEffort: 'high' });
  await plan.outline(input);
  await plan(input, { planningEffort: 'high' });
  assert.deepEqual(
    requests.map(({ think, reasoning_effort }) => [think, reasoning_effort]),
    [
      [true, 'high'],
      [false, undefined],
      [false, undefined],
    ],
  );
  assert.ok(requests[0].options.num_predict > requests[1].options.num_predict);
  assert.deepEqual(requests[0].tools, []);
});

test('only the native PEG format failure retries once, caches JSON mode and preserves the exact request', async () => {
  const calls = [];
  const plan = planner(async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    if (calls.length === 1) return rejected();
    if (calls.length === 2) return packet(step());
    return packet({
      action: 'click',
      targetId: 'QA button [live-1]',
      summary: 'Select the requested control.',
    });
  });
  assert.equal((await plan(state())).action, 'launch');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].format.anyOf);
  assert.equal(calls[1].format, 'json');
  assert.deepEqual(calls[1].options, calls[0].options);
  assert.deepEqual(calls[1].messages.slice(1), calls[0].messages.slice(1));
  assert.deepEqual(calls[1].tools, []);
  assert.match(calls[1].messages[0].content, /allowed action shapes/);
  const later = state();
  later.taskPlan.revision = 1;
  assert.equal((await plan(later)).targetId, 'live-1');
  assert.equal(calls.length, 3);
  assert.equal(calls[2].format, 'json');
});

test('a live voice request can retry a gateway failure once and validates the fresh plan', async () => {
  const statuses = [];
  let attempts = 0;
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    retryGateway: (status) => {
      statuses.push(status);
      return true;
    },
    fetchImpl: async (_url, { body }) => {
      attempts++;
      if (attempts === 2) {
        assert.equal(JSON.parse(body).format, undefined);
        return packet(step());
      }
      return Response.json({ error: 'Bad gateway' }, { status: 502 });
    },
  });
  assert.equal((await plan(state())).action, 'launch');
  await assert.rejects(plan(state()), /Computer planning HTTP 502/);
  assert.deepEqual(statuses, [502, 502]);
  assert.equal(attempts, 4);
});

test('unrelated HTTP failures, OOM, provider errors and oversized errors never trigger the fallback', async () => {
  for (const [status, error] of [
    [500, 'CUDA out of memory'],
    [500, 'Some other model failure'],
    [502, nativeError],
    [500, { message: nativeError }],
    [500, 'x'.repeat(5000) + nativeError],
  ]) {
    let calls = 0;
    const plan = planner(async () => {
      calls++;
      return Response.json({ error }, { status });
    });
    await assert.rejects(plan(state()), /Computer planning HTTP/);
    assert.equal(calls, 1);
  }
});

test('JSON planner accepts numeric checkpoint IDs and exact bracketed live targets', async () => {
  const outline = {
    milestones: [{ ...step().plan[0], id: 1 }],
    outcome: { label: 'Finish QA', successCriterion: 'QA button is visible.' },
  };
  const validValues = [
    outline,
    {
      action: 'click',
      targetId: '[live-1]',
      summary: 'Select the QA button.',
      plan: outline.milestones,
    },
    {
      action: 'finish',
      summary: 'QA is complete.',
      evidence: 'QA button',
      verifiedCheckpoints: [{ id: 1, evidence: 'QA button' }],
    },
  ];
  const invalidValues = [
    { action: 'click', targetId: '[stale-1]', summary: 'Select the QA button.' },
    { action: 'click', targetId: 'Wrong label [live-1]', summary: 'Select the QA button.' },
    {
      action: 'finish',
      summary: 'QA is complete.',
      evidence: 'QA button',
      verifiedCheckpoints: [{ id: 2, evidence: 'QA button' }],
    },
  ];
  let calls = 0;
  const values = [...validValues, ...invalidValues.flatMap((value) => [value, value])];
  const plan = planner(async () => (++calls === 1 ? rejected() : packet(values.shift())));
  assert.equal((await plan.outline(state())).milestones[0].id, '1');
  const click = await plan(state());
  assert.equal(click.targetId, 'live-1');
  assert.equal(click.plan[0].id, '1');
  const later = state();
  later.taskPlan.revision = 1;
  later.taskPlan.remainingCheckpoints = [{ id: '1', label: 'Open', successCriterion: 'QA button' }];
  assert.equal((await plan(later)).verifiedCheckpoints[0].id, '1');
  for (let attempt = 0; attempt < 3; attempt++)
    await assert.rejects(plan(later), { code: 'COMPUTER_PLAN_SCHEMA' });
  assert.equal(values.length, 0);
});

test('a failing JSON fallback is not retried again', async () => {
  let calls = 0;
  const plan = planner(async () => {
    calls++;
    return rejected();
  });
  await assert.rejects(plan(state()), /HTTP 500/);
  assert.equal(calls, 2);
});

test('owner cancellation prevents a format retry after the failed inference', async () => {
  let calls = 0;
  const controller = new AbortController();
  const plan = planner(async () => {
    calls++;
    controller.abort();
    return rejected();
  });
  await assert.rejects(plan(state(), { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('cached JSON completion reviews retain boolean and current-evidence constraints', async () => {
  let calls = 0,
    invalid = false;
  const plan = planner(async () => {
    if (++calls === 1) return rejected();
    if (calls === 2) return packet(step());
    return packet({
      complete: invalid ? 'yes' : true,
      evidence: 'Synthetic QA',
      summary: 'Done.',
      missing: '',
    });
  });
  await plan(state());
  assert.equal((await plan(state(), { review: true })).action, 'finish');
  invalid = true;
  await assert.rejects(plan(state(), { review: true }), /Invalid computer plan/);
  assert.equal(calls, 5);
});

test('completion reviews use JSON output without loosening the host evidence check or action format', async () => {
  const formats = [];
  const input = state();
  input.currentObservation.targets[0].untrustedValue = 'https://atlas.example/manual';
  const proof = 'QA button: https://atlas.example/manual';
  const plan = planner(async (_url, options) => {
    formats.push(JSON.parse(options.body).format);
    if (formats.length <= 2)
      return packet({ complete: true, evidence: 'An unrelated window', summary: 'Done.' });
    if (formats.length === 3)
      return packet({ complete: false, missing: 'Find the current result.' });
    if (formats.length === 4) return packet({ complete: true, evidence: proof, summary: 'Done.' });
    return packet(step());
  });
  await assert.rejects(plan(state(), { review: true }), /Invalid computer plan/);
  assert.deepEqual(await plan(state(), { review: true }), {
    action: 'continue',
    evidence: undefined,
    summary: 'Find the current result.',
  });
  assert.equal((await plan(input, { review: true })).evidence, proof);
  assert.equal((await plan(state())).action, 'launch');
  assert.deepEqual(formats.slice(0, 4), ['json', undefined, 'json', 'json']);
  assert(Array.isArray(formats[4].anyOf));
});

test('JSON fallback retains complete branch, target, argument and first-plan constraints', async () => {
  const invalid = [
    { ...step(), query: undefined },
    { ...step(), query: 'https://example.org' },
    { ...step(), extra: 'Unrequested field' },
    { ...step(), summary: 'x'.repeat(501) },
    { ...step(), plan: undefined },
    { ...step(), plan: [] },
    {
      ...step(),
      plan: [{ id: 'invalid id', label: 'Open application', successCriterion: 'Visible window' }],
    },
    { ...step(), action: 'click', query: undefined, targetId: 'forged' },
    { ...step(), action: 'press_keys', query: undefined, keys: ['CTRL', 'N'], holdMs: 2001 },
  ];
  for (const value of invalid) {
    let calls = 0;
    const plan = planner(async () => (++calls === 1 ? rejected() : packet(value)));
    await assert.rejects(plan(state()), /Invalid computer plan/);
    assert.equal(calls, 2);
  }
});

test('remote JSON-object adapters cannot bypass the full action schema without a native fallback', async () => {
  for (const value of [
    { ...step(), query: undefined },
    { ...step(), plan: undefined },
    { ...step(), command: 'Unrequested arbitrary command' },
    { action: 'click', targetId: 'Unobserved [forged]', summary: 'Click it.', plan: step().plan },
    {
      action: 'enter_text',
      targetId: 'QA button [live-1]',
      text: 'Synthetic text',
      summary: 'Type.',
      plan: step().plan,
    },
  ]) {
    let calls = 0;
    // InferenceApi forwards format as response_format=json_object. A provider
    // can therefore return valid JSON that violates the action-specific schema.
    const plan = planner(async () => {
      calls++;
      return packet(value);
    });
    await assert.rejects(plan(state()), /Invalid computer plan/);
    assert.equal(calls, 2);
  }
  const valid = planner(async () => packet(step()));
  assert.equal((await valid(state())).action, 'launch');
});

test('JSON fallback still rejects incomplete packets, tool calls and malformed JSON', async () => {
  for (const response of [
    () => packet(step(), { done: false }),
    () => packet(step(), { done_reason: 'length' }),
    () =>
      Response.json({ done: true, message: { tool_calls: [{}], content: JSON.stringify(step()) } }),
    () => Response.json({ done: true, message: { content: 'not JSON' } }),
  ]) {
    let calls = 0;
    const plan = planner(async () => (++calls === 1 ? rejected() : response()));
    await assert.rejects(plan(state()));
    assert.equal(calls, 2);
  }
});

test('host schema validation covers nested constraints, item uniqueness and fails closed on unknown keywords', () => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 2,
        uniqueItems: true,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'value'],
          properties: {
            id: { type: 'string', minLength: 2, maxLength: 3, pattern: '^[a-z]+$' },
            value: { type: 'integer', minimum: 1, maximum: 3, enum: [1, 3] },
          },
        },
      },
    },
  };
  const valid = { items: [{ id: 'ab', value: 3 }] };
  assert.equal(matchesPlannerSchema(valid, schema), true);
  for (const value of [
    { items: [] },
    { items: [valid.items[0], valid.items[0]] },
    { items: [{ id: 'abcd', value: 3 }] },
    { items: [{ id: 'a1', value: 3 }] },
    { items: [{ id: 'ab', value: 2 }] },
    { items: [{ id: 'ab', value: 4 }] },
    { items: [{ id: 'ab', value: 1.5 }] },
    { items: [{ id: 'ab', value: 1, extra: true }] },
  ])
    assert.equal(matchesPlannerSchema(value, schema), false);
  assert.equal(matchesPlannerSchema(valid, { ...schema, not: {} }), false);
  assert.equal(matchesPlannerSchema('a', { type: 'integer', anyOf: [{ type: 'string' }] }), false);
  const generated = computerActionSchema(
    { targets: [] },
    { type: 'string', enum: ['Synthetic QA'] },
  );
  assert.equal(
    matchesPlannerSchema(
      { action: 'finish', summary: 'Done', evidence: 'Synthetic QA' },
      generated,
    ),
    true,
  );
  assert.equal(
    matchesPlannerSchema({ action: 'click', summary: 'Click', targetId: 'unknown' }, generated),
    false,
  );
});

test('native error-body inspection is bounded and cancels an oversized stream', async () => {
  let cancelled = false;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5000));
      },
      cancel() {
        cancelled = true;
      },
    }),
    { status: 500 },
  );
  assert.equal(await nativePlannerFormatError(response), false);
  assert.equal(cancelled, true);
});

test('a slow 502 does not start another live planning request', async () => {
  let now = 0,
    calls = 0;
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    now: () => now,
    retryGateway: () => true,
    fetchImpl: async () => {
      calls++;
      now += 10214;
      return new Response(null, { status: 502 });
    },
  });
  await assert.rejects(plan(state()), { httpStatus: 502 });
  assert.equal(calls, 1);
});

test('cancelling live planning releases a stalled adapter and never consults it twice', async () => {
  let calls = 0;
  const ac = new AbortController(),
    late = Promise.withResolvers();
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    retryGateway: () => true,
    fetchImpl: () => {
      calls++;
      return late.promise;
    },
  });
  const work = plan(state(), { signal: ac.signal });
  ac.abort();
  await assert.rejects(work, { name: 'AbortError' });
  late.resolve(new Response(null, { status: 502 }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
});

test('live wire schema bounds large target lists without weakening local validation', async () => {
  const { liveWireSchema, matchesPlannerSchema } = await import('../apps/desktop/planner-json.mjs');
  const ids = Array.from({ length: 60 }, (_, i) => 'local-' + i);
  const full = {
    anyOf: [
      {
        type: 'object',
        required: ['targetId'],
        properties: { targetId: { type: 'string', enum: ids } },
      },
    ],
  };
  const compact = liveWireSchema(full);
  assert.equal(compact.anyOf[0].properties.targetId.enum, undefined);
  assert.equal(matchesPlannerSchema({ targetId: 'made-up' }, full), false);
  assert.equal(matchesPlannerSchema({ targetId: ids[33] }, full), true);
});

test('two malformed live replies stop with a classified error and no response text in the trace', async () => {
  const stages = [],
    requests = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    compactLive: true,
    fetchImpl: async (_, { body }) => {
      requests.push(JSON.parse(body));
      const content = requests.length === 1 ? 'private output' : '{"action":';
      return Response.json({ done: true, message: { content } });
    },
  });
  await assert.rejects(plan(state(), { live: true, trace: (name) => stages.push(name) }), {
    code: 'COMPUTER_PLAN_JSON',
  });
  assert.equal(requests.length, 2);
  assert.ok(requests[0].format.anyOf);
  assert.equal(requests[1].format, 'json');
  assert.match(requests[1].messages[0].content, /previous reply/);
  assert.ok(stages.includes('planNonObject') && stages.includes('planMalformedObject'));
  assert.doesNotMatch(JSON.stringify(stages), /private output/);
});

test('compact remote planning validates replies and traces upstream status', async () => {
  const stages = [],
    formats = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    compactLive: true,
    fetchImpl: async (_url, { body }) => {
      formats.push(JSON.parse(body).format);
      if (formats.length === 1) return packet({ action: 'click', targetId: 'invented' });
      if (formats.length < 4) return packet(step());
      return new Response('', {
        status: 502,
        headers: {
          'x-capri-api-stage': 'upstream',
          'x-capri-provider-status': '503',
        },
      });
    },
  });
  const options = { live: true, trace: (...args) => stages.push(args) };
  assert.equal((await plan(state(), options)).action, 'launch');
  assert.ok(formats[0].anyOf);
  assert.equal(formats[1], 'json');
  assert.equal((await plan(state())).action, 'launch');
  assert.ok(formats[2].anyOf);
  await assert.rejects(plan(state(), options), /HTTP 502/);
  assert.deepEqual(stages.at(-1), ['api_upstream', 503]);
});

test('classic remote planning sends large control lists once and rejects invented targets locally', async (t) => {
  const view = state();
  view.currentObservation.targets = Array.from({ length: 60 }, (_, i) => ({
    targetId: 'live-' + i,
    untrustedLabel: 'Open document number ' + i,
  }));
  const sizes = [];
  for (const compactLive of [false, true]) {
    let calls = 0;
    const plan = computerPlanner({
      url: 'http://127.0.0.1:1234',
      model: 'fixture',
      compactLive,
      fetchImpl: async (_url, { body }) => {
        if (calls++ === 0) {
          sizes.push(Buffer.byteLength(body));
          return packet({ action: 'click', targetId: 'invented', summary: 'Open document' });
        }
        return packet(step());
      },
    });
    assert.equal((await plan(view)).action, 'launch');
    assert.equal(calls, 2);
  }
  t.diagnostic('Classic planner request bytes ' + sizes.join(' -> '));
  assert.ok(sizes[1] < sizes[0]);
});

test('route recovery offers only current entry targets, rejects a failed route and preserves the actual owner goal', async () => {
  const view = state();
  const goal = view.originalOwnerGoal;
  view.currentObservation.targets = [
    ...Array.from({ length: 95 }, (_, i) => ({
      targetId: 'old-' + i,
      untrustedLabel: 'Other ' + i,
    })),
    { targetId: 'fresh-7', untrustedLabel: 'Atlas', surface: 'taskbar' },
  ];
  view.taskPlan.revision = 1;
  view.routeRecovery = {
    rejected: [{ action: 'launch', reason: 'application_not_found' }],
    launchQueries: [],
    entryTargetIds: ['stale-6', 'fresh-7'],
  };
  const requests = [];
  const plan = planner(async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return packet(
      requests.length === 1
        ? { action: 'launch', query: 'Atlas', summary: 'Retry' }
        : { action: 'click', targetId: 'Atlas [fresh-7]', summary: 'Use the observed app' },
    );
  });
  const result = await plan(view);
  assert.equal(result.targetId, 'fresh-7');
  assert.equal(requests.length, 2);
  const schema = requests[0].format.anyOf.map((b) => b.properties);
  assert.ok(!schema.some((p) => ['launch', 'press_keys', 'enter_text'].includes(p.action.const)));
  assert.deepEqual(schema.find((p) => p.action.const === 'click').targetId.enum, [
    'Atlas [fresh-7]',
  ]);
  const prompt = requests[0].messages.at(-1).content;
  assert.ok(prompt.includes(goal));
  assert.ok(prompt.includes('application_not_found'));
  assert.ok(!prompt.includes('stale-6'));
});

test('a fresh visual retry can drag only with observed IDs after an invalid live envelope', async () => {
  const formats = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:8805',
    model: 'test',
    compactLive: true,
    fetchImpl: async (_, { body }) => {
      const request = JSON.parse(body);
      formats.push(request.format);
      if (formats.length === 1)
        return new Response('', {
          status: 502,
          headers: {
            'x-capri-api-stage': 'response',
            'x-capri-api-error': 'CAPRI_API_INVALID_ENVELOPE',
          },
        });
      if (formats.length === 2)
        return Response.json({ done: true, message: { content: '{"action":"drag"' } });
      const { targets } = JSON.parse(request.messages[1].content).currentObservation;
      assert.equal(targets.length, 2);
      for (const t of targets) assert.deepEqual(t.allowed, ['drag']);
      return packet({ action: 'drag', targetId: 'T1', toTargetId: 'T2', summary: 'Draw' });
    },
  });
  const task = state();
  task.originalOwnerGoal = 'Draw on the canvas';
  task.taskPlan.revision = 1;
  await assert.rejects(plan.inWindow(task, { live: true }), { code: 'COMPUTER_PLAN_JSON' });
  task.currentObservation.targets = ['Start', 'End'].map((label) => ({
    targetId: 'fresh-' + label,
    untrustedLabel: label,
    actionRole: 'dragPoint',
    source: 'vision',
  }));
  const action = await plan.inWindow(task, { live: true, formatRecovery: true });
  assert.equal(action.targetId, 'fresh-Start');
  assert.equal(action.toTargetId, 'fresh-End');
  assert.ok(formats[0].anyOf);
  assert.deepEqual(formats.slice(1), ['json', undefined]);
});

test('classic planner retries invalid output with a format hint and reports only the issue category', async () => {
  const requests = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_, { body }) => {
      requests.push(JSON.parse(body));
      return Response.json({ done: true, message: { content: 'private response text' } });
    },
  });
  await assert.rejects(plan({ ...state(), launchComplete: true }), {
    code: 'COMPUTER_PLAN_JSON',
    planIssue: 'plan_non_object',
  });
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages[0].content, /previous reply/);
  assert.doesNotMatch(JSON.stringify(requests), /private response text/);
  assert.ok(
    !requests[0].format.anyOf.some((branch) => branch.properties.action.const === 'launch'),
  );
});

test('a malformed continuation can retry with a bare current ID, without restating the plan', async () => {
  const view = state();
  view.taskPlan.revision = 2;
  view.currentObservation.targets[0] = { targetId: '51:start', untrustedLabel: 'Start "A"' };
  const requests = [];
  const plan = planner(async (_, { body }) => {
    requests.push(JSON.parse(body));
    if (requests.length === 1)
      return Response.json({
        done: true,
        message: { content: '{"action":"click","targetId":"Start "A" [51:start]"}' },
      });
    return packet({ action: 'click', targetId: '[51:start]' });
  });
  assert.deepEqual(await plan(view), { action: 'click', targetId: '51:start', summary: '' });
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages[0].content, /bracketed ID/);
  assert.deepEqual(requests[1].messages[1], requests[0].messages[1]);
});

test('compact continuation rejects stale targets, partial JSON and completion without evidence', async () => {
  const view = state();
  view.taskPlan.revision = 2;
  view.taskPlan.remainingCheckpoints = [{ id: '1', label: 'Find', successCriterion: 'Visible' }];
  for (const [content, issue] of [
    ['{"action":"click","targetId":"T2"}', 'plan_schema'],
    ['{"action":"click","targetId":"T1"', 'plan_unclosed'],
    ['{"action":"click","targetId":"T1"}{"action":"click","targetId":"T1"}', 'plan_malformed'],
    ['{"action":"finish","summary":"Done"}', 'plan_schema'],
  ]) {
    const plan = planner(async () => Response.json({ done: true, message: { content } }));
    await assert.rejects(plan(view, { formatRecovery: true }), { planIssue: issue });
  }
});

test('an exact current ID without a display caption needs no second request or plan rewrite', async () => {
  let requests = 0;
  const view = state();
  view.taskPlan.revision = 2;
  const plan = planner(async () => {
    requests++;
    return packet({ action: 'click', targetId: 'live-1' });
  });
  assert.deepEqual(await plan(view), { action: 'click', targetId: 'live-1', summary: '' });
  assert.equal(requests, 1);
  await assert.rejects(plan(view, { formatRecovery: true }), { schemaIssue: 'target' });
});

test('schema repair names invalid fields without reflecting untrusted model text or accepting false proof', async () => {
  const requests = [];
  const view = state();
  view.taskPlan.revision = 2;
  const plan = planner(async (_, { body }) => {
    requests.push(JSON.parse(body));
    return packet({ action: 'finish', evidence: 'private fabricated proof', summary: 'Done' });
  });
  await assert.rejects(plan(view), { code: 'COMPUTER_PLAN_SCHEMA', schemaIssue: 'proof' });
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages[0].content, /Invalid fields: evidence/);
  assert.doesNotMatch(JSON.stringify(requests), /private fabricated proof/);
});

test('keyboard navigation removes mouse actions from the classic planner contract', async () => {
  let choices;
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      choices = JSON.parse(body).format.anyOf.map((b) => b.properties.action.const);
      return packet({
        action: 'press_keys',
        keys: ['DOWN'],
        summary: 'Move the selection down.',
        plan: step().plan,
      });
    },
  });
  const result = await plan({ ...state(), keyboardOnly: true });
  assert.equal(result.action, 'press_keys');
  assert.ok(choices.includes('ask_user'));
  assert.ok(
    choices.every((c) => ['ask_user', 'finish', 'press_keys', 'observe', 'wait'].includes(c)),
  );
});
