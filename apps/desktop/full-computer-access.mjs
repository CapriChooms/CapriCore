// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { Preferences } from './preferences.mjs';

const valid = (value) => {
  if (
    !value ||
    typeof value.enabled !== 'boolean' ||
    !Array.isArray(value.drives) ||
    value.drives.length > 26 ||
    new Set(value.drives).size !== value.drives.length ||
    value.drives.some((drive) => typeof drive !== 'string' || !/^[A-Z]:\\$/.test(drive))
  )
    throw new Error('Invalid full computer access settings.');
  return { enabled: value.enabled, drives: [...value.drives] };
};

/** UI and chat may request access; only the current host confirmation can grant it. */
export class FullComputerAccess {
  constructor({
    file,
    discover,
    confirm,
    onChange = () => {},
    supported = true,
    windowsOnly = false,
  }) {
    this.windowsOnly = windowsOnly;
    Object.assign(this, { discover, confirm, onChange, supported });
    this.preferences = new Preferences(file, { enabled: false, drives: [] }, valid);
    this.epoch = 0;
    this.enabling = false;
  }
  get enabled() {
    return this.supported && this.preferences.value.enabled;
  }
  snapshot() {
    if (!this.supported) return { enabled: false, drives: [], enabling: false };
    return { ...this.preferences.snapshot(), enabling: this.enabling };
  }
  scopes() {
    if (this.windowsOnly || !this.enabled) return [];
    return this.preferences.value.drives.map((root) => ({
      id: 'fa11acc0-0000-4000-8000-' + createHash('sha256').update(root).digest('hex').slice(0, 12),
      root,
      write: true,
      kind: 'computer',
      confirmationRequired: false,
    }));
  }
  async configure(enabled, { signal } = {}) {
    signal?.throwIfAborted();
    if (typeof enabled !== 'boolean') throw new Error('Invalid access choice.');
    if (!this.supported) {
      if (enabled) throw new Error('This skill is available on Windows.');
      return this.snapshot();
    }
    if (!enabled) {
      ++this.epoch;
      this.preferences.set({ ...this.preferences.snapshot(), enabled: false });
      this.onChange(this.snapshot());
      return this.snapshot();
    }
    if (this.enabled || this.enabling) return this.snapshot();
    const epoch = ++this.epoch;
    this.enabling = true;
    this.onChange(this.snapshot());
    try {
      if (
        !(await this.confirm({
          title: this.windowsOnly
            ? 'Allow voice control of windows?'
            : 'Give access to the whole computer?',
          detail: this.windowsOnly
            ? 'During voice sessions Capri can open, resize and close application windows. Closing windows may discard work. No file access is granted.'
            : 'Capri will be able to use supported file, application, keyboard and mouse actions on your local drives without repeated confirmation. Requested actions can change your files and applications. You can revoke this access here at any time. Windows permissions and separate remote-provider settings still apply.',
          confirmLabel: 'Give full computer access',
          danger: true,
          delayMs: 3000,
          signal,
        })) ||
        epoch !== this.epoch
      )
        return this.snapshot();
      signal?.throwIfAborted();
      const drives = this.windowsOnly ? [] : await this.discover();
      signal?.throwIfAborted();
      if (epoch !== this.epoch) return this.snapshot();
      if (!this.windowsOnly && !drives.length) throw new Error('No local drives were detected.');
      this.preferences.set(valid({ enabled: true, drives }));
    } finally {
      this.enabling = false;
      this.onChange(this.snapshot());
    }
    return this.snapshot();
  }
}
