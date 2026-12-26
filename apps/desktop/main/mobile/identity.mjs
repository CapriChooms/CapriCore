// SPDX-License-Identifier: GPL-3.0-only
import { generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import { dnsName, matchAddress } from './network.mjs';
import { isIPv4 } from 'node:net';

// Minimal X.509 v3 encoding for a single ephemeral, self-signed TLS server.
// Only a single validated IP or DNS SAN is permitted. The private key never leaves Node.
function der(tag, ...parts) {
  const payload = Buffer.concat(parts);
  const n = payload.length;
  const length = n < 128 ? [n] : n < 256 ? [129, n] : [130, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), payload]);
}
const seq = (...values) => der(0x30, ...values);
const hex = (value) => Buffer.from(value, 'hex');
function instant(ms) {
  const iso = new Date(ms).toISOString();
  return der(0x17, Buffer.from(iso.slice(2, 19).replace(/\D/g, '') + 'Z'));
}

export function portableIdentity(ip, { server = false } = {}) {
  if (!isIPv4(ip) && !dnsName(ip)) throw Error('Invalid mobile address');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const algorithm = seq(hex('06082a8648ce3d040302')); // ecdsa-with-SHA256
  const cn = seq(der(0x31, seq(hex('0603550403'), der(0x0c, Buffer.from('Capri Mobile Host')))));
  const name = isIPv4(ip)
    ? der(0x87, Buffer.from(ip.split('.').map(Number)))
    : der(0x82, Buffer.from(ip, 'ascii'));
  const san = seq(hex('0603551d11'), der(4, seq(name)));
  const usage = seq(hex('0603551d25'), der(4, seq(hex('06082b06010505070301'))));
  const now = Date.now();
  const tbs = seq(
    hex('a003020102'),
    der(2, hex('01'), randomBytes(16)),
    algorithm,
    cn,
    seq(instant(now - 300000), instant(now + 86400000 * (server ? 365 : 1))),
    cn,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(san, usage)),
  );
  const certificate = new X509Certificate(
    seq(tbs, algorithm, der(3, hex('00'), sign('sha256', tbs, privateKey))),
  );
  if (!matchAddress(certificate, ip) || !certificate.verify(publicKey))
    throw Error('Invalid mobile identity');
  return {
    certificate,
    tls: { cert: certificate.toString(), key: privateKey.export({ format: 'pem', type: 'pkcs8' }) },
  };
}
