// SPDX-License-Identifier: GPL-3.0-only
// Only fixed descriptions and validated numbers cross the provider/UI boundary.
export const API_REQUEST_TOO_LARGE =
  'API provider returned HTTP 413. The request is too large. Shorten the conversation context or remove large attachments.';

const PROVIDER_ERRORS = {
  401: 'API provider returned HTTP 401. Check that the key belongs to this provider.',
  402: 'API provider returned HTTP 402. Check the account balance or key budget.',
  403: 'API provider returned HTTP 403. Check the key permissions for this model.',
  404: 'API provider returned HTTP 404. Check the base URL and the model ID for this provider.',
  413: API_REQUEST_TOO_LARGE,
  429: 'API provider returned HTTP 429. The provider rate limit was reached.',
};

export function providerStatusMessage(status) {
  // A refused redirect is a failed profile test too. Never display its Location.
  if (!Number.isInteger(status) || status < 300 || status > 599) return undefined;
  return (
    PROVIDER_ERRORS[status] ??
    'API provider returned HTTP ' +
      status +
      '. Check access, model availability and account balance.'
  );
}

// OpenClaw can return a successful HTTP stream containing a failed provider
// event. Its leading status belongs to the proxy (often 502 for any 5xx).
export function gatewayProviderStatus(reported, detail) {
  const match = /^(?:[45]\d\d\s+)?(?:API provider returned )?HTTP ([45]\d{2})\b/iu.exec(detail);
  if (Number.isInteger(reported) && reported >= 400 && reported <= 599) return reported;
  if (match) return Number(match[1]);
  if (/^413 (?:Request (?:Entity )?Too Large|Payload Too Large)\b/iu.test(detail)) return 413;
}

export function gatewayCooldownMinutes(detail) {
  const match =
    /^Inline API key for provider "[^"\r\n]{1,128}" is temporarily disabled after a provider auth\/billing failure\. Retry after about ([1-9]\d{0,3}) minutes?\b/iu.exec(
      detail,
    );
  if (match) return Number(match[1]);
}

// OpenClaw sometimes replaces a rejection with "internal error" or retries
// until the caller times out. Match only a pending desktop request. Neither
// background probes nor a previous turn may supply the failure to display.
function isCurrentInput(messages, text) {
  // The gateway may prepend a delivery time and append a separate context row.
  const row = messages.findLast(
    (m) =>
      m?.role === 'user' &&
      !(typeof m.content === 'string' && m.content.startsWith('OpenClaw runtime context:\n')),
  );
  const content = Array.isArray(row?.content)
    ? row.content.find((part) => part?.type === 'text')?.text
    : row?.content;
  if (typeof content !== 'string') return false;
  const matches = (value) => value === text || value.startsWith(text + '\n');
  return matches(content) || matches(content.replace(/^\[[^\]\r\n]{1,80}\]\s/u, ''));
}

export class ProviderTurns {
  #active = new Set();

  watch(text) {
    const turn = { text: text.trim(), status: undefined };
    this.#active.add(turn);
    return {
      status: () => turn.status,
      close: () => {
        this.#active.delete(turn);
        turn.text = '';
        turn.status = undefined;
      },
    };
  }

  bind(messages) {
    let owner;
    for (const turn of this.#active) {
      if (!turn.text || !isCurrentInput(messages, turn.text)) continue;
      if (owner) return; // Concurrent identical prompts are ambiguous.
      owner = turn;
    }
    if (!owner) return;
    const attempt = Symbol();
    owner.attempt = attempt;
    return (status) => {
      if (owner.attempt === attempt && this.#active.has(owner))
        owner.status = providerStatusMessage(status) ? status : undefined;
    };
  }
}
