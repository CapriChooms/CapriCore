// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { canRetry, resumableArtifact } from '../../installer/src/resumable-download.mjs';
import { fileHash } from '../../installer/src/download.mjs';
import { approvedUrl, assetUrl, githubFetch } from './github.mjs';
import { gitlabAssetUrl } from './gitlab.mjs';
import { approveLinuxAssetUrl, linuxReleaseUrl } from './linux-release.mjs';
import { parseVersion, REPOSITORY } from './releases.mjs';

function downloadMirror(asset, folder, { tag, signal, progress, fetchImpl }) {
  const expected = gitlabAssetUrl(tag, asset.name);
  return resumableArtifact(
    { url: expected.href, sha256: asset.sha256, bytes: asset.bytes },
    path.join(folder, 'gitlab'),
    { signal, progress, fetchImpl },
    {
      artifactUrl(value) {
        const url = new URL(value);
        if (url.href !== expected.href) throw new Error('Unapproved GitLab update URL');
        return url;
      },
      fileHash,
    },
  );
}

function downloadLinuxRelease(asset, folder, { tag, signal, progress, fetchImpl }) {
  const expected = linuxReleaseUrl(tag, asset.name);
  return resumableArtifact(
    { url: expected.href, sha256: asset.sha256, bytes: asset.bytes },
    path.join(folder, 'github-release'),
    { signal, progress, fetchImpl },
    { artifactUrl: (url) => approveLinuxAssetUrl(url, expected), fileHash },
  );
}

export async function downloadUpdate(
  asset,
  folder,
  {
    token,
    repository = REPOSITORY,
    tag,
    source,
    signal,
    progress = () => {},
    fetchImpl = fetch,
  } = {},
) {
  const mirrorOptions = { tag, signal, progress, fetchImpl };
  if (source === 'github-release') {
    if (repository !== REPOSITORY) throw new Error('Unapproved Linux update repository');
    return downloadLinuxRelease(asset, folder, mirrorOptions);
  }
  if (source === 'gitlab') {
    if (repository !== REPOSITORY) throw new Error('Unapproved GitLab update repository');
    return downloadMirror(asset, folder, mirrorOptions);
  }
  const request = githubFetch({ token, repository, fetchImpl, allowAnonymousFallback: true });
  try {
    return await resumableArtifact(
      { url: assetUrl(asset.id, repository), sha256: asset.sha256, bytes: asset.bytes },
      folder,
      {
        signal,
        progress,
        fetchImpl: (url, options) =>
          request(url, {
            ...options,
            headers: { ...options.headers, accept: 'application/octet-stream' },
          }),
      },
      { artifactUrl: (url) => approvedUrl(url, repository), fileHash },
    );
  } catch (error) {
    signal?.throwIfAborted();
    if (
      repository !== REPOSITORY ||
      !tag ||
      parseVersion(tag).pre.length ||
      !([401, 403, 404].includes(error.httpStatus) || canRetry(error))
    )
      throw error;
    if (asset.name.endsWith('-linux-x86_64.tar.gz'))
      return downloadLinuxRelease(asset, folder, mirrorOptions);
    // Keep GitHub's size and checksum if its metadata already selected this artifact.
    return downloadMirror(asset, folder, mirrorOptions);
  }
}
