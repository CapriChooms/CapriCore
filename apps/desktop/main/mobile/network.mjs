// SPDX-License-Identifier: GPL-3.0-only
import { isIPv4 } from 'node:net';
import { X509Certificate } from 'node:crypto';
import { open } from 'node:fs/promises';
import dns from 'node:dns';

export const relayHost = 'capri-core.com';

export const lanIP = (ip) =>
  isIPv4(ip) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
export const meshIP = (ip) => isIPv4(ip) && /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);
export const publicIP = (ip) =>
  isIPv4(ip) &&
  !lanIP(ip) &&
  !meshIP(ip) &&
  !/^(?:0|127|169\.254|192\.0\.0|192\.0\.2|192\.88\.99|198\.1[89]|198\.51\.100|203\.0\.113|22[4-9]|2[3-5]\d)\./.test(
    ip,
  );

export function dnsName(name) {
  return (
    typeof name === 'string' &&
    name.length <= 120 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name) &&
    !/\.(?:localhost|local|internal|onion|invalid|test|home|lan|arpa)$/.test(name)
  );
}

export function matchAddress(cert, name) {
  return isIPv4(name)
    ? !!cert.checkIP(name)
    : dnsName(name) && !!cert.checkHost(name, { subject: 'never', wildcards: false });
}

// Restrict each outbound connection to the verified DNS result. No second lookup.
export function relayLookup(name, options, done) {
  lookupIPv4(name, options, done, false);
}

// Only the built-in HTTPS upgrade can use a VPN's synthetic DNS addresses.
// The URL, SNI and certificate identity remain fixed to the relay hostname.
export function hostedRelayLookup(name, options, done) {
  if (name !== relayHost) return done(Error('Unexpected hosted relay'));
  lookupIPv4(name, options, done, true);
}

function lookupIPv4(name, options, done, hosted) {
  dns.lookup(name, { family: 4, all: true }, (error, rows) => {
    let addresses = rows?.filter((row) => publicIP(row.address));
    if (hosted && !error && !addresses?.length) {
      addresses = rows?.filter(({ address }) => isIPv4(address) && /^198\.1[89]\./.test(address));
    }
    if (error || !addresses?.length) return done(Error('No public IPv4 for relay'));
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, 4);
  });
}

export function interfaceChoices(interfaces, mode) {
  if (!['lan', 'mesh'].includes(mode)) throw Error('Invalid network');
  const results = new Set();
  for (const [name, entries] of Object.entries(interfaces)) {
    // A mobile carrier may also assign a CGNAT address. Require a VPN interface.
    if (mode === 'mesh' && !/^(?:tailscale(?:\d+| \d+)?|utun\d+)$/i.test(name)) continue;
    for (const entry of entries ?? []) {
      if (!entry.internal && (mode === 'mesh' ? meshIP : lanIP)(entry.address))
        results.add(entry.address);
    }
  }
  return [...results];
}

export function relayProfile(data) {
  if (
    !data ||
    data.format !== 'capri-relay-v1' ||
    !(publicIP(data.host) || dnsName(data.host)) ||
    ![443, 9443].includes(data.ingress) ||
    data.control !== 9444 ||
    typeof data.token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.token) ||
    typeof data.certificate !== 'string' ||
    !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(
      data.certificate,
    )
  )
    throw Error('Invalid relay profile');
  const cert = new X509Certificate(data.certificate);
  if (
    !matchAddress(cert, data.host) ||
    Date.parse(cert.validTo) <= Date.now() ||
    Date.parse(cert.validFrom) > Date.now()
  )
    throw Error('Invalid relay certificate');
  return {
    ip: data.host,
    ingress: data.ingress,
    control: data.control,
    token: data.token,
    ca: cert.toString(),
    modern: true,
  };
}

// Only a path selected in a native dialog is accepted. Never pass the key into a renderer.
export async function readProfile(file) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size < 1 || info.size > 16384) throw Error('Invalid relay file');
    const buf = Buffer.alloc(info.size);
    if ((await handle.read(buf)).bytesRead !== buf.length) throw Error('Short read');
    return relayProfile(JSON.parse(buf.toString('utf8')));
  } finally {
    await handle.close();
  }
}
