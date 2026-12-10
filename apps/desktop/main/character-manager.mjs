// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { settleCharacterActivity } from './character-activity.mjs';

const packId = /^[a-z][a-z0-9-]{0,62}$/;
const revisionId = /^\d+\.\d+\.\d+(?:-[a-z0-9][a-z0-9.-]{0,62})?$/;
const mutating = new Set([
  'install',
  'activate',
  'repair',
  'remove',
  'voice-install',
  'voice-remove',
]);
const actions = new Set(['snapshot', 'plan', 'cancel', 'pause', 'resume', ...mutating]);
const revisionKey = ({ characterId, revision }) => characterId + '/' + revision;

function validateRequest(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    throw new Error('Invalid character request.');
  const { action, characterId, revision, confirmed, activate, voiceId, voiceRevision } = request;
  if (
    !actions.has(action) ||
    (characterId !== undefined && (typeof characterId !== 'string' || !packId.test(characterId))) ||
    (revision !== undefined && (typeof revision !== 'string' || !revisionId.test(revision))) ||
    (voiceId !== undefined && (typeof voiceId !== 'string' || !packId.test(voiceId))) ||
    (voiceRevision !== undefined &&
      (typeof voiceRevision !== 'string' || !revisionId.test(voiceRevision))) ||
    (confirmed !== undefined && typeof confirmed !== 'boolean') ||
    (activate !== undefined && typeof activate !== 'boolean')
  )
    throw new Error('Invalid character request.');
  return { action, characterId, revision, confirmed, activate, voiceId, voiceRevision };
}

/** Restore a usable selection after a character leaves the catalog. */
export async function restoreAvailableCharacter(store, { sourceRoot, archive, onError } = {}) {
  const { active, characters } = store.snapshot();
  if (!active || characters.some((entry) => entry.id === active.characterId && !entry.hidden))
    return;

  const johnny = characters.find((entry) => entry.id === 'johnny');
  const revision = johnny?.availableRevision;
  if (revision) {
    const target = { characterId: johnny.id, revision };
    const installed = johnny.installed.some((record) => record.revision === revision);
    if (installed || sourceRoot || archive) {
      try {
        if (!installed) await store.install(target, { sourceRoot, archive, acceptDownload: true });
        await store.activate(target);
        return;
      } catch (error) {
        onError?.(error);
      }
    }
  }

  const capri = characters.find((entry) => entry.id === 'capri');
  if (capri?.installed.some((record) => record.revision === capri.availableRevision)) {
    try {
      await store.activate({ characterId: capri.id, revision: capri.availableRevision });
      return;
    } catch (error) {
      onError?.(error);
    }
  }
  await store.deactivate();
}

export class CharacterManager {
  constructor({
    store,
    disabled = false,
    sourceRoot,
    localArchive = () => undefined,
    hasLocalSource = () => Boolean(sourceRoot),
    pickLocalArchive = () => {
      throw new Error('Local character files are missing.');
    },
    notify = () => {},
    beforeActivate = async () => {},
    afterActivate = async () => {},
    rollbackActivate = async () => {},
    finishActivation = () => {},
    beforeVoiceRemove = async () => {},
    voiceChanged = () => {},
  }) {
    Object.assign(this, {
      store,
      disabled,
      sourceRoot,
      localArchive,
      hasLocalSource,
      pickLocalArchive,
      notify,
      beforeActivate,
      afterActivate,
      rollbackActivate,
      finishActivation,
      beforeVoiceRemove,
      voiceChanged,
    });
    this.epoch = 0;
    this.damaged = new Set();
    this.operation = null;
    this.controller = null;
  }

  markDamaged(target) {
    this.damaged.add(revisionKey(target));
  }

  snapshot() {
    const { active, characters } = this.store.snapshot();
    return {
      active,
      firstRun: !active && !this.disabled,
      epoch: this.epoch,
      entries: characters
        .filter((entry) => !entry.hidden)
        .map((entry) => {
          const revision = entry.availableRevision ?? entry.revision;
          const installed = entry.installed?.find(
            (record) => (typeof record === 'string' ? record : record.revision) === revision,
          );
          const localArchiveFile = entry.artifact?.localArchiveFile;
          const target = { characterId: entry.id, revision };
          return {
            id: entry.id,
            name: entry.name ?? entry.label,
            revision,
            previewUrl: 'capri://desktop/character-previews/' + entry.id + '.webp',
            placeholder: entry.demo === true,
            accessTier: entry.accessTier,
            installed: Boolean(installed),
            installedBytes: installed?.installedBytes ?? installed?.bytes ?? 0,
            archiveBytes: entry.artifact?.bytes ?? 0,
            ...(localArchiveFile &&
              !this.hasLocalSource(target) &&
              !this.localArchive(target) && { localArchiveFile }),
            state: this.damaged.has(revisionKey(target))
              ? 'damaged'
              : entry.state ?? (installed ? 'installed' : 'absent'),
            voices: (entry.voices ?? []).map((voice) => ({
              id: voice.id,
              name: voice.name,
              revision: voice.revision,
              language: voice.language,
              installed: voice.installed,
              installedBytes: voice.installed ? voice.unpackedBytes : 0,
              archiveBytes: voice.bytes,
              state: voice.installed ? 'installed' : 'absent',
            })),
          };
        }),
      operation: this.operation,
    };
  }

  publish(patch) {
    this.operation = Object.freeze({ ...this.operation, ...patch });
    this.notify({ type: 'characters.status', ...this.snapshot() });
  }

  close() {
    this.controller?.abort(new DOMException('CapriCore is closing.', 'AbortError'));
    return this.pending;
  }

  async use(target, { repair = false } = {}) {
    const previous = this.store.snapshot().active;
    if (
      !repair &&
      previous?.characterId === target?.characterId &&
      previous?.revision === target?.revision
    ) {
      return;
    }
    let candidate = null;
    if (target) {
      try {
        candidate = this.store.resolve(target);
      } catch (error) {
        this.markDamaged(target);
        throw error;
      }
    }
    if (target && !candidate) throw new Error('Install this character before using it.');
    await this.beforeActivate(candidate);
    let committed = false;
    try {
      if (target) await this.store.activate(target);
      else await this.store.deactivate();
      committed = true;
      await this.afterActivate(candidate, ++this.epoch);
    } catch (error) {
      if (committed) {
        if (previous) await this.store.activate(previous);
        else await this.store.deactivate();
        let prior = null;
        try {
          prior = previous && this.store.resolve(previous);
        } catch {}
        await this.rollbackActivate(prior, ++this.epoch);
      }
      throw error;
    } finally {
      this.finishActivation();
    }
  }

  async request(value) {
    const request = validateRequest(value);
    const { action, characterId, revision, confirmed, activate, voiceId, voiceRevision } = request;
    if (action === 'snapshot') return this.snapshot();
    if (action === 'cancel') {
      if (this.operation?.phase === 'paused') {
        this.pausedRequest = null;
        this.publish({ phase: 'cancelled', stage: 'cancelled' });
      } else if (this.operation?.stage === 'pausing') {
        this.publish({ stage: 'cancelled' });
      }
      this.controller?.abort(new DOMException('Character transfer cancelled.', 'AbortError'));
      return this.snapshot();
    }
    if (this.disabled) throw new Error('Character management is unavailable in this session.');
    if (action === 'pause') {
      if (
        this.controller &&
        this.operation?.phase === 'working' &&
        this.operation.stage === 'downloading'
      ) {
        this.publish({ stage: 'pausing' });
        this.controller.abort(new DOMException('Character transfer paused.', 'AbortError'));
      }
      return this.snapshot();
    }
    if (action === 'resume') {
      const paused = this.pausedRequest;
      if (!paused) return this.snapshot();
      this.pausedRequest = null;
      // The installer retains partial bytes by artifact digest. The same
      // confirmed selection never shares its resume offset with another pack.
      return this.request(paused);
    }
    const entry = this.snapshot().entries.find((item) => item.id === characterId);
    if (!entry) throw new Error('Unknown character.');
    const voice = entry.voices.find((item) => item.id === voiceId);
    if ((voiceId !== undefined || action.startsWith('voice-')) && !voice)
      throw new Error('Unknown character voice.');
    if (voice && !['plan', 'voice-install', 'voice-remove'].includes(action))
      throw new Error('Invalid voice operation.');
    const target = voice
      ? { characterId, voiceId, revision: voiceRevision ?? voice.revision }
      : { characterId, revision: revision ?? entry.revision };
    if (action === 'plan') {
      const plan = this.store.prepare(target);
      return {
        ...plan,
        downloadBytes:
          plan.localOnly || this.localArchive(target) || (!voice && this.hasLocalSource(target))
            ? 0
            : plan.bytes,
        installedBytes: plan.unpackedBytes,
        peakBytes: plan.requiredFreeBytes,
        reclaimableBytes: plan.installed ? plan.unpackedBytes : 0,
      };
    }
    if (this.activationQueued) throw new Error('Wait for the character operation.');
    if (this.operation?.phase === 'working' || this.pausedRequest) {
      if (action !== 'activate' || (!this.controller && !this.pausedRequest))
        throw new Error('Wait for the character operation.');
      // The downloader owns its journal until the cancellation has settled.
      this.activationQueued = true;
      try {
        const previous = this.pending;
        if (previous) {
          this.publish({ stage: 'stopping', detail: 'Downloading…' });
          this.controller?.abort(new DOMException('Changing character.', 'AbortError'));
          const remaining = await settleCharacterActivity([
            { name: 'Character download', active: () => this.pending === previous },
          ]);
          if (remaining.length)
            throw new Error('The character download is still stopping. Try switching again.');
        } else {
          this.pausedRequest = null;
          this.publish({ phase: 'cancelled', stage: 'cancelled' });
        }
      } finally {
        this.activationQueued = false;
      }
    }
    if (
      ['install', 'repair', 'remove', 'voice-install', 'voice-remove'].includes(action) &&
      confirmed !== true
    )
      throw new Error('Confirm the character operation first.');
    this.publish({
      id: randomUUID(),
      phase: 'working',
      action,
      characterId: characterId ?? null,
      voiceId: voiceId ?? null,
      stage: action,
      detail: null,
      error: null,
      receivedBytes: null,
      totalBytes: null,
    });
    const completion = Promise.withResolvers();
    this.pending = completion.promise;
    try {
      if (['install', 'repair', 'voice-install'].includes(action)) {
        const controller = new AbortController();
        this.controller = controller;
        const plan = this.store.prepare(target);
        const sourceRoot =
          !voice && this.hasLocalSource(target) ? this.sourceRoot : undefined;
        let archive = this.localArchive(target);
        if (plan.localOnly && !sourceRoot && !archive) {
          archive = await this.pickLocalArchive(plan.localArchiveFile);
          controller.signal.throwIfAborted();
          if (!archive) {
            this.publish({ phase: 'cancelled', stage: 'cancelled' });
            return this.snapshot();
          }
        }
        await this.store.install(target, {
          acceptDownload: true,
          repair: action === 'repair',
          sourceRoot,
          archive,
          downloadIfArchiveInvalid: !plan.localOnly,
          signal: controller.signal,
          onProgress: (progress) => {
            if (controller.signal.aborted) return;
            this.publish({
              stage: progress.stage ?? progress.phase ?? action,
              receivedBytes: progress.receivedBytes ?? progress.received ?? progress.bytes ?? null,
              totalBytes: progress.totalBytes ?? progress.total ?? null,
            });
          },
        });
        if (!voice) this.damaged.delete(revisionKey(target));
        controller.signal.throwIfAborted();
        this.controller = null;
        const active = this.store.snapshot().active;
        const repair =
          action === 'repair' &&
          active?.characterId === characterId &&
          active.revision === target.revision;
        if ((activate === true || repair) && !voice) await this.use(target, { repair });
        if (voice) await this.voiceChanged(target);
      } else if (action === 'activate') {
        await this.use(target);
      } else if (action === 'voice-remove') {
        await this.beforeVoiceRemove(target);
        await this.store.remove(target);
        await this.voiceChanged(target);
      } else {
        const { active } = this.store.snapshot();
        if (active?.characterId === target.characterId && active.revision === target.revision) {
          // The previous revision may still have open image/voice readers.
          const fallback = this.snapshot().entries.find(
            (item) => item.id !== characterId && item.installed && item.accessTier === 'free',
          );
          await this.use(
            fallback ? { characterId: fallback.id, revision: fallback.revision } : null,
          );
        }
        await this.store.remove(target);
        this.damaged.delete(revisionKey(target));
      }
      this.publish({ phase: 'complete', detail: null, error: null });
    } catch (error) {
      const cancelled = error?.name === 'AbortError';
      if (cancelled && this.operation.stage === 'pausing') {
        this.pausedRequest = request;
        this.publish({ phase: 'paused', stage: 'paused', error: null });
        return this.snapshot();
      }
      this.publish({
        phase: cancelled ? 'cancelled' : 'error',
        detail: null,
        error: cancelled ? null : 'The character operation could not finish.',
      });
      if (!cancelled) throw error;
    } finally {
      this.controller = null;
      this.pending = null;
      completion.resolve();
    }
    return this.snapshot();
  }
}
