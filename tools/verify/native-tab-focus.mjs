// SPDX-License-Identifier: GPL-3.0-only
// Playwright can emulate document focus on attached Chromium targets.
// Read the browser's real selection before verifying native tab operations.
// This never activates a page or synthesizes user input.
export async function restoreNativeFocus(pages) {
  for (const page of pages) {
    const session = await page.context().newCDPSession(page);
    try {
      await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    } finally {
      await session.detach();
    }
  }
}
