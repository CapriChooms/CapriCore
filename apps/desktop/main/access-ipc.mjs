// SPDX-License-Identifier: GPL-3.0-only
import { uiText } from '../interface-translations.mjs';
import { validateApplications } from '../../../integrations/desktop-actions/settings.mjs';

/** Capability changes stay explicit and are persisted before UI notification. */
export function registerAccessIpc(
  handle,
  { dialog, getWindow, getInterfaceLanguage, files, applications, ensureDesktopActions, emit },
) {
  handle('capri:file-folder-add', async (value, { role }) => {
    const launchOnly = value === 'launch';
    if (launchOnly && process.platform !== 'win32')
      throw new Error('This skill is available on Windows.');
    const result = await dialog.showOpenDialog(getWindow(), {
      title: uiText(
        launchOnly ? 'Choose a launch-only location…' : 'Choose a folder Capri may read',
        getInterfaceLanguage(),
      ),
      properties: ['openDirectory', 'dontAddToRecent'],
    });
    const settings =
      !result.canceled && result.filePaths.length === 1
        ? await files.grant(
            launchOnly ? { root: result.filePaths[0], launchOnly } : result.filePaths[0],
            role,
          )
        : await files.snapshot();
    emit({ type: 'file-access', settings });
    return settings;
  });
  handle('capri:file-folder-write', async (value, { role }) => {
    if (typeof value?.write !== 'boolean') throw new Error('Invalid folder permission');
    if (typeof value.id !== 'string' || value.id.length > 80)
      throw new Error('Folder permission no longer exists');
    const settings = await files.write({ id: value.id, write: value.write }, role);
    emit({ type: 'file-access', settings });
    return settings;
  });
  handle('capri:file-folder-revoke', async (id, { role }) => {
    if (typeof id !== 'string' || id.length > 80) throw new Error('Invalid folder ID');
    const settings = await files.revoke(id, role);
    emit({ type: 'file-access', settings });
    return settings;
  });
  handle('capri:file-folders-clear', async (_value, { role }) => {
    const settings = await files.clear(role);
    emit({ type: 'file-access', settings });
    return settings;
  });
  handle('capri:applications', (value) => {
    const next = validateApplications(value);
    if (next.notepad || next.calculator) ensureDesktopActions();
    const settings = applications.set(next);
    emit({ type: 'applications', settings });
    return settings;
  });
}
