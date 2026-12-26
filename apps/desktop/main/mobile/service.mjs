// SPDX-License-Identifier: GPL-3.0-only
// Loaded only for an authorized pairing. Electron, network and voice adapters stay on the PC.
import qr from 'qrcode';
import { mobileActions } from './actions.mjs';
import { openPairing } from './pairing.mjs';
import { mobileSkillRoute } from './skill-routing.mjs';
import { desktopSync, mobileSpeech } from './sync.mjs';
export { awaitVoiceWorker, MobileVoiceError } from './sync.mjs';

export function openMobileSession(session, ports, present = openPairing) {
  const { grants, signal, onClose, onChange } = session;
  const { dialog, ru, available, skillEnabled, dialogue } = ports;
  const current = () => session.current() && available();
  const phone = { grants, current };
  const owner = grants.includes('history');
  const sync = desktopSync({
    ...ports.sync,
    grants,
    allowed: current,
    synthesize: (text, abort) => ports.synthesize(text, abort, current, mobileSpeech),
  });
  const actions = grants.includes('actions')
    ? mobileActions({
        ...ports.actions,
        enabled: skillEnabled,
        current,
        dialog,
        ru,
        windows: process.platform === 'win32',
      })
    : undefined;
  return present({
    qr,
    sync,
    actions,
    skillRouting: true,
    allowed: available,
    signal,
    onClose,
    onChange,
    async chat({
      id,
      text,
      scope,
      signal,
      progress,
      providerHistory,
      providerProfile,
      menu,
      approving,
    }) {
      if (!current() || (providerHistory && !grants.includes('inference'))) throw Error();
      if (menu && (providerHistory ? menu.target !== 'phone' : menu.target !== 'pc' || !actions))
        throw Error();
      const route = menu && mobileSkillRoute({ menu, id, actions, current, ru, approving });
      const shared = owner && !providerHistory;
      const result = await dialogue(
        {
          source: 'mobile',
          role: shared ? 'owner' : 'guest',
          scope: shared ? 'owner' : scope,
          requestId: id,
          text,
          signal,
          progress,
          providerHistory,
          providerProfile,
        },
        route ? { ...phone, complete: route.complete } : phone,
      );
      if (!current() || !result.deliveryAllowed()) throw Error();
      return route ? route.finish(result.text) : result.text;
    },
  });
}
