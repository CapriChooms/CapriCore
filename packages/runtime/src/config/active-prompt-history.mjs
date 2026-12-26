// SPDX-License-Identifier: GPL-3.0-only
import { localTurnOutputBudget } from './context-policy.mjs';

const historyPrelude = Symbol.for('openclaw.sessionHistoryPrelude');
const memoryTools = new Set(['memory_search', 'memory_get']);
const isTurnStart = (message) =>
  message.role === 'user' && !message.operatorMessage && !message[historyPrelude];
const isToolCall = (block) => block?.type === 'toolCall' || block?.type === 'tool_use';
const hasDialogue = (message) =>
  typeof message.content === 'string'
    ? Boolean(message.content.trim())
    : Array.isArray(message.content) &&
      message.content.some((block) => block?.type === 'text' && block.text?.trim());

export function managedDesktopReplay({ agentId, channel, workspace, model } = {}) {
  return (
    channel === 'webchat' &&
    Boolean(workspace) &&
    workspace === process.env.OPENCLAW_WORKSPACE_DIR &&
    model?.provider === 'ollama' &&
    localTurnOutputBudget(model, { agentId }) !== undefined
  );
}

function stripCompletedToolExchanges(turn) {
  const lastReply = turn.findLast((message) => message.role === 'assistant');
  if (
    !lastReply ||
    !hasDialogue(lastReply) ||
    ['aborted', 'error'].includes(lastReply.stopReason) ||
    lastReply.content?.some?.(isToolCall)
  )
    return turn;

  const calls = new Set();
  const results = new Set();
  for (const message of turn) {
    // Unknown tool-call formats must remain available to native replay repair.
    if (message.role === 'tool' || message.tool_calls || message.toolCalls) return turn;
    if (message.role === 'toolResult') {
      if (!calls.has(message.toolCallId) || results.has(message.toolCallId)) return turn;
      results.add(message.toolCallId);
    }
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (!isToolCall(block)) continue;
      if (message === lastReply || !block.id || calls.has(block.id)) return turn;
      calls.add(block.id);
    }
  }
  if (calls.size === 0 || calls.size !== results.size) return turn;

  return turn.flatMap((message) => {
    if (message.role === 'toolResult') return [];
    if (message.role !== 'assistant' || !message.content?.some?.(isToolCall)) return [message];
    const dialogue = { ...message, content: message.content.filter((block) => !isToolCall(block)) };
    return hasDialogue(dialogue) ? [dialogue] : [];
  });
}

/** Project only model-facing history. Keep prior summaries and the newest exchange intact. */
export function projectActivePromptHistory(
  messages,
  { contextTokens, reserveTokens, toolsAllow, countTokens },
) {
  if (!Number.isFinite(contextTokens) || !Number.isFinite(reserveTokens)) return messages;
  const starts = [];
  for (const [index, message] of messages.entries()) {
    if (isTurnStart(message)) starts.push(index);
  }
  if (starts.length < 2) return messages;

  const dialogue = Array.isArray(toolsAllow) && toolsAllow.every((tool) => memoryTools.has(tool));
  const turnLimit = dialogue ? 6 : 8;
  const budget = Math.min(dialogue ? 8192 : 12288, Math.floor((contextTokens - reserveTokens) / 2));
  const leading = messages.slice(0, starts[0]);
  const newest = messages.slice(starts.at(-1));
  let remaining = budget - countTokens(leading) - countTokens(newest);
  const older = [];
  const earliest = Math.max(0, starts.length - turnLimit);
  for (let turnIndex = starts.length - 2; turnIndex >= earliest; turnIndex--) {
    const turn = messages.slice(starts[turnIndex], starts[turnIndex + 1]);
    const replay = dialogue ? stripCompletedToolExchanges(turn) : turn;
    const cost = countTokens(replay);
    if (cost > remaining) break;
    remaining -= cost;
    older.push(replay);
  }
  const replay = [...leading, ...older.reverse().flat(), ...newest];
  return replay.length === messages.length &&
    replay.every((message, index) => message === messages[index])
    ? messages
    : replay;
}
