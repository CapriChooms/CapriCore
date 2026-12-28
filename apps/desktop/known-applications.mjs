// SPDX-License-Identifier: GPL-3.0-only

// Ordered aliases for stock applications. Do not silently substitute a
// different program when an exact name has multiple matches.
export const calculatorNames = Object.freeze(['Calculator', 'Калькулятор', 'calc']);
// Canonical lookup names supported by the native catalog before the
// first discovery. These hints never supply a path or grant access.
export const nativeAppNames = Object.freeze([
  'Steam',
  'Discord',
  'Spotify',
  'Resolve',
  'Task Manager',
]);

// Launch aliases are exact, finite sets. Index them once for both direct
// requests and grounding translated names in the owner's utterance.
const applicationsByName = new Map();
for (const [aliases, queries] of [
  [
    ['google chrome', 'гугл хром', 'chrome', 'хром'],
    ['Google Chrome', 'chrome'],
  ],
  [
    ['telegram', 'телеграм', 'телеграмм'],
    ['Telegram', 'Telegram Desktop'],
  ],
  [['steam', 'стим'], ['Steam']],
  [['discord', 'дискорд'], ['Discord']],
  [
    [
      'task manager',
      'taskmgr',
      'диспетчер задач',
      'gestionnaire des tâches',
      'administrador de tareas',
      'gerenciador de tarefas',
      'gestione attività',
      'task-manager',
    ],
    ['Task Manager', 'Taskmgr'],
  ],
  [
    ['microsoft edge', 'edge', 'эдж'],
    ['Microsoft Edge', 'msedge'],
  ],
  [['mozilla firefox', 'firefox', 'фаерфокс'], ['Firefox']],
  [['calculator', 'калькулятор', 'calculadora', 'calculatrice', 'taschenrechner'], calculatorNames],
  [
    ['notepad', 'блокнот'],
    ['Notepad', 'Блокнот'],
  ],
  [
    ['outlook', 'аутлук'],
    ['Outlook', 'Microsoft Outlook'],
  ],
  [['mozilla thunderbird', 'thunderbird'], ['Thunderbird']],
]) {
  const app = Object.freeze({ aliases: Object.freeze(aliases), queries: Object.freeze(queries) });
  for (const alias of aliases) applicationsByName.set(alias, app);
}
export function knownApplication(name) {
  return typeof name === 'string' ? applicationsByName.get(name.trim().toLowerCase()) : undefined;
}

export async function resolveApplicationNames(applications, names, signal) {
  for (const name of names) {
    signal.throwIfAborted();
    const matches = await applications.findApplications(name, signal, { exact: true });
    signal.throwIfAborted();
    if (matches.length) return matches;
  }
  return [];
}
