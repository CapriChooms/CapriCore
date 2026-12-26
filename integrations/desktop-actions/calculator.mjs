// SPDX-License-Identifier: GPL-3.0-only
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeCardinals } from './spoken-numbers.mjs';

const calculatorNumber = String.raw`[-−]?\d{1,9}(?:\.\d{1,6})?`;
const calculatorOperator = String.raw`(?:[+−*/×÷-]|times|plus|minus|divided by|multiplied by|плюс|минус|умножить на|разделить на|делить на)`;
const calculatorExpression = `(${calculatorNumber})\\s*(${calculatorOperator})\\s*(${calculatorNumber})`;
const calculatorApp = String.raw`(?:the\s+)?(?:Windows\s+)?Calculator`;
const calculatorRequest = String.raw`(?:please\s+|(?:can|could|would) you\s+)?(?:(?:use (?:my|the) (?:PC|computer)(?: to)?[,:]?\s+))?`;
const calculatorSuffix = String.raw`(?:[.,;]?\s*(?:and\s+)?(?:leave|show|keep)\s+(?:the\s+)?(?:final\s+)?(?:result|answer)\s+(?:visible|(?:on|in)\s+(?:the\s+)?(?:display|window|app)))?[.!?]?`;
const russianCalculatorRequest = String.raw`(?:(?:капри|джон+и(?:\s+сильверхенд)?)[,.!\s:]+)?(?:пожалуйста[,\s]+)?(?:(?:используй|воспользуйся) (?:моим|мой) (?:ПК|компьютером|компьютер)[,.]?\s+)?`;
const russianCalculatorAction = String.raw`(?:вычисли|посчитай|рассчитай)`;
const russianCalculatorSuffix = String.raw`(?:[.,;]?\s*(?:и\s+)?(?:оставь|покажи)\s+(?:результат|ответ)\s+на\s+экране)?[.!?]?`;
const calculatorRequests = [
  new RegExp(
    `^${calculatorRequest}(?:(?:open|launch)\\s+${calculatorApp}\\s+and\\s+|use\\s+${calculatorApp}\\s+to\\s+)(?:calculate|compute|work out)\\s+${calculatorExpression}${calculatorSuffix}$`,
    'iu',
  ),
  new RegExp(
    `^${calculatorRequest}(?:calculate|compute|work out)\\s+${calculatorExpression}\\s+(?:in|with|using)\\s+${calculatorApp}${calculatorSuffix}$`,
    'iu',
  ),
  new RegExp(
    String.raw`^${russianCalculatorRequest}(?:открой|запусти) калькулятор(?: Windows)? и ${russianCalculatorAction}\s+${calculatorExpression}${russianCalculatorSuffix}$`,
    'iu',
  ),
  new RegExp(
    String.raw`^${russianCalculatorRequest}${russianCalculatorAction}\s+${calculatorExpression}\s+(?:в|на)\s+калькуляторе(?:\s+Windows)?${russianCalculatorSuffix}$`,
    'iu',
  ),
];
const calculatorOperatorAliases = {
  '\u2212': '-',
  '×': '*',
  '÷': '/',
  times: '*',
  plus: '+',
  minus: '-',
  'divided by': '/',
  'divisé par': '/',
  'dividido por': '/',
  'geteilt durch': '/',
  'multiplied by': '*',
  плюс: '+',
  минус: '-',
  'умножить на': '*',
  'разделить на': '/',
  'делить на': '/',
};

// Transform only the arithmetic clause. The enclosing request must still
// explicitly name Calculator and match in full, including its ending.
const arithmeticVerbs = [
  ['multiply', 'by', '*'],
  ['divide', 'by', '/'],
  ['add', 'to', '+'],
  ['subtract', 'from', '-', true],
  ['умножь', 'на', '*'],
  ['раздели', 'на', '/'],
  ['подели', 'на', '/'],
  ['сложи', 'и', '+'],
  ['вычти', 'из', '-', true],
].map(([verb, separator, operator, reverse]) => ({
  pattern: new RegExp(
    '(^|\\s)' +
      verb +
      '\\s+(' +
      calculatorNumber +
      ')\\s+' +
      separator +
      '\\s+(' +
      calculatorNumber +
      ')',
    'iu',
  ),
  prefix: /[а-я]/u.test(verb) ? 'посчитай ' : 'calculate ',
  operator,
  reverse,
}));
function arithmeticClause(goal) {
  for (const { pattern, prefix, operator, reverse } of arithmeticVerbs) {
    const match = pattern.exec(goal);
    if (!match) continue;
    const [, space, a, b] = match;
    return goal.replace(pattern, space + prefix + (reverse ? b : a) + operator + (reverse ? a : b));
  }
  return goal;
}

// Normalize only the owner's math question. The scientific-expression
// validator still has to accept the entire result before evaluation.
export function spokenArithmetic(goal) {
  if (typeof goal !== 'string' || goal.length > 280) return '';
  return arithmeticClause(normalizeCardinals(goal.trim().toLowerCase()))
    .replace(
      /^(?:what(?:'s| is) (?:the )?|how much is |сколько (?:будет|получится) |чему (?:равно|равняется) |¿?cuánto es |combien (?:font|fait) |wie viel ist |quanto é )/iu,
      '',
    )
    .replace(/^(?:difference between|разность чисел) (\d+) (?:and|и) (\d+)(?:[.!?])?$/iu, '$1-$2')
    .replace(
      /(?<=\d)\s+(times|plus|minus|divided by|multiplied by|плюс|минус|умножить на|разделить на|делить на|por|fois|mal|divisé par|dividido por|geteilt durch|x|х)\s+(?=[-−]?\d)/giu,
      (_match, word) => calculatorOperatorAliases[word] ?? '*',
    );
}

/** Match an explicit, standalone owner request for elementary arithmetic in Calculator. */
export function ownerCalculatorCalculation(goal) {
  if (typeof goal !== 'string' || goal.length > 500 || /[\r\n]/u.test(goal)) return null;
  const text = arithmeticClause(normalizeCardinals(goal.trim()));
  const parsed = calculatorRequests.map((pattern) => pattern.exec(text)).find(Boolean);
  if (!parsed) return null;
  const [, left, operator, right] = parsed;
  return {
    action: 'calculate',
    app: 'calculator',
    mode: 'scientific',
    showWindow: true,
    expression:
      left.replace('−', '-') +
      (calculatorOperatorAliases[operator.toLowerCase()] ?? operator) +
      right.replace('−', '-'),
  };
}

export const CALCULATOR_PROPERTIES = {
  mode: { type: 'string', enum: ['scientific', 'programmer', 'convert', 'date'] },
  angleUnit: {
    type: 'string',
    enum: ['deg', 'rad', 'grad'],
    description: 'Trigonometric angle unit. Default degrees, as in Windows Calculator.',
  },
  bits: { type: 'integer', enum: [8, 16, 32, 64] },
  value: { type: 'string', maxLength: 120 },
  fromUnit: { type: 'string', maxLength: 64 },
  toUnit: { type: 'string', maxLength: 64 },
  fromDate: { type: 'string', maxLength: 10 },
  toDate: { type: 'string', maxLength: 10 },
  amount: { type: 'integer', minimum: -1000000, maximum: 1000000 },
  dateUnit: { type: 'string', enum: ['days', 'months', 'years'] },
  showWindow: {
    type: 'boolean',
    description:
      'Show the expression and result in Windows Calculator when the owner requests it and the app supports the calculation.',
  },
};
export function validateCalculation(command) {
  const mode = command.mode ?? 'scientific';
  if (!['scientific', 'programmer', 'convert', 'date'].includes(mode))
    throw Error('Unknown calculator mode.');
  const allowed = new Set([
    'action',
    'app',
    'mode',
    'showWindow',
    ...{
      scientific: ['expression', 'angleUnit'],
      programmer: ['expression', 'bits'],
      convert: ['value', 'fromUnit', 'toUnit'],
      date: ['fromDate', 'toDate', 'amount', 'dateUnit'],
    }[mode],
  ]);
  if (
    Object.keys(command).some((key) => !allowed.has(key)) ||
    command.app !== 'calculator' ||
    (command.showWindow !== undefined && typeof command.showWindow !== 'boolean')
  )
    throw Error('Invalid calculator arguments for this mode.');
  if (
    ['scientific', 'programmer'].includes(mode) &&
    (typeof command.expression !== 'string' ||
      !command.expression.trim() ||
      command.expression.length > 1200 ||
      /[^\p{L}\p{N} +*/^%!().,\-×÷π²³&|~<>]/u.test(command.expression))
  )
    throw Error('Use a numeric expression of at most 1200 characters.');
  if (command.angleUnit !== undefined && !['deg', 'rad', 'grad'].includes(command.angleUnit))
    throw Error('Choose degrees, radians or gradians.');
  if (command.bits !== undefined && ![8, 16, 32, 64].includes(command.bits))
    throw Error('Choose an 8, 16, 32 or 64 bit word.');
  if (
    mode === 'convert' &&
    ['value', 'fromUnit', 'toUnit'].some(
      (key) =>
        typeof command[key] !== 'string' ||
        !command[key].trim() ||
        command[key].length > (key === 'value' ? 120 : 64),
    )
  )
    throw Error('Supply a value and both units.');
  if (
    mode === 'date' &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(command.fromDate ?? '') ||
      (command.toDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(command.toDate)) ||
      (command.toDate === undefined &&
        (!Number.isSafeInteger(command.amount) ||
          Math.abs(command.amount) > 1000000 ||
          !['days', 'months', 'years'].includes(command.dateUnit))) ||
      (command.toDate !== undefined &&
        (command.amount !== undefined || command.dateUnit !== undefined)))
  )
    throw Error('Use ISO dates and either an end date or a bounded date offset.');
  return { ...command, mode };
}
/** No filesystem/network capability is exposed to expressions. Heavy work cannot block Electron. */
export function calculate(
  command,
  { signal, timeoutMs = 5000, root, withNativeInput = false } = {},
) {
  const value = validateCalculation(command);
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const workerFile = root
      ? pathToFileURL(path.join(root, 'integrations/desktop-actions/math-worker.mjs'))
      : new URL('./math-worker.mjs', import.meta.url);
    const worker = new Worker(workerFile, {
      workerData: { ...value, withNativeInput },
      execArgv: [],
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      void worker.terminate();
      error ? reject(error) : resolve(result);
    };
    const abort = () => finish(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
    const timer = setTimeout(
      () => finish(Error('Calculation exceeded its time limit. Use a smaller expression.')),
      timeoutMs,
    );
    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', (reply) =>
      reply.ok ? finish(null, reply) : finish(Error(reply.error)),
    );
    worker.once('error', () => finish(Error('The calculation worker could not finish.')));
    worker.once('exit', () => {
      if (!settled) finish(Error('The calculation worker stopped before returning a result.'));
    });
  });
}
