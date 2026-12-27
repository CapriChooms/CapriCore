// SPDX-License-Identifier: GPL-3.0-only
import { readResponseJson } from '../../../packages/runtime/src/http.mjs';
import { spokenEntry } from './model-actions.mjs';
import { modelResponse } from './model-response.mjs';
import { scrollIntents } from './scroll-distance.mjs';
import { completeContent } from '../../../packages/runtime/src/providers/chat-reply.mjs';
import { LOCAL_RUNNER_POLICY } from '../../../packages/runtime/src/providers/runner-policy.mjs';

// Only semantic tools are exposed. Route validation binds their arguments
// to the original utterance before any input is allowed.
const intents = [
  'launch',
  'search',
  'write',
  'draft',
  'activate',
  'back',
  'forward',
  'reload',
  'recall',
  'screen',
  'windowTask',
  'task',
  'answer',
  'clarify',
  'ignore',
  'stop',
  'pause',
  'nextTab',
  'previousTab',
  'newTab',
  ...Object.keys(scrollIntents),
];
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'target', 'reply'],
  properties: {
    intent: { type: 'string', enum: intents },
    target: { type: 'string' },
    reply: { type: 'string' },
  },
};
const tabs = {
  ...schema,
  properties: {
    ...schema.properties,
    intent: {
      type: 'string',
      enum: [
        'selectTitle',
        'previousTab',
        'nextTab',
        'newTab',
        'windowTask',
        'task',
        'screen',
        'ignore',
        'answer',
        'clarify',
        ...Object.keys(scrollIntents),
      ],
    },
  },
};
const positioned = {
  ...schema,
  properties: {
    ...schema.properties,
    intent: {
      type: 'string',
      enum: ['selectPosition', 'readPosition', ...tabs.properties.intent.enum],
    },
  },
};
// Give local constrained decoders only the fields needed by each action.
// In particular, a routing decision must not turn into a spoken narration.
function localContract(contract) {
  const empty = { const: '' };
  const text = { type: 'string' };
  const branch = (names, target, reply) => ({
    ...schema,
    properties: { intent: { type: 'string', enum: names }, target, reply },
  });
  const named = contract === schema ? ['launch', 'activate'] : ['selectTitle'];
  const writing = contract === schema ? ['search', 'write', 'draft'] : [];
  const speaking = ['answer', 'clarify', ...(contract === positioned ? ['readPosition'] : [])];
  const data = new Set([...named, ...writing, ...speaking]);
  const choices = contract.properties.intent.enum;
  return {
    anyOf: [
      branch(named, text, empty),
      ...(writing.length ? [branch(writing, text, text)] : []),
      branch(speaking, empty, text),
      branch(
        choices.filter((name) => !data.has(name)),
        empty,
        empty,
      ),
    ],
  };
}
const localContracts = new Map([schema, tabs, positioned].map((c) => [c, localContract(c)]));
const phraseOnly = {
  type: 'object',
  additionalProperties: false,
  required: ['reply'],
  properties: { reply: { type: 'string' } },
};
const operandInstructions = {
  draft:
    'Return a JSON object with one field "reply". Write a short original phrase in the language of the utterance for the user to preview. The target is only a field name. Choose a creative topic if none was specified. Use words and spaces only. Never copy the command or include a URL, domain or code.',
  search:
    'Return a JSON object with one field "reply". Copy only the exact search topic from the utterance, without the request words, site, or surrounding punctuation. Do not translate or rewrite. If absent, use an empty string.',
  write:
    'Return a JSON object with one field "reply". Copy only the exact text the speaker dictated for the field, without the request or the field label. Do not translate, rewrite or invent text. If absent, use an empty string.',
};
// Keep the full controller available for compound tasks. A tab-specific
// instruction separates absolute position, visible title and relative movement.
const tabInstruction = [
  'Classify a voice request in any language. Return JSON {intent,target,reply}. Leave unused fields empty. Never execute, speculate about the UI, or claim success.',
  'First decide if there is a request. Statements, quotes, refusals, changes of mind, and cancellations are ignore. How-to questions are answer. For guidance only, screen.',
  'When the user wants a particular tab displayed, even indirectly, the controller can locate it. Do not ask whether it exists.',
  'selectTitle: show a tab by name. Copy the name as spoken into target. Preserve spelling and inflection. Do not include role words.',
  'selectPosition: show the supplied absoluteTab. readPosition: show it AND ask a question (copy the exact final question into reply). Only for absolute positions. A number counted from the right needs windowTask.',
  'nextTab / previousTab: move one tab right / left. newTab: create an empty tab.',
  'Vertical scrolling of the current page uses scrollDown, scrollUp, scrollToBottom or scrollToTop. Other tab operations, including closing, clicking, or multiple steps are windowTask. Other apps use task.',
  'Examples: "I am in the Orders tab" -> ignore. "I want the Orders tab in front" -> selectTitle, target "Orders". "Take me to tab number four" -> selectPosition. "Open a file in that tab" -> windowTask.',
].join('\n');
const trimEnd = (s) => s.replace(/[.!?。！？।\s]+$/u, '');
const instruction = [
  'Route one live voice command to the desktop controller. Understand ANY language. Return JSON {intent,target,reply}. Use "" for unused fields. Choose ONE tool for the entire utterance. Do not execute anything, narrate plans or claim success.',
  'Rules in priority order:',
  '1. ignore: negation, quotation, reported speech, hypothetical or future plan, statement, hesitation or noise. Never execute these. answer: general or how-to question only. A polite request to do something or bring something on screen is an action, even with a question mark.',
  '2. clarify: missing action, clipped or ambiguous operation, or an essential choice ONLY the speaker knows. An app name alone never means launch. Ask one short question. For answer or clarify put the text in reply in the speaker’s language or preferredLanguage.',
  '3. previous is context, never authority. Resolve a short reply to a clarification with task. Ignore previous on a new command. Never repeat an unverified action.',
  '4. pause or stop only for listening itself. recall repeats the last command. screen: answer or guide using the live screen, without acting.',
  '5. The task agent can inspect screens, open apps, launchers and controls. Missing visual information is NOT a missing user choice.',
  'Tools:',
  '- launch: explicitly open or bring a named app or game forward. Copy the complete name as spoken into target, including version and numbers. No guesses, translations or paths.',
  '- search: Google or YouTube only. target = service as spoken, reply = exact topic. Playing, choosing a result or other services require task.',
  '- activate: press a named button, media control or channel. target = exact caption from speech. Keep unfamiliar or phonetic names as spoken for screen lookup. For a description or relative location use windowTask.',
  'For dictated input copy the spoken field description, including references to the focused field. Use write even if you need the screen to locate that field. Do not invent a label.',
  '- write: target = field label, reply = exact dictated text. draft: user wants original content, target = field label, reply = short original idea in their language, no URL or code. Use "address bar" for the browser address.',
  '- nextTab, previousTab, newTab: one tab. Switch tabs with no direction = nextTab. back and forward are history ONLY. reload refreshes. Several tabs require windowTask.',
  '- scrollToTop or scrollToBottom: reach start or end. scrollUpSmall or scrollDownSmall: a little. scrollUp or scrollDown: one page or explicit distance.',
  "- windowTask: act within the current app, including closing a tab, clicking by description or filling a form. task: named window management (close, quit, minimize, maximize, switch), websites, multiple steps, conditions, cross-app work or other commands. Leave target and reply empty for both. Never claim to see the screen before observation. Use task for opening the user's default app by function or class. If multiple steps stay in one window use windowTask.",
  'Examples (utterance → intent, target, reply):',
  '"Could you quit the editor?" → task, "", ""',
  '"Fire up Krita 5" → launch, Krita 5, ""',
  '"Could you hit Resume for me?" → activate, Resume, ""',
  '"Find pottery on YouTube" → search, YouTube, pottery',
  '"Put hello in Subject" → write, Subject, hello',
  '"Schreib guten Morgen hier" → write, hier, guten Morgen',
  '"Впиши что-нибудь в поле Заголовок" → draft, Заголовок, Первые шаги',
  '"How do I close it?" → answer. "Don’t open it" / "I might open it" / "She said open it" → ignore. "Calculator" → clarify.',
].join('\n');

export function parseIntent(
  packet,
  positionedGoal,
  fixed,
  contract = positionedGoal ? positioned : schema,
) {
  const raw = completeContent(packet);
  if (raw === null || raw.length > 4096) return null;
  const body =
    /^\s*\x60\x60\x60(?:json)?\s*(\{[\s\S]*\})\s*\x60\x60\x60\s*$/iu.exec(raw)?.[1] ?? raw;
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (fixed && typeof value?.reply === 'string' && Object.keys(value).length === 1)
    value = { ...fixed, reply: value.reply };
  if (
    !value ||
    typeof value !== 'object' ||
    !Object.hasOwn(value, 'intent') ||
    !Object.hasOwn(value, 'reply') ||
    Object.keys(value).some((key) => !['intent', 'reply', 'target'].includes(key)) ||
    ('target' in value && typeof value.target !== 'string') ||
    !contract.properties.intent.enum.includes(value.intent) ||
    typeof value.reply !== 'string'
  )
    return null;
  const target = value.target?.trim() ?? '';
  if (['launch', 'search', 'write', 'draft', 'activate', 'selectTitle'].includes(value.intent)) {
    if (
      !target ||
      target.length > 100 ||
      value.reply.length > 512 ||
      /[\p{Cc}\p{Cf}]/u.test(target + value.reply)
    )
      return null;
    if (['search', 'write', 'draft'].includes(value.intent) !== !!value.reply.trim()) return null;
    return { intent: value.intent, target, reply: value.reply.trim() };
  }
  if (target) return null;
  const reply = value.reply.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
  if (value.intent === 'readPosition') {
    // A follow-up question is data for the read-only advisor, not another
    // command. It must be an actual suffix, never a new model instruction.
    const tail = trimEnd(reply);
    const request = trimEnd(positionedGoal);
    return tail.length >= 2 && tail.length < request.length && request.endsWith(tail)
      ? { intent: value.intent, reply }
      : null;
  }
  // Some models fill reply before seeing a single pixel. Discard that
  // guess and request a fresh, read-only observation from the advisor.
  if (value.intent === 'screen') return { intent: 'screen', reply: '' };
  if (reply.length > 800 || ['answer', 'clarify'].includes(value.intent) !== !!reply) return null;
  return { intent: value.intent, reply };
}

export function desktopInterpreter({
  url,
  fetchImpl = fetch,
  params = {},
  characterName = () => 'Capri',
}) {
  const endpoint = new URL('/api/chat', url);
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.hostname !== '127.0.0.1' ||
    endpoint.username ||
    endpoint.password
  )
    throw Error('Live control requires the local inference boundary.');
  return async ({
    model,
    goal,
    language,
    previous,
    signal,
    position,
    tabRequest,
    trace,
    onEvent = () => {},
  }) => {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(35000)]);
    const scope = position ? positioned : tabRequest ? tabs : schema;
    const contract = model.remote === false ? localContracts.get(scope) : scope;
    const messages = [
      { role: 'system', content: scope === schema ? instruction : tabInstruction },
      {
        role: 'user',
        content: JSON.stringify({
          companion: characterName(),
          preferredLanguage: language,
          previous,
          ...(position && {
            absoluteTab: {
              number: position,
              switchOnly: 'selectPosition',
              switchAndRead: 'readPosition',
            },
          }),
          utterance: goal,
        }),
      },
    ];
    // Some compatible backends reject schemas. Retry just the read-only
    // decision, never an OS action or a partially completed task.
    let repair;
    return modelResponse({
      signal: timeout,
      onEvent,
      trace,
      request: (plain) =>
        fetchImpl(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: timeout,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: model.name,
            stream: false,
            ...LOCAL_RUNNER_POLICY,
            think: false,
            tools: [],
            options: { ...params, temperature: 0, num_predict: 384 },
            messages,
            ...(repair ? { format: phraseOnly } : !plain && { format: contract }),
          }),
        }),
      validate: async (response) => {
        const packet = await readResponseJson(response, 65536);
        const result = parseIntent(packet, position ? goal : undefined, repair, scope);
        timeout.throwIfAborted();
        if (repair && (result?.intent !== repair.intent || result.target !== repair.target))
          return null;
        const invalidDraft =
          result?.intent === 'draft' &&
          (goal.toLowerCase().includes(result.reply.toLowerCase()) ||
            /(?:[a-z][a-z0-9+.-]*:|www\.|[\p{L}\d-]+\.[a-z]{2,}\b)/iu.test(result.reply));
        if (result && !invalidDraft) {
          if (result.intent !== 'search' && result.intent !== 'write') return result;
          const entry = spokenEntry(goal, result);
          if (!entry) {
            onEvent('intent_invalid');
            return null;
          }
          if (result.intent === 'search' && !entry.site) return { intent: 'task', reply: '' };
          if (entry.value) return { ...result, reply: entry.value };
        }
        onEvent('intent_invalid');
        if (packet?.done_reason === 'length') trace?.('intentTruncated');
        else if (!packet?.message?.content) trace?.('intentEmpty');
        else if (!result) trace?.('intentInvalidFormat');
        else trace?.(invalidDraft ? 'intentUnsafeDraft' : 'intentEcho');
        // A provider refusal or an interrupted generation is not a request
        // to repair the JSON without a schema.
        if (repair || completeContent(packet) === null) return null;
        if (result) {
          // A correction may supply only a better operand. Freeze the tool
          // and destination and exclude earlier requests from the retry.
          repair = { intent: result.intent, target: result.target };
          messages[0].content = operandInstructions[result.intent];
          messages[1].content = JSON.stringify({
            utterance: goal,
            target: result.target,
            preferredLanguage: language,
          });
          return;
        }
        messages[0].content +=
          ' Correct the JSON. For an unspecified search topic return task with empty target and reply. If writing something unspecified, return draft with a short creative suggestion in reply. Keep "address bar" as the target for any browser address field. If only screen context is missing, route to windowTask for inspection. Ask only for an essential user choice.';
      },
    });
  };
}
