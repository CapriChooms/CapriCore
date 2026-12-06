// SPDX-License-Identifier: GPL-3.0-only
import { standaloneCalculation } from './task-route.mjs';

const routes = [
  [
    'capri.timers',
    /\b(?:what(?:['’]s|\s+is)?\s+the\s+(?:time|date)|what\s+time\s+is\s+it|current\s+(?:time|date)|time\s+(?:is\s+it\s+)?now|what\s+day\s+is\s+(?:it|today)|today['’]s\s+date|timer|stopwatch|remind(?:er)?|alarm)\b|который\s+час|сколько\s+(?:сейчас\s+)?времени|какое\s+сегодня\s+число|таймер|секундомер|напомни|будильник/iu,
  ],
  [
    'capri.applications',
    /\b(?:open|launch|start|close|quit)\s+(?:the\s+|my\s+)?(?:notepad|calculator|text\s+editor|app|application|program)\b|(?:открой|запусти|закрой)\s+(?:блокнот|калькулятор|приложение|программу)/iu,
  ],
  [
    'capri.calculator',
    /\b(?:calculate|compute|calculator)\b|\d\s*(?:[-+*/^×÷%]|\b(?:times|plus|minus|divided\s+by|multiplied\s+by|to\s+the\s+power\s+of)\b)\s*\d|калькулятор|посчитай|вычисли/iu,
  ],
  [
    'capri.files',
    /\b(?:list|read|open|find|show|search|look\s+(?:for|in))\b.{0,60}\b(?:files?|folders?|director(?:y|ies)|[\w-]+\.(?:md|txt|pdf|docx?|csv|json))\b|(?:покажи|найди|открой|прочитай).{0,60}(?:файл|папк)/iu,
  ],
  ['capri.youtube-music', /\b(?:you\s*tube\s+music|yt\s*music)\b|ютуб[ -]?(?:музыка|мьюзик)/iu],
];

const explicitWeb =
  /\b(?:search|look\s+(?:it\s+)?up|check)\s+(?:on\s+)?(?:the\s+)?(?:web|internet|online)\b|\b(?:google|web\s+search)\b|в\s+интернете|поищи\s+в\s+сети/iu;

/**
 * The enabled local skill a message is plainly addressed to, or null. Internet
 * mode prefers the web for open questions, but it must not turn a request for
 * the time, a timer, a calculation, an application, a file or the music player
 * into a web search. An explicit request to search the web still searches.
 */
export function localSkillRequest(text, activeSkills) {
  if (typeof text !== 'string' || !(activeSkills instanceof Set)) return null;
  const value = text.normalize('NFKC');
  if (explicitWeb.test(value)) return null;
  if (activeSkills.has('capri.calculator') && standaloneCalculation(value))
    return 'capri.calculator';
  for (const [id, pattern] of routes) if (activeSkills.has(id) && pattern.test(value)) return id;
  return null;
}
