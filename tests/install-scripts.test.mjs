// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const fixtures = [
  ['linux', 'Linux', 'install-capri.test.sh'],
  ['darwin', 'macOS', 'install-capri-macos.test.sh'],
];

for (const [system, platform, filename] of fixtures) {
  test(
    `${platform} installer fixtures`,
    { skip: process.platform !== system && `requires ${platform}`, timeout: 180_000 },
    (context) => {
      const fixture = fileURLToPath(
        new URL(`../scripts/install/tests/${filename}`, import.meta.url),
      );
      const result = spawnSync('/bin/bash', [fixture], { encoding: 'utf8', timeout: 170_000 });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      context.diagnostic(result.stdout.trim());
    },
  );
}
