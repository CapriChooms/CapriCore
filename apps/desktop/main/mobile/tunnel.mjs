// SPDX-License-Identifier: GPL-3.0-only
import tls from 'node:tls';
import net from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { get } from 'node:https';
import { once } from 'node:events';
import { dnsName, hostedRelayLookup, relayHost, relayLookup } from './network.mjs';

export { relayHost };
const protocol = 'capri-relay-v1';
export function hostedRelay() {
  const secret = randomBytes(32);
  return {
    ip: relayHost,
    ingress: 443,
    modern: true,
    token: secret.toString('hex'),
    channel: createHash('sha256').update(secret).digest('hex'),
  };
}

// Only a fixed origin is contacted. Routing material travels inside TLS after
// the upgrade, never in the request URL, HTTP headers or access logs.
function upgrade(signal) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error('Relay unavailable'));
    const req = get({
      ...options(relayHost, 443),
      lookup: hostedRelayLookup,
      agent: false,
      path: '/api/mobile/relay/v1',
      signal,
      headers: { Connection: 'Upgrade', Upgrade: protocol },
    });
    req.once('error', fail);
    req.once('response', (res) => {
      res.destroy();
      fail();
    });
    req.once('upgrade', (res, socket, head) => {
      if (
        signal.aborted ||
        res.statusCode !== 101 ||
        res.headers.upgrade !== protocol ||
        head.length
      ) {
        socket.destroy();
        return fail();
      }
      socket.on('error', () => socket.destroy());
      resolve(socket);
    });
  });
}

export async function connectPhone(channel, signal) {
  if (!/^[0-9a-f]{64}$/.test(channel)) throw Error('Invalid channel');
  const pipe = await upgrade(signal);
  const close = () => pipe.destroy();
  signal.addEventListener('abort', close, { once: true });
  pipe.once('close', () => signal.removeEventListener('abort', close));
  try {
    signal.throwIfAborted();
    pipe.write(Buffer.concat([Buffer.from('M'), Buffer.from(channel, 'hex')]));
    await new Promise((resolve, reject) => {
      const failed = () => reject(Error('PC unavailable'));
      pipe.once('close', failed);
      pipe.once('readable', () => {
        if (pipe.read(1)?.[0] !== 1) return failed();
        pipe.off('close', failed);
        resolve();
      });
    });
    return pipe;
  } catch (error) {
    pipe.destroy();
    throw error;
  }
}

function options(ip, port, ca) {
  return {
    host: ip,
    port,
    ca,
    minVersion: 'TLSv1.3',
    rejectUnauthorized: true,
    ...(dnsName(ip) ? { servername: ip, lookup: relayLookup, family: 4 } : {}),
  };
}

// This connects all the way back to our own ephemeral listener via the public phone port.
// The relay's certificate cannot stand in for the PC certificate.
export async function checkIngress(relay, certificate, signal) {
  const pipe = relay.channel ? await connectPhone(relay.channel, signal) : undefined;
  const probe = tls.connect({
    ...options(relay.ip, relay.ingress, certificate.toString()),
    socket: pipe,
  });
  probe.on('error', () => probe.destroy());
  try {
    await once(probe, 'secureConnect', { signal });
    if (!probe.getPeerX509Certificate()?.raw.equals(certificate.raw))
      throw Error('Unexpected public route');
  } finally {
    probe.destroy();
    pipe?.destroy();
  }
}

export function attachRelay({ ip, token, ca, control, modern, channel }, port) {
  const sockets = new Set();
  const idle = new Set();
  const lifetime = new AbortController();
  let opening = 0;
  let stopped = false,
    retry,
    failures = 0,
    ready = false;
  const state = () =>
    stopped ? 'closed' : idle.size ? 'online' : ready ? 'reconnecting' : 'connecting';
  function fill() {
    clearTimeout(retry);
    retry = undefined;
    if (stopped) return;
    const free = 2 - opening - [...sockets].filter((s) => !s.assigned).length;
    for (let i = 0; i < free && sockets.size + opening < 10; i++) open();
  }
  function reconnect() {
    if (stopped || retry) return;
    const delay = Math.min(15000, 400 * 2 ** Math.min(failures++, 5)) + Math.random() * 200;
    retry = setTimeout(fill, delay).unref();
  }
  async function open() {
    let pipe;
    opening++;
    try {
      pipe = channel
        ? await upgrade(AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)]))
        : tls.connect({
            ...options(ip, control, ca),
            ...(modern ? { ALPNProtocols: ['capri-relay/1'] } : {}),
          });
    } catch {
      reconnect();
      return;
    } finally {
      opening--;
    }
    if (stopped || pipe.destroyed) {
      pipe.destroy();
      reconnect();
      return;
    }
    sockets.add(pipe);
    pipe.setTimeout(8000, () => pipe.destroy());
    pipe.on('error', () => pipe.destroy());
    pipe.once('close', () => {
      sockets.delete(pipe);
      idle.delete(pipe);
      if (stopped || retry || sockets.size >= 10) return;
      if (pipe.assigned) return fill();
      reconnect();
    });
    function register() {
      if (stopped || (!channel && modern && pipe.alpnProtocol !== 'capri-relay/1'))
        return pipe.destroy();
      const secret = Buffer.from(token, 'hex');
      pipe.write(channel ? Buffer.concat([Buffer.from('P'), secret]) : secret);
      if (!modern) pipe.setTimeout(65000);
      function accept() {
        let byte;
        while ((byte = pipe.read(1)) !== null) {
          if (stopped) return pipe.destroy();
          if (modern && byte[0] === 2) {
            idle.add(pipe);
            failures = 0;
            ready = true;
            pipe.setTimeout(42000);
            continue;
          }
          if (byte[0] !== 1 || (modern && !idle.has(pipe))) return pipe.destroy();
          pipe.off('readable', accept);
          pipe.assigned = true;
          failures = 0;
          idle.delete(pipe);
          pipe.setTimeout(190000);
          fill();
          const local = net.connect(port, '127.0.0.1');
          local.on('error', () => local.destroy());
          pipe.once('close', () => local.destroy());
          local.once('close', () => pipe.destroy());
          local.once('connect', () => {
            if (stopped || pipe.destroyed) return local.destroy();
            if (channel) pipe.write(Buffer.of(3));
            local.pipe(pipe);
            pipe.pipe(local);
          });
          return;
        }
      }
      pipe.on('readable', accept);
    }
    if (channel) register();
    else pipe.once('secureConnect', register);
  }
  function stop() {
    stopped = true;
    lifetime.abort();
    clearTimeout(retry);
    for (const s of sockets) {
      if (channel && idle.has(s) && s.writable) {
        s.end(Buffer.of(0));
        setTimeout(() => s.destroy(), 500).unref();
      } else s.destroy();
    }
  }
  stop.state = state;
  try {
    fill();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
