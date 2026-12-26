// SPDX-License-Identifier: GPL-3.0-only
import { applyLocalContextPolicy } from './context-policy.mjs';
import { apiOutputTokenBudget, DEFAULT_API_OUTPUT_TOKEN_LIMIT } from './api-output-tokens.mjs';
/** Only Capri's managed provider changes; embeddings stay on the local CPU. */
export function applyInferenceProfile(config, rt, local) {
  // Launcher and status helpers do not load the desktop's provider selection.
  // An absent choice must not turn a previously selected API into local inference.
  if (rt.remote === undefined) return config;
  const providers = config.models.providers;
  if (!rt.remote?.enabled) {
    if (String(config.agents.defaults.model?.primary).startsWith('capri-api/')) {
      config.agents.defaults.model.primary = 'ollama/' + local.model;
      config.agents.defaults.imageModel = 'ollama/' + local.model;
      const entry = config.agents.entries?.[local.agentId];
      if (entry?.model) delete entry.model;
      applyLocalContextPolicy(config, local.contextTokens);
    }
    delete providers['capri-api'];
    return config;
  }
  const endpoint = URL.parse(rt.remote.baseUrl ?? '');
  const loopback =
    endpoint?.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  const outputTokenLimit =
    rt.remote.authMode === 'chatgpt'
      ? DEFAULT_API_OUTPUT_TOKEN_LIMIT
      : apiOutputTokenBudget(rt.remote);
  const reasoningReserve = loopback
    ? Math.min(8192, Math.floor(rt.remote.contextTokens / 4))
    : 8192;
  providers['capri-api'] = {
    baseUrl: rt.inferenceUrl + '/v1',
    api: 'openai-completions',
    apiKey: '${CAPRI_REMOTE_PROXY_TOKEN}',
    models: [
      {
        id: rt.remote.model,
        name: rt.remote.model,
        input: rt.remote.vision ? ['text', 'image'] : ['text'],
        // The authenticated local proxy consumes this per-turn control and
        // translates it only for providers with a known reasoning protocol.
        reasoning: true,
        compat: {
          supportsReasoningEffort: true,
          ...(rt.remote.tools === false ? { supportsTools: false } : {}),
        },
        contextWindow: rt.remote.contextTokens,
        // The gateway's model ceiling must fit both ordinary and thinking turns.
        maxTokens: Math.max(reasoningReserve, outputTokenLimit),
        // Hosted connections within the existing ceiling are capped by the proxy.
        ...(loopback || outputTokenLimit > reasoningReserve
          ? {
              params: {
                capriApiOutputTokenLimit: outputTokenLimit,
                ...(loopback && { capriLoopbackContext: true }),
              },
            }
          : {}),
      },
    ],
  };
  config.agents.defaults.model = { primary: 'capri-api/' + rt.remote.model, fallbacks: [] };
  config.agents.defaults.imageModel = 'capri-api/' + rt.remote.model;
  config.agents.defaults.thinkingDefault = 'off';
  applyLocalContextPolicy(config, rt.remote.contextTokens, { useTranscriptByteLimit: !loopback });
  const entry = config.agents.entries?.[local.agentId];
  if (entry?.model) delete entry.model;
  return config;
}
