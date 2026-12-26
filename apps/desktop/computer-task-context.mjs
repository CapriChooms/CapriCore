// SPDX-License-Identifier: GPL-3.0-only
import { computerTaskCommand, computerModeRequest } from './computer-mode-request.mjs';
import { privateWebSearchInput } from './web-search-tool.mjs';
import { webSources } from './web-sources.mjs';

// A search and a subsequent clarification can span two completed desktop turns.
// Never skip a broken pair to recover an older task, or copy a model's reply into
// the owner command. Read the snapshot from before the current turn was inserted.
function recentPair(history, end, now) {
  const reply = history[end - 1];
  const owner = history[end - 2];
  const age = now - Date.parse(owner?.createdAt);
  if (
    owner?.role !== 'user' ||
    reply?.role !== 'assistant' ||
    !owner.turnId ||
    owner.turnId !== reply.turnId ||
    [owner, reply].some(
      (row) =>
        row.status !== 'complete' ||
        row.attachments?.length ||
        (row.source && row.source !== 'desktop'),
    ) ||
    !(age >= 0 && age <= 600_000) ||
    !owner.text?.trim() ||
    owner.text.length > 800 ||
    computerModeRequest(owner.text)?.run === false
  )
    return;
  return { goal: owner.text, reply };
}

function references(pair) {
  if (!pair || pair.reply.computerTask || privateWebSearchInput(pair.goal)) return;
  // Keep the original display positions even when a result cannot be opened.
  const results = webSources(pair.reply.webSources).map(({ title, url }) => ({
    title,
    url: url.startsWith('https://') && url.length <= 320 ? url : null,
  }));
  return {
    goal: pair.goal,
    ...(results.some((item) => item.url) && { untrustedResults: results }),
  };
}

export function desktopHistory(history, now = Date.now()) {
  const last = recentPair(history, history.length, now);
  if (!last) return {};
  const { goal, reply } = last;
  const receipt = reply.computerTask;
  if (!receipt) return { reference: references(last) };
  if (receipt.status === 'cancelled') return {};
  const task = { goal, status: receipt.status };
  if (receipt.status !== 'needs_user' || !receipt.clarification || !reply.text?.trim())
    return { task };
  const earlier = references(recentPair(history, history.length - 2, now));
  return {
    task,
    pending: {
      ...task,
      clarificationQuestion: reply.text.slice(0, 400),
      ...(earlier && {
        earlierOwnerMessage: earlier.goal,
        untrustedResults: earlier.untrustedResults,
      }),
    },
  };
}

// Bind only a reference in an owner navigation request. History and model output
// cannot supply a new URL, overrule an offline request or replace a named app.
export function referencedDestination(goal, context) {
  if (!Number.isInteger(context?.resultIndex) || context.resultIndex < 1) return;
  if (
    context.clarificationQuestion &&
    (!context.goal || !/^[\p{L}\p{N}\p{M} @_.+#'-]{1,120}$/u.test(goal))
  )
    return;
  const command = computerTaskCommand(context.clarificationQuestion ? context.goal : goal);
  if (
    !/^(?:open|visit|go to|открой|открыть|перейди|ouvre[z]?|abre|abrir|öffne|abra|apri)\s/iu.test(
      command,
    ) ||
    !/(?:^|\s)(?:it|his|her|their|its|this|that|first|second|third|last|link|result|его|её|ее|их|эт\p{L}*|тот|ту|перв\p{L}*|втор\p{L}*|ссылк\p{L}*|son|sa|ses|ce|cette|su|ese|esa|seu|sua|diese\p{L}*|ihre|sein|suo|#?\d+)(?![\p{L}\p{N}])/iu.test(
      command,
    ) ||
    /["«“\n:;]|\b(?:without|never|not|offline|instead|then|and|local|sans|sin|ohne)\b|(?:^|\s)(?:не|без|затем|и|локальн\p{L}*)(?:\s|$)/iu.test(
      command,
    )
  )
    return;
  const candidate = context.untrustedResults?.[context.resultIndex - 1];
  const [verified] = webSources([candidate]);
  if (verified?.url.startsWith('https://') && verified.url.length <= 320)
    return { url: verified.url };
}

// Once selected, keep only the chosen destination. Showing the other URLs
// again at each planning stage can change the target of an ordinal reference.
export function plannerReference(context, destination) {
  if (!context?.untrustedResults) return context;
  const { untrustedResults, resultIndex, ...topic } = context;
  if (destination) {
    return {
      ...topic,
      selectedResult: {
        untrustedTitle: untrustedResults[resultIndex - 1].title,
        url: destination.url,
      },
    };
  }
  return topic;
}
