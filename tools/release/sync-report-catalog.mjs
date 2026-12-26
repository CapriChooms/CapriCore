// SPDX-License-Identifier: GPL-3.0-only
// The website deploy tree lives outside the desktop checkout.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder, flag] = process.argv.slice(2);
if (!folder || (flag && flag !== '--check'))
  throw new Error(
    'Usage: node tools/release/sync-report-catalog.mjs <website-deploy-dir> [--check]',
  );
const data = await readFile(new URL('../../apps/shared/report-categories.json', import.meta.url));
const target = join(folder, 'report-categories.json');
if (flag === '--check') {
  if (!data.equals(await readFile(target)))
    throw new Error('Website report catalog is out of date');
} else {
  await writeFile(target, data);
}
