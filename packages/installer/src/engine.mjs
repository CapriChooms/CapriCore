// SPDX-License-Identifier: GPL-3.0-only
import {
  mkdirSync,
  existsSync,
  readFileSync,
  copyFileSync,
  unlinkSync,
  writeFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { verifySetupPayload } from './payload.mjs';
import {
  LANGUAGE_DEFAULTS,
  validateLanguages,
} from '../../../apps/desktop/renderer/language-settings.mjs';
import { readVoiceSelections } from '../../../apps/desktop/voice-catalog-service.mjs';
import { recognitionModelsInstalled } from '../../../apps/desktop/language-models.mjs';
import voiceCatalog from '../../../config/tts-catalog.json' with { type: 'json' };
import { apiSettings } from '../../../apps/desktop/inference-api.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { compareVersions } from '../../updater/src/releases.mjs';
import { pruneSetupBackups, pruneUpdateCache } from '../../updater/src/cache.mjs';
import { probeHardware } from '../../runtime/src/hardware/probe.mjs';
import { processStartedAt } from '../../runtime/src/host/processes.mjs';
import { savedCharacterId } from '../../runtime/src/character-context.mjs';
import {
  deviceSettingsFile,
  readModelDevices,
  saveModelDevices,
} from '../../runtime/src/model-device-settings.mjs';
import { fetchArtifact, fileHash } from './download.mjs';
import { bundledUvArchive } from './uv-runtime.mjs';
import { runCommand } from './commands.mjs';
import { installNpmDependencies } from './npm-install.mjs';
import { cohereAsrModel, installCohereAsr, writeAsrModel } from './asr-models.mjs';
import { replaceSourceFile } from './replace-source-file.mjs';
import {
  readJson,
  validateRequest,
  diskFree,
  assertDiskSpace,
  identityFile,
  installerLanguageHardware,
  planFingerprint,
  noLinks,
} from './policy.mjs';
import {
  BUNDLED_VOICE_LOCATIONS,
  validateVoicePack,
  importVoicePack,
  cacheBundledVoicePack,
  copyRussianVoicePack,
  validateRussianVoicePack,
} from './voice-pack.mjs';
import russianVoice from '../../../config/qwen-ru-voice.json' with { type: 'json' };
import { prepareVoiceCatalog } from './voice-catalog-prepare.mjs';
import { findFreePort } from './ports.mjs';
import { installationLock } from './lock.mjs';
import { beginSetup, recoverSetup } from './setup-transaction.mjs';
import { waitWhilePaused } from './pause.mjs';
import { llamaBundleReady, LLAMA_VULKAN_FILES } from '../../runtime/src/host/llama-bundle.mjs';
import { electronBundleReady } from '../../runtime/src/host/electron-bundle.mjs';
import { verifiedElectronBundle, writeElectronBundleReceipt } from './electron-runtime.mjs';
import { applyInstallerModelSelection } from './model-selection.mjs';
import { prepareBundledCamera } from './camera-package.mjs';
import {
  installSetupCharacter,
  retainSetupCharacterArchive,
  setupCharacterCatalog,
} from './character-selection.mjs';
import { openCharacterStore } from '../../characters/src/store.mjs';
import { hasCharacterArtSource } from '../../characters/src/sources.mjs';
import { migrateLegacyCapri } from '../../characters/src/migrate.mjs';

export async function install(
  request,
  {
    sourceRoot,
    nodeExecutable,
    signal,
    pauseFile,
    emit = () => {},
    execute = runCommand,
    download = fetchArtifact,
    hardware: providedHardware,
    free = diskFree,
    register = true,
    renameRuntime = renameSync,
  } = {},
) {
  if (process.platform !== 'win32') throw new Error('The installer currently supports Windows x64');
  const version = readJson(path.join(sourceRoot, 'package.json')).version;
  const releaseFile = path.join(sourceRoot, 'config/release.json');
  const nextTag = existsSync(releaseFile) ? readJson(releaseFile).tag : undefined;
  const hardware = providedHardware ?? (await probeHardware());
  const plan = validateRequest(request, {
    sourceRoot,
    version,
    hardware,
  });
  let recovery;
  const russianQwen = plan.voiceMode === 'qwen-ru';
  const qwen = plan.voiceMode === 'qwen' || russianQwen;
  const johnnyVoice = plan.characterVoice?.characterId === 'johnny';
  const needsVoice = Boolean(plan.voicePack || plan.characterVoice || qwen);
  let installedVoicePack = plan.voicePack;
  let addedRecognition = false;
  const needsPython = plan.recognition || plan.router || needsVoice;
  const stages = [
    'node',
    ...(plan.character?.characterId ? ['character'] : []),
    'source',
    'dependencies',
    'ollama',
    'configuration',
    ...(needsPython ? ['python'] : []),
    ...(plan.recognition ? ['recognition'] : []),
    ...(plan.router ? ['router'] : []),
    ...(needsVoice ? ['voice-runtime', 'voice-pack'] : []),
    'models',
    'verify',
    'finalize',
    ...(register ? ['shortcuts'] : []),
  ];
  const manifest = readJson(path.join(sourceRoot, 'config/installer.json'));
  // The estimate probes the target after Setup.exe bootstraps the owned Node.
  assertDiskSpace(plan.target, free(plan.target), plan.requiredBytes);
  if (plan.voicePack)
    validateVoicePack(
      plan.voicePack,
      readJson(path.join(sourceRoot, 'config/voice-upstream.json')).model,
    );
  const includedReference = plan.bundledVoicePack || path.join(sourceRoot, '.bundled-voice');
  // Repair can find an older pack in the target. Let Qwen preparation verify
  // these copies and recover the reference if the cached files are damaged.
  const installedReference =
    qwen &&
    BUNDLED_VOICE_LOCATIONS.some(
      (relative) => path.relative(path.join(plan.target, relative), includedReference) === '',
    );
  const hasIncludedReference =
    !installedReference && Boolean(plan.bundledVoicePack || existsSync(includedReference));
  if (
    hasIncludedReference &&
    validateVoicePack(
      includedReference,
      readJson(path.join(sourceRoot, 'config/voice-upstream.json')).model,
    ).profile.id !== 'capri-en-v1'
  )
    throw new Error('The included Capri voice reference is incompatible with this Setup.');
  if (russianQwen && !plan.characterVoice) {
    const packaged = path.join(includedReference, 'russian');
    validateRussianVoicePack(
      hasIncludedReference && existsSync(packaged)
        ? packaged
        : path.join(plan.target, russianVoice.pack.directory),
    );
  }
  const root = plan.target,
    cache = path.join(root, '.runtime/installer'),
    journalFile = path.join(cache, 'state.json');
  const characterStore = openCharacterStore(root, {
    version: nextTag ?? version,
    catalog: setupCharacterCatalog,
  });
  const character = plan.character;
  for (const name of [
    '.runtime/installer',
    '.runtime/tmp',
    'node_modules',
    'config',
    'logs',
    'data/models',
    'data/workspace',
    'data/openclaw',
    'data/desktop',
    'data/speech',
    'data/voices',
    'Characters',
  ])
    noLinks(path.join(root, name));
  const inferenceFile = path.join(root, 'data/desktop/inference-api.json');
  mkdirSync(cache, { recursive: true });
  const journal = {
    schemaVersion: 1,
    fingerprint: planFingerprint(plan, readFileSync(path.join(sourceRoot, 'package-lock.json'))),
    status: 'installing',
    steps: {},
    plan,
    updatedAt: new Date().toISOString(),
  };
  const save = () => {
    journal.updatedAt = new Date().toISOString();
    writeJsonAtomic(journalFile, journal);
  };
  const env = {
    ...process.env,
    ...(pauseFile ? { CAPRI_INSTALL_PAUSE_FILE: pauseFile } : {}),
    CAPRI_NODE_PATH: nodeExecutable,
    PATH: [
      path.dirname(nodeExecutable),
      path.join(root, '.runtime/uv'),
      path.join(root, '.runtime/git/cmd'),
      process.env.PATH ?? process.env.Path ?? '',
    ].join(path.delimiter),
    UV_PYTHON_INSTALL_DIR: path.join(root, '.runtime/python'),
    UV_PYTHON_BIN_DIR: path.join(root, '.runtime/python-bin'),
    UV_PYTHON_INSTALL_BIN: '0',
    UV_PYTHON_INSTALL_REGISTRY: '0',
    UV_PYTHON_NO_REGISTRY: '1',
    UV_NO_CONFIG: '1',
    UV_CACHE_DIR: path.join(root, '.runtime/uv-cache'),
    UV_PYTHON_PREFERENCE: 'only-managed',
    npm_config_cache: path.join(root, '.runtime/npm-cache'),
    TEMP: path.join(root, '.runtime/tmp'),
    TMP: path.join(root, '.runtime/tmp'),
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    CAPRI_INSTALL_FILE_PROGRESS: '1',
  };
  for (const inherited of [
    'OPENCLAW_STATE_DIR',
    'OPENCLAW_CONFIG_PATH',
    'OPENCLAW_HOME',
    'OPENCLAW_GATEWAY_TOKEN',
    'OPENCLAW_WORKSPACE_DIR',
    'CAPRI_PROJECT_ROOT',
    'CAPRI_LLAMA_PATH',
    'CAPRI_DESKTOP_VERIFICATION_DIR',
    'NODE_OPTIONS',
    'NODE_PATH',
    'PYTHONPATH',
  ])
    delete env[inherited];
  mkdirSync(env.TEMP, { recursive: true });
  let currentStep = '';
  let routerWarning;
  const activity = (action, component) =>
    emit({ type: 'activity', step: currentStep, action, component });
  // Multi-GB speech/model downloads can legitimately exceed one hour. Their
  // network clients still bound stalled connections; this is the total active
  // component budget, excluding user pauses. Local work keeps the shorter cap.
  const downloadSteps = new Set([
    'dependencies',
    'character',
    'recognition',
    'router',
    'voice-runtime',
    'voice-pack',
    'models',
  ]);
  const command = async (file, args, { onOutput, ...options } = {}) => {
    await waitWhilePaused(pauseFile, { signal, emit });
    return execute(file, args, {
      cwd: root,
      env,
      signal,
      timeoutMs: (downloadSteps.has(currentStep) ? 8 : 1) * 60 * 60 * 1000,
      output: (message) => {
        if (onOutput?.(message)) return;
        if (message.startsWith('{"capriFileTransfer"')) {
          try {
            const { capriFileTransfer: file, received, total, stageFraction } = JSON.parse(message);
            if (
              typeof file === 'string' &&
              /^[\w.+-]{1,160}$/.test(file) &&
              Number.isSafeInteger(received) &&
              Number.isSafeInteger(total) &&
              total > 0 &&
              received >= 0 &&
              received <= total &&
              (stageFraction === undefined ||
                (Number.isFinite(stageFraction) && stageFraction >= 0 && stageFraction <= 1))
            ) {
              emit({
                type: 'download',
                step: currentStep,
                file,
                received,
                total,
                stageFraction: stageFraction ?? 0,
              });
              return;
            }
          } catch {
            // Ordinary child output still belongs to the setup log.
          }
        }
        if (currentStep === 'voice-pack' && message.startsWith('{"stage"')) {
          try {
            const { stage, progress } = JSON.parse(message);
            if (
              ['models', 'ready'].includes(stage) &&
              Number.isFinite(progress) &&
              progress >= 0 &&
              progress <= 100
            ) {
              emit({ type: 'percent', step: currentStep, percent: progress });
              return;
            }
          } catch {
            // Keep ordinary output visible; only structured model updates change the bar.
          }
        }
        emit({ type: 'log', step: currentStep, message });
        if (currentStep === 'voice-runtime') {
          const packageDownload = message.match(/^Downloading (torch|torchaudio)\b/);
          if (packageDownload)
            activity('downloadRuntime', packageDownload[1] === 'torch' ? 'PyTorch' : 'torchaudio');
        }
        const match =
          message.match(/(?:^|\s)(\d{1,3})% overall\b/) ??
          (/^[\w.+-]+: \d{1,3}% \|/.test(message) ? null : message.match(/\b(\d{1,3})%/));
        if (match && Number(match[1]) <= 100)
          emit({ type: 'percent', step: currentStep, percent: Number(match[1]), message });
      },
      ...options,
    });
  };
  const node = (file, args = []) => command(nodeExecutable, [path.join(root, file), ...args]);
  const ps = (file, args = []) =>
    command('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(root, file),
      ...args,
    ]);
  async function step(id, task) {
    signal?.throwIfAborted();
    await waitWhilePaused(pauseFile, { signal, emit });
    currentStep = id;
    journal.steps[id] = { status: 'running' };
    save();
    emit({ type: 'stage', step: id });
    try {
      await task();
      signal?.throwIfAborted();
      journal.steps[id] = { status: 'complete' };
      save();
      emit({ type: 'stage-complete', step: id });
    } catch (error) {
      journal.steps[id] = {
        status: signal?.aborted ? 'cancelled' : 'failed',
        message: error.message.slice(0, 2000),
      };
      save();
      throw error;
    }
  }
  async function runtime(name, executable, destinationOverride) {
    const stamp = path.join(cache, name + '.json'),
      spec = manifest.artifacts[name],
      component = name === 'llama' ? 'ollama' : name;
    activity('checkRuntime', component);
    let receipt;
    try {
      if (existsSync(stamp)) receipt = readJson(stamp, 65536);
    } catch {
      /* A damaged receipt is repaired using the pinned archive. */
    }
    const verified = (file) =>
      existsSync(file) &&
      (name !== 'llama' || llamaBundleReady(file)) &&
      (name !== 'electron' || electronBundleReady(path.dirname(path.dirname(file)), spec.version));
    const currentRuntime = async () => {
      if (
        receipt?.sha256 !== spec.sha256 ||
        !verified(executable) ||
        receipt.executableSha256 !== (await fileHash(executable, signal))
      )
        return false;
      if (name === 'llama') {
        for (const file of LLAMA_VULKAN_FILES) {
          signal?.throwIfAborted();
          if (
            !/^[a-f0-9]{64}$/.test(receipt.files?.[file] ?? '') ||
            receipt.files[file] !==
              (await fileHash(path.join(path.dirname(executable), file), signal))
          )
            return false;
        }
      }
      if (name === 'electron')
        return verifiedElectronBundle(path.dirname(path.dirname(executable)), spec, signal);
      return true;
    };
    if (await currentRuntime()) {
      emit({
        type: 'log',
        step: currentStep,
        message: 'Verified installation receipt found for ' + name,
      });
      return;
    }
    const bundledArchive = name === 'uv' ? await bundledUvArchive(sourceRoot, spec, signal) : null;
    if (bundledArchive)
      emit({ type: 'log', step: currentStep, message: 'Verified bundled archive for ' + name });
    else activity('fetchRuntime', component);
    let sourceHost = new URL(spec.url).hostname;
    let archive;
    try {
      archive =
        bundledArchive ??
        (await download(spec, path.join(cache, 'downloads'), {
          signal,
          pauseFile,
          onSource: ({ host, index }) => {
            sourceHost = host;
            emit({
              type: 'log',
              step: currentStep,
              message:
                name +
                ' ' +
                spec.version +
                ': ' +
                (index ? 'Trying download mirror' : 'Connecting to download source') +
                ' (' +
                host +
                ').',
            });
          },
          progress: (value) =>
            emit({
              type: 'download',
              step: currentStep,
              file: path.posix.basename(new URL(spec.url).pathname),
              ...value,
            }),
        }));
    } catch (error) {
      signal?.throwIfAborted();
      const failure = new Error(
        name + ' ' + spec.version + ': ' + error.message + ' (' + sourceHost + ').',
        {
          cause: error,
        },
      );
      if (typeof error.code === 'string') failure.code = error.code;
      throw failure;
    }
    const destination = destinationOverride ?? path.join(root, '.runtime', spec.directory);
    const stagingRoot = path.join(cache, 'staging');
    const staged = name === 'llama' ? path.join(stagingRoot, 'llama-' + randomUUID()) : null;
    noLinks(destination);
    if (staged) {
      noLinks(staged);
      if (existsSync(staged)) throw new Error('Runtime staging folder is occupied.');
    }
    if (!staged)
      recovery.replaceDirectory(path.relative(root, destination).split(path.sep).join('/'));
    activity('extractRuntime', component);
    try {
      await ps('packages/installer/windows/archive.ps1', [
        '-Archive',
        archive,
        '-Destination',
        staged ?? destination,
      ]);
      activity('verifyRuntime', component);
      const candidate = staged ? path.join(staged, path.basename(executable)) : executable;
      if (!verified(candidate))
        throw new Error(name + ' runtime is incomplete. Retry Setup to repair the download.');
      const executableSha256 = await fileHash(candidate, signal);
      if (name === 'electron')
        await writeElectronBundleReceipt(path.dirname(path.dirname(candidate)), spec, signal);
      if (staged) {
        const files = {};
        for (const file of LLAMA_VULKAN_FILES) {
          signal?.throwIfAborted();
          files[file] = await fileHash(path.join(staged, file), signal);
        }
        recovery.replaceDirectory(
          path.relative(root, destination).split(path.sep).join('/'),
          renameRuntime,
        );
        renameRuntime(staged, destination);
        writeJsonAtomic(stamp, {
          sha256: spec.sha256,
          version: spec.version,
          executableSha256,
          files,
        });
      } else {
        writeJsonAtomic(stamp, { sha256: spec.sha256, version: spec.version, executableSha256 });
      }
    } finally {
      if (staged && existsSync(staged)) {
        if (path.dirname(path.resolve(staged)) !== path.resolve(stagingRoot))
          throw new Error('Invalid runtime staging cleanup target.');
        noLinks(staged);
        rmSync(staged, { recursive: true, force: false });
      }
    }
  }
  let journalStarted = false;
  let committed = false;
  let runtimeWorkStarted = false;
  let stopAttempt;
  const assertInstallationStopped = () => {
    for (const name of [
      'desktop',
      'capri',
      'llama',
      'llama-chat',
      'llama-embedding',
      'ollama',
      'companion-voice',
    ]) {
      const marker = path.join(root, 'data/run', name + '.json');
      if (!existsSync(marker)) continue;
      const saved = readJson(marker);
      if (!Number.isInteger(saved.pid) || saved.pid <= 0) continue;
      try {
        process.kill(saved.pid, 0);
      } catch (error) {
        if (error.code === 'ESRCH') continue;
        throw new Error('Unable to verify running installation; stop it before repair');
      }
      if (/^\d{1,32}$/u.test(saved.startedAt ?? '')) {
        const observed = processStartedAt(saved.pid);
        if (observed && observed !== saved.startedAt) continue;
      }
      throw Object.assign(
        new Error(
          'Capri is still running from this installation folder. In Capri, choose Quit and unload models. Keep this Setup window open, then click Retry here. Your settings, history and downloaded models will be preserved.',
        ),
        { code: 'CAPRI_INSTALL_RUNNING' },
      );
    }
  };
  const stopSetupCore = async () => {
    if (runtimeWorkStarted) {
      stopAttempt ??= execute(
        nodeExecutable,
        [path.join(root, 'packages/runtime/bin/core.mjs'), 'stop'],
        { cwd: root, env, timeoutMs: 120000 },
      );
      await stopAttempt;
    }
    assertInstallationStopped();
  };
  const releaseLock = installationLock(cache);
  try {
    assertInstallationStopped();
    if (await recoverSetup(root)) {
      emit({ type: 'log', step: 'source', message: 'Recovered an interrupted Setup transaction.' });
      // Recovery can restore an older runtime or remove assets left by a failed update.
      const { requiredBytes, speechPackages } = validateRequest(request, {
        sourceRoot,
        version,
        hardware,
      });
      assertDiskSpace(root, free(root), requiredBytes);
      Object.assign(plan, { requiredBytes, speechPackages });
      journal.fingerprint = planFingerprint(
        plan,
        readFileSync(path.join(sourceRoot, 'package-lock.json')),
      );
    }
    try {
      pruneUpdateCache(root);
    } catch {
      emit({
        type: 'log',
        step: 'source',
        message: 'Older Setup cache entries could not be removed.',
      });
    }
    noLinks(identityFile(root));
    const identity = existsSync(identityFile(root))
      ? readJson(identityFile(root))
      : { schemaVersion: 1, productId: 'capri.desktop', installId: randomUUID(), root, version };
    noLinks(journalFile);
    let reuseDependencies = false;
    if (plan.reuseDependencies && existsSync(journalFile)) {
      try {
        reuseDependencies = readJson(journalFile).status === 'complete';
      } catch {
        // An incomplete or obsolete setup receipt requires a full dependency repair.
      }
    }
    recovery = await beginSetup(root, signal);
    const activeCharacter = savedCharacterId(path.join(root, 'data')) ?? 'no-character';
    await recovery.snapshotFiles(
      [activeCharacter, character?.characterId ?? activeCharacter].map(
        (id) => `data/characters/${id}/openclaw/openclaw.json`,
      ),
      signal,
    );
    writeJsonAtomic(identityFile(root), identity);
    save();
    journalStarted = true;
    let savedInference;
    if (request.inferenceMode !== undefined) {
      noLinks(inferenceFile);
      if (existsSync(inferenceFile)) {
        try {
          savedInference = apiSettings(readJson(inferenceFile, 8192));
        } catch {
          if (plan.inferenceMode === 'api')
            throw new Error(
              'Existing API settings are unreadable. Repair them in Capri before selecting API mode.',
            );
        }
      }
    }
    emit({ type: 'stage-plan', stages });
    async function migratePreviousCharacter() {
      const sourceReceipt = path.join(cache, 'source-files.json');
      const legacyReceipt = path.join(cache, 'legacy-source-files.json');
      if (compareVersions(identity.version, '1.4.0') < 0) {
        noLinks(legacyReceipt);
        noLinks(sourceReceipt);
        if (!existsSync(legacyReceipt) && existsSync(sourceReceipt))
          copyFileSync(sourceReceipt, legacyReceipt);
        await migrateLegacyCapri(root, { sourceRoot: root, activate: false });
      }
    }
    // Finish acquiring the selected package before replacing a working core.
    if (character?.characterId)
      await step('character', async () => {
        await migratePreviousCharacter();
        const selection = { characterId: character.characterId, revision: character.revision };
        const report =
          (file) =>
          ({ phase, received, total }) => {
            if (phase === 'downloading')
              emit({ type: 'download', step: currentStep, file, received, total });
          };
        await installSetupCharacter(characterStore, selection, {
          file: character.file,
          sourceRoot,
          target: root,
          ...(existsSync(path.join(sourceRoot, '.git')) &&
            hasCharacterArtSource(sourceRoot, character.characterId) && { legacyRoot: sourceRoot }),
          signal,
          pauseFile,
          onProgress: report(character.file),
        });
        if (plan.characterVoice) {
          const { characterId, voiceId, revision, file } = plan.characterVoice;
          const voiceSelection = { characterId, voiceId, revision };
          await installSetupCharacter(characterStore, voiceSelection, {
            file,
            sourceRoot,
            target: root,
            legacyRoot: root,
            signal,
            pauseFile,
            onProgress: report(file),
          });
          // Johnny's runtime binds directly to his verified character revision.
          if (johnnyVoice) return;
          const stockVoice = characterStore.resolve(voiceSelection).root;
          if (russianQwen)
            copyRussianVoicePack(stockVoice, path.join(root, russianVoice.pack.directory));
          else if (qwen)
            cacheBundledVoicePack(
              stockVoice,
              root,
              readJson(path.join(sourceRoot, 'config/voice-upstream.json')).model,
            );
          else installedVoicePack = stockVoice;
        }
      });
    let activateCameraBundle;
    await step('source', async () => {
      activity('checkSource');
      const files = await verifySetupPayload(sourceRoot, signal);
      if (!character?.characterId) await migratePreviousCharacter();
      if (plan.camera) activateCameraBundle = await prepareBundledCamera(sourceRoot, root, signal);
      const changed = [];
      for (const file of files) {
        signal?.throwIfAborted();
        const target = path.join(root, file.path);
        noLinks(target);
        if (existsSync(target)) {
          if (
            [
              'config/companion-voice.json',
              'config/companion-asr.json',
              'config/voice-training.json',
              'config/request-router.json',
            ].includes(file.path)
          ) {
            try {
              const settings = readJson(target);
              if (settings && typeof settings === 'object' && !Array.isArray(settings)) continue;
            } catch (error) {
              if (!(error instanceof SyntaxError)) throw error;
            }
          }
          if ((await fileHash(target, signal)) === file.sha256) continue;
        }
        changed.push(file);
      }
      await recovery.snapshotFiles(
        changed.map(({ path: name }) => name),
        signal,
      );
      activity('copySource');
      let processed = 0;
      for (const file of changed) {
        signal?.throwIfAborted();
        if (processed % 100 === 0)
          emit({ type: 'fraction', step: currentStep, fraction: processed / changed.length });
        processed++;
        const target = path.join(root, file.path);
        mkdirSync(path.dirname(target), { recursive: true });
        reuseDependencies = false;
        await replaceSourceFile(path.join(sourceRoot, file.path), target, { root, signal });
      }
      writeJsonAtomic(path.join(cache, 'source-files.json'), { files });
      if (needsVoice && hasIncludedReference)
        cacheBundledVoicePack(
          includedReference,
          root,
          readJson(path.join(root, 'config/voice-upstream.json')).model,
        );
      if (qwen)
        emit({
          type: 'log',
          step: 'source',
          message: hasIncludedReference
            ? 'The verified Capri voice pack from Setup was cached.'
            : 'Setup did not supply a separate Capri voice pack. Qwen will check the installed profiles and recover the reference if needed.',
        });
    });
    await step('dependencies', async () => {
      activity('installDependencies');
      await installNpmDependencies({
        reuseInstalled: reuseDependencies,
        beforeInstall: () => recovery.replaceDirectory('node_modules'),
        nodeExecutable,
        command,
        signal,
        root,
        pauseFile,
        onPackages: (value) => emit({ type: 'packages', step: currentStep, ...value }),
        progress: (value) => emit({ type: 'download', step: currentStep, ...value }),
        onRecovery: (message) => emit({ type: 'log', step: currentStep, message }),
        onRetry: ({ attempt, attempts, delayMs, code }) =>
          emit({
            type: 'log',
            step: currentStep,
            message: `npm connection interrupted (${code}). Retrying dependencies ${attempt}/${attempts} in ${delayMs / 1000}s; verified cached packages will be reused.`,
          }),
      });
      emit({ type: 'fraction', step: currentStep, fraction: 0.9 });
      // Electron 45 no longer downloads its executable during npm ci. Do it
      // inside Setup, with the same pinned checksums, progress, pause and resume.
      const electronPackage = path.join(root, 'node_modules/electron');
      if (
        readJson(path.join(electronPackage, 'package.json')).version !==
        manifest.artifacts.electron.version
      )
        throw new Error('The desktop runtime version differs from the pinned installer manifest.');
      await runtime(
        'electron',
        path.join(electronPackage, 'dist/electron.exe'),
        path.join(electronPackage, 'dist'),
      );
      noLinks(path.join(electronPackage, 'path.txt'));
      writeFileSync(path.join(electronPackage, 'path.txt'), 'electron.exe');
    });
    const llamaExecutable = path.join(
      root,
      '.runtime',
      manifest.artifacts.llama.directory,
      'llama-server.exe',
    );
    await step('ollama', async () => {
      await runtime('llama', llamaExecutable);
      if (plan.inferenceMode !== 'local' || plan.modelSetupRequired) return;
      try {
        await command(llamaExecutable, ['--version'], { timeoutMs: 10000 });
      } catch (error) {
        signal?.throwIfAborted();
        if (!Number.isInteger(error.exitCode) || error.exitCode >>> 0 !== 0xc0000135) throw error;
        throw new Error(
          'llama.cpp could not load a required Windows library (0xC0000135). Install or repair the Microsoft Visual C++ Redistributable (x64), then retry Setup.',
          { cause: error },
        );
      }
    });
    env.CAPRI_LLAMA_PATH = llamaExecutable;
    await step('configuration', async () => {
      if (plan.languageDevice) {
        const { language, voice } = readModelDevices(root);
        if (language !== plan.languageDevice || !existsSync(deviceSettingsFile(root)))
          saveModelDevices(root, { language: plan.languageDevice, voice });
      }
      if (!existsSync(path.join(root, 'config/core.local.json'))) {
        const reserved = new Set(),
          base = readJson(path.join(root, 'config/core.json'));
        writeJsonAtomic(path.join(root, 'config/core.local.json'), {
          gatewayPort: await findFreePort(base.gatewayPort, reserved),
          ollamaPort: await findFreePort(base.ollamaPort, reserved),
        });
        await node('packages/runtime/bin/capri.mjs', [
          'setup',
          '--profile=' + plan.profile,
          '--yes',
          '--replace',
        ]);
        const voice = readJson(path.join(root, 'config/companion-voice.json'));
        voice.port = await findFreePort(voice.port, reserved);
        writeJsonAtomic(path.join(root, 'config/companion-voice.json'), voice);
      }
      if (plan.inferenceMode === 'local' && !plan.modelSetupRequired)
        applyInstallerModelSelection({
          root,
          plan,
          hardware: installerLanguageHardware(root, hardware, plan.languageDevice),
        });
      const router = readJson(path.join(root, 'config/request-router.json'));
      router.enabled = plan.router;
      writeJsonAtomic(path.join(root, 'config/request-router.json'), router);
    });
    if (needsPython)
      await step('python', () => runtime('uv', path.join(root, '.runtime/uv/uv.exe')));
    if (plan.recognition)
      await step('recognition', async () => {
        addedRecognition = !recognitionModelsInstalled(
          root,
          plan.languages.conversation,
          readJson(path.join(root, 'config/companion-asr.json')),
        );
        if (!plan.speechPackages.asr) recovery.replaceDirectory('.runtime/asr-venv');
        await ps(
          'tools/setup/' +
            (plan.languages.conversation === 'en'
              ? 'setup-streaming-asr.ps1'
              : plan.languages.conversation === 'pt-BR'
                ? 'setup-fast-multilingual-asr.ps1'
                : 'setup-multilingual-asr.ps1'),
          plan.speechPackages.asr ? ['-ReusePackages'] : [],
        );
        if (cohereAsrModel(plan.asrModel)) {
          await waitWhilePaused(pauseFile, { signal, emit });
          await installCohereAsr(plan.asrModel, {
            root,
            signal,
            env,
            execute,
            hardware: () => hardware,
            emit: ({ message, progress, recognitionStage }) => {
              if (message) emit({ type: 'log', step: 'recognition', message });
              if (progress)
                emit({
                  type: 'download',
                  step: 'recognition',
                  file: recognitionStage === 'runtime-download' ? 'PyTorch' : plan.asrModel,
                  ...progress,
                  stageFraction:
                    recognitionStage === 'runtime-download'
                      ? (0.35 * progress.received) / progress.total
                      : 0.35 + (0.65 * progress.received) / progress.total,
                });
            },
          });
        }
      });
    if (plan.router)
      await step('router', async () => {
        try {
          if (!plan.speechPackages.router) recovery.replaceDirectory('.runtime/router-venv');
          await ps(
            'tools/setup/setup-request-router.ps1',
            plan.speechPackages.router ? ['-ReusePackages'] : [],
          );
        } catch (error) {
          signal?.throwIfAborted();
          const output = String(error.outputTail ?? '');
          if (error.exitCode === 22 && output.includes('CAPRI_ROUTER_NATIVE_LIBRARY_UNAVAILABLE'))
            routerWarning = 'routerNativeLibraryUnavailable';
          else if (error.exitCode === 23 && output.includes('CAPRI_ROUTER_NETWORK_UNAVAILABLE'))
            routerWarning = 'routerNetworkUnavailable';
          else throw error;
          const file = path.join(root, 'config/request-router.json');
          writeJsonAtomic(file, { ...readJson(file), enabled: false });
        }
      });
    if (qwen) {
      await step('voice-runtime', async () => {
        if (plan.voicePack) {
          const relative = importVoicePack(
            plan.voicePack,
            root,
            readJson(path.join(root, 'config/voice-upstream.json')).model,
            { bundled: path.relative(plan.voicePack, includedReference) === '' },
          );
          const config = readJson(path.join(root, 'config/companion-voice.json'));
          writeJsonAtomic(path.join(root, 'config/companion-voice.json'), {
            ...config,
            profileDir: relative,
          });
        }
        if (!johnnyVoice)
          await prepareVoiceCatalog({
            root,
            env,
            signal,
            pauseFile,
            download,
            execute,
            onReferenceDownload: (progress) =>
              emit({
                type: 'download',
                step: 'voice-runtime',
                file: 'Capri voice pack',
                ...progress,
              }),
          });
        if (!plan.speechPackages.qwen) recovery.replaceDirectory('.runtime/qwen-tts-venv');
        await ps('tools/setup/setup-qwen-tts.ps1', [
          '-DependenciesOnly',
          ...(plan.speechPackages.qwen ? ['-ReusePackages'] : []),
        ]);
      });
      await step('voice-pack', () =>
        command(
          path.join(root, '.runtime/qwen-tts-venv/Scripts/python.exe'),
          [
            '-m',
            'integrations.voice_runtime.qwen_provision',
            ...(russianQwen ? ['--russian'] : []),
            ...(johnnyVoice ? ['--shared-model-only'] : []),
          ],
          { timeoutMs: 8 * 60 * 60 * 1000 },
        ),
      );
    } else if (installedVoicePack || johnnyVoice) {
      await step('voice-runtime', async () => {
        await runtime('git', path.join(root, '.runtime/git/cmd/git.exe'));
        activity('installDependencies');
        if (!plan.speechPackages.voiceProfile)
          recovery.replaceDirectory('.runtime/voice-training-venv');
        await ps('tools/setup/setup-voice-training.ps1', [
          ...(plan.languages.conversation === 'en' ? [] : ['-DependenciesOnly']),
          ...(plan.speechPackages.voiceProfile
            ? ['-ReusePackages', '-VoiceRuntime', plan.speechPackages.voiceProfile]
            : []),
        ]);
      });
      await step('voice-pack', async () => {
        if (johnnyVoice) {
          if (!characterStore.resolve(plan.characterVoice))
            throw new Error('The selected character voice is missing after installation.');
          return;
        }
        const relative = importVoicePack(
          installedVoicePack,
          root,
          readJson(path.join(root, 'config/voice-upstream.json')).model,
          { bundled: plan.voiceMode === 'bundled' },
        );
        const config = readJson(path.join(root, 'config/companion-voice.json'));
        config.profileDir = relative;
        writeJsonAtomic(path.join(root, 'config/companion-voice.json'), config);
        if (plan.languages.conversation !== 'en')
          await ps('tools/setup/setup-multilingual-voice.ps1', [
            '-Language',
            plan.languages.conversation,
          ]);
      });
    }
    // Memory retrieval always needs its small local embedding model, even when
    // the user defers the text model or chooses an external provider.
    await step('models', () => {
      runtimeWorkStarted = true;
      return node('packages/runtime/bin/capri.mjs', [
        'models',
        ...(!plan.downloadModels || plan.installedModel ? ['--embedding-only'] : []),
        ...(plan.installedModel && plan.inferenceMode !== 'api' ? ['--repair-selected'] : []),
      ]);
    });
    await step('verify', async () => {
      if (
        character?.characterId &&
        !characterStore.resolve({
          characterId: character.characterId,
          revision: character.revision,
        })
      )
        throw new Error('The selected character is missing after verification.');
      await node('packages/runtime/bin/capri.mjs', ['doctor']);
      for (const name of ['electron', 'openclaw'])
        if (!existsSync(path.join(root, 'node_modules', name, 'package.json')))
          throw new Error('Missing installed dependency: ' + name);
      if (
        !electronBundleReady(
          path.join(root, 'node_modules/electron'),
          manifest.artifacts.electron.version,
        )
      )
        throw new Error('The desktop runtime is incomplete. Retry Setup to repair its download.');
      {
        const models =
          readJson(path.join(root, 'data/model-inventory.json'), 2 * 1024 ** 2).models ?? [];
        const local = readJson(path.join(root, 'config/core.local.json')),
          base = readJson(path.join(root, 'config/core.json'));
        for (const model of [
          ...(plan.downloadModels ? [local.model ?? base.model] : []),
          local.embeddingModel ?? base.embeddingModel,
        ])
          if (!models.some((item) => item.name === model))
            throw new Error('A required model is not ready: ' + model);
      }
    });
    recovery.verified();
    try {
      const previousTag = identity.releaseTag ?? identity.version;
      const change = compareVersions(nextTag ?? version, previousTag);
      if (change > 0) identity.previousReleaseTag = previousTag;
      else if (change < 0) delete identity.previousReleaseTag;
    } catch {
      // Older, incomplete install receipts can lack usable release metadata.
    }
    identity.version = version;
    if (nextTag) identity.releaseTag = nextTag;
    writeJsonAtomic(identityFile(root), identity);
    await step('finalize', async () => {
      if (plan.asrModel) writeAsrModel(root, plan.asrModel);
      const languageFile = path.join(root, 'data/desktop/languages.json');
      noLinks(languageFile);
      const savedLanguages = existsSync(languageFile) ? readJson(languageFile) : null;
      const previous = savedLanguages?.schemaVersion === 1 ? savedLanguages.settings : null;
      const speech = previous?.speech ?? plan.languages.speech;
      const languages = validateLanguages({
        ...LANGUAGE_DEFAULTS,
        ...(previous ?? plan.languages),
        interface: plan.languages.interface,
        conversation: plan.languages.conversation,
        customConversation: plan.languages.customConversation,
        recognition:
          addedRecognition && previous?.recognition === 'off'
            ? 'follow'
            : (previous?.recognition ?? plan.languages.recognition),
        // Setup may omit voice provisioning while updating an existing character.
        // Keep the user's choice independent of that operation and of availability.
        speech:
          needsVoice ||
          (!['off', 'follow'].includes(speech) && speech !== plan.languages.conversation)
            ? 'follow'
            : speech,
      });
      if (needsVoice && !johnnyVoice) {
        const language = plan.languages.conversation;
        const selections = readVoiceSelections(root, voiceCatalog.models);
        if (qwen)
          selections[language] = russianQwen ? 'qwen3-tts-1.7b-capri-ru' : 'qwen3-tts-0.6b-base';
        else delete selections[language]; // Use the bundled Chatterbox default for this language.
        writeJsonAtomic(path.join(root, 'data/speech/voice-selections.json'), {
          schemaVersion: 1,
          languages: selections,
        });
      }
      // A completed full repair supersedes an interrupted source-only update.
      const pendingUpdate = path.join(root, '.runtime/updates/active.json');
      noLinks(pendingUpdate);
      if (existsSync(pendingUpdate)) {
        const pending = readJson(pendingUpdate);
        if (pending.schemaVersion !== 1 || !/^[a-f0-9-]{36}$/.test(pending.id ?? ''))
          throw new Error('Invalid interrupted update receipt');
        unlinkSync(pendingUpdate);
      }
      // Stage first-run setup only after the installation is verified. Selecting
      // API here never collects a key or grants permission to send data.
      if (request.inferenceMode !== undefined) {
        noLinks(inferenceFile);
        if (plan.inferenceMode === 'api' && !savedInference?.enabled)
          writeJsonAtomic(inferenceFile, { ...savedInference, setupRequired: true });
        else if (
          plan.inferenceMode === 'local' &&
          (savedInference?.enabled || savedInference?.setupRequired)
        )
          writeJsonAtomic(inferenceFile, {
            ...savedInference,
            enabled: false,
            setupRequired: false,
          });
      }
      if (request.modelSource !== undefined) {
        const localFile = path.join(root, 'config/core.local.json');
        noLinks(localFile);
        const local = readJson(localFile);
        writeJsonAtomic(localFile, { ...local, modelSetupRequired: plan.modelSetupRequired });
      }
      writeJsonAtomic(languageFile, { schemaVersion: 1, settings: languages });
      activateCameraBundle?.();
      await retainSetupCharacterArchive(sourceRoot, root, nextTag ?? version, signal);
      if (character) {
        await characterStore.activate({
          characterId: character.characterId,
          revision: character.revision,
        });
      }
    });
    await stopSetupCore();
    recovery.commit();
    committed = true;
    // Windows shell registration publishes paths outside the installation.
    // It may be retried, but shall always refer to a verified generation.
    if (register) {
      try {
        await step('shortcuts', () =>
          ps('packages/installer/windows/register.ps1', [
            '-InstallRoot',
            root,
            ...(plan.desktopShortcut ? ['-DesktopShortcut'] : []),
            ...(plan.startMenuShortcut ? ['-StartMenuShortcut'] : []),
          ]),
        );
      } catch (error) {
        journal.status = 'failed';
        save();
        throw new Error(
          'CapriCore files were installed and verified. Windows shortcuts or registration were incomplete. Retry Setup to finish.',
          { cause: error },
        );
      }
    }
    journal.status = 'complete';
    save();
    emit({
      type: 'complete',
      target: root,
      modelsReady: plan.downloadModels,
      inferenceMode: plan.inferenceMode,
      modelSource: plan.modelSource,
      modelSetupRequired: plan.modelSetupRequired,
      voiceInstalled: Boolean(needsVoice),
      ...(routerWarning && { [routerWarning]: true }),
    });
    return { target: root, modelsReady: plan.downloadModels };
  } catch (error) {
    if (committed || !recovery) throw error;
    try {
      await stopSetupCore();
      await recovery.rollback();
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        'Setup failed and recovery could not finish. Close CapriCore and retry Setup.',
        { cause: error },
      );
    }
    if (!journalStarted) throw error;
    journal.status = signal?.aborted ? 'cancelled' : 'failed';
    save();
    emit({ type: journal.status, step: currentStep, message: error.message.slice(0, 2500) });
    throw error;
  } finally {
    try {
      if (recovery) pruneSetupBackups(root);
    } catch {
      emit({ type: 'log', step: 'source', message: 'Older Setup backups could not be removed.' });
    } finally {
      releaseLock();
    }
  }
}
