// SPDX-License-Identifier: GPL-3.0-only
export function isLocalApiEndpoint(url) {
  return url?.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

// LAN servers are external providers, never trusted loopback endpoints.
export function isLanApiEndpoint(url) {
  if (url?.protocol !== 'http:') return false;
  const parts = url.hostname.split('.');
  if (parts.length !== 4 || !parts.every((s) => /^(?:0|[1-9]\d{0,2})$/u.test(s) && Number(s) < 256))
    return false;
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function isLemonadePhiEndpoint(url, model) {
  return isLocalApiEndpoint(url) && /^phi-4-mini-instruct-npu$/iu.test(model);
}

export function lemonadeNpuModel(model) {
  if (/^phi-4-mini-instruct-npu$/iu.test(model)) return 'Phi-4-mini-instruct-NPU';
  if (/^gemma-3-4b-it-mm-npu$/iu.test(model)) return 'Gemma-3-4b-it-mm-NPU';
  return null;
}

export function inferenceEndpoint(value, model) {
  let text = value;
  // Normalize only a known Lemonade NPU preset on its default local port.
  if (
    typeof text === 'string' &&
    lemonadeNpuModel(model) &&
    /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\s*13305(?:\/(?:api\/)?v1)?\/?$/iu.test(
      text.trim(),
    )
  )
    text = text.trim().replace(/:\s+13305/u, ':13305');
  const url = URL.parse(text);
  if (isLanApiEndpoint(url)) {
    // URL.parse otherwise accepts octal, integer, escaped and shortened IPs.
    const literal = /^http:\/\/([0-9.]+)(?::([1-9]\d{0,4}))?(?:\/[^?#\\\s]*)?$/iu.exec(text.trim());
    if (!literal || literal[1] !== url.hostname) return null;
    if (/^\/+$/u.test(url.pathname)) url.pathname = '/v1';
  }
  if (
    isLocalApiEndpoint(url) &&
    lemonadeNpuModel(model) &&
    /^\/(?:api\/)?(?:v1\/?)?$/u.test(url.pathname)
  )
    url.pathname = '/api/v1';
  return url;
}

export const isLemonadeNpuEndpoint = (url, model) =>
  isLocalApiEndpoint(url) && lemonadeNpuModel(model) !== null;
