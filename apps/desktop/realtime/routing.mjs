// SPDX-License-Identifier: GPL-3.0-only
import {
  ownerCalculatorCalculation,
  spokenArithmetic,
} from '../../../integrations/desktop-actions/calculator.mjs';
import { standaloneCalculationRequest } from '../task-route.mjs';
import { sectionDestination } from '../computer-mode-request.mjs';
import {
  desktopDestination,
  desktopTarget,
  missingAppAction,
  namedDestination,
  spokenRequest,
} from './desktop.mjs';
import { actionSeparator, clauses, connectors, maskLiterals } from './sequence.mjs';
import { action, requestText } from '../renderer/computer-command.mjs';
import {
  commandBody,
  commandStructure,
  guidanceRequest,
  isRealtimeStop,
  isTaskCancel,
  isTextUndo,
  sessionCommand,
} from './commands.mjs';
import {
  maxNavigationSteps,
  mentionsTab,
  navigationPlan,
  navigationIntent,
  resolveNavigation,
  tabPosition,
} from './navigation.mjs';
import { editable, formPlan } from './forms.mjs';
import { isScreenReading } from './reading.mjs';
import { conditional } from './conditions.mjs';
import { conditionalSwitch, pressedLabel } from './control-request.mjs';
import { surveyRequest } from './tab-survey.mjs';
import { instructionOutsideOperands, modelAction, searchService } from './model-actions.mjs';
import { windowRequest } from './window-command.mjs';
import { unquote } from './literals.mjs';

const negative =
  /(?:^|[,.;!?]\s*|\s+(?:but|and|но|и|а|pero|mais|aber)\s+)(?:(?:please|пожалуйста)[,\s]+)?(?:(?:actually|really|сейчас|только) )?(?:do not|don['’]?t|never|не(?: надо| нужно| стоит)?(?! мог(?:ла|ли)? бы)|ничего не|не трогай|no (?:hagas|abras|cambies)|n['’]ouvre pas|nicht öffnen)(?=\s|[.!?,]|$)/iu;
const explanation =
  /^(?:how (?:do i|would i|can i|could i|to)|what (?:does|if|would happen)|(?:explain|tell me|do you know) how|как (?:мне|я могу|бы я мог(?:ла)?|сказать|открыть|перейти|переключить|сделать)|что (?:если|означает|значит)|объясни как|cómo (?:puedo|se)|comment (?:faire|puis-je)|wie kann ich)(?:\s|$)/iu;
// Indirect refusals can contain a perfectly valid command and app name.
// Evaluate the masked request so that quoted captions remain literal.
const denial =
  /(?:^|[\s,])(?:i (?:do not|don['’]?t|never|did not|didn['’]?t)|(?:nobody|no one) (?:asked|told)|(?:i (?:asked|told) you |(?:please )?)not to|(?:я|мы|ты|вы|мне|нам|никто|просил[аи]?|сказал[аи]?) не)(?=\s|$)|^not\s/iu;
// A final retraction cancels the preceding instruction, even when a
// classifier recognizes the instruction and misses the change of mind.
const retracted =
  /(?:^|[\s,])(?:i(?:'ve| have)? changed my mind|never ?mind|forget (?:it|that)|я передумал[аи]?|отбой|не надо)[.!?…\s]*$/iu;
const routingText = (goal) => commandStructure(maskLiterals(requestText(goal)));
// An explicit "nothing else" sets an upper bound. Only a complete, purely
// navigational prefix may run under it. A denial of the action itself, an
// unknown suffix or a request that could write must never enter the planner.
const limitFurtherAction =
  /(?:[,.;]\s*|\s+(?:and|but|и|но)\s+)(?:(?:and|but|и|но)\s+)?(?:(?:(?:do not|don['’]t) (?:do|touch|change) anything|nothing) else|(?:(?:больше )?ничего(?: больше)? не (?:делай|трогай|меняй)|ничего больше))[.!?]*$/iu;
function limitedNavigation(goal, request) {
  const end = limitFurtherAction.exec(request);
  if (!end) return null;
  const prefix = goal.slice(0, end.index).trim();
  if (readOnlyRequest(prefix)) return null;
  const plan = navigationPlan(prefix, { includeSingle: true });
  return plan &&
    !plan.query &&
    plan.steps.every(({ kind }) =>
      ['nextTab', 'previousTab', 'tab', 'scroll', 'repeatScroll'].includes(kind),
    )
    ? plan
    : null;
}

function localAction(goal, request) {
  if (conditional.test(request)) return conditionalSwitch(goal) ?? formPlan(goal, request);
  return actionSeparator.test(request) ? formPlan(goal, request) : sessionCommand(goal);
}

// A location can precede the action with no conjunction (for example
// “in the third tab press …”). Parse the trailing operation through the
// existing form/control parser before permitting the switch.
function locatedOperation(goal) {
  const request = maskLiterals(goal);
  const scope =
    /^(?:in|on|within|в|на|en|sur|dans|im|na|no) (?:[\p{L}\d.-]+ ){0,3}(?:tab|вкладке|pestaña|onglet|aba)[ ,]+/iu.exec(
      request,
    );
  if (!scope) return;
  const index = tabPosition(scope[0].trim());
  const tail = goal.slice(scope[0].length);
  if (!index || !tail) return;
  const command = !guardedRequest(tail) && localAction(tail, maskLiterals(tail));
  if (!command || (!editable(command) && !['invoke', 'select', 'double'].includes(command.kind)))
    return { kind: 'task', withinWindow: true };
  return {
    kind: 'navigation',
    steps: [{ kind: 'tab', index }],
    follow: { goal: tail, command: { ...command, review: true } },
  };
}

// Compile the owner's terminal goal in full before the first navigation.
// A partial label, generated path, incomplete form or unsupported suffix
// never turns the prefix into a standalone action.
function afterNavigation(goal, request, { allowReview = false } = {}) {
  if (goal.length > 2048) return null;
  let count = 0;
  for (const join of request.matchAll(new RegExp(connectors.source, 'giu'))) {
    if (++count > maxNavigationSteps) return null;
    const prefix = goal.slice(0, join.index).trim();
    const plan = navigationPlan(prefix, { includeSingle: true });
    if (!plan || plan.query || plan.steps.some((step) => step.kind === 'condition')) continue;
    const tail = goal.slice(join.index + join[0].length).trim();
    const destination = desktopDestination(tail);
    if (!conditional.test(tail) && (destination || ownerCalculatorCalculation(tail)))
      return { ...plan, follow: { goal: tail, destination, desktop: true } };
    const command = localAction(tail, maskLiterals(tail));
    if (allowReview && ['invoke', 'double', 'select'].includes(command?.kind))
      return { ...plan, follow: { goal: tail, command: { ...command, review: true } } };
    if (command?.kind === 'form' || editable(command))
      return { ...plan, follow: { goal: tail, command } };
  }
  return null;
}

// A pause hint only. Use the same grammar as the actual turn, never a
// language-specific estimate of the number of words in an instruction.
export function shortEndpoint(text) {
  if (!text || text.length > 512 || /[\p{Cc}\p{Cf}]/u.test(text)) return false;
  const goal = spokenRequest(text);
  if (!goal || /[,;:…]$/u.test(goal)) return false;
  if (desktopDestination(goal)) return true;
  const cmd = desktopCommand(goal);
  if (!cmd || cmd.review || cmd.follow) return false;
  return [
    'stop',
    'pause',
    'resume',
    'haltScroll',
    'cancelTask',
    'undoText',
    'scroll',
    'repeatScroll',
    'nextTab',
    'previousTab',
    'newTab',
    'navigation',
    'survey',
    'screen',
  ].includes(cmd.kind);
}

function displayScope(goal) {
  const request = commandBody(spokenRequest(goal));
  const guide = guidanceRequest(request);
  if (!guide || actionSeparator.test(maskLiterals(request))) return null;
  return guide.presentation && searchService(guide.label) ? 'search' : 'guide';
}

export function desktopCommand(goal) {
  if (isRealtimeStop(goal)) return { kind: 'stop' };
  if (isTaskCancel(goal)) return { kind: 'cancelTask' };
  if (isTextUndo(goal)) return { kind: 'undoText' };
  const request = maskLiterals(goal);
  if (limitFurtherAction.test(request)) return limitedNavigation(goal, request);
  if (readOnlyRequest(request)) {
    const command = sessionCommand(goal);
    if (command?.kind === 'haltScroll') return command;
    // A read-only constraint may follow a request to read the page.
    // Send the whole request to the read-only path, including the constraint.
    const denied = negative.exec(request);
    const reading = denied?.index ? goal.slice(0, denied.index) : goal;
    return isScreenReading(reading) ? { kind: 'screen' } : null;
  }
  const plan = surveyRequest(goal) ?? navigationPlan(goal);
  if (plan) return plan;
  if (!conditional.test(request) && isScreenReading(goal)) return { kind: 'screen' };
  const command = afterNavigation(goal, request) ?? localAction(goal, request);
  return command?.kind === 'guide' && displayScope(goal) === 'search' ? null : command;
}
export function arithmeticQuestion(goal) {
  const expression = standaloneCalculationRequest(spokenArithmetic(goal));
  return expression && !expression.showWindow ? expression.expression : null;
}

// Do not compress a compounded or conditional request into a single
// shortcut on the strength of the model's first classification.
export function needsWholeTask(goal) {
  const text = routingText(goal);
  return (
    text.split(connectors).filter((value) => value.trim()).length > 1 || conditional.test(text)
  );
}

// Give explicit denials and how-to questions the same ceiling on every
// route, including the route chosen by an imperfect small local model.
export function readOnlyRequest(goal) {
  const text = routingText(goal);
  return (
    negative.test(text) ||
    denial.test(text) ||
    retracted.test(text) ||
    explanation.test(text) ||
    limitFurtherAction.test(text)
  );
}

// Fast paths may take the whole request only when there is no condition
// to verify. Quoted labels and dictated values are not predicates.
export function guardedRequest(goal) {
  return readOnlyRequest(goal) || conditional.test(maskLiterals(goal));
}

// Only a complete, explicitly scoped search. Feed the literal query back
// through the same provider/operand checks used for model decisions.
export function spokenSearch(goal) {
  const text = commandBody(spokenRequest(goal));
  if (text.length > 512 || guardedRequest(text) || tabRestricted(text)) return;
  // A recognizer can insert a pause immediately after the service.
  // Ignore only that boundary. Extra actions and conditions still need
  // the complete task, never an outbound search containing the next step.
  if (actionSeparator.test(maskLiterals(text))) return;
  if (/[;!?]|\.\s/u.test(maskLiterals(text))) return;
  // Require a preposition or an unambiguous search verb. A product name
  // such as "Google Chrome" by itself is not a query.
  const request = /^(?:search(?: for)?|find|look up|найди|поищи|ищи)\s+(.+)$/iu.exec(text)?.[1];
  const prefix = request
    ? (/^(?:on|in|via|using|на|в)\s+(\p{L}+)[,:，]?\s+(?:for\s+)?(.+)$/iu.exec(request) ??
      /^(\p{L}+)\s+for\s+(.+)$/iu.exec(request))
    : /^(google)\s+((?:the|a|an|how|what|when|where|why)\s+.+)$/iu.exec(text);
  const suffix = request && /^(.+?)\s+(?:on|in|via|using|на|в)\s+(\p{L}+)$/iu.exec(request);
  const target = prefix?.[1] ?? suffix?.[2];
  if (!target || !searchService(target)) return;
  const topic = prefix?.[2] ?? suffix[1];
  if (needsWholeTask(topic)) return;
  const reply = unquote(topic);
  if (!reply.trim()) return;
  const route = modelAction(text, { intent: 'search', target, reply });
  if (route.kind === 'destination') return route.destination;
}

// Keep app identity separate from the requested section. A later clause
// is neither part of the application name nor fulfilled by navigating.
export function liveSectionRequest(goal, withinWindow) {
  const target = desktopTarget(goal);
  if (!target || guardedRequest(goal)) return null;
  const parts = clauses(target.request);
  const first = parts.length > 1 ? desktopTarget(parts[0]) : target;
  const part = sectionDestination(first?.name);
  if (!part) return null;
  const { name, section, suffix } = part;
  const only = parts.length === 1 && !needsWholeTask(goal);
  return {
    section,
    only,
    // An ambiguous prefix can describe a page. An exact application
    // match in the desktop catalog still takes precedence.
    local: !name || (withinWindow && suffix && !namedDestination(name)),
    opening: name && {
      name,
      literalName: first.operand,
      section,
      sectionOnly: only,
      single: false,
    },
  };
}

// A trailing scope restriction is permission to do less. It never
// cancels a denial in the main request or authorizes another tab.
const confinement =
  /(?:[,.!;]\s*|\s+(?:but |но |и )?)(?:(?:please )?(?:do not|don['’]t) leave|without leaving|stay (?:on|in)|не (?:покидая|покидай)|оставайся (?:на|в)) (?:this |the current |эту |этой |текущую |текущей )(?:tab|вкладк[уе])[.!]*$/iu;
export function tabRestricted(goal) {
  const request = maskLiterals(spokenRequest(goal));
  const tail = confinement.exec(request);
  if (!tail?.index) return false;
  const task = request.slice(0, tail.index).trim();
  return !!task && !readOnlyRequest(task) && !conditional.test(task);
}

// When the user already specified both the operation and its scope, route
// the whole goal to the action model once. Do not execute a prefix or
// infer a missing operand. All target, step and review checks stay in place.
function explicitTask(goal) {
  const request = spokenRequest(goal);
  if (!action.test(request) || /[?？]/u.test(goal)) return null;
  if (tabRestricted(goal)) return { kind: 'task', withinWindow: true, lockTab: true };
  const masked = maskLiterals(request);
  if (readOnlyRequest(request) || conditional.test(masked) || !actionSeparator.test(masked))
    return null;
  const parts = clauses(request);
  if (
    parts.length > 1 &&
    desktopDestination(parts[0]) &&
    parts.slice(1).every((part) => action.test(part) && part.trim().includes(' '))
  )
    return { kind: 'task' };
  return null;
}

// The only bridge from a model classification to a desktop command. A model
// can select a route, never invent the operand, shortcut, URL or next task.
// No OS action has happened when this function returns.
export async function modelRoute({
  goal,
  previous,
  applications,
  interpret,
  valid,
  onEvent,
  onDecision,
  ...options
}) {
  const { signal } = options;
  signal.throwIfAborted();
  const display = displayScope(goal);
  if (display === 'guide') return valid() ? { kind: 'screen' } : null;
  const direct = !display && explicitTask(goal);
  if (direct) {
    if (!valid()) return null;
    onEvent('intent_task');
    return direct;
  }
  const fragment = () => {
    if (!valid()) return null;
    if (previous?.outcome === 'clarify') return { kind: 'task' };
    return { kind: 'notice', key: 'missingAction' };
  };
  if (!display && missingAppAction(goal, applications)) return fragment();
  const position = tabPosition(goal);
  const tabRequest = !display && mentionsTab(goal) && !conditional.test(maskLiterals(goal));
  const decision = await interpret({ goal, previous, position, tabRequest, onEvent, ...options });
  signal.throwIfAborted();
  if (!decision || !valid()) return null;
  onDecision?.(decision);
  const { intent, reply } = decision;
  onEvent(intent === 'ignore' ? 'ignored' : 'intent_' + intent);
  if (intent === 'launch' && !display && missingAppAction(goal, null, decision.target))
    return fragment();
  if (intent === 'recall') return { kind: 'recall' };
  if (['answer', 'clarify', 'ignore'].includes(intent)) return { kind: intent, reply };
  const compound =
    actionSeparator.test(routingText(goal)) ||
    needsWholeTask(instructionOutsideOperands(spokenRequest(goal), decision));
  if (display) {
    if (intent === 'screen') return { kind: 'screen' };
    const search =
      intent === 'search' && !compound && !guardedRequest(goal) && modelAction(goal, decision);
    return search?.kind === 'destination' ? search : { kind: 'notice', key: 'noAction' };
  }
  if (tabRestricted(goal)) {
    if (intent === 'screen') return { kind: 'screen' };
    return ['task', 'windowTask'].includes(intent)
      ? { kind: 'task', withinWindow: true, lockTab: true }
      : { kind: 'notice', key: 'noAction' };
  }
  if (readOnlyRequest(spokenRequest(goal))) {
    onEvent('intent_read_only');
    return { kind: 'notice', key: 'noAction' };
  }
  // An uncompiled condition must never degenerate into an unconditional
  // window command, shortcut or free-form click.
  if (intent !== 'screen' && conditional.test(maskLiterals(requestText(goal))))
    return { kind: 'notice', key: 'conditionUnknown' };
  // Session controls must be grounded in speech, never inferred from an
  // app name, a hesitation or a command to stop something else.
  if (['pause', 'stop'].includes(intent)) {
    const kind = sessionCommand(goal)?.kind;
    if (kind === 'pause' || kind === 'stop') return { kind };
    if (windowRequest(spokenRequest(goal))) return { kind: 'task', withinWindow: true };
    return { kind: 'ignore' };
  }
  if (intent !== 'screen' && windowRequest(spokenRequest(goal)))
    return { kind: 'task', withinWindow: true };
  if (intent === 'activate' && !actionSeparator.test(maskLiterals(goal))) {
    const caption = sessionCommand(spokenRequest(goal));
    if (
      caption?.kind === 'invoke' &&
      caption.role === 'Button' &&
      caption.label.toLowerCase() === decision.target?.toLowerCase()
    )
      return { ...caption, semantic: true, review: true };
  }
  if (position && !['screen', 'readPosition'].includes(intent)) {
    const interaction = locatedOperation(spokenRequest(goal));
    if (interaction) return interaction;
  }
  if (!position && !compound) {
    if (['nextTab', 'previousTab', 'newTab', 'reload', 'back', 'forward'].includes(intent)) {
      const label = pressedLabel(commandBody(spokenRequest(goal)));
      if (label) return modelAction(goal, { intent: 'activate', target: label });
    }
    if ((intent === 'back' || intent === 'forward') && mentionsTab(goal))
      return { kind: 'task', withinWindow: true };
    if (intent === 'selectTitle' && !tabRequest) return { kind: 'notice', key: 'noAction' };
    const operation = modelAction(goal, decision);
    if (operation) return operation;
  }
  if (position && ((!compound && intent === 'selectPosition') || intent === 'readPosition'))
    return {
      kind: 'navigation',
      steps: [{ kind: 'tab', index: position }],
      query: intent === 'readPosition' ? reply : undefined,
    };
  if (
    intent === 'task' ||
    intent === 'windowTask' ||
    (intent !== 'screen' && needsWholeTask(goal))
  ) {
    // Keep an explicit browser prefix separate from a page action. Only a
    // fresh, exact UI control and the owner's confirmation can finish it.
    const text = spokenRequest(goal);
    const interaction = afterNavigation(text, maskLiterals(text), { allowReview: true });
    if (interaction?.follow?.command?.review) return interaction;
    const plan = await resolveNavigation(goal, (part) =>
      interpret({ goal: part, onEvent, ...options }),
    );
    signal.throwIfAborted();
    return plan ?? { kind: 'task', ...(intent === 'windowTask' && { withinWindow: true }) };
  }
  const step = position && intent !== 'screen' ? null : navigationIntent(goal, intent);
  if (!step) {
    onEvent('direction_unclear');
    return { kind: 'notice', key: 'unclearDirection' };
  }
  if (step.kind.endsWith('Tab') && step.kind !== intent) onEvent('tab_direction_corrected');
  return step;
}
