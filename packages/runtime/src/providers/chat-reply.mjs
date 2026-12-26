// SPDX-License-Identifier: GPL-3.0-only
// Validate the envelope before adapters strip metadata. An error, a refusal
// or a second choice must not turn into a plausible instruction downstream.
function assistantMessage(message, tools = false) {
  const calls = message?.tool_calls;
  return (
    message != null &&
    (message.role === undefined || message.role === 'assistant') &&
    message.error == null &&
    (message.refusal == null || message.refusal === '') &&
    message.function_call == null &&
    (calls == null || (Array.isArray(calls) && (tools || calls.length === 0)))
  );
}

export function assistantChoice(packet, { tools = false } = {}) {
  if (packet?.error != null || !Array.isArray(packet?.choices) || packet.choices.length !== 1)
    return null;
  const [choice] = packet.choices;
  if (choice?.error != null || !assistantMessage(choice?.message, tools)) return null;
  return choice;
}

// Legacy local servers can omit the stop reason. When present, it must be
// consistent with a complete reply, even for syntactically valid JSON.
export function replyStatus(packet) {
  if (
    packet?.done !== true ||
    packet.error != null ||
    !assistantMessage(packet.message) ||
    typeof packet.message.content !== 'string'
  )
    return 'invalid';
  const reason = packet.done_reason === undefined ? packet.finish_reason : packet.done_reason;
  if (packet.finish_reason !== undefined && packet.finish_reason !== reason) return 'invalid';
  if (reason === 'length') return 'truncated';
  return reason === undefined || reason === 'stop' ? 'complete' : 'invalid';
}

export function completeContent(packet) {
  return replyStatus(packet) === 'complete' ? packet.message.content : null;
}
