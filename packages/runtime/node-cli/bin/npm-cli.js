// SPDX-License-Identifier: GPL-3.0-only
// Run the CLI from Capri's Node installation, never a package selected via PATH or cwd.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const bin = path.dirname(process.execPath);
const base = process.platform === 'win32' ? bin : path.resolve(bin, '../lib');
const cli = path.join(base, 'node_modules/npm/bin/npm-cli.js');
if (
  process.versions.bun ||
  !fs.existsSync(cli) ||
  fs.realpathSync(cli) === fs.realpathSync(__filename)
) {
  throw new Error('Use the supported Node distribution with its bundled npm CLI.');
}
process.argv[1] = cli;
require(cli);
