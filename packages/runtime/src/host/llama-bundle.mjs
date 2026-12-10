// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import {
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
} from 'node:fs';
import { noLinks } from '../huggingface/artifacts.mjs';

export const LLAMA_VULKAN_FILES = Object.freeze([
  'llama-server.exe',
  'llama-server-impl.dll',
  'llama-common.dll',
  'llama.dll',
  'mtmd.dll',
  'ggml.dll',
  'ggml-base.dll',
  'ggml-cpu-x64.dll',
  'ggml-vulkan.dll',
  'libomp.dll',
]);

// The filenames are the @rpath dependencies of the official b13030 Intel server.
export const LLAMA_MACOS_X64_FILES = Object.freeze([
  'llama-server',
  'libllama-server-impl.dylib',
  'libllama-common.1.dylib',
  'libmtmd.1.dylib',
  'libllama.1.dylib',
  'libggml.1.dylib',
  'libggml-base.1.dylib',
  'libggml-cpu.1.dylib',
  'libggml-blas.1.dylib',
  'libggml-rpc.1.dylib',
]);
export const LLAMA_METAL_FILES = Object.freeze([...LLAMA_MACOS_X64_FILES, 'libggml-metal.1.dylib']);
export const LEGACY_LLAMA_VERSION = 'b12317';

export function bundledLlamaPath(
  runtimeRoot,
  version,
  platform = process.platform,
  arch = process.arch,
) {
  const mac = platform === 'darwin';
  const directory = mac ? (arch === 'x64' ? 'macos-x64' : 'metal') : 'vulkan';
  const executable = mac ? 'llama-server' : 'llama-server.exe';
  return path.join(runtimeRoot, '.runtime', `llama-${version}-${directory}`, executable);
}

export function llamaBundleReady(executable) {
  const directory = path.dirname(executable);
  const name = path.basename(directory);
  let files = LLAMA_VULKAN_FILES;
  if (path.basename(executable) === 'llama-server') {
    files = name.endsWith('-macos-x64') ? LLAMA_MACOS_X64_FILES : LLAMA_METAL_FILES;
    if (name === `llama-${LEGACY_LLAMA_VERSION}-metal`)
      files = files.map((name) => name.replace(/\.1\.dylib$/, '.0.dylib'));
  }
  return files.every((name) => {
    try {
      const info = lstatSync(noLinks(path.join(directory, name)));
      return info.isFile() && info.size > 0;
    } catch {
      return false;
    }
  });
}

/** llama.cpp scans its executable directory and working directory for plugins. */
export function createLlamaRuntimeView(executable, scratch, { allowGpu, baseline }) {
  const source = path.dirname(executable);
  const files = LLAMA_VULKAN_FILES.filter((name) => allowGpu || name !== 'ggml-vulkan.dll');
  if (!baseline)
    files.push(
      ...readdirSync(source).filter((name) =>
        /^ggml-cpu-(?!x64\.dll$)[a-z0-9-]+\.dll$/i.test(name),
      ),
    );
  noLinks(scratch);
  mkdirSync(scratch, { recursive: true });
  const view = mkdtempDisposableSync(path.join(scratch, 'worker-'));
  try {
    for (const name of files) {
      const file = noLinks(path.join(source, name));
      if (!lstatSync(file).isFile()) throw new Error('Local engine library is missing.');
      const target = path.join(view.path, name);
      try {
        linkSync(file, target);
      } catch (error) {
        if (!['EXDEV', 'EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error;
        copyFileSync(file, target);
      }
    }
    return { executable: path.join(view.path, 'llama-server.exe'), remove: view.remove };
  } catch (error) {
    view.remove();
    throw error;
  }
}
