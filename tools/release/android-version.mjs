// SPDX-License-Identifier: GPL-3.0-only
import { compareVersions, parseVersion } from '../../packages/runtime/src/release-version.mjs';

// The APK, not the enclosing desktop tag, owns the Android version.
// Only old private releases have an unnamed first preview.
export function androidVersion(name, legacyPreview = false) {
  const match = /^(\d{1,3}\.\d{1,3}\.\d{1,3})(?:E([1-9]\d{0,3}))?$/.exec(name);
  if (!match) throw Error('Invalid Android version: ' + name);
  const base = parseVersion(match[1]).version;
  const experiment = match[2] ?? (legacyPreview ? '0' : null);
  return experiment === null ? base : base + '-experimental.' + experiment;
}

export function verifyAndroidVersion(current, previous, { variant, privateRelease, filename }) {
  const { versionName, versionCode } = current;
  const version = androidVersion(versionName);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2_100_000_000)
    throw Error('Invalid Android versionCode');
  const named = /^CapriCore-/i.test(filename);
  if (variant === 'production' || named) {
    if (version.includes('-experimental.') !== privateRelease)
      throw Error('Private builds require X.Y.ZEn and stable builds require X.Y.Z');
  }
  const canonical =
    variant === 'production'
      ? 'CapriCore-Android-' + versionName + '.apk'
      : 'CapriCore-Mobile-' + versionName + '-Prototype-' + versionCode + '.apk';
  if (named && filename !== canonical) throw Error('Expected the versioned APK name ' + canonical);
  if (!previous) return;
  if (previous.versionCode >= versionCode) throw Error('Version code must increase on update.');
  if (compareVersions(version, androidVersion(previous.versionName)) <= 0)
    throw Error('Android version must increase, including the experiment number.');
}

export function privateAndroidRelease(releases) {
  let best;
  let conflict = false;
  for (const release of releases) {
    if (
      release.draft ||
      !release.published_at ||
      !/^(?:mobile-v\d+\.\d+\.\d+(?:-experimental\.\d+)?|v\d+\.\d+\.\d+-experimental\.\d+)$/.test(
        release.tag_name,
      )
    )
      continue;
    for (const asset of release.assets) {
      if (asset.state !== 'uploaded' || !(asset.size > 0 && asset.size <= 256 * 1024 * 1024))
        continue;
      const version =
        asset.name.match(/^CapriCore-Android-([\d.E]+)\.apk$/)?.[1] ??
        asset.name.match(/^CapriCore-Mobile-(0\.[\d.E]+)-Android\.apk$/)?.[1];
      if (!version) continue;
      let order;
      try {
        order = androidVersion(version, true);
      } catch {
        continue;
      }
      const cmp = best ? compareVersions(order, best.order) : 1;
      if (cmp > 0) {
        best = { release, asset, version, order };
        conflict = false;
      } else if (cmp === 0 && asset.digest !== best.asset.digest) {
        conflict = true;
      }
    }
  }
  if (conflict) throw Error('Conflicting Android APKs for ' + best.version);
  return best;
}
