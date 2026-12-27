// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import path from 'node:path';

export async function avatarSelector(app, page, root) {
  // Capture the verification window's real AvatarState from the existing bootstrap IPC.
  // Restore the prototype immediately so all measured selection/acknowledgement code is original.
  await app.evaluate(
    (_electron, file) => {
      const load = process.getBuiltinModule('module').createRequire(file);
      const { AvatarState } = load(file);
      const original = AvatarState.prototype.snapshot;
      AvatarState.prototype.snapshot = function capture() {
        globalThis.__verificationAvatar = this;
        AvatarState.prototype.snapshot = original;
        return original.call(this);
      };
    },
    path.join(root, 'apps/desktop/avatar-state.mjs'),
  );
  await page.evaluate(() => window.capri.bootstrap().then(() => undefined));
  assert.ok(await app.evaluate(() => Boolean(globalThis.__verificationAvatar)));
  return (pose, events = []) =>
    app.evaluate(
      ({ BrowserWindow }, { id, events }) => {
        const owner = BrowserWindow.getAllWindows().find((win) =>
          win.webContents.getURL().endsWith('/index.html'),
        );
        for (const event of events) owner.webContents.send('capri:event', event);
        if (!id) return;
        const selection = globalThis.__verificationAvatar.request(id);
        if (selection)
          owner.webContents.send('capri:event', { type: 'avatar.selection', selection });
      },
      { id: pose, events },
    );
}
