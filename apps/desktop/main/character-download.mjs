// SPDX-License-Identifier: GPL-3.0-only
import {
  characterArtifactUrl,
  characterCatalog,
} from '../../../packages/characters/src/catalog.mjs';
import { assetUrl, githubFetch, listReleases } from '../../../packages/updater/src/github.mjs';
import { EXPERIMENTAL_REPOSITORY } from '../../../packages/updater/src/releases.mjs';

/** Use saved experimental-update access only for an exact pinned release asset. */
export function characterArchiveFetch({
  catalog = characterCatalog,
  credential,
  releases = listReleases,
  fetchImpl = fetch,
} = {}) {
  const publishedArtifacts = new Map(
    catalog.characters.flatMap(({ revisions, voices }) =>
      [...revisions, ...voices].map(({ artifact }) => [artifact.url, artifact]),
    ),
  );
  return async (input, options) => {
    const url = characterArtifactUrl(input);
    const [owner, repo, , , tag, file] = url.pathname.split('/').slice(1);
    if (url.hostname !== 'github.com' || `${owner}/${repo}` !== EXPERIMENTAL_REPOSITORY)
      return fetchImpl(url, options);
    const pinned = publishedArtifacts.get(url.href);
    if (!pinned) throw new Error('The character download is no longer in the catalog.');
    const token = await credential();
    if (!token) {
      const error = new Error(
        'Connect GitHub in Updates or use a verified local character archive.',
      );
      error.code = 'CHARACTER_ACCESS_REQUIRED';
      throw error;
    }
    const repository = EXPERIMENTAL_REPOSITORY;
    const available = await releases({ repository, token, signal: options?.signal, fetchImpl });
    const release = available.find(
      (item) => !item.draft && item.prerelease && item.tag_name === tag,
    );
    const asset = release?.assets?.find(
      (item) =>
        item.name === file &&
        item.state === 'uploaded' &&
        item.size === pinned.bytes &&
        item.digest === 'sha256:' + pinned.sha256 &&
        Number.isSafeInteger(item.id) &&
        item.id > 0,
    );
    if (!asset) throw new Error('The verified character archive is not available in this release.');
    const load = githubFetch({ repository, token, fetchImpl });
    return load(assetUrl(asset.id, repository), {
      ...options,
      headers: { ...options?.headers, accept: 'application/octet-stream' },
    });
  };
}
