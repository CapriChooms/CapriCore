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
  const providerFiles = () =>
    current() && grants.includes('inference') && skillEnabled('capri.attachment-viewer')
      ? ports.vision?.() === true
        ? 'vision'
        : 'text'
      : null;
  const sync = desktopSync({
    ...ports.sync,
    grants,
    providerFiles,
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
      attachment,
      approving,
    }) {
      if (!current() || (providerHistory && !grants.includes('inference'))) throw Error();
      if (menu && (providerHistory ? menu.target !== 'phone' : menu.target !== 'pc' || !actions))
        throw Error();
      const route = menu && mobileSkillRoute({ menu, id, actions, current, ru, approving });
      const shared = owner && !providerHistory;
      let transport = route ? { ...phone, complete: route.complete } : phone;
      if (attachment !== undefined) {
        const permitted = () => {
          const mode = providerFiles();
          return Boolean(mode && (!attachment.jpeg || mode === 'vision'));
        };
        if (menu || !providerHistory || !permitted()) throw Error();
        transport = { ...phone, current: permitted, attachment };
      }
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
        transport,
      );
      if (!transport.current() || !result.deliveryAllowed()) throw Error();
      return route ? route.finish(result.text) : result.text;
    },
  });
}
