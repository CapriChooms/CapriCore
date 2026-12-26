// SPDX-License-Identifier: GPL-3.0-only
import { approvedUrl, listReleases } from './github.mjs';
import { REPOSITORY, parseVersion } from './releases.mjs';

const origin = 'https://github.com';
const repositoryUrl = `${origin}/${REPOSITORY}/releases`;
const redirects = [301, 302, 303, 307, 308];

export function linuxReleaseUrl(tag, name) {
  const { version, pre } = parseVersion(tag);
  const archive = `Capri-${version}-linux-x86_64.tar.gz`;
  if (pre.length || ![archive, archive + '.sha256'].includes(name))
    throw new Error('Unapproved Linux update asset');
  return new URL(`${repositoryUrl}/download/${tag}/${name}`);
}

export function approveLinuxAssetUrl(value, expected) {
  const url = new URL(value);
  if (url.href === expected.href) return url;
  // The download is public. Do not fetch an API endpoint or another release URL after redirect.
  if (
    ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(url.hostname)
  )
    return approvedUrl(url);
  throw new Error('Unapproved Linux update redirect');
}

async function releaseAssetResponse(url, { signal, fetchImpl }, method) {
  const expected = url;
  for (let count = 0; count < 4; count++) {
    const response = await fetchImpl(url, {
      signal,
      method,
      redirect: 'manual',
      credentials: 'omit',
    });
    if (response.ok) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!redirects.includes(response.status) || !location) break;
    url = approveLinuxAssetUrl(new URL(location, url), expected);
  }
  throw new Error('Could not fetch the official Linux release asset');
}

async function latestLinuxRelease({ fetchImpl = fetch, signal }) {
  signal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(7000)]);
  const latest = `${repositoryUrl}/latest`;
  const response = await fetchImpl(latest, {
    signal,
    method: 'HEAD',
    redirect: 'manual',
    credentials: 'omit',
  });
  const location = response.headers.get('location');
  await response.body?.cancel();
  if (!redirects.includes(response.status) || !location)
    throw new Error('Could not identify the latest stable release');
  const url = new URL(location, latest);
  const tag = url.pathname.split('/').at(-1);
  const { version, pre } = parseVersion(tag);
  if (pre.length || url.href !== `${repositoryUrl}/tag/${tag}`)
    throw new Error('Unapproved latest release redirect');
  const name = `Capri-${version}-linux-x86_64.tar.gz`;
  const options = { signal, fetchImpl };
  const checksum = await releaseAssetResponse(
    linuxReleaseUrl(tag, name + '.sha256'),
    options,
    'GET',
  );
  const chunks = [];
  let length = 0;
  for await (const chunk of checksum.body) {
    length += chunk.length;
    if (length > 1024) throw new Error('Linux release checksum file is too large');
    chunks.push(chunk);
  }
  const [digest, filename, extra] = Buffer.concat(chunks).toString('utf8').trim().split(/\s+/u);
  if (!/^[a-f0-9]{64}$/.test(digest) || ![name, '*' + name].includes(filename) || extra)
    throw new Error('Invalid Linux release checksum');
  const payload = await releaseAssetResponse(linuxReleaseUrl(tag, name), options, 'HEAD');
  const size = Number(payload.headers.get('content-length'));
  await payload.body?.cancel();
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Invalid Linux release size');
  return {
    tag_name: tag,
    downloadSource: 'github-release',
    assets: [{ name, state: 'uploaded', size, digest: `sha256:${digest}` }],
  };
}

export async function listLinuxReleases(options = {}) {
  try {
    return await listReleases({
      ...options,
      signal: AbortSignal.any([
        ...(options.signal ? [options.signal] : []),
        AbortSignal.timeout(6500),
      ]),
    });
  } catch (primaryError) {
    options.signal?.throwIfAborted();
    try {
      return [await latestLinuxRelease(options)];
    } catch {
      options.signal?.throwIfAborted();
      throw primaryError;
    }
  }
}
