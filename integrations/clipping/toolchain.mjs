// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { access, constants, mkdir, mkdtemp, rename, rm, stat, statfs } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';
import { fetchArtifact, fileHash } from '../../packages/installer/src/download.mjs';
import { noLinks } from '../../packages/installer/src/policy.mjs';

export const run = promisify(execFile);
export function processOptions(signal) {
  const env = { ...process.env };
  delete env.FFREPORT;
  return { signal, windowsHide: true, env };
}

// Pin the upstream archive and both standalone executables. Never run a downloaded
// program, even for a version check, until its contents have been verified.
export const windowsPackage = {
  id: 'gyan-8.0.1-win32-x64',
  archive: {
    url: 'https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-essentials_build.zip',
    bytes: 106259850,
    sha256: 'e2aaeaa0fdbc397d4794828086424d4aaa2102cef1fb6874f6ffd29c0b88b673',
  },
  prefix: 'ffmpeg-8.0.1-essentials_build/bin',
  files: {
    ffmpeg: {
      bytes: 99264000,
      sha256: '5af82a0d4fe2b9eae211b967332ea97edfc51c6b328ca35b827e73eac560dc0d',
    },
    ffprobe: {
      bytes: 99066368,
      sha256: '192a1d6899059765ac8c39764fc3148d4e6049955956dc2029f81f4bd6a8972d',
    },
  },
};
const currentPackage =
  process.platform === 'win32' && process.arch === 'x64' ? windowsPackage : null;
const toolsAt = (dir, ext) => ({
  ffmpeg: path.join(dir, 'ffmpeg' + ext),
  ffprobe: path.join(dir, 'ffprobe' + ext),
});

async function compatible(tools, signal) {
  const options = { ...processOptions(signal), timeout: 5000 };
  const [{ stdout: filters }, { stdout: version }, { stdout: encoders }] = await Promise.all([
    run(tools.ffmpeg, ['-hide_banner', '-filters'], options),
    run(tools.ffprobe, ['-version'], options),
    run(tools.ffmpeg, ['-hide_banner', '-encoders'], options),
  ]);
  if (!version.startsWith('ffprobe version ')) return false;
  if (process.platform !== 'win32') return true;
  if (
    !filters.includes('ddagrab ') ||
    !filters.includes('scale_d3d11 ') ||
    !/\b(?:h264|hevc|av1)_(?:nvenc|amf|qsv)\b/.test(encoders)
  )
    return false;
  // Some FFmpeg + driver combinations list scale_d3d11 but cannot create
  // the NV12 output texture. Test scaling without reading any screen pixels.
  try {
    await run(
      tools.ffmpeg,
      [
        '-hide_banner',
        '-v',
        'error',
        '-nostdin',
        '-init_hw_device',
        'd3d11va=capri:0',
        '-filter_hw_device',
        'capri',
        '-filter_complex',
        'color=size=640x360:rate=30,format=bgra,hwupload,scale_d3d11=320:180:format=nv12[v]',
        '-map',
        '[v]',
        '-frames:v',
        '1',
        '-f',
        'null',
        '-',
      ],
      options,
    );
  } catch {
    signal.throwIfAborted();
    return false;
  }
  return true;
}

async function verified(tools, spec, signal) {
  for (const [name, file] of Object.entries(tools)) {
    noLinks(file);
    const info = await stat(file);
    if (
      !info.isFile() ||
      info.size !== spec.files[name].bytes ||
      (await fileHash(file, signal)) !== spec.files[name].sha256
    )
      return false;
  }
  return true;
}

async function extract(archive, stage, spec, signal) {
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  await run(
    tar,
    [
      '-xf',
      archive,
      '-C',
      stage,
      ...Object.keys(spec.files).map((name) => spec.prefix + '/' + name + '.exe'),
    ],
    { ...processOptions(signal), timeout: 120000 },
  );
}

async function install(parent, spec, { signal, progress, fetchImpl, unpack, check }) {
  const target = path.join(parent, spec.id);
  let stage;
  try {
    noLinks(target);
    await mkdir(parent, { recursive: true });
    const space = await statfs(parent);
    const need =
      spec.archive.bytes + Object.values(spec.files).reduce((sum, f) => sum + f.bytes, 0);
    if (space.bavail * space.bsize < need + 64 * 1024 ** 2) throw Error('space');
    signal.throwIfAborted();
    stage = await mkdtemp(path.join(parent, '.install-'));
    const total = spec.archive.bytes;
    progress({ step: 'download', received: 0, total });
    const archive = await fetchArtifact(spec.archive, stage, {
      signal,
      fetchImpl,
      progress: ({ received }) => progress({ step: 'download', received, total }),
    });
    signal.throwIfAborted();
    progress({ step: 'verify' });
    await unpack(archive, stage, spec, signal);
    const staged = toolsAt(path.join(stage, spec.prefix), '.exe');
    if (!(await verified(staged, spec, signal))) throw Error('integrity');
    const compatibleNow = await check(staged, signal);
    signal.throwIfAborted();
    // Only the two files in our versioned directory belong to us. A partial
    // repair is never selected on restart since both hashes must match.
    const tools = toolsAt(target, '.exe');
    noLinks(target);
    await mkdir(target, { recursive: true });
    for (const [name, file] of Object.entries(tools)) {
      signal.throwIfAborted();
      noLinks(file);
      await rename(staged[name], file);
    }
    // Keep an intact, verified package if the current graphics driver cannot
    // create textures. A retry should probe the device, not download it again.
    if (!compatibleNow) throw Error('encoder');
    return tools;
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'ENOSPC' || error.message === 'space') throw Error('space');
    if (error.message === 'encoder') throw error;
    if (/checksum|pinned|integrity/i.test(error.message)) throw Error('integrity');
    throw Error('install');
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

export async function findTools(
  root,
  {
    signal = new AbortController().signal,
    allowInstall = false,
    progress = () => {},
    spec = currentPackage,
    searchPath = process.env.PATH ?? process.env.Path ?? '',
    fetchImpl,
    unpack = extract,
    check = compatible,
  } = {},
) {
  const parent = path.join(root, '.runtime', 'ffmpeg');
  const ext = process.platform === 'win32' ? '.exe' : '';
  const managed = spec && path.join(parent, spec.id);
  const folders = new Set([
    ...(managed ? [managed] : []),
    path.join(parent, 'bin'),
    ...searchPath.split(path.delimiter),
    ...(process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : []),
  ]);
  let managedVerified = false;
  for (const dir of folders) {
    signal.throwIfAborted();
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd() || dir.startsWith('\\\\'))
      continue;
    const tools = toolsAt(dir, dir === managed ? '.exe' : ext);
    try {
      if (dir === managed) {
        if (!(await verified(tools, spec, signal))) continue;
        managedVerified = true;
      } else {
        await access(tools.ffmpeg, constants.X_OK);
        await access(tools.ffprobe, constants.X_OK);
      }
      if (await check(tools, signal)) return tools;
    } catch {
      signal.throwIfAborted();
    }
  }
  signal.throwIfAborted();
  if (managedVerified) throw Error('encoder');
  if (!allowInstall || !spec) throw Error('tools');
  return install(parent, spec, { signal, progress, fetchImpl, unpack, check });
}

// The skill switch, a panel opened during installation and a retry all share
// one job. Closing Settings leaves it running. Revoking the skill cancels it.
export function toolPreparation(root, notify, resolve = findTools) {
  let job, controller, latest;
  const report = (value) => {
    latest = value;
    notify(value);
  };
  return {
    prepare() {
      if (job && !controller.signal.aborted) {
        notify(latest);
        return job;
      }
      const previous = job;
      controller = new AbortController();
      const owner = controller;
      const progress = (value) => {
        if (owner === controller && !owner.signal.aborted) report(value);
      };
      job = (async () => {
        await previous?.catch(() => {});
        owner.signal.throwIfAborted();
        progress({ step: 'check' });
        return resolve(root, { signal: owner.signal, allowInstall: true, progress });
      })().finally(() => {
        if (owner === controller) {
          job = undefined;
          report(null);
        }
      });
      return job;
    },
    cancel() {
      controller?.abort();
    },
    async settled() {
      await job?.catch(() => {});
    },
  };
}
