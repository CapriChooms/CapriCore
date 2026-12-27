import { setTimeout as delay } from 'node:timers/promises';

export const VOICE_STARTUP_TIMEOUT_MS = 600000;

/** Cold model loading can exceed three minutes on an ordinary Windows disk. */
export async function waitForVoiceReady({
  health,
  isRunning,
  signal,
  timeout = VOICE_STARTUP_TIMEOUT_MS,
  interval = 1000,
  now = Date.now,
  sleep = (ms) => delay(ms, undefined, { signal }),
}) {
  const deadline = now() + timeout;
  let nextProcessCheck = 0;
  while (true) {
    signal?.throwIfAborted();
    let status;
    try {
      status = await health();
    } catch {
      // The loopback port opens after the model and its warmup are ready.
    }
    signal?.throwIfAborted();
    if (status?.ready === true) return status;
    if (now() >= nextProcessCheck) {
      if (!(await isRunning()))
        throw Object.assign(
          new Error(
            'The local voice process stopped during startup. See logs/companion-voice.stderr.log.',
          ),
          { code: 'CAPRI_VOICE_PROCESS_EXITED' },
        );
      nextProcessCheck = now() + 5000;
    }
    if (now() >= deadline)
      throw Object.assign(
        new Error('Voice model loading timed out. See logs/companion-voice.stderr.log.'),
        {
          code: 'CAPRI_VOICE_STARTUP_TIMEOUT',
        },
      );
    await sleep(Math.min(interval, deadline - now()));
  }
}
