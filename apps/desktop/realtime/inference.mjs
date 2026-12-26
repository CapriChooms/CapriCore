// SPDX-License-Identifier: GPL-3.0-only
import { modelResponse } from './model-response.mjs';
import { assistantChoice } from '../../../packages/runtime/src/providers/chat-reply.mjs';
import { readResponseJson } from '../../../packages/runtime/src/http.mjs';

// All structured observations stay behind the currently selected inference
// boundary. The caller validates the meaning of the fields. No tool use here.
async function screenResponse(url, fetchImpl, signal, request) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  const plain = { ...request };
  delete plain.response_format;
  delete plain.reasoning_effort;
  return modelResponse({
    signal: timeout,
    request: (fallback) =>
      fetchImpl(url + '/v1/chat/completions', {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        signal: timeout,
        body: JSON.stringify(fallback ? plain : request),
      }),
    validate: async (response) => assistantChoice(await readResponseJson(response, 65536)),
  }).catch((error) => {
    timeout.throwIfAborted();
    if (error.httpStatus) return null;
    throw error;
  });
}

export function observationModel({ url, fetchImpl = fetch, model }) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.hostname !== '127.0.0.1' ||
    endpoint.username ||
    endpoint.password
  )
    throw Error('Realtime advice requires the CapriCore inference boundary.');
  return async ({ name, schema, messages, signal, selected }) => {
    const choice = await screenResponse(url, fetchImpl, signal, {
      model: selected || model,
      stream: false,
      temperature: 0,
      max_tokens: 240,
      reasoning_effort: 'none',
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
      messages,
    });
    signal.throwIfAborted();
    if (
      choice?.finish_reason !== 'stop' ||
      (choice.done_reason !== undefined && choice.done_reason !== 'stop')
    )
      return null;
    const content = choice.message?.content;
    if (typeof content !== 'string') return null;
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(content.trim());
    let answer;
    try {
      answer = JSON.parse(fenced?.[1] ?? content);
    } catch {
      return null;
    }
    if (
      !answer ||
      Object.keys(answer).some((k) => !Object.hasOwn(schema.properties, k)) ||
      !schema.required.every((k) => Object.hasOwn(answer, k))
    )
      return null;
    return answer;
  };
}
