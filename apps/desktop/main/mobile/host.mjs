// SPDX-License-Identifier: GPL-3.0-only
// One ephemeral, opt-in, permission-scoped host. No IPC surface is forwarded to the network.
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { attachRelay, checkIngress, relayHost } from './tunnel.mjs';
import { readProviderAttachment } from '../../scoped-attachment.mjs';
import { mobileAudio } from './audio.mjs';
import { MobileActionDeclined, MobileReminderTimeError } from './actions.mjs';
import { mobileJobs, mobileRequestGate } from './jobs.mjs';
import { desktopMenu, isolatedPhoneMenu } from './tool-menu.mjs';
import { phoneSnapshots, progressSince } from './changes.mjs';
import { portableIdentity } from './identity.mjs';
import { createServer } from 'node:https';
import { lanIP, matchAddress } from './network.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fingerprint = (cert) => hash(cert.publicKey.export({ type: 'spki', format: 'der' }));
export const privateIP = lanIP;
export const compareCode = (nonce, pin, client) =>
  String(parseInt(hash([nonce, pin, client].join('|')).slice(0, 8), 16) % 1000000).padStart(6, '0');

// Certificate and key live in memory only. Do not install a CA or change system trust.
export async function windowsIdentity(ip, { signal } = {}) {
  if (!privateIP(ip)) throw Error('Select a private LAN address');
  const program = path.join(
    process.env.SystemRoot,
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  );
  const code = `
    $ErrorActionPreference='Stop'
    $key=[System.Security.Cryptography.RSACng]::new(2048)
    $req=[System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
      'CN=Capri Mobile Host',$key,[System.Security.Cryptography.HashAlgorithmName]::SHA256,
      [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $san=[System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress([Net.IPAddress]::Parse('${ip}'))
    $req.CertificateExtensions.Add($san.Build())
    $cert=$req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddDays(1))
    [Convert]::ToBase64String($cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    [Convert]::ToBase64String($cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx,''))
    $cert.Dispose()
    $key.Dispose()
  `;
  const { stdout } = await promisify(execFile)(
    program,
    ['-NoProfile', '-NonInteractive', '-Command', code],
    { windowsHide: true, timeout: 15000, signal },
  );
  const [der, pfx] = stdout.trim().split(/\s+/);
  return {
    certificate: new X509Certificate(Buffer.from(der, 'base64')),
    tls: { pfx: Buffer.from(pfx, 'base64'), passphrase: '' },
  };
}

async function body(req, limit = 32768) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw Error();
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error();
    parts.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!value || Array.isArray(value) || value.v !== 1) throw Error();
  return value;
}

function phonePersonality(value) {
  if (
    !value ||
    Array.isArray(value) ||
    Object.keys(value).length !== 6 ||
    typeof value.personality !== 'string' ||
    value.personality.length > 24000 ||
    typeof value.reference !== 'string' ||
    value.reference.length > 6000 ||
    value.personality.includes('\0') ||
    value.reference.includes('\0') ||
    !['neutral', 'romantic', 'business', 'wild'].includes(value.style) ||
    typeof value.language !== 'string' ||
    !/^(?:auto|[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2})$/.test(value.language) ||
    typeof value.unrestricted !== 'boolean' ||
    typeof value.silentAllowed !== 'boolean'
  )
    throw Error();
  const { personality, style, unrestricted, silentAllowed, language, reference } = value;
  return { personality, style, unrestricted, silentAllowed, language, reference };
}

function providerHistory(value) {
  if (!Array.isArray(value) || value.length > 6) throw Error();
  let length = 0;
  for (const row of value) {
    if (
      !Array.isArray(row) ||
      row.length !== 2 ||
      row.some(
        (text) =>
          typeof text !== 'string' || !text.trim() || text.length > 2000 || text.includes('\0'),
      )
    )
      throw Error();
    length += row[0].length + row[1].length;
  }
  if (length > 7000) throw Error();
  return value;
}

export async function listenMobile({
  ip,
  signal: opening,
  bind = ip,
  relay,
  mesh = false,
  identity,
  confirm,
  chat,
  sync,
  actions,
  skillRouting = false,
  now = Date.now,
  onClose = () => {},
  onPaired,
}) {
  // Only serve on loopback. Local TLS fixtures can supply an identity for offline tests.
  if (mesh || bind !== '127.0.0.1') throw Error('Mobile host requires loopback');
  if (relay?.channel) {
    if (
      relay.ip !== relayHost ||
      relay.ingress !== 443 ||
      !relay.modern ||
      !/^[a-f0-9]{64}$/.test(relay.token) ||
      hash(Buffer.from(relay.token, 'hex')) !== relay.channel
    )
      throw Error('Invalid hosted relay');
  } else if (relay ? relay.ip !== '127.0.0.1' : !privateIP(ip)) {
    throw Error('Invalid mobile network');
  }
  opening?.throwIfAborted();
  let detach;
  const address = relay?.ip ?? ip;
  const { certificate, tls } = identity ?? portableIdentity(address);
  opening?.throwIfAborted();
  if (!matchAddress(certificate, address)) throw Error('Identity address mismatch');
  const pin = fingerprint(certificate);
  const nonce = randomBytes(16).toString('hex');
  const openedAt = now();
  const expires = openedAt + 120000;
  // Only the invitation expires. Omit sessionRemainingMs for an open-ended pairing.
  const fileMode = () => {
    const caps = capabilities();
    if (!caps.includes('inference') || !caps.includes('phone-document-v1')) return null;
    return caps.includes('phone-vision-v1') ? 'vision' : 'text';
  };
  const sessionInfo = () => ({
    capabilities: capabilities(),
    ...(sync?.sessionGrants ? { sessionGrants: sync.sessionGrants } : {}),
    ...(sync
      ? {
          features: [
            'sync-changes',
            'job-progress',
            ...(actions ? ['reminder-at'] : []),
            ...(actions?.presenceLease ? ['discord-lease'] : []),
            ...(skillRouting && actions ? ['pc-tools-v1'] : []),
            ...(skillRouting && capabilities().includes('inference')
              ? [
                  'phone-tools-v1',
                  'phone-tools-v2',
                  'phone-tools-v3',
                  'phone-tools-v4',
                  'phone-chat-fallback',
                ]
              : []),
          ],
        }
      : {}),
  });
  let closed = false,
    client,
    audio,
    pending = false,
    attempts = 0,
    active;
  let pairedAt,
    clockPoll,
    paused = false;
  const claim = mobileRequestGate(now);
  const sockets = new Set();
  const lifetime = new AbortController();
  const capabilities = () => (sync ? [...sync.capabilities(), 'jobs'] : ['chat']);
  const changes = sync && phoneSnapshots(sync);
  const jobs = mobileJobs({
    claim,
    lifetime: lifetime.signal,
    now,
    async execute({
      id,
      text,
      signal,
      progress,
      providerHistory,
      providerProfile,
      menu,
      attachment,
      approving,
    }) {
      audio?.abort();
      const answer = await chat({
        id,
        text,
        signal,
        progress,
        providerHistory,
        providerProfile,
        menu,
        attachment,
        approving,
        scope: hash('mobile:' + nonce + client),
      });
      signal.throwIfAborted();
      const spoken = typeof answer === 'string' ? answer : answer?.text;
      if (!providerHistory && typeof spoken === 'string' && spoken.trim() && spoken.length <= 32000)
        sync?.remember(id, spoken);
      return answer;
    },
  });
  const server = createServer(
    {
      ...tls,
      minVersion: 'TLSv1.3',
      requestCert: true,
      // Peer certs are self-signed. TLS proves possession, then application-level
      // pairing checks the exact public key for every request, including keep-alive.
      rejectUnauthorized: false,
      handshakeTimeout: 5000,
      requestTimeout: 12000,
      headersTimeout: 8000,
      maxHeaderSize: 4096,
    },
    async (req, res) => {
      const reply = (code, data = {}) => {
        if (!res.destroyed && !res.headersSent)
          res
            .writeHead(code, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            })
            .end(JSON.stringify({ v: 1, ...data }));
      };
      try {
        if (paused) return reply(503);
        const cert = req.socket.getPeerX509Certificate();
        if (closed || !cert || req.method !== 'POST' || req.headers.origin) return reply(403);
        const peer = fingerprint(cert);
        const personality =
          req.url === '/v1/jobs' && peer === client && capabilities().includes('phone-personality');
        const files = req.url === '/v1/jobs' && peer === client && fileMode();
        const message = await body(req, files ? 640 * 1024 : personality ? 229376 : 32768);
        if (paused || req.socket.destroyed) return reply(503);
        if (closed) return reply(403);
        const exact = (...keys) => Object.keys(message).every((k) => k === 'v' || keys.includes(k));
        if (req.url === '/v1/pair') {
          if (
            client ||
            pending ||
            now() >= expires ||
            message.nonce !== nonce ||
            !exact('nonce') ||
            attempts++ >= 8
          )
            return reply(403);
          pending = true;
          const request = new AbortController();
          const disconnected = () => request.abort();
          res.once('close', disconnected);
          try {
            const signal = AbortSignal.any([lifetime.signal, request.signal]);
            const approved = await confirm(compareCode(nonce, pin, peer), signal);
            if (approved !== true || signal.aborted || closed || res.destroyed || now() >= expires)
              return reply(403);
            client = peer;
            pairedAt = now();
            clearTimeout(expiryTimer);
            onPaired?.();
            return reply(200, { status: 'paired', ...sessionInfo() });
          } finally {
            res.removeListener('close', disconnected);
            pending = false;
          }
        }
        if (!client || peer !== client) return reply(403);
        if (sync?.clockAlerts && req.url === '/v1/clock-alerts') {
          if (
            !exact('cursor') ||
            typeof message.cursor !== 'string' ||
            !/^(?:[0-9a-f]{64})?$/.test(message.cursor)
          )
            return reply(400);
          // A reconnect may overlap a dead tunnel. Replace that read, never an action or a chat job.
          clockPoll?.abort();
          const reader = new AbortController();
          clockPoll = reader;
          const signal = AbortSignal.any([lifetime.signal, reader.signal]);
          res.once('close', () => reader.abort());
          try {
            const batch = await sync.clockAlerts(message.cursor, pairedAt, signal);
            signal.throwIfAborted();
            return reply(200, batch);
          } catch {
            return reply(signal.aborted ? 409 : 403);
          } finally {
            if (clockPoll === reader) clockPoll = undefined;
          }
        }
        if (req.url === '/v1/hello' && exact())
          return reply(200, { ...sessionInfo(), busy: !!active || jobs.busy });
        if (req.url === '/v1/revoke' && exact()) {
          res.once('finish', close);
          return reply(200, { status: 'revoked' });
        }
        if (
          sync &&
          (req.url === '/v1/sync' || req.url === '/v1/sync-changes') &&
          exact('cursor', 'discord') &&
          (message.discord === undefined || message.discord === true) &&
          typeof message.cursor === 'string' &&
          /^(?:[0-9a-f]{64})?$/.test(message.cursor)
        ) {
          const snapshot =
            req.url === '/v1/sync' ? sync.snapshot(message.cursor) : changes(message.cursor);
          if (snapshot.capabilities) snapshot.capabilities = capabilities();
          if (message.discord) actions?.keepPresence?.();
          if (actions) snapshot.actions = actions.available();
          return reply(200, snapshot);
        }
        if (actions?.presenceLease && req.url === '/v1/discord-lease') {
          if (
            !exact('id', 'keep') ||
            typeof message.id !== 'string' ||
            !/^[a-f0-9-]{36}$/.test(message.id) ||
            typeof message.keep !== 'boolean'
          )
            return reply(400);
          return reply(200, actions.presenceLease(message.id, message.keep));
        }
        if (
          actions &&
          req.url === '/v1/action' &&
          exact('id', 'action', 'seconds', 'title', 'atMillis') &&
          typeof message.id === 'string' &&
          /^[a-f0-9-]{36}$/.test(message.id)
        ) {
          if (active || jobs.busy || !claim(message.id)) return reply(409);
          const controller = new AbortController();
          active = controller;
          res.once('close', () => controller.abort());
          const signal = AbortSignal.any([
            controller.signal,
            lifetime.signal,
            AbortSignal.timeout(60000),
          ]);
          try {
            const result = await actions.run({ ...message, signal });
            signal.throwIfAborted();
            return reply(200, { id: message.id, ...result });
          } catch (error) {
            if (error instanceof MobileReminderTimeError)
              return reply(403, { reason: 'reminder_time' });
            return reply(
              403,
              error instanceof MobileActionDeclined ? { reason: 'action_declined' } : {},
            );
          } finally {
            active = null;
          }
        }
        if (
          sync &&
          req.url === '/v1/patch' &&
          exact('section', 'base', 'change', 'id') &&
          typeof message.id === 'string' &&
          /^[0-9a-f-]{36}$/.test(message.id)
        ) {
          if (active || jobs.busy || !claim(message.id)) return reply(409);
          const result = sync.patch(message);
          return reply(result.conflict ? 409 : 200, result);
        }
        if (
          sync &&
          req.url === '/v1/audio' &&
          exact('id', 'cached') &&
          (message.cached === undefined || typeof message.cached === 'boolean') &&
          typeof message.id === 'string' &&
          message.id.length > 0 &&
          message.id.length < 80
        ) {
          if (audio || active || jobs.busy) return reply(409, { reason: 'voice_busy' });
          const controller = new AbortController();
          audio = controller;
          const signal = AbortSignal.any([
            controller.signal,
            lifetime.signal,
            AbortSignal.timeout(180000),
          ]);
          res.once('close', () => controller.abort());
          const stop = () => res.destroy();
          signal.addEventListener('abort', stop, { once: true });
          try {
            let count = 0;
            const source = sync.audio(message.id, signal, message.cached === true);
            for await (const { format, block: packet } of mobileAudio(
              source,
              req.headers['x-capri-accept-format'],
              signal,
            )) {
              signal.throwIfAborted();
              if (!count++)
                res.writeHead(200, {
                  'Content-Type': 'application/octet-stream',
                  'Cache-Control': 'no-store',
                  'X-Capri-Format': format,
                });
              const size = Buffer.alloc(4);
              size.writeUInt32BE(packet.length);
              res.write(size);
              if (!res.write(packet)) await once(res, 'drain', { signal });
            }
            if (!count) throw Error();
            res.end(Buffer.alloc(4));
          } catch (error) {
            if (res.headersSent) res.destroy();
            else {
              const reason = [
                'voice_busy',
                'voice_permission',
                'voice_reply',
                'voice_engine',
                'voice_language',
                'voice_length',
              ].includes(error?.reason)
                ? error.reason
                : 'voice_engine';
              reply(reason === 'voice_busy' ? 409 : 503, { reason });
            }
          } finally {
            signal.removeEventListener('abort', stop);
            audio = null;
          }
          return;
        }
        if (
          sync &&
          req.url === '/v1/job-progress' &&
          exact('id', 'offset', 'prefix') &&
          typeof message.id === 'string' &&
          /^[a-f0-9-]{36}$/.test(message.id) &&
          Number.isInteger(message.offset) &&
          message.offset > 0 &&
          message.offset <= 31000 &&
          typeof message.prefix === 'string' &&
          /^[a-f0-9]{64}$/.test(message.prefix)
        ) {
          const receipt = jobs.read(message.id);
          return receipt ? reply(200, progressSince(receipt, message)) : reply(404);
        }
        if (
          sync &&
          ['/v1/job', '/v1/cancel'].includes(req.url) &&
          exact('id') &&
          typeof message.id === 'string'
        ) {
          const receipt = req.url === '/v1/job' ? jobs.read(message.id) : jobs.cancel(message.id);
          return receipt ? reply(200, receipt) : reply(404);
        }
        const viaProvider = req.url === '/v1/jobs' && message.provider === true;
        if (
          !(req.url === '/v1/turn' || (sync && req.url === '/v1/jobs')) ||
          !(viaProvider
            ? exact('text', 'id', 'provider', 'history', 'profile', 'phoneTools', 'attachment')
            : req.url === '/v1/jobs'
              ? exact('text', 'id', 'pcTools')
              : exact('text', 'id'))
        )
          return reply(400);
        const { id, text } = message;
        if (
          typeof id !== 'string' ||
          !/^[0-9a-f-]{36}$/.test(id) ||
          typeof text !== 'string' ||
          !text.trim() ||
          text.length > 2000 ||
          text.includes('\0')
        )
          return reply(400);
        if (req.url === '/v1/jobs') {
          if (viaProvider && !capabilities().includes('inference')) return reply(403);
          const history = viaProvider ? providerHistory(message.history) : undefined;
          if (message.profile !== undefined && !personality) return reply(403);
          const profile =
            message.profile === undefined ? undefined : phonePersonality(message.profile);
          let attachment;
          if (message.attachment !== undefined) {
            if (!files || !viaProvider || message.phoneTools !== undefined) return reply(403);
            attachment = readProviderAttachment(message.attachment, fileMode());
          }
          let menu;
          if (message.phoneTools !== undefined) {
            if (!skillRouting) return reply(403);
            menu = isolatedPhoneMenu(message.phoneTools);
          }
          if (message.pcTools !== undefined) {
            if (!skillRouting || !actions) return reply(403);
            menu = desktopMenu(message.pcTools);
          }
          const receipt = !active && jobs.submit(id, text, history, profile, menu, attachment);
          return receipt ? reply(200, receipt) : reply(409);
        }
        if (active || jobs.busy || !claim(id)) return reply(409);
        audio?.abort();
        const controller = new AbortController();
        active = controller;
        const signal = AbortSignal.any([
          controller.signal,
          lifetime.signal,
          AbortSignal.timeout(90000),
        ]);
        res.once('close', () => controller.abort());
        try {
          const answer = await chat({ text, id, scope: hash('mobile:' + nonce + peer), signal });
          if (
            closed ||
            signal.aborted ||
            peer !== client ||
            typeof answer !== 'string' ||
            !answer.trim() ||
            answer.length > 32000
          )
            return reply(503);
          sync?.remember(id, answer);
          return reply(200, { id, text: answer });
        } catch {
          reply(503);
        } finally {
          active = null;
        }
      } catch {
        reply(400);
      }
    },
  );
  server.maxConnections = 8;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  function close() {
    if (closed) return;
    closed = true;
    client = undefined;
    actions?.endPresence?.();
    // The local endpoint closes immediately. Give the last encrypted response time to drain.
    if (detach) setTimeout(detach, 250).unref();
    lifetime.abort();
    clearTimeout(expiryTimer);
    server.close();
    for (const socket of sockets) socket.destroy();
    onClose();
  }
  const expiryTimer = setTimeout(close, Math.max(0, expires - now())).unref();
  server.listen(0, bind);
  try {
    await once(server, 'listening');
  } catch (error) {
    close();
    throw error;
  }
  if (opening?.aborted) {
    close();
    opening.throwIfAborted();
  }
  const port = server.address().port;
  if (relay) {
    try {
      detach = attachRelay(relay, port);
    } catch (e) {
      close();
      throw e;
    }
  }
  const version = relay?.channel ? 'capri5' : relay ? 'capri2' : 'capri1';
  const network = relay ? 'relay' : 'loopback';
  return {
    close,
    port,
    network,
    invitationExpiresAt: expires,
    get paired() {
      return !!client && !closed;
    },
    get route() {
      return closed ? 'closed' : paused ? 'paused' : relay?.modern ? detach.state() : 'online';
    },
    pause() {
      if (closed || paused) return;
      if (!client) return close();
      // Keep the approved peer and request receipts, never a live connection or task.
      paused = true;
      actions?.endPresence?.();
      detach?.();
      detach = undefined;
      active?.abort();
      audio?.abort();
      clockPoll?.abort();
      jobs.interrupt();
      for (const socket of sockets) socket.destroy();
    },
    resume() {
      if (closed || !paused) return;
      if (opening?.aborted) return close();
      if (relay) {
        try {
          detach = attachRelay(relay, port);
        } catch {
          return close();
        }
      }
      paused = false;
    },
    async verifyRoute() {
      if (!relay) return;
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(14000)]);
      while (true) {
        signal.throwIfAborted();
        if (!relay.modern || detach.state() === 'online') {
          try {
            await checkIngress(relay, certificate, signal);
            return;
          } catch {
            signal.throwIfAborted();
          }
        }
        await delay(relay.modern ? 150 : 500, undefined, { signal });
      }
    },
    invitation: [
      version,
      address,
      relay?.channel ?? relay?.ingress ?? port,
      pin,
      nonce,
      expires,
    ].join('|'),
  };
}
