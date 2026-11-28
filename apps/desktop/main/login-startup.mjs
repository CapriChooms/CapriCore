// SPDX-License-Identifier: GPL-3.0-only
import { existsSync } from 'node:fs';
import path from 'node:path';
import { applicationId } from '../../../packages/runtime/src/host/desktop-identity.mjs';

export function loginStartup(
  app,
  { root, verification = false, platform = process.platform, exists = existsSync },
) {
  const launcher = path.join(root, 'Capri.exe');
  const name = applicationId(root);
  const windows = !verification && platform === 'win32' && exists(launcher);
  const mac = !verification && platform === 'darwin' && app.isPackaged;
  const unavailable = { available: false, enabled: false };
  const snapshot = () => {
    if (!windows && !mac) return unavailable;
    try {
      const settings = app.getLoginItemSettings(windows ? { path: launcher } : {});
      if (windows) {
        const enabled = settings.launchItems.some(
          (entry) => entry.scope === 'user' && entry.name === name && entry.enabled,
        );
        return { available: true, enabled };
      }
      if (settings.status === 'not-found') return unavailable;
      const requiresApproval = settings.status === 'requires-approval';
      return {
        available: true,
        enabled: settings.openAtLogin || requiresApproval,
        requiresApproval,
      };
    } catch {
      return unavailable;
    }
  };
  return {
    snapshot,
    set(enabled) {
      if (typeof enabled !== 'boolean' || !snapshot().available)
        throw new Error('Could not change startup settings.');
      app.setLoginItemSettings({
        openAtLogin: enabled,
        ...(windows && { path: launcher, name, enabled: true }),
      });
      const next = snapshot();
      if (!next.available || next.enabled !== enabled)
        throw new Error('Could not change startup settings.');
      return next;
    },
  };
}
