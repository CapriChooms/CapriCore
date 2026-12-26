// SPDX-License-Identifier: GPL-3.0-only
// A provider can ignore AbortSignal while connecting or reading its reply.
// Only detach read-only work. Native input, release and cleanup must settle.
export async function awaitRead(signal, request) {
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers();
  const abort = () => cancelled.resolve();
  signal.addEventListener('abort', abort, { once: true });
  try {
    const result = await Promise.race([cancelled.promise, request()]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
export { awaitRead as awaitInference };

// A quick gateway rejection may be a schema compatibility problem. A
// timeout followed by a second full wait is too costly in a live session.
export const liveRetryWindowMs = 2000;

export function retryableTransport(error) {
  const code = error?.cause?.code ?? error?.code;
  return ['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT'].includes(code);
}

export function invalidProviderResponse(response) {
  return response.headers?.get('x-capri-rejection') === 'invalid_response';
}

// Only bounded metadata from the local adapter. Never log response bodies.
export function traceApiFailure(response, trace) {
  if (!trace) return;
  const apiCode = response.headers?.get('x-capri-api-error');
  const stage = response.headers?.get('x-capri-api-stage');
  const status = Number(response.headers?.get('x-capri-provider-status'));
  if (/^CAPRI_API_[A-Z_]{1,48}$/u.test(apiCode)) trace(apiCode);
  if (/^(connect|upstream|response|stream|probe|request)$/u.test(stage))
    trace('api_' + stage, status >= 100 && status <= 599 ? status : undefined);
}

// Only for non-streamed, tool-free interpretation and screen reading.
// A transport retry keeps the original schema, payload and deadline.
// Never give this helper an action executor or retry a delivered input.
export async function modelResponse({ signal, request, onEvent, validate, trace }) {
  let plain = false;
  const started = performance.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let response;
    try {
      response = await awaitRead(signal, () => request(plain));
      signal.throwIfAborted();
      if (response.ok) {
        const result = await awaitRead(signal, () => validate(response));
        signal.throwIfAborted();
        if (result !== undefined) return result;
        plain = true;
        continue;
      }
    } catch (error) {
      signal.throwIfAborted();
      if (attempt || performance.now() - started >= liveRetryWindowMs || !retryableTransport(error))
        throw error;
      onEvent?.('model_retry');
      continue;
    }
    signal.throwIfAborted();
    void response.body?.cancel().catch(() => {});
    const status = response.status;
    onEvent?.('intent_http', status);
    traceApiFailure(response, trace);
    if (invalidProviderResponse(response)) return null;
    if (!attempt && [400, 415, 422].includes(status)) {
      plain = true;
      continue;
    }
    if (
      !attempt &&
      [502, 503, 504].includes(status) &&
      performance.now() - started < liveRetryWindowMs
    ) {
      onEvent?.('model_retry');
      continue;
    }
    throw Object.assign(Error('Live request unavailable'), { httpStatus: status });
  }
  return null;
}
