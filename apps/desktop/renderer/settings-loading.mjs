// SPDX-License-Identifier: GPL-3.0-only
// No catalog, model or settings-data imports: paint a usable shell first.
import { setupSettingsDivider } from './settings-divider.mjs';

const layout = document.getElementById('settings-layout');
setupSettingsDivider(layout);
document.getElementById('settings-window-close').onclick = () => {
  void window.capri.closeSettings().catch(console.error);
};
void window.capri.settingsLoading().catch(console.error);

let pendingPanels = [];
export function panelLoading(panels = []) {
  for (const panel of pendingPanels) {
    panel.removeAttribute('data-settings-pending');
    panel.inert = false;
  }
  pendingPanels = panels;
  for (const panel of pendingPanels) {
    panel.setAttribute('data-settings-pending', '');
    panel.inert = true;
  }
  document.getElementById('companion').setAttribute('aria-busy', String(panels.length > 0));
}

export function finishSettingsLoading() {
  document.body.removeAttribute('data-settings-loading');
  layout.inert = false;
}
