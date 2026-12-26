// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { hasVisualEvidence } from './computer-click-target.mjs';
import {
  cyberpunkAppId,
  cyberpunkLauncherTarget,
  isCyberpunkLauncherWindow,
} from './steam-game-launch.mjs';
import { launchInstalledGame, pollSteam, steamGameProcessRunning } from './steam-game-task.mjs';

const transient = new Set([
  'COMPUTER_APPLICATION_UNAVAILABLE',
  'COMPUTER_FOREGROUND_CHANGED',
  'COMPUTER_OBSERVATION_CHANGED',
  'COMPUTER_OBSERVATION_TIMEOUT',
]);

// Neither a library flag nor a window title establishes the identity of the
// application receiving the rest of the task. Use the actual foreground process.
export function gameWindow(game, identity) {
  if (
    !identity?.windowId ||
    !identity.processId ||
    !identity.startedAtTicks ||
    !identity.executable ||
    identity.sensitive ||
    !path.win32.isAbsolute(identity.executable) ||
    !game.installPath ||
    !path.win32.isAbsolute(game.installPath)
  )
    return false;
  const relative = path.win32.relative(game.installPath, identity.executable);
  if (!relative || relative.startsWith('..') || path.win32.isAbsolute(relative)) return false;
  const file = path.win32.basename(relative);
  if (!/\.exe$/iu.test(file) || /launcher|crashreport|crashpad|unins(?:tall|\d)/iu.test(file))
    return false;
  return game.appId !== cyberpunkAppId || /^Cyberpunk2077\.exe$/iu.test(file);
}

// The normal planner takes over only after a verified handoff. No screenshots
// of unrelated foreground apps while Windows starts the game.
export async function enterInstalledGame(
  game,
  client,
  {
    control,
    applications,
    signal,
    send,
    report,
    phase,
    running = steamGameProcessRunning,
    poll = pollSteam,
  },
) {
  const session = control.requireSession();
  let pressed = false;
  const dispatch = (args, apply) =>
    applications.operation(
      randomUUID(),
      args,
      async () => {
        signal.throwIfAborted();
        if (control.requireSession() !== session) throw Error('Session changed');
        phase('acting');
        const receipt = await apply();
        phase('verifying');
        return receipt;
      },
      signal,
    );
  const observe = async () => {
    let identity, view;
    try {
      identity = await control.foregroundIdentity(signal);
      if (gameWindow(game, identity)) return identity;
      if (pressed || game.appId !== cyberpunkAppId || !isCyberpunkLauncherWindow(identity)) return;
      view = await control.execute(
        { action: 'observe', vision: true, visualWindow: identity },
        signal,
        { windowOnly: true },
      );
    } catch (error) {
      signal.throwIfAborted();
      if (!transient.has(error.code)) throw error;
      return;
    }
    const current = session.target;
    if (
      view.window?.modal ||
      current?.windowId !== identity.windowId ||
      current.processId !== identity.processId ||
      current.startedAtTicks !== identity.startedAtTicks
    )
      return;
    const target = cyberpunkLauncherTarget(view, current);
    if (!target || !hasVisualEvidence(target)) return;
    const args = {
      action: 'click',
      observationId: view.observationId,
      targetId: target.targetId,
      button: 'left',
      clickCount: 1,
    };
    // Never replay an uncertain click. Only observations can be retried.
    pressed = true;
    const result = await dispatch(args, () => control.execute(args, signal));
    if (result?.ok) report('click', 'launcher_play');
  };
  session.steamGame = { name: game.name, play: true };
  session.steamLaunchRequested = true;
  try {
    let window;
    const waitForWindow = async () => {
      window = await poll(observe, 75000, signal, 450);
      return Boolean(window);
    };
    const result = await launchInstalledGame(game, {
      signal,
      phase,
      gameRunning: running,
      waitFor: waitForWindow,
      send: async (uri) => {
        const receipt = await dispatch(
          { action: 'launch', appId: client.id, gameId: game.appId },
          async () => {
            await send(uri);
            return { ok: true };
          },
        );
        if (receipt.ok) report('launch', 'game_requested');
        return receipt.ok;
      },
    });
    if (result.status === 'steam_already_running') {
      // Do not launch a second instance to force focus.
      window = await poll(observe, 2500, signal, 350);
    }
    signal.throwIfAborted();
    return window;
  } finally {
    session.steamGame = null;
    session.steamLaunchRequested = false;
  }
}
