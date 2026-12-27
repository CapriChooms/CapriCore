// SPDX-License-Identifier: GPL-3.0-only
// Chromium can expose an MP4's audio even if it cannot decode its pictures.
// Use the original when possible and a disposable WebM proxy otherwise.
// The video clock drives every track, including after buffering and scrubbing.
export function createPlayback({ video, url, api, tracks, signal, ui }) {
  const sources = tracks.map((track) => ({ track, audio: new Audio() }));
  let context, frame, selectionEnd;
  let at = 0,
    pending = sources.length,
    muted = false;
  let proxy = false,
    switching = false,
    ready = false,
    failed = false,
    playing = false;

  function stopAudio() {
    cancelAnimationFrame(frame);
    for (const { audio } of sources) audio.pause();
  }
  function pause() {
    playing = false;
    video.pause();
    stopAudio();
    ui.playing(false);
  }
  function sync(force = false) {
    for (const { track, audio, gain } of sources) {
      if (!gain || audio.error) continue;
      if (force || (!audio.seeking && Math.abs(audio.currentTime - at) > 0.085))
        audio.currentTime = at;
      gain.gain.setTargetAtTime(muted ? 0 : track.gain(at), context.currentTime, 0.006);
    }
  }
  function seek(seconds) {
    at = seconds;
    ui.position(at);
    if (failed) ui.still(at);
    if (ready) video.currentTime = at;
    sync(true);
  }
  function tick() {
    if (!playing || video.paused || video.seeking || signal.aborted) return;
    if (video.currentTime >= selectionEnd) {
      pause();
      seek(selectionEnd);
      return;
    }
    at = video.currentTime;
    sync();
    ui.position(at);
    frame = requestAnimationFrame(tick);
  }
  function resume() {
    if (!playing || video.paused || video.seeking || signal.aborted || video.readyState < 3) return;
    cancelAnimationFrame(frame);
    at = video.currentTime;
    sync(true);
    for (const { audio, gain } of sources) {
      if (!gain || audio.error || !audio.paused) continue;
      void audio.play().catch((e) => {
        if (e.name !== 'AbortError' && !signal.aborted) ui.audioError();
      });
    }
    tick();
  }
  function playIfReady() {
    if (signal.aborted || failed) return;
    ui.loading(!ready || pending > 0);
    if (!ready || pending > 0 || !playing) return;
    void video.play().catch((e) => {
      if (e.name === 'AbortError' || signal.aborted || !playing) return;
      if (e.name === 'NotSupportedError') void useProxy();
      else {
        pause();
        ui.error();
      }
    });
  }
  async function useProxy() {
    if (failed || switching || signal.aborted) return;
    stopAudio();
    ready = false;
    video.pause();
    if (!proxy) {
      proxy = true;
      switching = true;
      ui.loading(true);
      const result = await api.prepare('video').catch(() => null);
      switching = false;
      if (signal.aborted) return;
      if (result?.url) {
        video.src = result.url;
        return;
      }
    }
    // A missing decoder or insufficient space must not prevent a time-only trim.
    failed = true;
    pause();
    ui.loading(false);
    ui.error();
    ui.still(at);
  }
  function unlockAudio() {
    if (!sources.length) return;
    // Create/resume during the original key or pointer gesture, even if a
    // requested proxy is still preparing. GainNode supports volumes above 100%.
    if (!context) {
      context = new AudioContext();
      for (const item of sources) {
        item.gain = context.createGain();
        item.gain.gain.value = 0;
        context
          .createMediaElementSource(item.audio)
          .connect(item.gain)
          .connect(context.destination);
      }
    }
    if (context.state === 'suspended') void context.resume().catch(() => ui.audioError());
  }
  function toggle(selection) {
    if (failed || signal.aborted) return;
    if (playing && (!selection || Number.isFinite(selectionEnd))) return pause();
    if (playing) pause();
    try {
      unlockAudio();
    } catch {
      ui.audioError();
    }
    selectionEnd = selection?.end ?? Infinity;
    if (selection || video.ended || at >= video.duration) seek(selection?.start ?? 0);
    playing = true;
    ui.playing(true);
    playIfReady();
  }

  signal.addEventListener(
    'abort',
    () => {
      stopAudio();
      for (const media of [video, ...sources.map((s) => s.audio)]) {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
      if (context) void context.close().catch(() => {});
    },
    { once: true },
  );
  for (const event of ['waiting', 'pause', 'seeking'])
    video.addEventListener(event, stopAudio, { signal });
  for (const event of ['playing', 'seeked']) video.addEventListener(event, resume, { signal });
  video.addEventListener(
    'ended',
    () => {
      pause();
      at = video.currentTime;
      ui.position(at);
    },
    { signal },
  );
  video.addEventListener('error', useProxy, { signal });
  video.addEventListener(
    'loadedmetadata',
    () => {
      if (!video.videoWidth) return void useProxy();
      ready = true;
      if (at) video.currentTime = at;
      playIfReady();
    },
    { signal },
  );
  video.muted = true;
  video.src = url;
  sources.forEach(async ({ audio }, index) => {
    const result = await api.prepare('audio-' + index).catch(() => null);
    if (signal.aborted) return;
    if (result?.peaks) ui.wave(index, result.peaks);
    let waiting = true;
    function done() {
      if (!waiting) return;
      waiting = false;
      pending--;
      playIfReady();
    }
    if (!result?.url) {
      ui.audioError();
      done();
      return;
    }
    audio.addEventListener(
      'error',
      () => {
        ui.audioError();
        done();
      },
      { signal },
    );
    audio.addEventListener('loadedmetadata', done, { once: true, signal });
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = result.url;
  });
  return {
    toggle,
    pause,
    seek,
    mute(value) {
      muted = value;
      sync();
    },
    get time() {
      return at;
    },
  };
}
