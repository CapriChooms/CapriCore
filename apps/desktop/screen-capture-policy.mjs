import { randomUUID } from 'node:crypto';
import { isWaylandSession } from './screen-sources.mjs';

const desktopUrl = 'capri://desktop/index.html';
const noThumbnail = { width: 0, height: 0 };
const monitorThumbnail = { width: 1280, height: 800 };
const monitorLimit = 8;
const monitorFrameBytes = 5 * 1024 * 1024;
const monitorSampleBytes = 24 * 1024 * 1024;
const windowId = /^window:\d+:\d+$/;
const monitorId = /^screen:\d+:\d+$/;
// Chromium DesktopMediaID::ToString appends :s for a native picker session.
// PipeWire issues a new session on each getSources(), even for the same window.
const portalId = /^(?:window|screen):\d+:\d+:s$/;
const discoveryErrors = new Set([
  'CAPRI_SCREEN_SOURCES_BUSY',
  'CAPRI_SCREEN_SOURCES_TIMEOUT',
  'CAPRI_SCREEN_SOURCE_LIST_EMPTY',
  'CAPRI_SCREEN_SOURCE_LIST_FAILED',
]);
function captureType(capture) {
  if (capture?.allMonitors) return 'monitors';
  const id = capture?.nativeId;
  if (windowId.test(id)) return 'window';
  if (monitorId.test(id)) return 'monitor';
  if (portalId.test(id)) return id.startsWith('screen:') ? 'monitor' : 'window';
  return 'unknown';
}
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const watchFailureSteps = new Map([
  ['CAPRI_SCREEN_WATCH_DISABLED', 'prepare'],
  ['CAPRI_SCREEN_WATCH_VISION_UNAVAILABLE', 'prepare'],
  ['CAPRI_SCREEN_WATCH_INVALID_OPTIONS', 'prepare'],
  ['CAPRI_SCREEN_WATCH_SELECTION_UNAVAILABLE', 'prepare'],
  ['CAPRI_SCREEN_WATCH_SOURCE_UNAVAILABLE', 'lookup'],
  ['CAPRI_SCREEN_WATCH_FIRST_FRAME_FAILED', 'first-frame'],
  ['CAPRI_SCREEN_WATCH_UPDATE_FAILED', 'sample'],
  ['CAPRI_SCREEN_WATCH_STREAM_ENDED', 'stream'],
  ...[
    'NOT_ALLOWED',
    'NOT_READABLE',
    'ABORTED',
    'INVALID_STATE',
    'NOT_FOUND',
    'INVALID_CONSTRAINTS',
    'FAILED',
  ].map((kind) => [`CAPRI_SCREEN_WATCH_CAPTURE_${kind}`, 'capture']),
]);

function monitorPng(thumbnail) {
  if (!thumbnail || thumbnail.isEmpty()) throw new Error('Monitor frame is empty');
  const { width, height } = thumbnail.getSize(1);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new Error('Invalid monitor frame size');
  const scale = Math.min(1, monitorThumbnail.width / width, monitorThumbnail.height / height);
  const image =
    scale === 1
      ? thumbnail
      : thumbnail.resize({
          width: Math.max(1, Math.floor(width * scale)),
          height: Math.max(1, Math.floor(height * scale)),
        });
  return boundedMonitorPng(image.toPNG({ scaleFactor: 1 }));
}

function boundedMonitorPng(png) {
  if (!Buffer.isBuffer(png) || png.length < 33 || png.length > monitorFrameBytes)
    throw new Error('Monitor frame exceeds limits');
  if (!png.subarray(0, 8).equals(pngSignature) || png.toString('ascii', 12, 16) !== 'IHDR')
    throw new Error('Monitor frame is not PNG');
  const pngWidth = png.readUInt32BE(16),
    pngHeight = png.readUInt32BE(20);
  if (
    pngWidth < 1 ||
    pngHeight < 1 ||
    pngWidth > monitorThumbnail.width ||
    pngHeight > monitorThumbnail.height
  )
    throw new Error('Monitor frame exceeds limits');
  return png;
}

/** Gesture-bound permission for one source or an explicitly selected set of monitors. */
export class ScreenCapturePolicy {
  constructor({
    sources,
    wayland = isWaylandSession(),
    choosePortalType,
    displays = () => [],
    sampleMonitor,
    ownerFrame,
    onChange = () => {},
    now = () => Date.now(),
  }) {
    Object.assign(this, { sources, wayland, displays, sampleMonitor, ownerFrame, onChange, now });
    this.choosePortalType = choosePortalType;
    this.portalRetry = false;
    this.catalog = new Map();
    this.epoch = 0;
    this.displayEpoch = 0;
    this.monitorSampleInFlight = false;
    this.capture = null;
    this.lastStop = null;
    this.lastWatchStart = null;
    this.lastWatchFailure = null;
  }
  diagnostics(lastSourceFailure = null) {
    const { source, ...state } = this.snapshot();
    const trace = this.lastDiscovery;
    if (trace) {
      if (
        lastSourceFailure?.at < trace.at ||
        (!trace.code && trace.acceptedCount > 0 && lastSourceFailure?.at === trace.at)
      )
        lastSourceFailure = null;
      if (trace.code) {
        lastSourceFailure = {
          ...(lastSourceFailure?.code === trace.code && lastSourceFailure),
          at: trace.at,
          wayland: true,
          discoveryStep: trace.discoveryStep,
          code: trace.code,
        };
      }
    }
    // Window titles and visual content do not belong in a diagnostic report.
    return {
      ...state,
      lastSourceFailure,
      ...(trace && { lastDiscovery: { ...trace } }),
      lastStop: this.lastStop ? { ...this.lastStop } : null,
      lastWatchStart: this.lastWatchStart ? { ...this.lastWatchStart } : null,
      lastWatchFailure: this.lastWatchFailure ? { ...this.lastWatchFailure } : null,
    };
  }
  recordWatchStart(code, capture) {
    this.lastWatchStart = { code, timestampMs: this.now() };
    this.recordWatchFailure(code, capture);
  }

  recordWatchFailure(code, capture) {
    const captureStep = watchFailureSteps.get(code);
    if (!captureStep) return;
    this.lastWatchFailure = {
      code,
      captureStep,
      captureType: captureType(capture),
      timestampMs: this.now(),
    };
  }
  snapshot() {
    return {
      schemaVersion: 1,
      active: this.capture?.phase === 'capturing' && this.capture.expiresAt > this.now(),
      armed: Boolean(
        this.capture && this.capture.phase !== 'capturing' && this.capture.expiresAt > this.now(),
      ),
      phase: this.capture?.phase ?? 'off',
      source: this.capture?.label ?? null,
      ...(this.capture?.allMonitors && { allMonitors: true }),
      mode: this.capture?.mode ?? 'one-shot',
      camera: false,
      audio: false,
      savesImages: false,
    };
  }
  publish() {
    this.onChange(this.snapshot());
  }
  enumerate(types, thumbnailSize = noThumbnail) {
    return this.sources({ types, thumbnailSize, fetchWindowIcons: false });
  }
  monitorLayout(sources, includeWindows = false) {
    if (!Array.isArray(sources)) return null;
    const monitors = includeWindows
      ? sources.filter((source) => typeof source?.id !== 'string' || !windowId.test(source.id))
      : sources;
    if (monitors.length < 2 || monitors.length > monitorLimit) return null;
    let displays;
    try {
      displays = this.displays();
    } catch {
      return null;
    }
    if (!Array.isArray(displays) || displays.length !== monitors.length) return null;
    const geometry = new Map();
    for (const display of displays) {
      const { id, bounds, scaleFactor, rotation } = display ?? {};
      if (
        !Number.isSafeInteger(id) ||
        id === -1 ||
        id === -10 ||
        !bounds ||
        ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isSafeInteger) ||
        bounds.width < 1 ||
        bounds.height < 1 ||
        !Number.isFinite(scaleFactor) ||
        scaleFactor <= 0 ||
        ![0, 90, 180, 270].includes(rotation) ||
        geometry.has(String(id))
      )
        return null;
      geometry.set(String(id), {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        scaleFactor,
        rotation,
      });
    }
    const nativeIds = new Set();
    const layout = [];
    for (const source of monitors) {
      const nativeId = source?.id,
        displayId = source?.display_id;
      if (
        typeof nativeId !== 'string' ||
        !monitorId.test(nativeId) ||
        nativeIds.has(nativeId) ||
        !geometry.has(displayId)
      )
        return null;
      nativeIds.add(nativeId);
      layout.push({ nativeId, displayId, ...geometry.get(displayId) });
      geometry.delete(displayId);
    }
    return layout.sort(
      (a, b) => a.y - b.y || a.x - b.x || Number(a.displayId) - Number(b.displayId),
    );
  }
  matchingMonitors(sources, capture) {
    if (capture.layoutKey !== JSON.stringify(this.monitorLayout(sources))) {
      this.displayTopologyChanged();
      throw new Error('The selected monitors are no longer available');
    }
    return capture.monitorIds.map((id) => sources.find((source) => source.id === id));
  }
  async discover() {
    const epoch = ++this.epoch;
    // Keep only this attempt. Older portal promises may settle after a new refresh.
    const trace = {
      at: this.now(),
      discoveryStep: 'picker',
      returnedCount: null,
      acceptedCount: null,
      shownCount: null,
    };
    if (this.wayland) this.lastDiscovery = trace;
    try {
      const result = await this.#listSources(epoch, trace);
      if (trace.acceptedCount === null) trace.code = 'CAPRI_SCREEN_SOURCE_CANCELLED';
      return result;
    } catch (error) {
      if (epoch !== this.epoch) trace.code = 'CAPRI_SCREEN_SOURCE_CANCELLED';
      else {
        this.catalog.clear();
        if (trace.discoveryStep === 'electron') {
          trace.code = discoveryErrors.has(error?.code)
            ? error.code
            : 'CAPRI_SCREEN_SOURCE_LIST_FAILED';
          if (trace.code === 'CAPRI_SCREEN_SOURCE_LIST_EMPTY') trace.returnedCount = 0;
          if (this.wayland && trace.code !== 'CAPRI_SCREEN_SOURCES_BUSY') this.portalRetry = true;
        } else {
          trace.code ??=
            trace.discoveryStep === 'picker'
              ? 'CAPRI_SCREEN_PICKER_FAILED'
              : 'CAPRI_SCREEN_CATALOG_FAILED';
        }
      }
      throw error;
    }
  }
  recordSourcesShown(revision, count) {
    const trace = this.lastDiscovery;
    if (
      !trace ||
      revision !== this.epoch ||
      trace.acceptedCount === null ||
      trace.shownCount !== null ||
      trace.discoveryStep === 'settings'
    )
      return false;
    if (count !== null && (!Number.isSafeInteger(count) || count < 0 || count > 200)) return false;
    trace.shownCount = count;
    if (!trace.code) {
      trace.discoveryStep = 'settings';
      if (count === null) trace.code = 'CAPRI_SCREEN_RENDER_FAILED';
      else if (count !== trace.acceptedCount) trace.code = 'CAPRI_SCREEN_SOURCE_COUNT_MISMATCH';
    }
    return true;
  }
  async #listSources(epoch, trace) {
    const displayEpoch = this.displayEpoch;
    const previous = [...this.catalog.entries()];
    this.catalog.clear();
    this.stop();
    // Electron uses a different PipeWire capturer for a combined request.
    // A native rejection can also be Cancel. Offer the narrower request only
    // on a later user action, never by opening a second portal automatically.
    let types = ['window', 'screen'];
    const recovering = this.wayland && this.portalRetry && Boolean(this.choosePortalType);
    const owner = recovering ? this.ownerFrame() : null;
    const ownerChanged = () => owner !== this.ownerFrame() || owner?.url !== desktopUrl;
    if (recovering) {
      if (owner?.url !== desktopUrl) return [];
      const choice = await this.choosePortalType();
      if (epoch !== this.epoch || ownerChanged() || !choice) return [];
      if (choice !== 'both') {
        if (!types.includes(choice)) return [];
        types = [choice];
      }
    }
    // Enumeration must never request thumbnails from unselected user windows.
    trace.singleType = types.length === 1;
    trace.discoveryStep = 'electron';
    const sources = await this.enumerate(types);
    if (Array.isArray(sources)) trace.returnedCount = sources.length;
    if (epoch !== this.epoch) throw new Error('Screen source selection was cancelled');
    if (recovering && ownerChanged()) return [];
    trace.discoveryStep = 'catalog';
    if (!Array.isArray(sources) || sources.length > 200) {
      trace.code = 'CAPRI_SCREEN_INVALID_SOURCE_LIST';
      throw new Error('Screen source list is unavailable');
    }
    if (sources.length === 1) {
      const id = sources[0]?.id;
      trace.portal = typeof id === 'string' && portalId.test(id);
      trace.validId =
        typeof id === 'string' &&
        (windowId.test(id) || monitorId.test(id) || (this.wayland && trace.portal));
      trace.captureType = trace.validId ? captureType({ nativeId: id }) : 'unknown';
    }
    trace.unexpectedThumbnail = sources.some(
      (s) => s?.thumbnail && (typeof s.thumbnail.isEmpty !== 'function' || !s.thumbnail.isEmpty()),
    );
    if (trace.unexpectedThumbnail) {
      trace.code = 'CAPRI_SCREEN_UNEXPECTED_THUMBNAIL';
      throw new Error('Screen source enumeration must not include image thumbnails');
    }
    this.catalog.clear();
    for (const source of sources) {
      const portal = this.wayland && sources.length === 1 && trace.portal;
      if (
        typeof source?.id !== 'string' ||
        (!portal && !windowId.test(source.id) && !monitorId.test(source.id))
      ) {
        trace.invalidIdCount = (trace.invalidIdCount ?? 0) + 1;
        continue;
      }
      if (types.length === 1 && !source.id.startsWith(types[0] + ':')) continue;
      const displayId = String(source.display_id ?? '');
      const label = String(portal && !source.name ? 'PipeWire' : (source.name ?? 'Selected source'))
        .replace(/[\x00-\x1f]/g, '')
        .slice(0, 160);
      const token =
        previous.find(
          ([, selected]) =>
            !selected.allMonitors &&
            selected.nativeId === source.id &&
            selected.displayId === displayId &&
            selected.label === label,
        )?.[0] ?? randomUUID();
      this.catalog.set(token, {
        nativeId: source.id,
        ...(portal && { portalSource: source }),
        displayId,
        label,
      });
    }
    trace.acceptedCount = this.catalog.size;
    if (!trace.acceptedCount)
      trace.code = sources.length
        ? 'CAPRI_SCREEN_SOURCE_LIST_FILTERED'
        : 'CAPRI_SCREEN_SOURCE_LIST_EMPTY';
    if (this.wayland) this.portalRetry = this.catalog.size === 0;
    const layout =
      displayEpoch === this.displayEpoch && types.includes('screen')
        ? this.monitorLayout(sources, true)
        : null;
    if (layout) {
      const layoutKey = JSON.stringify(layout);
      const token =
        previous.find(([, selected]) => selected.layoutKey === layoutKey)?.[0] ?? randomUUID();
      this.catalog.set(token, {
        nativeId: layout[0].nativeId,
        displayId: layout[0].displayId,
        label: 'All monitors',
        allMonitors: true,
        layoutKey,
        monitorIds: Object.freeze(layout.map((monitor) => monitor.nativeId)),
        displayIds: Object.freeze(layout.map((monitor) => monitor.displayId)),
      });
    }
    return [...this.catalog.entries()].map(([id, s]) => ({
      id,
      label: s.label,
      ...(s.portalSource && { portal: true }),
      type: captureType(s),
    }));
  }
  prepare(token, { mode = 'one-shot', durationMs = 600000, intervalMs = 30000 } = {}) {
    if (
      !['one-shot', 'watch'].includes(mode) ||
      !Number.isInteger(durationMs) ||
      durationMs < 30000 ||
      durationMs > 7200000 ||
      !Number.isInteger(intervalMs) ||
      intervalMs < 15000 ||
      intervalMs > 300000
    )
      throw new Error('Invalid screen capture mode');
    const selected = this.catalog.get(token);
    if (!selected) throw new Error('Choose an available screen source again');
    // Arm immediately so Chromium can read the click's transient activation.
    // consume() revalidates this exact selection before providing any pixels.
    this.stop();
    const id = randomUUID();
    this.capture = {
      id,
      nativeId: selected.nativeId,
      ...(selected.portalSource && { portalSource: selected.portalSource }),
      displayId: selected.displayId,
      label: selected.label,
      ...(selected.allMonitors && {
        allMonitors: true,
        layoutKey: selected.layoutKey,
        monitorIds: selected.monitorIds,
        displayIds: selected.displayIds,
        controller: new AbortController(),
      }),
      mode,
      durationMs,
      intervalMs,
      expiresAt: this.now() + 10000,
      phase: 'armed',
    };
    this.publish();
    return {
      id,
      expiresAt: this.capture.expiresAt,
      ...(selected.allMonitors && { allMonitors: true }),
    };
  }
  // Chromium can refuse a constrained stream after the source has been granted.
  // Reuse that selection only. consume() still checks the user gesture, frame
  // and current source, and the original observation deadline cannot move.
  retryWatch(id, token, reason = 'NotReadableError') {
    const capture = this.capture;
    const source = this.catalog.get(token);
    if (
      !['NotReadableError', 'AbortError'].includes(reason) ||
      !capture ||
      capture.id !== id ||
      capture.mode !== 'watch' ||
      capture.phase !== 'capturing' ||
      capture.watchDeadline !== undefined ||
      !source ||
      source.nativeId !== capture.nativeId ||
      source.displayId !== capture.displayId ||
      source.layoutKey !== capture.layoutKey ||
      capture.frame !== this.ownerFrame() ||
      this.now() - capture.checkedAt >= 5000 ||
      this.now() >= capture.expiresAt
    )
      throw new Error('Screen capture retry expired');
    this.recordWatchFailure(
      reason === 'AbortError'
        ? 'CAPRI_SCREEN_WATCH_CAPTURE_ABORTED'
        : 'CAPRI_SCREEN_WATCH_CAPTURE_NOT_READABLE',
      capture,
    );
    capture.watchDeadline = capture.expiresAt;
    capture.expiresAt = Math.min(capture.watchDeadline, capture.checkedAt + 5000);
    capture.phase = 'armed';
    this.scheduleExpiry(capture);
    this.publish();
    return { id, expiresAt: capture.expiresAt };
  }
  scheduleExpiry(capture) {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = setTimeout(
      () => {
        if (this.capture === capture) this.stop('expired');
      },
      Math.max(1, capture.expiresAt - this.now()),
    );
    this.expiryTimer.unref?.();
  }
  matchingSource(sources, capture) {
    return sources.find(
      (source) =>
        source.id === capture.nativeId &&
        (!capture.displayId || String(source.display_id ?? '') === capture.displayId),
    );
  }
  permits(request) {
    if (!request || typeof request !== 'object') return false;
    const capture = this.capture,
      frame = this.ownerFrame();
    return Boolean(
      capture &&
      capture.phase === 'armed' &&
      capture.expiresAt > this.now() &&
      frame &&
      request.frame === frame &&
      frame.url === desktopUrl &&
      ['capri://desktop', 'capri://desktop/'].includes(request.securityOrigin) &&
      request.videoRequested === true &&
      request.audioRequested === false &&
      request.userGesture === true,
    );
  }
  async consume(request, respond) {
    let answered = false;
    const reply = (value) => {
      if (!answered) {
        answered = true;
        respond(value);
      }
    };
    if (!this.permits(request)) {
      reply({});
      return;
    }
    const capture = this.capture;
    capture.phase = 'resolving';
    try {
      // Only a native picker session can supply the actual grant. Never substitute
      // another source or issue a second portal prompt while consuming it.
      const sources = capture.portalSource
        ? [capture.portalSource]
        : await this.enumerate([capture.nativeId.startsWith('window:') ? 'window' : 'screen']);
      if (this.capture !== capture || capture.expiresAt <= this.now())
        throw new Error('Screen capture was cancelled');
      const source = capture.allMonitors
        ? this.matchingMonitors(sources, capture)[0]
        : this.matchingSource(sources, capture);
      if (!source) throw new Error('Selected screen source is no longer available');
      // Recheck the exact requesting frame after enumeration; no source fallback.
      if (request.frame !== this.ownerFrame() || request.frame.url !== desktopUrl)
        throw new Error('Screen capture frame changed');
      capture.phase = 'capturing';
      capture.frame = request.frame;
      capture.checkedAt = this.now();
      if (capture.mode === 'watch')
        capture.expiresAt = capture.watchDeadline ?? this.now() + capture.durationMs;
      this.scheduleExpiry(capture);
      this.publish();
      if (capture.allMonitors) this.requireFrameLease(capture, request.frame);
      reply({ video: source });
    } catch {
      if (this.capture === capture) this.stop('source-unavailable');
      reply({});
    }
  }
  requireFrameLease(capture, frame) {
    if (this.capture !== capture) throw new Error('Screen capture was cancelled');
    if (capture.expiresAt <= this.now()) {
      this.stop('expired');
      throw new Error('Screen capture expired');
    }
    if (frame !== this.ownerFrame() || frame.url !== desktopUrl) {
      this.stop('frame-changed');
      throw new Error('Screen capture frame changed');
    }
  }
  async monitorFrames(id, frame) {
    const capture = this.capture;
    if (
      !capture?.allMonitors ||
      capture.id !== id ||
      capture.phase !== 'capturing' ||
      !frame ||
      frame !== capture.frame ||
      capture.monitorFrameDelivered ||
      this.monitorSampleInFlight
    )
      throw new Error('Monitor capture is unavailable');
    this.monitorSampleInFlight = true;
    try {
      this.requireFrameLease(capture, frame);
      let monitors;
      try {
        // Verify the exact selected set before sampling any pixels.
        const available = await this.enumerate(['screen']);
        this.requireFrameLease(capture, frame);
        monitors = this.matchingMonitors(available, capture);
        if (!this.sampleMonitor) {
          const sampled = await this.enumerate(['screen'], monitorThumbnail);
          this.requireFrameLease(capture, frame);
          monitors = this.matchingMonitors(sampled, capture);
        }
      } catch (error) {
        if (this.capture === capture) this.stop('source-unavailable');
        throw error;
      }
      let total = 0;
      const result = [];
      const layout = this.sampleMonitor ? this.monitorLayout(monitors) : null;
      if (this.sampleMonitor && JSON.stringify(layout) !== capture.layoutKey) {
        this.displayTopologyChanged();
        throw new Error('The selected monitors are no longer available');
      }
      for (let index = 0; index < monitors.length; index++) {
        this.requireFrameLease(capture, frame);
        let png;
        if (layout) {
          const { x, y, width, height } = layout[index];
          png = boundedMonitorPng(
            await this.sampleMonitor(
              { bounds: { x, y, width, height } },
              monitorThumbnail,
              capture.controller.signal,
            ),
          );
        } else png = monitorPng(monitors[index].thumbnail);
        total += png.length;
        if (total > monitorSampleBytes) throw new Error('Monitor frames exceed limits');
        result.push({ png: new Uint8Array(png) });
      }
      this.requireFrameLease(capture, frame);
      if (capture.mode === 'one-shot') capture.monitorFrameDelivered = true;
      return result;
    } catch {
      throw new Error('Monitor capture is unavailable');
    } finally {
      this.monitorSampleInFlight = false;
    }
  }
  release(id, reason = 'cancelled') {
    if (this.capture?.id !== id) return false;
    this.stop(reason);
    return true;
  }
  async checkActive(id) {
    const capture = this.capture;
    if (
      !capture ||
      capture.id !== id ||
      capture.phase !== 'capturing' ||
      capture.expiresAt <= this.now()
    )
      return false;
    if (capture.frame !== this.ownerFrame() || capture.frame?.url !== desktopUrl) {
      this.stop('frame-changed');
      return false;
    }
    // The portal owns the live stream. Revocation ends the selected track;
    // ScreenWatch stops its lease on 'ended'. Listing again would open a new picker.
    if (capture.portalSource) {
      if (capture.portalSource.id === capture.nativeId) return true;
      this.stop('source-unavailable');
      return false;
    }
    if (!capture.allMonitors && this.now() - capture.checkedAt < 4000) return true;
    // The background sample and a foreground question can validate the same
    // active grant concurrently. Never share validation with a replacement grant.
    capture.validation ??= this.validateSelection(capture).finally(() => {
      delete capture.validation;
    });
    return capture.validation;
  }
  async validateSelection(capture) {
    try {
      const sources = await this.enumerate([
        capture.nativeId.startsWith('window:') ? 'window' : 'screen',
      ]);
      this.requireFrameLease(capture, capture.frame);
      if (capture.allMonitors) {
        this.matchingMonitors(sources, capture);
      } else if (!this.matchingSource(sources, capture)) {
        this.stop('source-unavailable');
        return false;
      }
      capture.checkedAt = this.now();
      return true;
    } catch {
      if (this.capture === capture) this.stop('source-unavailable');
      return false;
    }
  }
  displayTopologyChanged() {
    this.displayEpoch++;
    for (const [token, source] of this.catalog) {
      if (source.allMonitors) this.catalog.delete(token);
    }
    if (this.capture?.allMonitors) this.stop('source-unavailable');
  }
  stop(reason = 'cancelled') {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    if (this.capture) {
      const id = this.capture.id;
      this.capture.controller?.abort(new Error('Screen capture stopped'));
      if (reason === 'source-unavailable' && this.capture.mode === 'watch')
        this.recordWatchFailure('CAPRI_SCREEN_WATCH_SOURCE_UNAVAILABLE', this.capture);
      this.lastStop = { reason, at: this.now(), mode: this.capture.mode };
      console.info('Capri screen capture stopped:', JSON.stringify(this.lastStop));
      this.capture = null;
      this.onChange({ ...this.snapshot(), stopRequested: id, stopReason: reason });
    }
  }
  clear(reason = 'cancelled') {
    this.epoch++;
    this.portalRetry = false;
    this.catalog.clear();
    this.stop(reason);
  }
}
