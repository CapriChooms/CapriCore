// SPDX-License-Identifier: GPL-3.0-only
export const DEFAULT_API_OUTPUT_TOKEN_LIMIT = 2048;
export const MAX_API_OUTPUT_TOKEN_LIMIT = 32768;

export function apiOutputTokenBudget({
  outputTokenLimit = DEFAULT_API_OUTPUT_TOKEN_LIMIT,
  contextTokens,
}) {
  const contextBudget =
    Number.isInteger(contextTokens) && contextTokens > 0
      ? Math.floor(contextTokens / 2)
      : MAX_API_OUTPUT_TOKEN_LIMIT;
  return Math.min(outputTokenLimit, MAX_API_OUTPUT_TOKEN_LIMIT, contextBudget);
}
