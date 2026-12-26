// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';

export function localTestInference(defaultUrl) {
  const url = new URL(process.env.CAPRI_VERIFY_LOCAL_MODEL_URL ?? defaultUrl);
  assert(
    url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.port &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password,
    'Use a loopback HTTP inference endpoint with an explicit port.',
  );
  return url.origin;
}
