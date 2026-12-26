// SPDX-License-Identifier: GPL-3.0-only
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

export const ELECTRON_RUNTIME_FILES = [
  'electron.exe',
  'icudtl.dat',
  'resources.pak',
  'v8_context_snapshot.bin',
  'locales/en-US.pak',
];

const framework = 'Electron.app/Contents/Frameworks/Electron Framework.framework';
const macRuntimeFiles = [
  'Electron.app/Contents/MacOS/Electron',
  'Electron.app/Contents/Info.plist',
  framework + '/Electron Framework',
  framework + '/Resources/icudtl.dat',
  framework + '/Resources/resources.pak',
];

export const electronBundleReceiptPath = (directory) =>
  path.join(directory, 'dist/.capri-runtime.json');

export function electronRuntimeFiles(platform = 'win32', arch = process.arch) {
  if (platform === 'darwin')
    return [
      ...macRuntimeFiles,
      framework +
        '/Resources/v8_context_snapshot.' +
        (arch === 'x64' ? 'x86_64' : 'arm64') +
        '.bin',
    ];
  return platform === 'linux'
    ? ELECTRON_RUNTIME_FILES.map((name) => (name === 'electron.exe' ? 'electron' : name))
    : ELECTRON_RUNTIME_FILES;
}

function executableHeader(file, platform) {
  const descriptor = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(4);
    if (readSync(descriptor, bytes) !== bytes.length) return false;
    if (platform === 'win32') return bytes[0] === 0x4d && bytes[1] === 0x5a;
    if (platform === 'linux') return bytes.readUInt32BE() === 0x7f454c46;
    return [0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(
      bytes.readUInt32BE(),
    );
  } finally {
    closeSync(descriptor);
  }
}

/** Inspect without requiring Electron: recent versions download lazily on require(). */
export function electronBundleReady(
  packageDirectory,
  expectedVersion,
  platform = 'win32',
  arch = process.arch,
) {
  try {
    const version = JSON.parse(
      readFileSync(path.join(packageDirectory, 'package.json'), 'utf8'),
    ).version;
    if (!version || (expectedVersion && version !== expectedVersion)) return false;
    if (
      readFileSync(path.join(packageDirectory, 'dist/version'), 'utf8').trim().replace(/^v/, '') !==
      version
    )
      return false;
    const files = electronRuntimeFiles(platform, arch);
    const base = path.join(packageDirectory, 'dist');
    const receiptPath = electronBundleReceiptPath(packageDirectory);
    if (existsSync(receiptPath)) {
      const info = lstatSync(receiptPath);
      if (!info.isFile() || info.nlink !== 1 || info.size > 65536) return false;
    }
    const receipt = existsSync(receiptPath) ? JSON.parse(readFileSync(receiptPath, 'utf8')) : null;
    if (
      receipt &&
      (receipt.schemaVersion !== 1 || receipt.platform !== platform || receipt.version !== version)
    )
      return false;
    const ready = files.every((name) => {
      const info = statSync(path.join(base, name));
      const entry = receipt?.files?.[name];
      return (
        info.isFile() &&
        info.size >= 4 &&
        (!receipt ||
          (entry?.bytes === info.size &&
            entry.updated === info.mtimeMs &&
            /^[a-f0-9]{64}$/u.test(entry.sha256 ?? '')))
      );
    });
    return ready && executableHeader(path.join(base, files[0]), platform);
  } catch {
    return false;
  }
}
