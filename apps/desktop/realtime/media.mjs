// SPDX-License-Identifier: GPL-3.0-only
import { sameWindow } from './instant.mjs';
import { message } from './messages.mjs';

export const isMedia = (kind) => kind === 'record' || kind === 'screenshot';
export function captureLabel(command, language) {
  if (command.kind === 'screenshot') return message('picture', language);
  return message('movie', language).replace('{seconds}', String(command.seconds));
}

// The owner confirms the source, never a path. Window identities and media
// writers are host capabilities and cannot be supplied by a model or client.
export function windowMedia({ canSave, save, canRecord, record, capture }) {
  return {
    available: (kind) => (kind === 'screenshot' ? canSave() : kind === 'record' && canRecord()),
    async run({ command, view, session, signal, validate, reader }) {
      const ensure = (current, stop) => {
        stop.throwIfAborted();
        if (
          !validate() ||
          !sameWindow(view, current) ||
          current.stamp !== view.stamp ||
          current.sensitive ||
          session.observer.current?.sensitive ||
          !current.foreground
        )
          throw Error('source');
      };
      const verify = async (stop) => ensure(await session.observer.read({ force: true }), stop);
      ensure(view, signal);
      if (command.kind === 'screenshot') {
        const data = await capture(view, signal, { format: 'png', width: 2560, height: 1440 });
        if (!data?.png) throw Error('capture');
        await verify(signal);
        if (!canSave()) throw Error('inactive');
        return save(data.png, signal, view);
      }
      if (command.kind !== 'record' || !canRecord()) throw Error('inactive');
      let channel;
      try {
        return await record({
          app: view.executable,
          seconds: command.seconds,
          signal,
          validate: verify,
          frame: async (stop) => {
            channel ??= reader({ binding: session.binding, valid: validate, signal: stop });
            const current = await channel.read('metadata');
            ensure(current, stop);
            const data = await capture(current, stop, { format: 'bgra', width: 1280, height: 720 });
            if (!data?.bgra) throw Error('capture');
            ensure(await channel.read('metadata'), stop);
            return data;
          },
        });
      } finally {
        channel?.close();
      }
    },
  };
}
