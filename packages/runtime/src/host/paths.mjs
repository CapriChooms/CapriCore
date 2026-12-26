import { existsSync, lstatSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundledLlamaPath, LEGACY_LLAMA_VERSION, llamaBundleReady } from './llama-bundle.mjs';

export const resourceRoot = path.resolve(fileURLToPath(new URL('../../../../', import.meta.url)));

function linked(file) {
  return lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

/** A bundle marker can be broken when the previous copy of the app has moved. */
export function packagedMacRoot(source, { home = homedir(), exists = linked } = {}) {
  if (!/\.app\/Contents\/Resources\/capri$/u.test(source.split(path.sep).join('/'))) return null;
  const support = path.join(home, 'Library', 'Application Support', 'CapriCore');
  return exists(path.join(support, '.capri-bundle')) ? support : null;
}

/** A packaged Mac app keeps its mutable installation outside the signed bundle.
 * Source checkouts and other platforms keep their installation-relative paths. */
export function runtimeRoot(
  source,
  { platform = process.platform, env = process.env, packaged = packagedMacRoot } = {},
) {
  if (platform !== 'darwin') return source;
  const directory = env.CAPRI_MACOS_RUNTIME_ROOT;
  if (!directory) return packaged(source) ?? source;
  if (!path.isAbsolute(directory)) throw new Error('CAPRI_MACOS_RUNTIME_ROOT must be absolute.');
  return path.resolve(directory);
}

export const root = runtimeRoot(resourceRoot);
export const paths = Object.freeze({
  root,
  data: path.join(root, 'data'),
  logs: path.join(root, 'logs'),
  cache: path.join(root, '.runtime'),
  config: path.join(root, 'config'),
});
const isFile = (file) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

export function findExecutable(
  name,
  { env = process.env, platform = process.platform, extra = [] } = {},
) {
  const extension = platform === 'win32' ? '.exe' : '';
  const folders = (env.PATH ?? env.Path ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .filter(Boolean);
  return (
    [...extra, ...folders.map((folder) => path.join(folder, name + extension))].find(
      (file) => file && isFile(file),
    ) ?? null
  );
}

export function resolveExecutables(
  settings,
  {
    env = process.env,
    executable = process.execPath,
    platform = process.platform,
    arch = process.arch,
    installation = root,
  } = {},
) {
  const explicit = (variable, fallback) => {
    if (!env[variable]) return fallback;
    if (!path.isAbsolute(env[variable]) || !isFile(env[variable]))
      throw new Error(variable + ' must point to an existing executable.');
    return env[variable];
  };
  const bundledNode =
    platform === 'win32'
      ? path.join(installation, `.runtime/node-v${settings.nodeVersion}-win-x64/node.exe`)
      : null;
  const node = explicit(
    'CAPRI_NODE_PATH',
    findExecutable('node', {
      env,
      platform,
      extra: [/^node(?:\.exe)?$/i.test(path.basename(executable)) ? executable : null, bundledNode],
    }),
  );
  const legacyWindows =
    platform === 'win32' && settings.llamaVersion !== LEGACY_LLAMA_VERSION
      ? bundledLlamaPath(installation, LEGACY_LLAMA_VERSION, platform)
      : null;
  const llama = explicit(
    'CAPRI_LLAMA_PATH',
    findExecutable('llama-server', {
      env,
      platform,
      extra:
        platform === 'win32'
          ? [bundledLlamaPath(installation, settings.llamaVersion, platform)]
          : platform === 'darwin'
            ? [installation, resourceRoot].map((directory) =>
                bundledLlamaPath(directory, settings.llamaVersion, platform, arch),
              )
            : [],
    }) ?? (legacyWindows && llamaBundleReady(legacyWindows) ? legacyWindows : null),
  );
  return Object.freeze({
    node,
    llama,
    openclaw: path.join(resourceRoot, 'node_modules/openclaw/openclaw.mjs'),
  });
}

export function requireExecutable(value, name) {
  if (!value || !existsSync(value))
    throw new Error(`${name} is not installed. See docs/installation.md or run npm run doctor.`);
  return value;
}
