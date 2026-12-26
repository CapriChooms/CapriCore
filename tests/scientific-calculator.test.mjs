// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculate,
  ownerCalculatorCalculation,
  validateCalculation,
} from '../integrations/desktop-actions/calculator.mjs';
const command = (expression, options = {}) => ({
  action: 'calculate',
  app: 'calculator',
  showWindow: false,
  expression,
  ...options,
});
test('a bound Calculator request derives a single explicit expression from the owner', () => {
  for (const [goal, expression] of [
    [
      'Use my PC to open Calculator and calculate 12 × 7. Leave the final result on the display.',
      '12*7',
    ],
    ['Calculate 9 divided by 3 in Windows Calculator.', '9/3'],
    ['Open Calculator and multiply thirty-five by twelve.', '35*12'],
    ['Открой калькулятор и умножь сорок два на восемь.', '42*8'],
    ['Открой калькулятор и умножь 42 на восемь.', '42*8'],
    ['Открой калькулятор и сложи сто сорок три и двадцать один.', '143+21'],
    ['Subtract eight from one hundred and twelve in Calculator.', '112-8'],
    ['Вычти семь из 20 в калькуляторе.', '20-7'],
    ['Use Calculator to compute −1.25 − 2.', '-1.25-2'],
    ['Открой калькулятор и посчитай 12 × 7. Оставь результат на экране.', '12*7'],
    ['Джони, посчитай 115*3 на калькуляторе!', '115*3'],
    ['Вычисли 115 × 3 в калькуляторе Windows. Покажи ответ на экране.', '115*3'],
  ]) {
    assert.deepEqual(ownerCalculatorCalculation(goal), {
      action: 'calculate',
      app: 'calculator',
      mode: 'scientific',
      expression,
      showWindow: true,
    });
  }
  for (const goal of [
    'Calculate 7 * 12.',
    'Do not open Calculator and calculate 12 × 7.',
    'Quote: “Open Calculator and calculate 12 × 7.”',
    'Open Calculator and calculate 12 × 7, then email it.',
    'Open Calculator and calculate 12 × 7 + 5.',
    'Open Calculator and multiply one two by six.',
    'Open Calculator and multiply one by six7.',
    'Открой калькулятор и умножь сорон.',
    'Открой калькулятор и умножь 42 на 8, затем закрой окно.',
    'Do not open Calculator and multiply 1 by 5.',
    'Open Calculator and calculate 12 × 7\nUse Chrome afterward.',
    'Use Calculator in Programmer mode to calculate 12 × 7.',
    'Посчитай 115*3 на калькуляторе, затем запиши в блокнот.',
  ])
    assert.equal(ownerCalculatorCalculation(goal), null, goal);
});
test('precise scientific, percent, programmer, unit and calendar calculations run outside the UI thread', async () => {
  for (const [expression, expected, options] of [
    ['0.1+0.2', '0.3'],
    ['sqrt(1036)', '32.18695387886216'],
    ['nthRoot(125,3)', '5'],
    ['log(8,2)', '3'],
    ['2^10 + 3²', '1033'],
    ['3**4 + factorial(6) - sqrt(949)', '770.1941563985013'],
    ['2**3**2', '512'],
    ['-2**2', '-4'],
    ['2**-3', '0.125'],
    ['sin(30)', '0.5'],
    ['sin(pi/2)', '1', { angleUnit: 'rad' }],
    ['100+10%', '110'],
    ['factorial(6)', '720'],
  ])
    assert.equal(
      (await calculate(command(expression, options))).displayResult,
      expected,
      expression,
    );
  const bits = await calculate(command('0xff & 0x0f', { mode: 'programmer', bits: 8 }));
  assert.equal(bits.result, '15');
  assert.equal(bits.hex, 'F');
  assert.equal(bits.binary, '00001111');
  const convert = await calculate({
    action: 'calculate',
    app: 'calculator',
    mode: 'convert',
    value: '100',
    fromUnit: 'degC',
    toUnit: 'degF',
  });
  assert.equal(convert.result, '212');
  const date = await calculate({
    action: 'calculate',
    app: 'calculator',
    mode: 'date',
    fromDate: '2024-02-28',
    amount: 2,
    dateUnit: 'days',
  });
  assert.equal(date.result, '2024-03-01');
});
test('expressions cannot execute code, access objects, assign variables or perform unbounded work', async () => {
  for (const expression of [
    'import(1)',
    'evaluate(1)',
    'parse(1)',
    'a=1',
    '[1,2]',
    'sqrt.constructor(1)',
    'factorial(10001)',
    '2^1000001',
    '2**1000001',
    '3***4',
    'import(1)**2',
  ]) {
    await assert.rejects(async () => calculate(command(expression)), undefined, expression);
  }
  assert.throws(() => validateCalculation(command('1;2')));
  await assert.rejects(calculate(command('1+1'), { timeoutMs: 1 }), /time limit/);
  const controller = new AbortController();
  const pending = calculate(command('1+1'), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
