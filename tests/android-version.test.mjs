// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions } from '../packages/runtime/src/release-version.mjs';
import {
  androidVersion,
  privateAndroidRelease,
  verifyAndroidVersion,
} from '../tools/release/android-version.mjs';

test('Android E numbers and stable versions follow desktop release precedence', () => {
  const versions = ['1.0.1E1', '1.0.1E2', '1.0.1E3', '1.0.1E10', '1.0.1', '1.0.2E1'];
  const tags = versions.map((v) => androidVersion(v));
  assert.equal(tags[3], '1.0.1-experimental.10');
  assert.deepEqual(tags.toReversed().sort(compareVersions), tags);
  for (const invalid of ['01.0.1', '1.00.1', '1.0.1E0', '1.0.1E01', '1.0.1E10000', '1.0.1beta'])
    assert.throws(() => androidVersion(invalid));
});

test('the release gate rejects ambiguous builds, regressions and package aliases', () => {
  const options = {
    variant: 'production',
    privateRelease: true,
    filename: 'app-privateRelease.apk',
  };
  const old = { versionName: '1.0.1', versionCode: 70 };
  const next = { versionName: '1.0.2E1', versionCode: 72 };
  verifyAndroidVersion(next, old, options);
  verifyAndroidVersion({ versionName: '1.0.2', versionCode: 73 }, next, {
    ...options,
    privateRelease: false,
  });
  assert.throws(() => verifyAndroidVersion(old, null, options), /Private builds/);
  assert.throws(() => verifyAndroidVersion({ ...next, versionCode: 70 }, old, options), /code/);
  for (const versionName of ['1.0.1E9', '1.0.2E1'])
    assert.throws(
      () => verifyAndroidVersion({ versionName, versionCode: 73 }, next, options),
      /increase/,
    );
  const filename = 'CapriCore-Mobile-1.0.2E1-Prototype-72.apk';
  assert.throws(() => verifyAndroidVersion(next, old, { ...options, filename }), /name/);
  verifyAndroidVersion(next, old, { ...options, variant: 'prototype', filename });
});

test('private Android buttons ignore upload date, unnumbered previews, test packages and drafts', () => {
  function release(tag, name, digest = 'A') {
    return {
      tag_name: tag,
      published_at: '2026-01-01',
      assets: [{ state: 'uploaded', size: 200, name, digest }],
    };
  }
  const newest = release('mobile-v1.0.1-experimental.3', 'CapriCore-Android-1.0.1E3.apk');
  const history = [
    release('v1.5.1-experimental.1', 'CapriCore-Android-1.0.1.apk'),
    release('v1.5.1-experimental.4', 'CapriCore-Mobile-1.0.2E1-Prototype-72.apk'),
    release('v1.5.1-experimental.5', 'CapriCore-Mobile-1.0.2E1-Android.apk'),
    release('v1.5.1-experimental.2', 'CapriCore-Android-1.0.1E2.apk'),
    { ...release('v1.5.2-experimental.2', 'CapriCore-Android-1.0.2E2.apk'), draft: true },
    newest,
  ];
  for (const rows of [history, history.toReversed()])
    assert.equal(privateAndroidRelease(rows).asset, newest.assets[0]);
  const duplicate = release('v1.5.2-experimental.3', 'CapriCore-Android-1.0.1E3.apk', 'B');
  assert.throws(() => privateAndroidRelease([...history, duplicate]), /Conflicting/);
});
