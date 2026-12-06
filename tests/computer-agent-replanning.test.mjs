// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerAgent } from '../apps/desktop/computer-agent.mjs';
import { browserSearchUrl, YOUTUBE_HOME_URL } from '../apps/desktop/browser-search-state.mjs';
import {
  computerActionSchema,
  computerPlanner,
  ownedFileChooser,
  plannerContextState,
} from '../apps/desktop/computer-planner.mjs';

const checkpoint = (id, label, successCriterion) => ({ id, label, successCriterion });
const site = checkpoint('site', 'Open the requested site', 'The requested page is visible');
const button = (key, untrustedLabel, extra = {}) => ({
  key,
  untrustedLabel,
  role: 'ControlType.Button',
  ...extra,
});
const address = (value) => ({
  key: 'address',
  untrustedLabel: 'Address and search bar',
  untrustedValue: value,
  editable: true,
  browserAddress: true,
  focused: false,
});

test('planning bounds old traces at both context sizes and retains verified progress and recent failures', () => {
  const steps = Array.from({ length: 40 }, (_, index) => ({
    action: 'click',
    text: `Step ${index} ` + 'example '.repeat(100),
    ok: index !== 20 && index !== 39,
  }));
  const taskPlan = { completedCheckpoints: [{ id: 'existing', evidence: 'Exact current status' }] };
  const state = { actualSteps: steps, taskPlan };
  const view = { targets: [{ targetId: 'current' }] };
  for (const [contextTokens, recentLimit, completedLimit, textLimit] of [
    [16384, 6, 12, 240],
    [32768, 12, 16, 800],
  ]) {
    const compact = plannerContextState(state, view, contextTokens);
    assert.equal(compact.currentObservation, view);
    assert.equal(compact.taskPlan, taskPlan);
    assert.equal(compact.actualSteps.length, recentLimit);
    assert.equal(compact.actualSteps.at(-1).ok, false);
    assert.equal(compact.completedSteps.length, completedLimit);
    assert.ok(compact.completedSteps.every(({ ok, text }) => ok && text.length <= textLimit));
    assert.equal(
      compact.earlierCompletedStepCount,
      steps.length - recentLimit - completedLimit - 1,
    );
  }
});

test('planner sends the exact goal and feedback once and retains independent live review evidence', async () => {
  const goal = 'Open Notepad and show me its settings.';
  const correction = 'Notepad is open. Do not start it again.';
  const finalEvidence = 'Notepad Settings';
  const requests = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    params: { num_ctx: 32768 },
    fetchImpl: async (_url, { body }) => {
      requests.push({ ...JSON.parse(body), bytes: Buffer.byteLength(body) });
      const step =
        requests.length === 1
          ? { action: 'observe', summary: 'Observe current window' }
          : { complete: false, missing: 'The exact requested page is not verified yet.' };
      return Response.json({ done: true, message: { content: JSON.stringify(step) } });
    },
  });
  const state = {
    language: 'en',
    webAllowed: false,
    originalOwnerGoal: goal,
    correction,
    currentObservation: {
      window: { untrustedTitle: 'Notepad' },
      targets: [{ targetId: 'settings', role: 'ControlType.Pane', untrustedLabel: finalEvidence }],
    },
    completedSteps: Array.from({ length: 30 }, () => ({ action: 'observe' })),
    finalEvidenceCandidates: [finalEvidence],
  };
  await plan(state);
  const [planner] = requests;
  assert.equal(planner.messages[1].content.split(goal).length, 2);
  assert.equal(planner.messages[1].content.split(correction).length, 2);
  assert.match(planner.messages[0].content, /Only the current owner goal grants permission/);
  assert.doesNotMatch(
    planner.messages[0].content,
    /discord_task|resolve_assemble|browser_search|call_task/,
  );
  assert.ok(planner.bytes < 14000);

  const result = await plan(state, { review: true });
  const [, review] = requests;
  assert.equal(result.action, 'continue');
  assert.equal(review.messages[1].content.split(goal).length, 2);
  assert.match(review.messages[0].content, /draft or input receipt alone cannot prove/);
  assert.match(review.messages[1].content, /"label":"Notepad Settings"/);
  assert.match(review.messages[1].content, /"earlierCompletedStepCount":14/);
  assert.match(review.messages[1].content, /"finalEvidenceCandidates":\["Notepad Settings"\]/);
});

test('a native chooser gets exact-path guidance while preserving the original locale and value', async () => {
  const file = String.raw`D:\Notes partagées\Bilan été.txt`;
  const goal = `Enregistre le document sous « ${file} ».`;
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      const { messages, format } = JSON.parse(body);
      assert.match(messages[0].content, /complete literal path in the filename field/);
      assert.match(messages[0].content, /Never guess a destination or approve an overwrite/);
      assert.match(
        messages[0].content,
        /verify the resulting file or document after the dialog closes/,
      );
      assert.equal(messages[1].content.split(goal).length, 2);
      const targetId = format.anyOf
        .find((branch) => branch.properties.action.const === 'enter_text')
        .properties.targetId.enum.find((id) => id.startsWith('Nom du fichier ['));
      return Response.json({
        done: true,
        message: {
          content: JSON.stringify({
            action: 'enter_text',
            targetId,
            text: file,
            summary: 'Saisir le chemin demandé.',
          }),
        },
      });
    },
  });
  const result = await planner({
    originalOwnerGoal: goal,
    language: 'fr',
    currentObservation: {
      window: { untrustedTitle: 'Enregistrer sous', modal: true },
      targets: [
        { targetId: 'search', untrustedLabel: 'Rechercher', editable: true, focused: true },
        ...Array.from({ length: 72 }, (_, index) => ({
          targetId: `file-${index}`,
          untrustedLabel: `Document ${index}.txt`,
          role: 'ControlType.ListItem',
        })),
        { targetId: 'filename', untrustedLabel: 'Nom du fichier', editable: true },
      ],
    },
  });
  assert.equal(result.targetId, 'filename');
  assert.equal(result.text, file);
});

test('native Calculator readouts survive a dense keypad in action planning and final review', async () => {
  let requests = 0;
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      const { messages } = JSON.parse(body);
      const review = ++requests === 2;
      assert.match(messages[1].content, /"calculatorReadout":"result"/);
      assert.match(messages[1].content, /"calculatorReadout":"expression"/);
      assert.ok(messages[1].content.includes('Affichage : 14'));
      assert.ok(messages[1].content.includes('√(144)'));
      if (!review) assert.match(messages[0].content, /next missing digit, including repeats/);
      const step = review
        ? { complete: false, missing: 'The current display has not reached the requested result.' }
        : { action: 'observe', summary: 'Read Calculator display.' };
      return Response.json({ done: true, message: { content: JSON.stringify(step) } });
    },
  });
  const state = {
    originalOwnerGoal: 'Calculate the square root of 144 in Calculator.',
    currentObservation: {
      window: { untrustedTitle: 'Calculatrice' },
      targets: [
        ...Array.from({ length: 72 }, (_, index) => ({
          targetId: `key-${index}`,
          untrustedLabel: `Button ${index}`,
          role: 'ControlType.Button',
        })),
        {
          targetId: 'display',
          automationId: 'CalculatorResults',
          untrustedLabel: 'Affichage : 14',
          role: 'ControlType.Text',
        },
        {
          targetId: 'expression',
          automationId: 'CalculatorExpression',
          untrustedLabel: '√(144)',
          role: 'ControlType.Text',
        },
      ],
    },
  };
  await planner(state);
  assert.equal((await planner(state, { review: true })).action, 'continue');
});

// No native application or input is involved. Every target ID belongs to the
// latest stub observation, just as the real control boundary requires.
function fixture({ view, plan, outline, onPlan, input = async () => ({ ok: true }), application }) {
  const calls = [],
    applicationCalls = [],
    contexts = [];
  let revision = 0,
    latest;
  const control = {
    session: null,
    async begin() {
      this.session = { controller: new AbortController() };
    },
    requireSession() {
      assert(this.session, 'An active session is required');
      this.session.controller.signal.throwIfAborted();
      return this.session;
    },
    async stop() {
      this.session?.controller.abort();
      this.session = null;
    },
    async execute(args, signal) {
      signal?.throwIfAborted();
      calls.push(args);
      if (args.action === 'observe') {
        const state = view();
        const observationId = String(++revision);
        latest = {
          ...state,
          observationId,
          targets: (state.targets ?? []).map(({ key, ...target }) => ({
            ...target,
            targetId: `${observationId}:${key}`,
          })),
        };
        return latest;
      }
      if (args.targetId) assert(latest.targets.some((target) => target.targetId === args.targetId));
      return input(args, latest, control);
    },
  };
  const agent = new ComputerAgent({
    control,
    maxDecisions: 8,
    onPlan,
    plan: Object.assign(
      async (context, options) => {
        contexts.push({ context, review: options.review === true });
        return plan(context, options, control);
      },
      { outline },
    ),
    applications: {
      operation: (_id, _args, run) => run(),
      execute: async (_id, args, _approval, signal) => {
        signal.throwIfAborted();
        applicationCalls.push(args);
        assert(application, 'No application operation was expected');
        return application(args);
      },
    },
  });
  return { agent, control, calls, applicationCalls, contexts };
}

test('an owned chooser accepts only the entire owner path and enables confirmation after observing it', async () => {
  const file = String.raw`D:\Notes partagées\.runtime\Bilan été.txt`;
  const savedTitle = 'Bilan été.txt — Draft editor';
  const goal = `Save this document to ${file}. Then open the tools panel.`;
  let stage = 'draft',
    value = 'Document.txt',
    proposedPrematureSave = false;
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      const { format } = JSON.parse(body);
      const branch = (action) =>
        format.anyOf.find((entry) => entry.properties.action.const === action);
      const available = format.anyOf.map(({ properties }) => properties.action.const);
      let step;
      if (value !== file) {
        assert.deepEqual(available.toSorted(), ['ask_user', 'enter_text', 'observe', 'wait']);
        const { targetId, text, mode } = branch('enter_text').properties;
        assert.deepEqual(text.enum, [file]);
        assert.equal(mode.const, 'replace');
        assert.equal(targetId.enum.length, 1);
        assert.match(targetId.enum[0], /^Nom du fichier \[/);
        step = {
          action: 'enter_text',
          targetId: targetId.enum[0],
          text: file,
          summary: 'Type file path.',
        };
      } else {
        assert.deepEqual(available.toSorted(), ['ask_user', 'click', 'observe', 'wait']);
        const { targetId } = branch('click').properties;
        assert.equal(targetId.enum.length, 1);
        assert.match(targetId.enum[0], /^Enregistrer \[/);
        step = { action: 'click', targetId: targetId.enum[0], summary: 'Confirm exact path.' };
      }
      return Response.json({ done: true, message: { content: JSON.stringify(step) } });
    },
  });
  const f = fixture({
    outline: async () => ({
      milestones: [checkpoint('tools', 'Open tools', 'The tools panel is visible')],
      outcome: {
        label: 'Save the draft and open tools',
        successCriterion: 'Saved document and tools are visible',
      },
    }),
    view: () => {
      f.control.session.target = { processId: '7', startedAtTicks: '123' };
      return {
        window: {
          windowId: stage === 'dialog' ? '24' : '23',
          modal: stage === 'dialog',
          untrustedTitle: {
            draft: 'Draft editor',
            dialog: 'Enregistrer sous',
            saved: savedTitle,
            tools: savedTitle,
          }[stage],
        },
        targets:
          stage === 'dialog'
            ? [
                { key: 'search', untrustedLabel: 'Rechercher', editable: true, focused: true },
                {
                  key: 'filename',
                  untrustedLabel: 'Nom du fichier',
                  editable: true,
                  automationId: '1001',
                  untrustedValue: value,
                },
                button('save', 'Enregistrer', { automationId: '1' }),
              ]
            : [button('tools', stage === 'tools' ? 'Tools panel open' : 'Tools')],
      };
    },
    input: async (args) => {
      if (args.action === 'press_keys') stage = 'dialog';
      else if (args.action === 'enter_text') {
        value = args.text;
        throw Object.assign(new Error('Text receipt could not be verified immediately'), {
          code: 'COMPUTER_TEXT_UNVERIFIED',
        });
      } else if (args.action === 'click') {
        assert.equal(value, file);
        stage = stage === 'dialog' ? 'saved' : 'tools';
      }
      return { ok: true };
    },
    plan: async (context, { review }) => {
      if (stage === 'draft') return { action: 'press_keys', keys: ['CTRL', 'S'] };
      if (stage === 'saved' || stage === 'tools') {
        assert.deepEqual(context.fileChooserReceipt, {
          operation: 'save',
          path: file,
          basename: 'Bilan été.txt',
          evidence: savedTitle,
        });
        if (stage === 'saved') {
          assert.equal(review, undefined);
          assert.ok(context.taskPlan.remainingCheckpoints.some(({ id }) => id === 'tools'));
          return { action: 'click', targetId: context.currentObservation.targets[0].targetId };
        }
        return {
          action: 'finish',
          evidence: savedTitle,
          summary: 'Saved document and opened tools.',
          verifiedCheckpoints: [{ id: 'tools', evidence: 'Tools panel open' }],
        };
      }
      assert.equal(context.fileChooser.path, file);
      if (!proposedPrematureSave) {
        proposedPrematureSave = true;
        return { action: 'click', targetId: context.fileChooser.confirmTargetId };
      }
      return planner(context);
    },
  });
  assert.equal((await f.agent.run(goal)).ok, true, JSON.stringify(f.agent.diagnostics()));
  assert.deepEqual(
    f.calls.filter(({ action }) => action !== 'observe').map(({ action }) => action),
    ['press_keys', 'enter_text', 'click', 'click'],
  );
  assert.ok(
    f.agent.diagnostics().actions.some(({ outcome }) => outcome === 'text_verified_on_observation'),
  );
});

test('a newly verified final save gets one independent review before another action', async () => {
  const file = String.raw`D:\Notes\result.txt`;
  const savedTitle = 'result.txt - Notes';
  for (const complete of [true, false]) {
    let saved = false,
      reviews = 0;
    const f = fixture({
      outline: async () => ({
        milestones: [],
        outcome: {
          label: 'Save the draft',
          successCriterion: 'The exact saved document is visible',
        },
      }),
      view: () => {
        f.control.session.target = { processId: '7', startedAtTicks: '123' };
        return {
          window: {
            windowId: saved ? '23' : '24',
            modal: !saved,
            untrustedTitle: saved ? savedTitle : 'Save As',
          },
          targets: saved
            ? []
            : [
                {
                  key: 'name',
                  editable: true,
                  untrustedLabel: 'File name',
                  automationId: '1001',
                  untrustedValue: file,
                },
                button('save', 'Save', { automationId: '1' }),
              ],
        };
      },
      input: async (args) => {
        assert.equal(args.action, 'click');
        saved = true;
        return { ok: true };
      },
      plan: async (context, { review }) => {
        if (!saved) return { action: 'click', targetId: context.fileChooser.confirmTargetId };
        assert.equal(context.fileChooserReceipt.evidence, savedTitle);
        if (review) {
          reviews++;
          return complete
            ? { action: 'finish', evidence: savedTitle, summary: 'The file was saved.' }
            : { action: 'continue', summary: 'The last requested detail needs verification.' };
        }
        assert.equal(
          complete,
          false,
          'A verified completed save must stop before another decision',
        );
        assert.match(context.correction, /last requested detail needs verification/);
        return { action: 'ask_user', summary: 'Please verify the last detail.' };
      },
    });
    const result = await f.agent.run(`Save this document to ${file}.`);
    assert.equal(result.ok, complete, JSON.stringify(f.agent.diagnostics()));
    assert.equal(reviews, 1);
    assert.equal(f.calls.filter(({ action }) => action === 'click').length, 1);
  }
});

test('quoted literal paths are preserved and ambiguous or non-file requests leave normal planning', () => {
  const view = {
    window: { modal: true, untrustedTitle: 'Ouvrir' },
    observationId: 'one',
    targets: [
      { targetId: 'name', editable: true, automationId: '1001' },
      button('ok', 'OK', { automationId: '1', targetId: 'ok' }),
    ],
  };
  const file = String.raw`Z:\Notes\.runtime\Rapport, 2026.txt`;
  assert.equal(ownedFileChooser(view, `Enregistre dans « ${file} » et ferme.`)?.path, file);
  assert.equal(ownedFileChooser(view, `Ouvre « ${file} ».`)?.operation, 'open');
  assert.equal(ownedFileChooser(view, `Copy "${file}" to "D:\\Other\\report.txt".`), null);
  assert.equal(ownedFileChooser(view, 'Open Z:\\Notes\\.runtime.'), null);
  assert.equal(ownedFileChooser(view, `Type "${file}" in Notepad.`), null);
  assert.equal(ownedFileChooser(view, `Do not save to "${file}".`), null);
  assert.equal(ownedFileChooser({ ...view, observationId: '' }, `Save in "${file}".`), null);
  const readyView = {
    ...view,
    targets: [{ ...view.targets[0], focused: true, untrustedValue: file }, view.targets[1]],
  };
  const fileChooser = ownedFileChooser(readyView, `Enregistre sous « ${file} ».`);
  const options = computerActionSchema({ ...readyView, fileChooser }, { type: 'string' }).anyOf;
  assert.equal(fileChooser.enterKey, true);
  assert.deepEqual(
    options.find(({ properties }) => properties.action.const === 'press_keys').properties.keys,
    { type: 'array', items: { const: 'ENTER' }, minItems: 1, maxItems: 1 },
  );
});

test('unverified replacement stops if a fresh native read disagrees and never replays input', async () => {
  const f = fixture({
    view: () => ({
      window: { windowId: '23', untrustedTitle: 'Draft editor' },
      targets: [
        { key: 'main', untrustedLabel: 'Document', editable: true, untrustedValue: 'Other text' },
      ],
    }),
    input: async () => {
      throw Object.assign(new Error('Text receipt could not be verified'), {
        code: 'COMPUTER_TEXT_UNVERIFIED',
      });
    },
    plan: async ({ currentObservation }) => ({
      action: 'enter_text',
      targetId: currentObservation.targets[0].targetId,
      text: 'Requested text',
    }),
  });
  assert.equal(
    (await f.agent.run('Replace the current document with "Requested text".')).ok,
    false,
  );
  assert.deepEqual(
    f.calls.map(({ action }) => action),
    ['observe', 'enter_text', 'observe'],
  );
  assert.equal(f.agent.diagnostics().lastFailure.code, 'COMPUTER_TEXT_UNVERIFIED');
});

test('a verified duplicate replacement suppresses only that editor and lets the task save', async () => {
  const phrase = 'A precise draft';
  let value = '',
    saved = false,
    attemptedMenu = false,
    decision = 0;
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, { body }) => {
      const { format, messages } = JSON.parse(body);
      const branch = (action) =>
        format.anyOf.find((entry) => entry.properties.action.const === action);
      const writable = branch('enter_text').properties.targetId.enum;
      assert.equal(writable.length, 1);
      assert.match(writable[0], /^Find \[/);
      assert.match(messages[1].content, /"untrustedLabel":"Document","textAlreadyEntered":true/);
      const targetId = branch('click').properties.targetId.enum.find((id) =>
        id.startsWith('Save ['),
      );
      return Response.json({
        done: true,
        message: { content: JSON.stringify({ action: 'click', targetId, summary: 'Save draft.' }) },
      });
    },
  });
  const f = fixture({
    outline: async () => ({
      milestones: [],
      outcome: {
        label: 'Save the draft',
        successCriterion: 'The current editor shows Draft saved',
      },
    }),
    view: () => ({
      window: { windowId: '11', processId: 7, untrustedTitle: 'Draft editor' },
      targets: [
        {
          key: 'main',
          untrustedLabel: 'Document',
          role: 'ControlType.Edit',
          editable: true,
          untrustedValue: value,
        },
        { key: 'find', untrustedLabel: 'Find', role: 'ControlType.Edit', editable: true },
        button('save', 'Save', { role: 'ControlType.MenuItem' }),
        ...(saved ? [button('status', 'Draft saved')] : []),
      ],
    }),
    input: async (args) => {
      if (args.action === 'enter_text') value = args.text;
      else if (args.action === 'click') {
        attemptedMenu = true;
        throw Object.assign(new Error('The menu target is unavailable'), {
          code: 'COMPUTER_TARGET_NOT_CLICKABLE',
          inputPerformed: false,
        });
      } else {
        assert.deepEqual(args.keys, ['CTRL', 'S']);
        saved = true;
      }
      return { ok: true };
    },
    plan: async (context) => {
      if (saved) {
        assert.equal(context.filledEditorTargetId, undefined);
        return { action: 'finish', evidence: 'Draft saved', summary: 'The draft was saved.' };
      }
      if (++decision <= 2)
        return {
          action: 'enter_text',
          targetId: context.currentObservation.targets[0].targetId,
          text: phrase,
        };
      assert.equal(context.filledEditorTargetId, context.currentObservation.targets[0].targetId);
      if (attemptedMenu) {
        assert.match(context.correction, /menu input was not sent.*Ctrl\+S/);
        return { action: 'press_keys', keys: ['CTRL', 'S'], summary: 'Save the draft.' };
      }
      return planner(context);
    },
  });
  const result = await f.agent.run(`Replace the document text with "${phrase}" and save it.`);
  assert.equal(result.ok, true, JSON.stringify(f.agent.diagnostics()));
  assert.equal(f.calls.filter((call) => call.action === 'enter_text').length, 1);
  assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
  assert.equal(f.calls.filter((call) => call.action === 'press_keys').length, 1);
});

test('append can add text even when the editor already contains exactly that text', async () => {
  let value = 'Echo';
  const f = fixture({
    view: () => ({
      window: { windowId: '11', untrustedTitle: 'Draft editor' },
      targets: [{ key: 'main', untrustedLabel: 'Document', editable: true, untrustedValue: value }],
    }),
    input: async ({ action, mode, text }) => {
      assert.equal(action, 'enter_text');
      assert.equal(mode, 'append');
      value += text;
      return { ok: true };
    },
    plan: async ({ currentObservation, filledEditorTargetId }) => {
      assert.equal(filledEditorTargetId, undefined);
      return value === 'Echo'
        ? {
            action: 'enter_text',
            targetId: currentObservation.targets[0].targetId,
            mode: 'append',
            text: 'Echo',
          }
        : { action: 'finish', evidence: 'EchoEcho', summary: 'Appended Echo.' };
    },
  });
  assert.equal((await f.agent.run('Append "Echo" to the current document.')).ok, true);
  assert.equal(value, 'EchoEcho');
});

test('explicit arithmetic in the bound Calculator returns the verified display without an LLM plan', async () => {
  for (const [goal, expression, answer] of [
    ['Calculate 6 * 7 in Calculator and leave the result visible.', '6*7', 42],
    ['Джони, посчитай 115*3 на калькуляторе!', '115*3', 345],
  ]) {
    const f = fixture({
      view: () => ({
        window: { windowId: '23', untrustedTitle: 'Calculator' },
        targets: [button('display', 'Display is 0', { automationId: 'CalculatorResults' })],
      }),
      input: async (args, { observationId }) => {
        assert.deepEqual(args, { action: 'calculate_in_window', observationId });
        return { ok: true, verified: true, result: answer };
      },
      plan: async () => assert.fail('Verified arithmetic does not need a model decision'),
    });
    f.control.calculateInWindowAllowed = () => true;
    const result = await f.agent.run(goal);
    assert.equal(result.ok, true, JSON.stringify(f.agent.diagnostics()));
    assert.equal(result.summary, `${expression} = ${answer}`);
    assert.deepEqual(
      f.calls.map(({ action }) => action),
      ['observe', 'calculate_in_window'],
    );
  }
});

test('Calculator falls through only for explicitly untouched input and respects its skill permission', async () => {
  for (const [allowed, failedBeforeInput, expectedNative, expectedPlanner] of [
    [true, true, 1, 1],
    [true, false, 1, 0],
    [false, true, 0, 1],
  ]) {
    let planningCalls = 0;
    const f = fixture({
      view: () => ({
        window: { windowId: '23', untrustedTitle: 'Calculator' },
        targets: [button('display', 'Display is 0', { automationId: 'CalculatorResults' })],
      }),
      input: async () => {
        throw Object.assign(new Error('Calculator display could not be verified'), {
          code: failedBeforeInput
            ? 'COMPUTER_CALCULATOR_UNAVAILABLE'
            : 'COMPUTER_CALCULATOR_UNVERIFIED',
          ...(failedBeforeInput && { inputPerformed: false }),
        });
      },
      plan: async () => {
        planningCalls++;
        if (allowed) assert.equal(f.calls.at(-1).action, 'observe');
        return { action: 'ask_user', summary: 'Calculator needs a verified display.' };
      },
    });
    f.control.calculateInWindowAllowed = () => allowed;
    const result = await f.agent.run('Calculate 6 * 7 in Calculator.');
    assert.equal(result.ok, false);
    assert.equal(planningCalls, expectedPlanner);
    assert.equal(
      f.calls.filter(({ action }) => action === 'calculate_in_window').length,
      expectedNative,
    );
  }
});

test('the reported YouTube request recovers from a missing browser and verifies Marmok results', async () => {
  const goal = 'Use my pc and open youtube with some good wideos from marmok.';
  const titles = ['Marmok — Funny Game Moments', 'Marmok — Gaming Highlights'];
  let page = '',
    draft = '',
    choices = 0,
    reviewed = false;
  const f = fixture({
    view: () => ({
      window: { windowId: '1', untrustedTitle: page ? 'YouTube — Marmok' : 'Windows' },
      targets: page
        ? [
            address(page),
            {
              key: 'search',
              untrustedLabel: 'Search',
              browserSearch: true,
              editable: true,
              focused: page === YOUTUBE_HOME_URL && Boolean(draft),
              untrustedValue: draft,
            },
            ...(page === YOUTUBE_HOME_URL
              ? []
              : titles.map((title, i) =>
                  button('video' + i, title, { role: 'ControlType.Hyperlink', pageContent: true }),
                )),
          ]
        : [],
    }),
    application: async ({ action, query, url }) => {
      assert.equal(action, 'open_url');
      assert.equal(url, YOUTUBE_HOME_URL);
      if (query === 'Google Chrome') return { ok: false, error: { code: 'missing_app_id' } };
      assert.equal(query, 'Default browser');
      page = url;
      return { ok: true, navigationRequested: true, windowVerified: false };
    },
    input: async (args) => {
      if (args.action === 'enter_text') {
        assert.equal(page, YOUTUBE_HOME_URL);
        assert.equal(args.text, 'Marmok');
        draft = args.text;
      } else {
        assert.equal(args.action, 'press_keys');
        assert.deepEqual(args.keys, ['ENTER']);
        page = browserSearchUrl(draft, 'youtube');
      }
      return { ok: true };
    },
    plan: async (context, { review }) => {
      assert.equal(context.originalOwnerGoal, goal);
      assert.equal(context.webAllowed, true);
      if (!page) {
        assert.equal(context.browserEntryUrl, YOUTUBE_HOME_URL);
        if (++choices === 1)
          return { action: 'launch', query: 'youtube with some good wideos from marmok' };
        if (choices === 2)
          return { action: 'open_url', query: 'Google Chrome', url: YOUTUBE_HOME_URL };
        assert.equal(context.taskPlan.needsRevision, true);
        assert.match(context.correction, /No input was sent.*Default browser/);
        return { action: 'open_url', query: 'Default browser', url: YOUTUBE_HOME_URL };
      }
      assert.equal(context.youtubeRecommendations, true);
      if (!draft)
        return {
          action: 'enter_text',
          targetId: context.currentObservation.targets[1].targetId,
          text: 'Marmok',
        };
      if (page === YOUTUBE_HOME_URL) return { action: 'press_keys', keys: ['ENTER'] };
      if (review) reviewed = true;
      return { action: 'finish', evidence: titles[0], summary: titles.join('\n') };
    },
  });
  f.agent.applications.findApplications = () =>
    assert.fail('YouTube must not enter local application lookup');
  const result = await f.agent.run(goal);
  assert.equal(result.verified, true);
  assert.equal(result.steps, 3);
  assert.equal(reviewed, true);
  assert.equal(page, browserSearchUrl('Marmok', 'youtube'));
  assert.deepEqual(
    f.applicationCalls.map(({ query }) => query),
    ['Google Chrome', 'Default browser'],
  );
});

test('a verified YouTube entry scopes the next unquoted search to the YouTube page', async () => {
  const goal = 'Open YouTube and find Cyberpunk Edgerunners 2.';
  const query = 'Cyberpunk Edgerunners 2';
  const resultTitle = 'Cyberpunk: Edgerunners 2 | Official Teaser';
  const resultUrl = browserSearchUrl(query, 'youtube');
  let page = '',
    draft = '',
    proposedDraftSteps = 0;
  const f = fixture({
    outline: async () => ({
      milestones: [{ ...site, verifyOn: { action: 'open_url', target: YOUTUBE_HOME_URL } }],
      outcome: {
        label: 'Find Cyberpunk Edgerunners 2 on YouTube',
        successCriterion: 'YouTube displays results for the requested query.',
      },
    }),
    view: () =>
      page
        ? {
            window: {
              windowId: '44',
              browserExecutable: 'chrome.exe',
              untrustedTitle: page === resultUrl ? query + ' - YouTube' : 'YouTube',
            },
            targets: [
              { ...address(page), focused: page === YOUTUBE_HOME_URL && proposedDraftSteps === 1 },
              {
                ...address(page),
                key: 'document',
                browserDocumentAddress: true,
                untrustedLabel: page === resultUrl ? query + ' - YouTube' : 'YouTube',
              },
              {
                key: 'youtube-search',
                untrustedLabel: 'Search',
                role: 'ControlType.Edit',
                pageContent: true,
                browserSearch: true,
                editable: true,
                focused: Boolean(draft),
                untrustedValue: draft,
              },
              ...(page === resultUrl
                ? [
                    button('youtube-result', resultTitle, {
                      role: 'ControlType.Hyperlink',
                      pageContent: true,
                    }),
                  ]
                : []),
            ],
          }
        : { window: { windowId: '10', untrustedTitle: 'Other app' }, targets: [] },
    application: async ({ action, url }) => {
      assert.equal(action, 'open_url');
      assert.equal(url, YOUTUBE_HOME_URL);
      page = url;
      return {
        ok: true,
        navigationRequested: true,
        windowId: '44',
        browserExecutable: 'chrome.exe',
      };
    },
    input: async (args, current) => {
      if (args.action === 'enter_text') {
        assert.equal(page, YOUTUBE_HOME_URL);
        assert.equal(args.text, query);
        assert.equal(args.observationId, current.observationId);
        assert.equal(args.targetId, current.targets.find((target) => target.browserSearch).targetId);
        draft = args.text;
      } else {
        assert.equal(args.action, 'press_keys');
        assert.deepEqual(args.keys, ['ENTER']);
        assert.equal(args.observationId, current.observationId);
        assert.equal(current.targets.find((target) => target.focused)?.browserSearch, true);
        assert.equal(draft, query);
        page = resultUrl;
      }
      return { ok: true };
    },
    plan: async (context) => {
      assert.equal(context.originalOwnerGoal, goal);
      if (!page) return { action: 'open_url', query: 'Google Chrome', url: YOUTUBE_HOME_URL };
      assert.ok(context.taskPlan.completedCheckpoints.some(({ id }) => id === site.id));
      assert.notEqual(page, resultUrl, 'Verified search results need no model review');
      if (draft) return { action: 'press_keys', keys: ['ENTER'] };
      if (++proposedDraftSteps === 1)
        return { action: 'browser_input', query: 'Google Chrome', text: query };
      if (proposedDraftSteps === 2) return { action: 'press_keys', keys: ['ENTER'] };
      return {
        action: 'enter_text',
        targetId: context.currentObservation.targets.find((target) => target.browserSearch).targetId,
        text: query,
      };
    },
  });
  const result = await f.agent.run(goal);
  assert.equal(result.verified, true, JSON.stringify(f.agent.diagnostics()));
  assert.equal(result.summary, `Opened YouTube search results for “${query}”.`);
  assert.equal(page, resultUrl);
  assert.deepEqual(
    f.calls.filter(({ action }) => action !== 'observe').map(({ action }) => action),
    ['enter_text', 'press_keys'],
  );
  assert.deepEqual(f.applicationCalls, [
    { action: 'open_url', query: 'Google Chrome', url: YOUTUBE_HOME_URL },
  ]);
});

test('switching to another page does not transfer a YouTube search to a lookalike field', async () => {
  const goal = 'Открой YouTube и найди Cyberpunk Edgerunners 2.';
  const query = 'Cyberpunk Edgerunners 2';
  let page = '',
    observedHome = false,
    proposedForeignInput = false;
  const f = fixture({
    view: () => {
      if (page === YOUTUBE_HOME_URL) {
        if (observedHome) page = 'https://example.test/';
        observedHome = true;
      }
      return {
        window: {
          windowId: '44',
          browserExecutable: 'chrome.exe',
          untrustedTitle: page === YOUTUBE_HOME_URL ? 'YouTube' : 'Another site',
        },
        targets: page
          ? [
              address(page),
              {
                key: 'site-search',
                untrustedLabel: 'Search',
                role: 'ControlType.Edit',
                pageContent: true,
                browserSearch: true,
                editable: true,
                focused: false,
                untrustedValue: '',
              },
            ]
          : [],
      };
    },
    application: async ({ action, url }) => {
      assert.equal(action, 'open_url');
      assert.equal(url, YOUTUBE_HOME_URL);
      page = url;
      return { ok: true, navigationRequested: true, windowId: '44' };
    },
    input: async () => assert.fail('Do not enter a YouTube query into another website'),
    plan: async ({ currentObservation }) => {
      if (!page) return { action: 'open_url', query: 'Google Chrome', url: YOUTUBE_HOME_URL };
      if (page === YOUTUBE_HOME_URL) return { action: 'observe' };
      if (!proposedForeignInput) {
        assert.equal(currentObservation.window.untrustedTitle, 'Another site');
        proposedForeignInput = true;
        return {
          action: 'enter_text',
          targetId: currentObservation.targets.find((target) => target.browserSearch).targetId,
          text: query,
        };
      }
      return { action: 'ask_user', summary: 'Return to the requested YouTube page.' };
    },
  });
  const result = await f.agent.run(goal);
  assert.equal(proposedForeignInput, true);
  assert.equal(result.status, 'needs_user', JSON.stringify(f.agent.diagnostics()));
  assert.deepEqual(f.calls.filter(({ action }) => action !== 'observe'), []);
});

test('the spoken YouTube request reviews a real creator while preserving the original search page', async () => {
  const goal = 'открой ютубчик и найди какого-нибудь хорошего обзорщика по вар тандеру авиация';
  const query = 'вар тандеру авиация';
  const results = browserSearchUrl(query, 'youtube');
  const title = 'Авиация War Thunder для начинающих';
  const name = 'Flight Channel';
  const url = 'https://www.youtube.com/@FlightChannel';
  const link = (key, label, value) => ({
    key, untrustedLabel: label, untrustedValue: value, pageContent: true,
    role: 'ControlType.Hyperlink',
  });
  for (const changePageDuringReview of [false, true]) {
    let page = '', draft = '', reviews = 0;
    const f = fixture({
      view: () => ({
        window: {
          windowId: page ? '44' : '10',
          browserExecutable: page && 'chrome.exe',
          untrustedTitle: page === results ? `${query} - YouTube` : page ? 'YouTube' : 'Windows',
        },
        targets: page ? [
          address(page),
          { key: 'search', untrustedLabel: 'Search', pageContent: true, browserSearch: true,
            editable: true, focused: Boolean(draft), untrustedValue: draft },
          ...(draft && page !== YOUTUBE_HOME_URL ? [
            link('video', title, 'https://www.youtube.com/watch?v=Q2vI5bEfG7s'),
            link('author', name, url),
          ] : []),
        ] : [],
      }),
      application: async ({ action, url }) => {
        assert.equal(action, 'open_url');
        assert.equal(url, YOUTUBE_HOME_URL);
        page = url;
        return { ok: true, navigationRequested: true, windowId: '44', browserExecutable: 'chrome.exe' };
      },
      input: async (args, current) => {
        if (args.action === 'enter_text') {
          assert.equal(args.text, query);
          assert.equal(args.targetId, current.targets.find((target) => target.browserSearch).targetId);
          draft = args.text;
        } else {
          assert.equal(args.action, 'press_keys');
          assert.deepEqual(args.keys, ['ENTER']);
          page = results;
        }
        return { ok: true };
      },
      plan: async (context, { review }) => {
        assert.equal(context.originalOwnerGoal, goal);
        assert.equal(context.siteSearch.recommendation, 'creator');
        if (review) {
          reviews++;
          assert.equal(context.siteSearch.phase, 'complete');
          assert.deepEqual(context.youtubeCreatorCandidates, [{ name, evidence: name, url, videoTitle: title }]);
          if (changePageDuringReview) page = browserSearchUrl('different topic', 'youtube');
          return { action: 'finish', evidence: name, summary: 'Untrusted review wording' };
        }
        if (!page) return { action: 'open_url', query: 'Default browser', url: YOUTUBE_HOME_URL };
        if (!draft) return { action: 'enter_text', targetId: context.siteSearch.fieldId, text: query };
        if (page === YOUTUBE_HOME_URL) return { action: 'press_keys', keys: ['ENTER'] };
        assert.equal(context.siteSearch.pageMissing, true);
        return { action: 'ask_user', summary: 'Please restore YouTube results.' };
      },
    });
    const result = await f.agent.run(goal);
    assert.equal(result.ok, !changePageDuringReview, JSON.stringify(f.agent.diagnostics()));
    assert.equal(reviews, 1);
    assert.deepEqual(f.calls.filter(({ action }) => action !== 'observe').map(({ action }) => action), [
      'enter_text', 'press_keys',
    ]);
    assert.equal(f.applicationCalls.length, 1);
    if (!changePageDuringReview) {
      assert.equal(page, results);
      assert.equal(result.verified, true);
      assert.ok(result.summary.includes(name) && result.summary.includes(title) && result.summary.includes(url));
      assert.doesNotMatch(result.summary, /Untrusted review/);
    }
  }
});

test('a different YouTube query is neither verified nor submitted for the pending search', async () => {
  const goal = 'Find Cyberpunk Edgerunners 2 on YouTube.';
  const staleQuery = 'Cyberpunk Edgerunners';
  const staleResult = 'Cyberpunk: Edgerunners | Official Season 1 Trailer';
  let proposed = 0;
  const f = fixture({
    view: () => ({
      window: {
        windowId: '44',
        browserExecutable: 'chrome.exe',
        untrustedTitle: staleQuery + ' - YouTube',
      },
      targets: [
        address(browserSearchUrl(staleQuery, 'youtube')),
        {
          key: 'search',
          untrustedLabel: 'Search',
          role: 'ControlType.Edit',
          browserSearch: true,
          editable: true,
          focused: true,
          untrustedValue: staleQuery,
        },
        button('stale-result', staleResult, { role: 'ControlType.Hyperlink', pageContent: true }),
      ],
    }),
    input: async () => assert.fail('The unrelated previous query must not be submitted'),
    plan: async () => {
      if (++proposed === 1)
        return { action: 'finish', evidence: staleResult, summary: 'The result is visible.' };
      if (proposed === 2) return { action: 'press_keys', keys: ['ENTER'] };
      return { action: 'ask_user', summary: 'The requested result still needs to be found.' };
    },
  });
  const result = await f.agent.run(goal);
  assert.equal(proposed, 3);
  assert.equal(result.status, 'needs_user', JSON.stringify(f.agent.diagnostics()));
  assert.deepEqual(f.calls.filter(({ action }) => action !== 'observe'), []);
});

test('an unsuccessful native app lookup permits the observed taskbar route of the same app', async () => {
  let active = false;
  const lookups = [];
  const f = fixture({
    view: () => ({
      window: { windowId: active ? '22' : '11', untrustedTitle: active ? 'Notepad' : 'Windows' },
      targets: active ? [] : [button('pinned', 'Notepad', { surface: 'taskbar' })],
    }),
    input: async ({ action }, _view, control) => {
      assert.equal(action, 'click');
      active = true;
      control.session.target = {
        executable: 'C:/Windows/System32/notepad.exe',
        processId: 27,
        startedAtTicks: '100',
      };
      return { ok: true };
    },
    plan: async ({ correction, taskPlan, currentObservation, webAllowed }) => {
      assert.equal(webAllowed, false);
      if (active) return { action: 'finish', evidence: 'Notepad', summary: 'Notepad is open.' };
      if (!taskPlan.needsRevision) return { action: 'launch', query: 'Notepad' };
      assert.match(correction, /No input was sent.*taskbar button/);
      return { action: 'click', targetId: currentObservation.targets[0].targetId };
    },
  });
  f.agent.applications.findApplications = async (name) => {
    lookups.push(name);
    return [];
  };
  const result = await f.agent.run('Open Notepad');
  assert.equal(result.verified, true);
  assert.equal(result.steps, 1);
  assert.deepEqual(lookups, ['Notepad', 'Steam']);
  assert.equal(f.applicationCalls.length, 0);
});

test('an unavailable outline leaves the original goal and independent review in the action loop', async () => {
  const goal = 'Find the archived trail map and tell me where I can download it.';
  const resultLabel = 'Publisher archive: trail map PDF';
  let outlineAttempts = 0;
  let reads = 0;
  let opened = false;
  const f = fixture({
    outline: async () => {
      outlineAttempts++;
      throw Object.assign(new Error('Invalid computer plan'), { code: 'COMPUTER_PLAN_SCHEMA' });
    },
    view: () => ({
      window: { windowId: '1', untrustedTitle: 'Trail association' },
      targets: [button('source', opened ? resultLabel : 'Open publisher archive')],
    }),
    input: async (args) => {
      assert.equal(args.action, 'click');
      assert.equal(opened, false);
      opened = true;
      return { ok: true };
    },
    plan: async (context, { review }) => {
      assert.equal(context.originalOwnerGoal, goal);
      assert.equal(context.taskPlan.outcomeId, undefined);
      if (review) reads++;
      return opened
        ? {
            action: 'finish',
            evidence: resultLabel,
            summary: 'Download the PDF from the publisher.',
            verifiedCheckpoints: [{ id: 'source', evidence: resultLabel }],
          }
        : {
            action: 'click',
            targetId: context.currentObservation.targets[0].targetId,
            plan: [
              {
                id: 'source',
                label: 'Open the publisher archive',
                successCriterion: 'The PDF is shown',
              },
            ],
            summary: '',
          };
    },
  });
  const result = await f.agent.run(goal);
  assert.equal(outlineAttempts, 2);
  assert.equal(reads, 1);
  assert.equal(result.verified, true);
  assert.equal(result.steps, 1);
  assert.ok(
    f.agent.diagnostics().actions.some(({ outcome }) => outcome === 'incremental_fallback'),
  );
});

test('a timed-out outline and denied Chrome focus recover the full spoken browser task', async () => {
  const goal =
    'Can you use my PC to open Google Chrome, then uh Google Cyber Package Runners too and uh find uh uh the trailer on Netflix?';
  const query = 'Cyberpunk Edgerunners 2 Netflix trailer';
  const trailerPage = 'https://www.netflix.com/title/12345';
  const title = 'Cyberpunk: Edgerunners 2 Official Teaser';
  let page = '';
  let outlineAttempts = 0;
  let recoveryChoices = 0;
  let observationBeforeTimeout;
  const f = fixture({
    outline: async (context, { planningEffort }) => {
      outlineAttempts++;
      assert.equal(context.originalOwnerGoal, goal);
      assert.equal(context.localApplication, 'Google Chrome');
      assert.equal(planningEffort, 'medium');
      observationBeforeTimeout = f.calls.length;
      throw new DOMException('Outline deadline exceeded.', 'TimeoutError');
    },
    view: () =>
      page
        ? {
            window: {
              windowId: '44',
              browserExecutable: 'chrome.exe',
              untrustedTitle: page === trailerPage ? title : query + ' - Google Search',
            },
            targets: [address(page), ...(page === trailerPage ? [button('trailer', title)] : [])],
          }
        : { window: { windowId: '10', untrustedTitle: 'Other app' }, targets: [] },
    input: async () => assert.fail('Navigation must not type or click into the other app'),
    application: async (args) => {
      if (args.action === 'launch')
        return { ok: true, focused: false, windowVerified: true, windowId: '44' };
      assert.equal(args.action, 'open_url');
      page = args.url;
      return {
        ok: true,
        navigationRequested: true,
        browserExecutable: 'chrome.exe',
        windowVerified: false,
      };
    },
    plan: async ({ originalOwnerGoal, browserFocusRecovery }, { review }) => {
      assert.equal(originalOwnerGoal, goal);
      if (review || page === trailerPage)
        return {
          action: 'finish',
          evidence: title,
          summary: 'Found the Season 2 teaser on Netflix.',
          verifiedCheckpoints: [{ id: 'trailer', evidence: title }],
        };
      if (page) return { action: 'open_url', query: 'Google Chrome', url: trailerPage };
      if (!browserFocusRecovery) {
        assert.ok(f.calls.length > observationBeforeTimeout, 'Observe again after the deadline');
        return {
          action: 'launch',
          query: 'Google Chrome',
          plan: [checkpoint('trailer', 'Find the trailer', 'A matching teaser is visible on Netflix')],
        };
      }
      assert.equal(browserFocusRecovery, 'Google Chrome');
      if (++recoveryChoices === 1) return { action: 'launch', query: 'Google Chrome' };
      return { action: 'browser_search', query: 'Chrome', text: query };
    },
  });
  f.agent.applications.findApplications = async (name) => {
    assert.equal(name, 'Google Chrome');
    return [{ name, id: 'chrome', executable: 'C:/Apps/Google/Chrome/Application/chrome.exe' }];
  };
  const result = await f.agent.run(goal, { planningEffort: 'medium' });
  assert.equal(outlineAttempts, 1);
  assert.equal(recoveryChoices, 2);
  assert.equal(result.verified, true, JSON.stringify(f.agent.diagnostics()));
  assert.deepEqual(f.applicationCalls, [
    { action: 'launch', query: 'Google Chrome' },
    { action: 'open_url', appId: 'chrome', url: browserSearchUrl(query) },
    { action: 'open_url', query: 'Google Chrome', url: trailerPage },
  ]);
  assert.ok(
    f.agent.diagnostics().actions.some(({ outcome, code }) =>
      outcome === 'incremental_fallback' && code === 'COMPUTER_PLAN_TIMEOUT'),
  );
  assert.equal(f.control.session, null);
});

test('browser focus recovery only offers direct navigation in the requested browser', () => {
  const schema = computerActionSchema(
    { webAllowed: true, browserFocusRecovery: 'Google Chrome', observationUnavailable: true, targets: [] },
    { type: 'string' },
  );
  assert.deepEqual(
    schema.anyOf.map(({ properties }) => properties.action.const),
    ['browser_search', 'open_url', 'ask_user'],
  );
  for (const action of ['browser_search', 'open_url']) {
    const branch = schema.anyOf.find(({ properties }) => properties.action.const === action);
    assert.deepEqual(branch.properties.query.enum, ['Google Chrome']);
  }
});

test('a focus refusal never moves a task off the expressly requested current tab', async () => {
  let attempts = 0;
  const f = fixture({
    view: () => ({ window: { windowId: '10', untrustedTitle: 'Other app' }, targets: [] }),
    application: async ({ action }) => {
      assert.equal(action, 'launch');
      return { ok: true, focused: false, windowVerified: true, windowId: '44' };
    },
    plan: async ({ browserFocusRecovery }) => {
      assert.equal(browserFocusRecovery, undefined);
      return ++attempts === 1
        ? { action: 'launch', query: 'Google Chrome' }
        : { action: 'ask_user', summary: 'Bring the requested Chrome tab to the front.' };
    },
  });
  f.agent.applications.findApplications = async (name) => [
    { name, id: 'chrome', executable: 'C:/Apps/Google/Chrome/Application/chrome.exe' },
  ];
  const result = await f.agent.run('Open Chrome, then search for the trailer in the current tab.');
  assert.equal(result.status, 'needs_user');
  assert.equal(result.steps, 0);
  assert.deepEqual(f.applicationCalls, [{ action: 'launch', query: 'Google Chrome' }]);
});

test('a transient post-click review failure refreshes the observation without replaying input', async () => {
  let clicked = false;
  let reviews = 0;
  let firstReviewObservation;
  let attemptedReplay = false;
  const evidence = 'Trail map available';
  const f = fixture({
    view: () => ({
      window: { windowId: '1', untrustedTitle: 'Trail association' },
      targets: [button('open', 'Open map'), ...(clicked ? [button('proof', evidence)] : [])],
    }),
    input: async ({ action }) => {
      assert.equal(action, 'click');
      assert.equal(clicked, false, 'Delivered clicks may not be replayed during recovery');
      clicked = true;
      return { ok: true };
    },
    plan: async ({ currentObservation, taskPlan, correction }, { review }) => {
      if (review && ++reviews === 1) {
        firstReviewObservation = currentObservation.observationId;
        throw Object.assign(new Error('Malformed completion review'), {
          code: 'COMPUTER_PLAN_SCHEMA',
        });
      }
      if (!clicked || (firstReviewObservation && !attemptedReplay && !review)) {
        if (clicked) {
          attemptedReplay = true;
          assert.notEqual(currentObservation.observationId, firstReviewObservation);
          assert.equal(taskPlan.needsRevision, true);
          assert.match(correction, /already delivered/);
        }
        return { action: 'click', targetId: currentObservation.targets[0].targetId };
      }
      return { action: 'finish', evidence, summary: 'The trail map is visible.' };
    },
  });
  assert.equal(
    (await f.agent.run('Find the archived trail map and tell me where I can download it.')).ok,
    true,
  );
  assert.equal(reviews, 2);
  assert.equal(f.calls.filter(({ action }) => action === 'click').length, 1);
  assert.ok(f.agent.diagnostics().actions.some(({ outcome }) => outcome === 'review_recovery'));
});

test('a persistently unavailable reviewer stops after one fresh observation retry', async () => {
  let reviews = 0;
  const f = fixture({
    view: () => ({
      window: { windowId: '1', untrustedTitle: 'Trail map available' },
      targets: [],
    }),
    plan: async (_context, { review }) => {
      if (review) {
        reviews++;
        throw Object.assign(new Error('Computer planning HTTP 502'), {
          code: 'COMPUTER_PLAN_HTTP',
          httpStatus: 502,
        });
      }
      return { action: 'finish', evidence: 'Trail map available', summary: 'Map found.' };
    },
  });
  const result = await f.agent.run('Find the archived trail map.');
  assert.equal(result.ok, false);
  assert.equal(result.steps, 0);
  assert.equal(reviews, 2);
  assert.equal(f.agent.diagnostics().lastFailure.httpStatus, 502);
});

test('owner cancellation during a transient review failure cannot start a retry', async () => {
  const controller = new AbortController();
  let reviews = 0;
  const f = fixture({
    view: () => ({ window: { windowId: '1', untrustedTitle: 'Trail map available' } }),
    plan: async (_context, { review }) => {
      if (review) {
        reviews++;
        setImmediate(() => controller.abort());
        throw Object.assign(new Error('Computer planning HTTP 502'), {
          code: 'COMPUTER_PLAN_HTTP',
          httpStatus: 502,
        });
      }
      return { action: 'finish', evidence: 'Trail map available', summary: 'Map found.' };
    },
  });
  await assert.rejects(f.agent.run('Find the archived trail map.', { signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.equal(reviews, 1);
  assert.equal(f.calls.filter(({ action }) => action === 'observe').length, 1);
  assert.equal(f.control.session, null);
});

test('a text provider that rejects structured output gets one prompt-format fallback with validation', async () => {
  const formats = [];
  const outline = {
    milestones: [],
    outcome: { label: 'Find a trailer', successCriterion: 'The matching trailer is visible' },
  };
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body);
      formats.push(body.format);
      if (body.format) return Response.json({}, { status: 422 });
      const reply = body.messages[0].content.includes('Plan the entire originalOwnerGoal')
        ? outline
        : { action: 'click', summary: 'Open trailer', targetId: 'hallucinated id' };
      return Response.json({ done: true, message: { content: JSON.stringify(reply) } });
    },
  });
  const originalOwnerGoal = 'Open Google Chrome, google cyberpunk edgerunners and find a trailer';
  assert.deepEqual(await planner.outline({ originalOwnerGoal, language: 'en' }), outline);
  assert.equal(typeof formats[0], 'object');
  assert.equal(formats[1], undefined);
  await assert.rejects(planner({ originalOwnerGoal, currentObservation: { targets: [] } }), {
    code: 'COMPUTER_PLAN_SCHEMA',
  });
  assert.ok(formats.slice(1).every((format) => format === undefined));
});

test('truncated planner output is discarded before retrying with a larger bounded budget', async () => {
  const budgets = [];
  const reply = { action: 'ask_user', summary: 'Which window should I open?' };
  const planner = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, request) => {
      budgets.push(JSON.parse(request.body).options.num_predict);
      return Response.json({
        done: true,
        ...(budgets.length === 1 && { done_reason: 'length' }),
        message: { content: JSON.stringify(reply) },
      });
    },
  });
  assert.deepEqual(
    await planner({ originalOwnerGoal: 'Open the app.', currentObservation: { targets: [] } }),
    reply,
  );
  assert.deepEqual(budgets, [900, 1800]);
});

test('an up-front research plan survives replays and cannot finish at the initial search results', async () => {
  const goal = 'Find the archived trail map and tell me where I can download it.';
  const search = checkpoint('search', 'Find likely map sources', 'Trail map search results appear');
  const outcome = {
    label: 'Confirm the map download',
    successCriterion: 'The publisher page identifies the archived map and offers a download',
  };
  const listing = 'Archived trail map — official PDF';
  const clicks = [];
  let addressFocused = false,
    publisherOpen = false,
    decisions = 0,
    reviews = 0,
    firstVisiblePlan;
  const f = fixture({
    outline: async (state) => {
      assert.equal(state.originalOwnerGoal, goal);
      assert.deepEqual(
        f.calls,
        [{ action: 'observe', vision: true }],
        'Plan the whole goal using the first observation before input',
      );
      assert.equal(state.untrustedVisualScene, 'Browser window with the Windows taskbar below.');
      return { milestones: [search], outcome };
    },
    onPlan: (plan) => {
      if (plan.steps.length && !firstVisiblePlan) firstVisiblePlan = plan.steps;
    },
    view: () => ({
      screenAvailable: true,
      scene: 'Browser window with the Windows taskbar below.',
      window: {
        windowId: '1',
        untrustedTitle: publisherOpen ? 'Trail publisher' : 'Search results',
      },
      targets: publisherOpen
        ? [button('download', listing)]
        : [
            { ...address('https://www.google.com/search?q=trail+map'), focused: addressFocused },
            button('source', 'Trail publisher archive', { role: 'ControlType.Hyperlink' }),
          ],
    }),
    input: async (args, view) => {
      assert.equal(args.action, 'click');
      assert.equal(firstVisiblePlan.length, 2);
      assert.equal(firstVisiblePlan.at(-1).label, outcome.label);
      const target = view.targets.find((entry) => entry.targetId === args.targetId);
      clicks.push(target.untrustedLabel);
      if (target.browserAddress) addressFocused = true;
      else publisherOpen = true;
      return { ok: true };
    },
    plan: async ({ correction, currentObservation, originalOwnerGoal, taskPlan }, { review }) => {
      assert.equal(originalOwnerGoal, goal);
      assert.equal(taskPlan.remainingCheckpoints.at(-1)?.id, 'owner-outcome');
      if (review) {
        reviews++;
        if (publisherOpen) return { action: 'finish', evidence: listing, summary: listing };
        if (reviews === 1) return { action: 'continue', summary: 'Open the publisher source.' };
        // Even if the model's review also approves the premature finish, the
        // host must reject the same proof that was used for the search milestone.
        return { action: 'finish', evidence: 'Search results', summary: 'A search was performed.' };
      }
      const click = (index) => ({
        action: 'click',
        targetId: currentObservation.targets[index].targetId,
      });
      switch (decisions++) {
        case 0:
          return {
            ...click(0),
            verifiedCheckpoints: [{ id: 'search', evidence: 'Search results' }],
          };
        case 1:
          return click(0);
        case 2:
          assert.match(correction, /not repeated/);
          return {
            action: 'finish',
            plan: [],
            evidence: 'Search results',
            summary: 'Search done.',
          };
        case 3:
          assert.match(correction, /distinct, current evidence/);
          return click(1);
        default:
          return { action: 'finish', evidence: listing, summary: listing };
      }
    },
  });
  const result = await f.agent.run(goal);
  assert.equal(
    result.ok,
    true,
    JSON.stringify({ result, decisions, reviews, clicks, trace: f.agent.diagnostics() }),
  );
  assert.equal(result.summary, listing);
  assert.deepEqual(clicks, ['Address and search bar', 'Trail publisher archive']);
  assert.equal(f.agent.diagnostics().plan.completed, 2);
});

test('a launch with multiple verified windows uses the already observed matching window', async () => {
  let stage = 0;
  const opening = checkpoint('paint', 'Open Paint', 'Paint is in the foreground');
  const menu = checkpoint('file', 'Open the requested File menu', 'Recent files are visible');
  const f = fixture({
    view: () => ({
      window: {
        windowId: '101',
        untrustedTitle: stage ? 'Untitled - Paint' : 'Desktop',
      },
      targets:
        stage === 1
          ? [button('file', 'File')]
          : stage === 2
            ? [button('recent', 'Recent files')]
            : [],
    }),
    application: async (args) => {
      assert.equal(args.action, 'launch');
      assert.equal(args.query, 'Paint');
      if (!args.windowId)
        return {
          ok: true,
          needsWindow: true,
          inputPerformed: false,
          windows: [{ windowId: '101' }, { windowId: '102' }],
        };
      assert.equal(args.windowId, '101');
      stage = 1;
      return { ok: true, windowId: '101', focused: true };
    },
    input: async (args, view) => {
      assert.equal(args.action, 'click');
      assert.equal(
        view.targets.find((target) => target.targetId === args.targetId).untrustedLabel,
        'File',
      );
      stage = 2;
      return { ok: true };
    },
    plan: async ({ currentObservation, taskPlan }) => {
      if (!stage) return { action: 'launch', query: 'Paint', plan: [opening, menu] };
      if (stage === 1) {
        assert.deepEqual(
          taskPlan.completedCheckpoints,
          [],
          'An activation receipt is not a milestone proof',
        );
        return {
          action: 'click',
          targetId: currentObservation.targets[0].targetId,
          verifiedCheckpoints: [{ id: 'paint', evidence: 'Paint' }],
        };
      }
      return {
        action: 'finish',
        evidence: 'Recent files',
        summary: 'Opened the File menu.',
        verifiedCheckpoints: [{ id: 'file', evidence: 'Recent files' }],
      };
    },
  });
  const result = await f.agent.run('Open Paint and click File.');
  assert.equal(result.ok, true);
  assert.equal(
    f.applicationCalls.length,
    2,
    'Only a verified side-effect-free window selection is retried',
  );
  assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
  assert.equal(f.control.session, null);
});

test('a scoped chain rejects invented web steps, restores the bound window and switches only to an explicitly requested app', async () => {
  const apps = [
    { id: 'app-a', name: 'Notepad' },
    { id: 'app-b', name: 'Calculator' },
  ];
  let foreground = '1',
    drafted = false,
    suggestions = 0;
  const f = fixture({
    view: () => ({
      window: {
        windowId: foreground,
        untrustedTitle: { 1: 'Desktop', 11: 'Notepad', 22: 'Calculator', 99: 'Other window' }[
          foreground
        ],
      },
      targets: foreground === '11' ? [button('draft', 'Document', { editable: true })] : [],
    }),
    application: async (args) => {
      if (args.appId === 'app-a') {
        foreground = args.windowId ? '11' : '99'; // The owner changed focus immediately after the initial receipt.
        return { ok: true, focused: true, windowId: '11' };
      }
      assert.equal(args.appId, 'app-b');
      assert(drafted);
      foreground = '22';
      return { ok: true, focused: true, windowId: '22' };
    },
    input: async (args, view) => {
      assert.equal(args.action, 'enter_text');
      assert.equal(view.window.windowId, '11');
      assert.equal(args.observationId, view.observationId);
      assert.equal(args.text, 'open Chrome');
      drafted = true;
      return { ok: true };
    },
    plan: async ({ currentObservation }, { review }) => {
      if (review || currentObservation.window.windowId === '22')
        return {
          action: 'finish',
          evidence: 'Calculator',
          summary: 'Typed the draft and opened Calculator.',
        };
      if (['1', '99'].includes(currentObservation.window.windowId))
        return { action: 'launch', query: 'Notepad' };
      assert.equal(currentObservation.window.windowId, '11');
      if (++suggestions === 1)
        return { action: 'browser_search', query: 'Chrome', text: 'Notepad' };
      if (suggestions === 2) return { action: 'launch', query: 'Chrome' };
      if (drafted) return { action: 'launch', query: 'Calculator' };
      return {
        action: 'enter_text',
        targetId: currentObservation.targets[0].targetId,
        text: 'open Chrome',
      };
    },
  });
  f.agent.applications.findApplications = async (query) =>
    apps.filter(({ name }) => name === query);
  const result = await f.agent.run('Open Notepad and type "open Chrome", then open Calculator.');
  assert.equal(result.ok, true, JSON.stringify(f.agent.diagnostics()));
  assert.deepEqual(f.applicationCalls, [
    { action: 'launch', appId: 'app-a' },
    { action: 'launch', appId: 'app-a', windowId: '11' },
    { action: 'launch', appId: 'app-b' },
  ]);
  assert.equal(f.calls.filter(({ action }) => action === 'enter_text').length, 1);
});

// The taskbar and the Windows executable paths below exist only on Windows, where
// computer control is available.
test(
  'a requested taskbar switch rebinds to the verified foreground before the next click',
  { skip: process.platform !== 'win32' },
  async () => {
    let foreground = '1',
      clicked = false;
    const app = { id: 'paint', name: 'Paint' };
    const f = fixture({
      view: () => ({
        window: {
          windowId: foreground,
          untrustedTitle: { 1: 'Desktop', 11: 'Paint', 22: 'Notepad' }[foreground],
        },
        targets:
          foreground === '11'
            ? [button('notepad', 'Notepad', { surface: 'taskbar' })]
            : foreground === '22'
              ? [button('help', clicked ? 'Help opened' : 'Help')]
              : [],
      }),
      application: async () => {
        foreground = '11';
        return { ok: true, focused: true, windowId: '11', processId: '101', startedAtTicks: '1000' };
      },
      input: async (args, view) => {
        assert.equal(args.action, 'click');
        if (foreground === '11') {
          assert.equal(view.targets[0].surface, 'taskbar');
          foreground = '22';
        } else {
          assert.equal(view.targets[0].untrustedLabel, 'Help');
          clicked = true;
        }
        return { ok: true };
      },
      plan: async ({ currentObservation }, { review }) => {
        if (foreground === '1') return { action: 'launch', query: 'Paint' };
        if (foreground === '22')
          assert.equal(currentObservation.scene, 'Notepad on the newly active monitor.');
        if (review || clicked)
          return { action: 'finish', evidence: 'Help opened', summary: 'Opened Help in Notepad.' };
        return { action: 'click', targetId: currentObservation.targets[0].targetId };
      },
    });
    f.agent.applications.findApplications = async () => [app];
    const execute = f.control.execute.bind(f.control);
    f.control.execute = async (args, signal) => {
      const result = await execute(args, signal);
      if (args.action === 'observe') {
        f.control.session.target = {
          processId: foreground === '11' ? '101' : '202',
          startedAtTicks: foreground === '11' ? '1000' : '2000',
          executable: foreground === '11' ? 'C:\\Windows\\Paint.exe' : 'C:\\Windows\\Notepad.exe',
        };
        if (foreground === '22') {
          const matched = args.vision && args.visualWindow?.windowId === '22';
          result.screenAvailable = matched;
          result.visionStatus = matched ? 'ready' : 'window_mismatch';
          if (matched) result.scene = 'Notepad on the newly active monitor.';
        }
      }
      return result;
    };
    const result = await f.agent.run(
      'Open Paint then switch to Notepad from the taskbar and click Help.',
    );
    assert.equal(result.ok, true, JSON.stringify(f.agent.diagnostics()));
    assert.equal(f.calls.filter(({ action }) => action === 'click').length, 2);
    assert.equal(f.applicationCalls.length, 1);
    assert(f.calls.some(({ vision, visualWindow }) => vision && visualWindow?.windowId === '22'));
  },
);

test('an explicit quoted click uses a unique observed control and reports only the input receipt', async () => {
  const f = fixture({
    view: () => ({
      window: { windowId: '11', untrustedTitle: 'Game launcher' },
      targets: [
        button('heading', 'Играть', { role: 'ControlType.Text', clickKind: 'text' }),
        button('play', 'Играть', { role: 'ControlType.Text', clickKind: 'candidate' }),
        button('settings', 'Настройки'),
      ],
    }),
    plan: async ({ currentObservation }) => ({
      action: 'click',
      targetId: currentObservation.targets[1].targetId,
    }),
    input: async (args, view) => {
      assert.equal(args.targetId, view.targets[1].targetId);
      return { ok: true };
    },
  });
  const result = await f.agent.run('Press “Играть”');
  assert.deepEqual(
    f.calls.map(({ action }) => action),
    ['observe', 'click', 'observe'],
  );
  assert.equal(result.summary, 'Clicked “Играть”.');
});

test('a visual button takes precedence over an equally named native button from the first observation', async () => {
  const f = fixture({
    view: () => ({
      window: { windowId: '11', untrustedTitle: 'Launcher' },
      screenAvailable: true,
      targets: [
        button('native', 'Play'),
        button('front-dialog', 'Play', { source: 'vision', actionRole: 'button' }),
      ],
    }),
    plan: async ({ currentObservation }) => ({
      action: 'click',
      targetId: currentObservation.targets[1].targetId,
    }),
    input: async (args, view) => {
      assert.equal(f.calls[0].vision, true);
      assert.equal(args.targetId, view.targets[1].targetId);
      return { ok: true };
    },
  });
  assert.equal((await f.agent.run('Click “Play”')).ok, true);
});

test('an ambiguous visual click does not fall through to a native control with the same name', async () => {
  const f = fixture({
    view: () => ({
      window: { windowId: '11', untrustedTitle: 'Launcher' },
      screenAvailable: true,
      targets: [
        button('native', 'Play'),
        button('left', 'Play', { source: 'vision', actionRole: 'button' }),
        button('right', 'Play', { source: 'vision', actionRole: 'button' }),
      ],
    }),
    plan: async ({ correction, currentObservation }) =>
      correction
        ? { action: 'ask_user', summary: 'Which Play button?' }
        : { action: 'click', targetId: currentObservation.targets[0].targetId },
    input: async () => assert.fail('No click should be sent'),
  });
  assert.equal((await f.agent.run('Click “Play”')).status, 'needs_user');
});

test('a verified website checkpoint advances to the next visible action with a focused omnibox', async () => {
  const url = 'https://catalog.example/';
  const opened = { ...site, verifyOn: { action: 'open_url', target: url } };
  let stage = 0;
  const f = fixture({
    outline: async () => ({
      milestones: [opened],
      outcome: { label: 'Read the latest entry', successCriterion: 'The archive entry is visible' },
    }),
    view: () => ({
      window: {
        windowId: '10',
        untrustedTitle: stage === 2 ? 'Archive entry' : stage ? 'Catalog' : 'New Tab',
      },
      targets:
        stage === 1
          ? [
              { ...address('catalog.example/'), focused: true },
              {
                ...address(url),
                key: 'document',
                untrustedLabel: 'Catalog',
                browserDocumentAddress: true,
              },
              button('latest', 'Latest entry'),
            ]
          : [],
    }),
    application: async (args) => {
      assert.equal(args.url, url);
      stage = 1;
      return { ok: true, navigationRequested: true, windowId: '10' };
    },
    input: async ({ targetId }) => {
      assert.match(targetId, /:latest$/u);
      stage = 2;
      return { ok: true };
    },
    plan: async ({ taskPlan, currentObservation }) => {
      if (!stage) return { action: 'open_url', query: 'Chrome', url };
      assert.deepEqual(taskPlan.completedCheckpoints, [opened]);
      if (stage === 1)
        return {
          action: 'click',
          targetId: currentObservation.targets[2].targetId,
          verifiedCheckpoints: [{ id: 'unknown-old-id', evidence: 'Old proof' }],
        };
      return { action: 'finish', evidence: 'Archive entry', summary: 'Opened the archive entry.' };
    },
  });
  assert.equal(
    (await f.agent.run('Visit the catalog website and open the latest entry.')).ok,
    true,
  );
  assert.equal(f.applicationCalls.length, 1);
  assert.equal(f.calls.filter(({ action }) => action === 'click').length, 1);
  assert(f.agent.trace.some(({ outcome }) => outcome === 'checkpoint_verified'));
});

test('the planner retains a valid next action when a provider adds obsolete checkpoint proof', async () => {
  const plan = computerPlanner({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async () =>
      Response.json({
        done: true,
        message: {
          content: JSON.stringify({
            action: 'click',
            targetId: 'Latest entry [current]',
            summary: 'Open the entry.',
            verifiedCheckpoints: [{ id: 'old', evidence: 'Old proof' }],
          }),
        },
      }),
  });
  const step = await plan({
    originalOwnerGoal: 'Open the latest entry',
    currentObservation: { targets: [{ targetId: 'current', untrustedLabel: 'Latest entry' }] },
    taskPlan: { revision: 1, completedCheckpoints: [site], remainingCheckpoints: [] },
  });
  assert.equal(step.targetId, 'current');
});

test('an explicitly closed bound window is checked by Windows and never restored', async () => {
  let foreground = '1';
  let identity;
  const f = fixture({
    view: () => ({
      window: { windowId: foreground, untrustedTitle: 'Paint' },
      targets: [button('close', 'Close')],
    }),
    application: async () => {
      foreground = '31';
      identity = { processId: '410', startedAtTicks: '1000' };
      return { ok: true, focused: true, windowId: '31', processId: 410, startedAtTicks: '1000' };
    },
    input: async (args) => {
      if (args.action === 'bound_window_exists') {
        assert.equal(args.windowId, '31');
        assert.equal(foreground, '1');
        return { ok: true, exists: false };
      }
      assert.equal(args.action, 'click');
      foreground = '1';
      return { ok: true };
    },
    plan: async ({ currentObservation }, { review }) => {
      if (review || currentObservation.application?.summary)
        return {
          action: 'finish',
          evidence: 'The verified application window is closed.',
          summary: 'Closed Paint.',
        };
      if (foreground === '1') return { action: 'launch', query: 'Paint' };
      return { action: 'click', targetId: currentObservation.targets[0].targetId };
    },
  });
  const execute = f.control.execute.bind(f.control);
  f.control.execute = async (args, signal) => {
    const result = await execute(args, signal);
    if (args.action === 'observe') f.control.session.target = identity;
    return result;
  };
  f.agent.applications.findApplications = async () => [{ id: 'paint', name: 'Paint' }];
  const result = await f.agent.run('Open Paint and close it.');
  assert.equal(result.ok, true, JSON.stringify(f.agent.diagnostics()));
  assert.equal(f.applicationCalls.length, 1);
});

test('ambiguous draft typing requests owner selection before any input reaches a window', async () => {
  const f = fixture({
    view: () => ({
      window: { windowId: '1', untrustedTitle: 'Desktop' },
      targets: [
        button('chrome-one', 'Chrome - First window', { surface: 'taskbar' }),
        button('chrome-two', 'Chrome - Second window', { surface: 'taskbar' }),
      ],
    }),
    application: async (args) => {
      assert.equal(args.action, 'browser_input');
      assert.equal(args.windowId, undefined);
      return {
        ok: true,
        needsWindow: true,
        inputPerformed: false,
        windows: [{ windowId: '101' }, { windowId: '102' }],
      };
    },
    input: async () =>
      assert.fail('Ambiguous draft input must not select a window or submit Enter'),
    plan: async () => ({ action: 'browser_input', query: 'Google Chrome', text: 'Capri' }),
  });
  assert.equal(
    (await f.agent.run('Type Capri in Chrome address bar without submitting.')).status,
    'needs_user',
  );
  assert.equal(f.applicationCalls.length, 1);
  assert.equal(f.contexts.length, 1);
  assert(f.calls.every((call) => call.action === 'observe'));
  assert.equal(f.control.session, null);
});

test(
  'a cookie modal interrupts navigation waiting and revises the remaining plan without replaying navigation',
  { timeout: 5000 },
  async () => {
    let stage = 0,
      blockedReads = 0;
    const overlay = checkpoint(
      'overlay',
      'Dismiss the blocking cookie dialog',
      'The main page is accessible',
    );
    const f = fixture({
      view: () => {
        if (stage === 1) {
          assert(
            ++blockedReads <= 2,
            'A visible blocker must return to planning before the loading deadline',
          );
          return {
            window: {
              windowId: '10',
              untrustedTitle: 'Before you continue to Google',
              modal: true,
            },
            targets: [
              address('https://consent.google.com/'),
              button('cookies', 'Cookies and privacy'),
              button('close', 'Close'),
            ],
          };
        }
        return {
          window: { windowId: '10', untrustedTitle: stage ? 'Google' : 'New Tab' },
          targets: [
            address(stage ? 'https://www.google.com/' : 'about:blank'),
            button('search', 'Search'),
          ],
        };
      },
      application: async (args) => {
        assert.equal(args.action, 'open_url');
        assert.equal(args.url, 'https://www.google.com/');
        stage = 1;
        return { ok: true, navigationRequested: true, windowId: '10' };
      },
      input: async (args, view) => {
        assert.equal(args.action, 'click');
        assert.equal(
          view.targets.find((target) => target.targetId === args.targetId).untrustedLabel,
          'Close',
        );
        stage = 2;
        return { ok: true };
      },
      plan: async ({ currentObservation, correction, taskPlan }) => {
        if (!stage)
          return {
            action: 'open_url',
            query: 'Google Chrome',
            url: 'https://www.google.com/',
            plan: [site],
          };
        if (stage === 1) {
          assert.match(correction, /already been requested|not verified/u);
          assert.equal(taskPlan.needsRevision, true);
          assert.deepEqual(taskPlan.completedCheckpoints, []);
          return {
            action: 'click',
            targetId: currentObservation.targets.find((target) => target.untrustedLabel === 'Close')
              .targetId,
            plan: [overlay, site],
          };
        }
        return {
          action: 'finish',
          evidence: 'Google',
          summary: 'Google is open.',
          verifiedCheckpoints: [
            { id: 'overlay', evidence: 'Google' },
            { id: 'site', evidence: 'Google' },
          ],
        };
      },
    });
    const result = await f.agent.run('Open https://www.google.com/.');
    assert.equal(result.ok, true);
    assert.equal(f.applicationCalls.length, 1);
    assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
    assert.equal(f.agent.diagnostics().plan.revision, 2);
    assert.equal(f.agent.diagnostics().plan.completed, 2);
    assert.equal(f.agent.taskPlan, null, 'Only counts survive after a task, not private notes');
  },
);

test('a direct website request uses the named browser or stops if it is missing', async () => {
  const url = 'https://soundcloud.com/';
  const goal = `Johnny, open Chrome and visit ${url}`;
  for (const installed of [true, false]) {
    let opened = false;
    const f = fixture({
      view: () => ({
        window: {
          windowId: '10',
          browserExecutable: 'chrome.exe',
          untrustedTitle: opened ? 'SoundCloud' : 'New Tab',
        },
        targets: [address(opened ? url : 'about:blank')],
      }),
      application: async (args) => {
        assert.deepEqual(args, { action: 'open_url', appId: 'chrome', url });
        opened = true;
        return { ok: true, navigationRequested: true, windowId: '10', browserExecutable: 'chrome.exe' };
      },
      plan: async () =>
        opened
          ? { action: 'finish', evidence: 'SoundCloud', summary: 'SoundCloud opened.' }
          : { action: 'open_url', query: 'Default browser', url },
    });
    f.agent.applications.findApplications = async (browser, _signal, { exact }) => {
      assert.equal(browser, 'Chrome');
      assert.equal(exact, true);
      return installed ? [{ id: 'chrome', name: 'Chrome', executable: 'chrome.exe' }] : [];
    };
    const result = await f.agent.run(goal);
    assert.equal(result.status, installed ? 'completed' : 'needs_user');
    assert.equal(f.applicationCalls.length, Number(installed));
  }
});

test('a foreground change during navigation restores the observed browser and verifies the already requested page', async () => {
  let stage = 0;
  const f = fixture({
    view: () =>
      stage === 1
        ? {
            window: { windowId: '20', untrustedTitle: 'Notes' },
            targets: [button('chrome', 'Google Chrome', { surface: 'taskbar' })],
          }
        : {
            window: { windowId: '10', untrustedTitle: stage ? 'Example Domain' : 'New Tab' },
            targets: [address(stage ? 'https://example.com/' : 'about:blank')],
          },
    application: async (args) => {
      assert.equal(args.action, 'open_url');
      stage = 1;
      return { ok: true, navigationRequested: true, windowId: '10' };
    },
    input: async (args, view) => {
      assert.equal(args.action, 'click');
      assert.equal(view.targets[0].surface, 'taskbar');
      stage = 2;
      return { ok: true };
    },
    plan: async ({ currentObservation, correction, taskPlan }) => {
      if (!stage)
        return {
          action: 'open_url',
          query: 'Google Chrome',
          url: 'https://example.com/',
          plan: [site],
        };
      if (stage === 1) {
        assert.match(correction, /window_changed/u);
        assert.equal(taskPlan.needsRevision, true);
        return { action: 'click', targetId: currentObservation.targets[0].targetId };
      }
      return {
        action: 'finish',
        evidence: 'Example Domain',
        summary: 'The requested page is open.',
        verifiedCheckpoints: [{ id: 'site', evidence: 'Example Domain' }],
      };
    },
  });
  assert.equal((await f.agent.run('Open https://example.com/.')).ok, true);
  assert.equal(
    f.applicationCalls.length,
    1,
    'Restoring focus must not resubmit delivered navigation',
  );
  assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
});

for (const { search, crossAction } of [
  { search: false, crossAction: false },
  { search: true, crossAction: false },
  { search: false, crossAction: true },
  { search: true, crossAction: true },
])
  test(
    crossAction
      ? `a pending ${search ? 'browser_search' : 'open_url'} cannot replay through ${search ? 'open_url' : 'browser_search'} with an equivalent Google query`
      : `a pending ${search ? 'search query' : 'URL with equivalent www, query order and hash'} is not dispatched again during recovery`,
    async () => {
      let stage = 0;
      const query = crossAction ? 'ＣＡＰＲＩ   results' : 'Capri';
      const requested = crossAction
        ? 'https://www.google.com/search?q=' + encodeURIComponent(query)
        : 'https://www.example.com/?b=2&a=1';
      const f = fixture({
        view: () => ({
          window: {
            windowId: '10',
            untrustedTitle:
              stage === 1 ? 'Cookie dialog' : stage ? 'Capri results - Example Domain' : 'New Tab',
            modal: stage === 1,
          },
          targets: [
            address(
              stage === 1
                ? 'https://consent.google.com/'
                : stage
                  ? search || crossAction
                    ? 'https://www.google.com/search?q=' + encodeURIComponent(query)
                    : 'https://www.example.com/?a=1&b=2'
                  : 'about:blank',
            ),
            button('close', 'Close'),
          ],
        }),
        application: async (args) => {
          assert.equal(args.action, 'open_url');
          stage = 1;
          return { ok: true, navigationRequested: true, windowId: '10' };
        },
        input: async (args, view) => {
          assert.equal(args.action, 'click');
          assert.equal(
            view.targets.find((target) => target.targetId === args.targetId).untrustedLabel,
            'Close',
          );
          stage = 2;
          return { ok: true };
        },
        plan: async ({ currentObservation, correction }) => {
          if (!stage)
            return search
              ? { action: 'browser_search', query: 'Google Chrome', text: query, plan: [site] }
              : { action: 'open_url', query: 'Google Chrome', url: requested, plan: [site] };
          if (stage === 1) {
            if (!correction.includes('It was not sent again'))
              return (crossAction ? !search : search)
                ? {
                    action: 'browser_search',
                    query: 'Google Chrome',
                    text: crossAction ? ' capri  results ' : '  capri  ',
                  }
                : {
                    action: 'open_url',
                    query: 'Google Chrome',
                    url: crossAction
                      ? 'https://google.com/search?q=' +
                        encodeURIComponent(' capri  results ') +
                        '#home'
                      : 'https://example.com/?a=1&b=2#home',
                  };
            return {
              action: 'click',
              targetId: currentObservation.targets.find(
                (target) => target.untrustedLabel === 'Close',
              ).targetId,
            };
          }
          return {
            action: 'finish',
            evidence: 'Capri results',
            summary: 'The requested page is open.',
            verifiedCheckpoints: [{ id: 'site', evidence: 'Capri results' }],
          };
        },
      });
      const result = await f.agent.run(search ? `Google ${query}.` : `Open ${requested}`);
      assert.equal(result.ok, true);
      assert.equal(
        f.applicationCalls.length,
        1,
        'A pending delivered navigation must not be replayed',
      );
      assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
      assert.equal(
        f.agent.trace.filter((entry) => entry.outcome === 'pending_navigation_not_replayed').length,
        1,
      );
    },
  );

for (const search of [false, true])
  test(`an observed network failure permits retrying the same ${search ? 'search' : 'URL'} once`, async () => {
    let stage = 0;
    const requested = search ? 'https://www.google.com/search?q=Capri' : 'https://example.com/';
    const navigation = search
      ? { action: 'browser_search', query: 'Google Chrome', text: 'Capri' }
      : { action: 'open_url', query: 'Google Chrome', url: requested };
    const f = fixture({
      view: () => ({
        window: {
          windowId: '10',
          untrustedTitle:
            stage === 1
              ? 'This site cannot be reached'
              : stage
                ? 'Capri results - Example Domain'
                : 'New Tab',
        },
        targets: [
          address(stage ? requested : 'about:blank'),
          ...(stage === 1 ? [button('network', 'ERR_CONNECTION_RESET')] : []),
        ],
      }),
      application: async (args) => {
        assert.equal(args.action, 'open_url');
        assert.equal(args.url, requested);
        stage++;
        return { ok: true, navigationRequested: true, windowId: '10' };
      },
      input: async () => assert.fail('A confirmed page-load retry does not need arbitrary input'),
      plan: async ({ currentObservation, correction }) => {
        if (!stage) return { ...navigation, plan: [site] };
        if (stage === 1) {
          assert(
            currentObservation.targets.some(
              (target) => target.untrustedLabel === 'ERR_CONNECTION_RESET',
            ),
          );
          assert.match(correction, /network/u);
          return navigation;
        }
        return {
          action: 'finish',
          evidence: 'Capri results',
          summary: 'The requested page loaded after a confirmed network failure.',
          verifiedCheckpoints: [{ id: 'site', evidence: 'Capri results' }],
        };
      },
    });
    const result = await f.agent.run(search ? 'Google Capri.' : `Open ${requested}`);
    assert.equal(result.ok, true);
    assert.equal(
      f.applicationCalls.length,
      2,
      'Retry is allowed only after the observed network error',
    );
    assert(f.calls.every((call) => call.action === 'observe'));
    assert(!f.agent.trace.some((entry) => entry.outcome === 'pending_navigation_not_replayed'));
  });

test('recovery never replays input after dispatch whose receipt is uncertain', async () => {
  let stage = 0,
    attempts = 0,
    delivered = 0;
  const f = fixture({
    view: () => ({
      window: { windowId: '30', untrustedTitle: stage ? 'Ready draft' : 'Draft' },
      targets: [button('draft', 'Draft', { editable: true, untrustedValue: '' })],
    }),
    input: async (args) => {
      assert.equal(args.action, 'enter_text');
      if (++attempts === 1) {
        stage = 1;
        throw Object.assign(new Error('No text was sent.'), {
          code: 'COMPUTER_FIELD_STALE',
          inputPerformed: false,
        });
      }
      delivered++;
      throw Object.assign(new Error('The native receipt was lost after input.'), {
        inputPerformed: true,
      });
    },
    plan: async ({ currentObservation, taskPlan }) => {
      if (stage) assert.equal(taskPlan.needsRevision, true);
      return {
        action: 'enter_text',
        targetId: currentObservation.targets[0].targetId,
        text: 'Capri',
      };
    },
  });
  const result = await f.agent.run('Type Capri in the draft.');
  assert.equal(result.status, 'incomplete');
  assert.equal(attempts, 2, 'Only the explicit no-input preflight rejection may be retried');
  assert.equal(delivered, 1);
  assert.equal(f.contexts.length, 2, 'An uncertain dispatch must stop before another plan');
  assert.equal(f.control.session, null);
});

test('Escape during recovery planning cancels the returned action and releases the session', async () => {
  let stage = 0;
  const f = fixture({
    view: () => ({
      window: {
        windowId: '30',
        untrustedTitle: stage ? 'Blocking dialog' : 'Editor',
        modal: stage === 1,
      },
      targets: [button(stage ? 'close' : 'save', stage ? 'Close' : 'Save')],
    }),
    input: async (args) => {
      assert.equal(args.action, 'click');
      stage = 1;
      throw Object.assign(new Error('Another control covers the target; no click was sent.'), {
        code: 'COMPUTER_TARGET_COVERED',
        inputPerformed: false,
      });
    },
    plan: async ({ currentObservation, taskPlan }, _options, control) => {
      if (stage) {
        assert.equal(taskPlan.needsRevision, true);
        control.session.controller.abort(); // Same session cancellation used by Escape.
      }
      return { action: 'click', targetId: currentObservation.targets[0].targetId };
    },
  });
  await assert.rejects(f.agent.run('Click Save.'), { name: 'AbortError' });
  assert.equal(f.calls.filter((call) => call.action === 'click').length, 1);
  assert.equal(f.contexts.length, 2);
  assert.equal(f.control.session, null);
  assert.equal(f.agent.running, false);
});

test('the first decision requires a bounded checkpoint chain while subsequent decisions can omit unchanged metadata', () => {
  const view = { targets: [{ targetId: 'current', untrustedLabel: 'Observed control' }] };
  const evidence = { type: 'string', enum: ['Observed control'] };
  const first = computerActionSchema({ ...view, taskPlan: { revision: 0 } }, evidence);
  for (const branch of first.anyOf) {
    assert(
      branch.required.includes('plan'),
      `${branch.properties.action.const} needs an initial plan`,
    );
    assert.equal(branch.properties.plan.maxItems, 8);
    assert.equal(branch.properties.plan.minItems, 1);
    assert.equal(branch.properties.plan.items.additionalProperties, false);
    assert.deepEqual(branch.properties.plan.items.required.toSorted(), [
      'id',
      'label',
      'successCriterion',
    ]);
  }
  const following = computerActionSchema({ ...view, taskPlan: { revision: 1 } }, evidence);
  for (const branch of following.anyOf) {
    assert(
      !branch.required.includes('plan'),
      'An unchanged plan must not be regenerated every step',
    );
    assert(branch.properties.plan);
    assert.equal(branch.properties.verifiedCheckpoints, undefined);
  }
  const legacy = computerActionSchema(view, evidence);
  assert(legacy.anyOf.every((branch) => !branch.required.includes('plan')));
  const pending = computerActionSchema(
    {
      ...view,
      taskPlan: {
        revision: 1,
        completedCheckpoints: [{ id: 'browser' }],
        remainingCheckpoints: [site],
      },
    },
    evidence,
  );
  for (const branch of pending.anyOf)
    assert.deepEqual(branch.properties.verifiedCheckpoints.items.properties.id.enum, ['site']);
  const finish = pending.anyOf.find((branch) => branch.properties.action.const === 'finish');
  assert(finish.required.includes('verifiedCheckpoints'));
  assert.equal(finish.properties.verifiedCheckpoints.minItems, 1);
});
