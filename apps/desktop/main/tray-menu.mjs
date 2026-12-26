// SPDX-License-Identifier: GPL-3.0-only
/** Windows and macOS pop up the latest menu on right-click. Linux tray hosts
 * query a registered menu and do not emit that Electron event. */
export function installTrayMenu({
  tray,
  buildMenu,
  openPopup,
  onError,
  platform = process.platform,
}) {
  if (platform !== 'linux') {
    tray.on('right-click', openPopup);
    return;
  }
  const publish = () => {
    if (tray.isDestroyed()) return;
    try {
      tray.setContextMenu(buildMenu());
    } catch (error) {
      onError(error);
    }
  };
  publish();
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      publish();
    });
  };
}
