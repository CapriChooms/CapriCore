// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { listenMobile } from './host.mjs';
import { pairingQrOptions } from './qr.mjs';
import { hostedRelay } from './tunnel.mjs';

// Keep the invitation and approval challenge off the shared skill event bus.
// Only the Settings IPC handler and the private Settings channel can read them.
export async function openPairing(
  { qr, allowed, signal, onClose, onChange, chat, sync, actions, skillRouting },
  listen = listenMobile,
) {
  if (!allowed()) return;
  let host, image, pending, monitor, route;
  const live = () => !signal.aborted && allowed() && host?.route !== 'closed';
  const available = () => live() && image && !host.paired;
  function confirm(code, request) {
    if (!available() || pending || request.aborted) return false;
    return new Promise((resolve) => {
      const cancel = () => finish(false);
      function finish(approved) {
        request.removeEventListener('abort', cancel);
        pending = undefined;
        resolve(approved === true && !request.aborted && Boolean(available()));
        onChange();
      }
      pending = { code, challenge: randomUUID(), finish };
      request.addEventListener('abort', cancel, { once: true });
      onChange();
    });
  }
  function close() {
    clearInterval(monitor);
    image = undefined;
    pending?.finish(false);
    host?.close();
  }
  try {
    host = await listen({
      bind: '127.0.0.1',
      relay: hostedRelay(),
      signal,
      chat,
      sync,
      actions,
      skillRouting,
      confirm,
      onPaired() {
        image = undefined;
        onChange();
      },
      onClose() {
        clearInterval(monitor);
        image = undefined;
        if (monitor) onClose();
      },
    });
    if (!live()) return close();
    try {
      await host.verifyRoute();
    } catch {
      throw Error('mobile-route');
    }
    const png = await qr.toBuffer(host.invitation, pairingQrOptions(qr, host.invitation));
    image = { id: randomUUID(), png: new Uint8Array(png) };
    if (!live()) return close();
    route = host.route;
    monitor = setInterval(() => {
      if (host.route === route) return;
      route = host.route;
      onChange();
    }, 750).unref();
    return {
      get paired() {
        return host.paired;
      },
      close,
      pause() {
        host.pause();
      },
      resume() {
        if (live()) host.resume();
      },
      view() {
        if (!live()) return {};
        const deadline = host.paired ? host.sessionExpiresAt : host.invitationExpiresAt;
        const timing = Number.isSafeInteger(deadline) ? { deadline } : {};
        if (!pending && host.route !== 'online') return { ...timing, reconnecting: true };
        if (!available()) return timing;
        return {
          ...timing,
          qr: image,
          ...(pending && { challenge: pending.challenge, code: pending.code }),
        };
      },
      answer(challenge, approved) {
        if (!pending || challenge !== pending.challenge) return;
        pending.finish(approved);
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
