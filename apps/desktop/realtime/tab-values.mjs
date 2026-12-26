// SPDX-License-Identifier: GPL-3.0-only
import { measuredColumn, orderedRows } from './measurements.mjs';
export function tabComparison(pages, { operation, subject }, goal) {
  if (pages.length < 2) return null;
  const column = measuredColumn(pages, subject, goal);
  if (!column) return null;
  const display = (value) => column.label.replace('[?]', value);
  if (operation === 'sum') {
    if (column.label.includes('%')) return null;
    const sum = column.items.reduce((a, b) => a + b.units, 0);
    return { text: 'Σ ' + display(String(sum / 100).replace('.', column.separator ?? '.')) };
  }
  const rows = orderedRows(column, operation);
  if (!rows.length) return null;
  const text = rows
    .map(({ page, value }) => (page.title || '#' + page.index) + ' — ' + display(value))
    .join(' · ');
  return text.length <= 640 ? { text } : null;
}

// Deliberately omit the pages in this call. Otherwise a small model can
// choose the closest *available* number even when the owner asked for a
// completely absent property. No calculated number comes from the model.
const querySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['operation', 'subject'],
  properties: {
    operation: { type: 'string', enum: ['lookup', 'compare', 'max', 'min', 'sum'] },
    subject: { type: 'string' },
  },
};
const instruction =
  'Convert the user\'s question to a query, never answer it. Return JSON with an operation and subject. Use compare for listing, ordering or comparing measurements separately. Use max or min to select the greatest or least (больше всего, меньше всего), sum for the total or how many in all across ALL items together. For these use the shortest English noun naming exactly what is being measured. Use lookup for a specific item by name, or if there is no one clear measured quantity.\n"List weights on each tab" => {"operation":"compare","subject":"weight"}\n"Сравни остатки на всех вкладках" => {"operation":"compare","subject":"stock"}\n"Which has the most likes?" => {"operation":"max","subject":"likes"}\n"How much is it for Bob?" => {"operation":"lookup","subject":""}\n"Найди вкладку с отчетом за март" => {"operation":"lookup","subject":""}\n"What\'s the combined price?" => {"operation":"sum","subject":"price"}\n"Где меньше всего свободного места?" => {"operation":"min","subject":"space"}\n"How many items are there across the stores?" => {"operation":"sum","subject":"items"}';
export async function tableQuery(complete, { goal, signal, selected }) {
  return complete({
    name: 'table',
    schema: querySchema,
    signal,
    selected,
    messages: [
      { role: 'system', content: instruction },
      { role: 'user', content: JSON.stringify({ question: goal }) },
    ],
  });
}
