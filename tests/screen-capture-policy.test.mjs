import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScreenCapturePolicy } from '../apps/desktop/screen-capture-policy.mjs';
import { boundedScreenSources } from '../apps/desktop/screen-sources.mjs';
function fixture(wayland = false) {
  let now = 1000,
    owner = { url: 'capri://desktop/index.html' };
  const calls = [],
    changes = [],
    native = [
      { id: 'window:123:0', name: 'Owned test window' },
      { id: 'screen:0:0', name: 'Owned test monitor' },
    ];
  const policy = new ScreenCapturePolicy({
    wayland,
    sources: async (options) => {
      calls.push(options);
      return native;
    },
    ownerFrame: () => owner,
    onChange: (s) => changes.push(s),
    now: () => now,
  });
  const request = () => ({
    frame: owner,
    securityOrigin: 'capri://desktop',
    videoRequested: true,
    audioRequested: false,
    userGesture: true,
  });
  return {
    policy,
    calls,
    changes,
    native,
    request,
    advance: (ms) => {
      now += ms;
    },
    replaceFrame: () => {
      owner = { url: 'capri://desktop/index.html' };
    },
  };
}

test('a delegated Wayland source is consumed verbatim, without reopening the picker on start or sample', async () => {
  for (const id of ['window:321:0:s', 'screen:456:0:s']) {
    const f = fixture(true);
    const portal = { id, name: '', display_id: '', thumbnail: { isEmpty: () => true } };
    f.native.splice(0, 2, portal);
    const [option] = await f.policy.discover();
    assert.ok(option?.portal);
    assert.ok(option.label);
    assert.ok(!JSON.stringify(option).includes(id));
    assert.equal(f.policy.capture, null);
    const grant = f.policy.prepare(option.id, { mode: 'watch' });
    await f.policy.consume({ ...f.request(), userGesture: false }, (v) => assert.deepEqual(v, {}));
    await f.policy.consume(f.request(), (v) => assert.equal(v.video, portal));
    f.advance(5000);
    assert.equal(await f.policy.checkActive(grant.id), true);
    assert.equal(f.calls.length, 1);
    assert.ok(!JSON.stringify(f.policy.diagnostics()).includes(id));
    f.replaceFrame();
    assert.equal(await f.policy.checkActive(grant.id), false);
    f.policy.clear();
    assert.throws(() => f.policy.prepare(option.id), /available/);
  }
});

test('Wayland diagnoses each stage and retries a timeout only on refresh', async () => {
  const { policy } = fixture(true);
  let choices = 0;
  policy.choosePortalType = () => {
    choices++;
    return 'window';
  };
  policy.sources = async () => {
    throw Object.assign(new Error('private'), { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' });
  };
  await assert.rejects(policy.discover());
  assert.equal(policy.diagnostics().lastSourceFailure.discoveryStep, 'electron');
  assert.equal(choices, 0);
  policy.sources = async ({ types }) => {
    assert.deepEqual(types, ['window']);
    return [{ id: 'window:9:0:s', name: 'private' }];
  };
  await policy.discover();
  assert.equal(choices, 1);
  const revision = policy.epoch;
  assert.equal(policy.recordSourcesShown(revision, -1), false);
  assert.equal(policy.recordSourcesShown(revision, 0), true);
  assert.equal(policy.diagnostics().lastSourceFailure.code, 'CAPRI_SCREEN_SOURCE_COUNT_MISMATCH');
  assert.equal(policy.recordSourcesShown(revision, 1), false);
  policy.sources = async () => [{ id: 'private' }];
  assert.deepEqual(await policy.discover(), []);
  assert.equal(policy.recordSourcesShown(revision, 1), false);
  assert.equal(policy.diagnostics().lastDiscovery.validId, false);
  assert.equal(policy.diagnostics().lastSourceFailure.code, 'CAPRI_SCREEN_SOURCE_LIST_FILTERED');
  policy.sources = async () => [{ id: 'window:9:0:s', thumbnail: { isEmpty: () => false } }];
  await assert.rejects(policy.discover());
  assert.equal(policy.diagnostics().lastDiscovery.unexpectedThumbnail, true);
  assert.equal(policy.diagnostics().lastSourceFailure.discoveryStep, 'catalog');
  assert.equal(policy.diagnostics().lastDiscovery.acceptedCount, null);
  policy.sources = async () => [
    {
      id: 'window:9:0:s',
      get name() {
        throw new Error('private');
      },
    },
  ];
  await assert.rejects(policy.discover());
  assert.equal(policy.diagnostics().lastSourceFailure.code, 'CAPRI_SCREEN_CATALOG_FAILED');
  assert.doesNotMatch(JSON.stringify(policy.diagnostics()), /private|window:9/);
});

test('Wayland can recover on explicit refresh with just the selected portal type', async () => {
  for (const type of ['screen', 'window']) {
    const f = fixture(true);
    const portal = { id: type + ':46:0:s', name: 'Private title' };
    const calls = [];
    let choices = 0;
    f.policy.choosePortalType = async () => {
      choices++;
      return type;
    };
    f.policy.sources = boundedScreenSources(
      async (options) => {
        calls.push(options.types);
        assert.deepEqual(options.thumbnailSize, { width: 0, height: 0 });
        if (options.types.length > 1) throw new Error('Failed to get sources.');
        return [portal];
      },
      { platform: 'linux', wayland: true },
    );
    await assert.rejects(f.policy.discover(), { code: 'CAPRI_SCREEN_SOURCE_LIST_FAILED' });
    assert.equal(choices, 0);
    assert.equal(calls.length, 1);
    assert.equal(f.policy.capture, null);
    const [option] = await f.policy.discover();
    assert.equal(choices, 1);
    assert.equal(option.portal, true);
    assert.equal(f.policy.capture, null);
    const grant = f.policy.prepare(option.id, { mode: 'watch' });
    await f.policy.consume(f.request(), (v) => assert.equal(v.video, portal));
    f.advance(5000);
    assert.equal(await f.policy.checkActive(grant.id), true);
    assert.deepEqual(calls, [['window', 'screen'], [type]]);
    f.policy.stop('source-unavailable');
    const state = f.policy.diagnostics();
    assert.equal(state.lastWatchFailure.captureType, type === 'screen' ? 'monitor' : 'window');
    assert.doesNotMatch(JSON.stringify(state), /Private title|46:0/);
    await assert.rejects(f.policy.discover(), { code: 'CAPRI_SCREEN_SOURCE_LIST_FAILED' });
    assert.equal(choices, 1, 'a successful selection restores the normal picker');
  }
});

test('dismissing or revoking a Wayland recovery choice never opens a new capture', async () => {
  const f = fixture(true);
  const choice = Promise.withResolvers();
  let calls = 0;
  f.policy.sources = async () => {
    calls++;
    throw Object.assign(new Error('Portal rejected'), { code: 'CAPRI_SCREEN_SOURCE_LIST_FAILED' });
  };
  await assert.rejects(f.policy.discover());
  f.policy.choosePortalType = async () => null;
  assert.deepEqual(await f.policy.discover(), []);
  f.policy.choosePortalType = () => choice.promise;
  const retry = f.policy.discover();
  f.policy.clear();
  choice.resolve('screen');
  assert.deepEqual(await retry, []);
  assert.equal(calls, 1);
  assert.equal(f.policy.catalog.size, 0);
  assert.equal(f.policy.capture, null);
});

test('a recovery request cannot switch to a different source type or an obsolete owner', async () => {
  const f = fixture(true);
  f.policy.choosePortalType = async () => 'window';
  f.native.length = 0;
  assert.deepEqual(await f.policy.discover(), []);
  f.native.push({ id: 'screen:3:0:s' });
  assert.deepEqual(await f.policy.discover(), []);
  assert.deepEqual(f.calls[1].types, ['window']);
  const pending = Promise.withResolvers();
  f.policy.sources = () => pending.promise;
  const retry = f.policy.discover();
  await new Promise(setImmediate);
  f.replaceFrame();
  pending.resolve([{ id: 'window:9:0:s' }]);
  assert.deepEqual(await retry, []);
  assert.equal(f.policy.catalog.size, 0);
});

test('portal selection rejects malformed, mixed, non-Wayland and replaced sessions', async () => {
  for (const wayland of [true, false]) {
    const f = fixture(wayland);
    f.native.splice(0, 2, { id: 'window:9:0:s:other' }, { id: 'screen:7:0:s' });
    assert.deepEqual(await f.policy.discover(), []);
    f.native.shift();
    const [option] = await f.policy.discover();
    if (!wayland) {
      assert.equal(option, undefined);
      continue;
    }
    const grant = f.policy.prepare(option.id, { mode: 'watch' });
    f.native[0] = { id: 'screen:8:0:s' };
    await f.policy.discover();
    await f.policy.consume(f.request(), (v) => assert.deepEqual(v, {}));
    assert.equal(await f.policy.checkActive(grant.id), false);
    assert.throws(() => f.policy.prepare(option.id), /available/);
  }
});

test('refresh retains the explicitly selected live source and an old stop cannot cancel its replacement', async () => {
  const f = fixture();
  const first = await f.policy.discover();
  const again = await f.policy.discover();
  assert.deepEqual(
    again.map((s) => s.id),
    first.map((s) => s.id),
  );
  f.advance(60000);
  const beforeArming = f.calls.length;
  const old = f.policy.prepare(again[1].id, { mode: 'watch' });
  f.policy.release(old.id);
  const current = f.policy.prepare(again[0].id, { mode: 'watch' });
  assert.equal(f.calls.length, beforeArming, 'Arming must not delay the capture gesture');
  assert.equal(f.policy.release(old.id), false);
  assert.equal(f.policy.capture.id, current.id);
  assert.equal(f.policy.capture.nativeId, 'window:123:0');
  f.native.splice(0, 1);
  const remaining = await f.policy.discover();
  assert.equal(remaining.length, 1);
  assert.throws(() => f.policy.prepare(first[0].id), /available/);
  f.policy.clear();
});

test('observation leases stay selected-source bound and expire without granting audio', async () => {
  const f = fixture(),
    [source] = await f.policy.discover();
  const grant = f.policy.prepare(source.id, {
    mode: 'watch',
    durationMs: 300000,
    intervalMs: 15000,
  });
  assert.equal(f.policy.snapshot().active, false);
  assert.equal(f.policy.snapshot().mode, 'watch');
  let selected;
  await f.policy.consume(f.request(), (value) => {
    selected = value.video.id;
  });
  assert.equal(selected, 'window:123:0');
  assert.equal(f.policy.snapshot().active, true);
  f.advance(300001);
  assert.equal(f.policy.snapshot().active, false);
  f.policy.release(grant.id);
  assert.equal(f.policy.snapshot().mode, 'one-shot');
  assert.throws(() => f.policy.prepare(source.id, { mode: 'watch', durationMs: 1 }));
});

test('watching stops when a selected window disappears, without falling back to a monitor', async () => {
  const f = fixture(),
    [source] = await f.policy.discover(),
    grant = f.policy.prepare(source.id, { mode: 'watch' });
  await f.policy.consume(f.request(), () => {});
  f.advance(4001);
  f.native.splice(0, 1);
  assert.equal(await f.policy.checkActive(grant.id), false);
  assert.equal(f.policy.snapshot().active, false);
  assert.equal(f.changes.at(-1).stopReason, 'source-unavailable');
  assert.equal(f.policy.diagnostics().lastStop.reason, 'source-unavailable');
  assert.deepEqual(f.policy.diagnostics().lastWatchFailure, {
    code: 'CAPRI_SCREEN_WATCH_SOURCE_UNAVAILABLE',
    captureStep: 'lookup',
    captureType: 'window',
    timestampMs: 5001,
  });
  assert.doesNotMatch(JSON.stringify(f.policy.diagnostics()), /Owned test|window:123/);
  assert.deepEqual(f.calls.at(-1).thumbnailSize, { width: 0, height: 0 });
});

test('concurrent checks share only the current source lookup and reject an expired grant', async () => {
  const f = fixture();
  const [, source] = await f.policy.discover();
  const grant = f.policy.prepare(source.id, { mode: 'watch', durationMs: 30000 });
  await f.policy.consume(f.request(), () => {});
  f.advance(4001);
  let release;
  let checks = 0;
  f.policy.sources = (options) => {
    assert.deepEqual(options.types, ['screen']);
    checks++;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const background = f.policy.checkActive(grant.id);
  const foreground = f.policy.checkActive(grant.id);
  assert.equal(checks, 1);
  release(f.native);
  assert.deepEqual(await Promise.all([background, foreground]), [true, true]);

  f.advance(4001);
  const pending = f.policy.checkActive(grant.id);
  f.advance(30000);
  release(f.native);
  assert.equal(await pending, false);
  assert.equal(f.policy.diagnostics().lastStop.reason, 'expired');
  assert.equal(f.policy.snapshot().active, false);
});
test('source discovery has no screenshots, no capture permission and no persistent native IDs', async () => {
  const f = fixture(),
    list = await f.policy.discover();
  assert.equal(f.policy.snapshot().active, false);
  assert.equal(list.length, 2);
  assert.notEqual(list[0].id, 'window:123:0');
  assert.equal(Object.hasOwn(list[0], 'nativeId'), false);
  assert.deepEqual(f.calls[0].thumbnailSize, { width: 0, height: 0 });
  assert.equal(f.calls[0].fetchWindowIcons, false);
  assert.equal(f.policy.permits(f.request()), false);
});
test('only one selected source and the exact owner gesture/frame can acquire video, never audio/camera', async () => {
  const f = fixture(),
    [source] = await f.policy.discover(),
    grant = f.policy.prepare(source.id);
  for (const change of [
    { audioRequested: true },
    { videoRequested: false },
    { userGesture: false },
    { securityOrigin: 'https://example.com' },
    { frame: { url: 'capri://desktop/index.html' } },
  ])
    assert.equal(f.policy.permits({ ...f.request(), ...change }), false);
  let answer;
  await f.policy.consume(f.request(), (value) => {
    answer = value;
  });
  assert.equal(answer.video.id, 'window:123:0');
  assert.equal(Object.hasOwn(answer, 'audio'), false);
  assert.equal(f.policy.snapshot().phase, 'capturing');
  let second;
  await f.policy.consume(f.request(), (value) => {
    second = value;
  });
  assert.deepEqual(second, {});
  assert.equal(f.policy.release('stale'), false);
  assert.equal(f.policy.release(grant.id), true);
  assert.equal(f.policy.snapshot().active, false);
  assert.equal(f.changes.at(-1).stopRequested, grant.id);
});
test('closed sources, expiry, frame replacement and revocation fail closed without monitor fallback', async () => {
  const f = fixture();
  let list = await f.policy.discover();
  f.policy.prepare(list[0].id);
  f.native.shift();
  let result;
  await f.policy.consume(f.request(), (value) => {
    result = value;
  });
  assert.deepEqual(result, {});
  assert.equal(f.policy.snapshot().active, false);
  list = await f.policy.discover();
  f.policy.prepare(list[0].id);
  f.advance(10001);
  assert.equal(f.policy.permits(f.request()), false);
  f.policy.clear();
  assert.throws(() => f.policy.prepare(list[0].id));
  const g = fixture();
  list = await g.policy.discover();
  g.policy.prepare(list[0].id);
  const oldRequest = g.request();
  g.replaceFrame();
  assert.equal(g.policy.permits(oldRequest), false);
});
test('a pending source lookup cannot revive a cleared capture grant', async () => {
  const f = fixture(),
    list = await f.policy.discover();
  f.policy.prepare(list[0].id);
  let resolve;
  f.policy.sources = () =>
    new Promise((r) => {
      resolve = r;
    });
  let calls = 0,
    response;
  const task = f.policy.consume(f.request(), (value) => {
    calls++;
    response = value;
  });
  f.policy.clear();
  resolve(f.native);
  await task;
  assert.equal(calls, 1);
  assert.deepEqual(response, {});
  assert.equal(f.policy.snapshot().active, false);
});

function monitorFixture() {
  const f = fixture();
  const displays = [
    { id: 22, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, rotation: 0 },
    { id: 11, bounds: { x: -1080, y: 0, width: 1080, height: 1920 }, scaleFactor: 1, rotation: 90 },
  ];
  f.native[1].display_id = '22';
  f.native.push({ id: 'screen:1:0', display_id: '11', name: 'Owned portrait monitor' });
  f.policy.displays = () => displays;
  f.policy.sources = async (options) => {
    f.calls.push(options);
    const list = f.native.filter((source) => options.types.includes(source.id.split(':')[0]));
    if (!options.thumbnailSize.width) return list;
    return f.sample(list);
  };
  f.sample = (list) =>
    list.map((source) => ({ ...source, thumbnail: thumbnail(+source.display_id) }));
  f.displays = displays;
  f.selectGroup = async () => (await f.policy.discover()).find(({ type }) => type === 'monitors');
  return f;
}

function thumbnail(marker, { width = 640, height = 360, bytes = 33 } = {}) {
  return {
    isEmpty: () => false,
    getSize: () => ({ width: 640, height: 360 }),
    toPNG: () => {
      const png = Buffer.alloc(bytes);
      png.set([137, 80, 78, 71, 13, 10, 26, 10]);
      png.write('IHDR', 12);
      png.writeUInt32BE(width, 16);
      png.writeUInt32BE(height, 20);
      png[32] = marker;
      return png;
    },
  };
}

test('all monitors is an opaque extra choice and one gesture authorizes its ordered monitor frames', async () => {
  const f = monitorFixture();
  const first = await f.selectGroup();
  assert.deepEqual(first, { id: first.id, type: 'monitors', label: 'All monitors' });
  assert.doesNotMatch(first.id, /screen:/);
  f.native.reverse();
  assert.deepEqual(await f.selectGroup(), first);
  assert(f.calls.every((options) => options.thumbnailSize.width === 0));
  const grant = f.policy.prepare(first.id);
  assert.equal(grant.allMonitors, true);
  assert.equal(f.policy.snapshot().allMonitors, true);
  await assert.rejects(f.policy.monitorFrames(grant.id, f.request().frame), /unavailable/);
  let allowed;
  await f.policy.consume(f.request(), (value) => {
    allowed = value;
  });
  assert.equal(allowed.video.id, 'screen:1:0');
  assert.equal(allowed.audio, undefined);
  await assert.rejects(f.policy.monitorFrames(grant.id, { ...f.request().frame }), /unavailable/);
  await assert.rejects(f.policy.monitorFrames('stale', f.request().frame), /unavailable/);
  const frames = await f.policy.monitorFrames(grant.id, f.request().frame);
  assert.deepEqual(
    frames.map(({ png }) => png[32]),
    [11, 22],
  );
  for (const frame of frames) {
    assert.deepEqual(Object.keys(frame), ['png']);
    assert.equal(frame.png.constructor, Uint8Array);
    assert.equal(frame.png.buffer.byteLength, frame.png.byteLength);
  }
  assert.deepEqual(f.calls.at(-1), {
    types: ['screen'],
    thumbnailSize: { width: 1280, height: 800 },
    fetchWindowIcons: false,
  });
  await assert.rejects(f.policy.monitorFrames(grant.id, f.request().frame), /unavailable/);
  f.policy.release(grant.id);
});

test('native monitor sampling uses only leased regions and interrupts capture on revocation', async () => {
  const f = monitorFixture();
  const selected = await f.selectGroup();
  const grant = f.policy.prepare(selected.id, { mode: 'watch' });
  await f.policy.consume(f.request(), () => {});
  const regions = [];
  f.policy.sampleMonitor = async ({ bounds }, limit, signal) => {
    signal.throwIfAborted();
    assert.deepEqual(limit, { width: 1280, height: 800 });
    regions.push(bounds);
    return thumbnail(bounds.x < 0 ? 11 : 22).toPNG();
  };
  assert.deepEqual(
    (await f.policy.monitorFrames(grant.id, f.request().frame)).map(({ png }) => png[32]),
    [11, 22],
  );
  assert.deepEqual(regions, [f.displays[1].bounds, f.displays[0].bounds]);
  assert(f.calls.every(({ thumbnailSize }) => thumbnailSize.width === 0));
  let confirmStart;
  const started = new Promise((resolve) => {
    confirmStart = resolve;
  });
  f.policy.sampleMonitor = (_monitor, _limit, signal) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      confirmStart();
    });
  const sample = f.policy.monitorFrames(grant.id, f.request().frame);
  await started;
  f.policy.release(grant.id);
  await assert.rejects(sample, /unavailable/);
});

test('ambiguous monitor identities cannot authorize a group, and a changed layout must be reselected', async () => {
  const f = monitorFixture();
  const selected = await f.selectGroup();
  f.displays[1].scaleFactor = 1.25;
  f.policy.prepare(selected.id);
  await f.policy.consume(f.request(), (reply) => assert.deepEqual(reply, {}));
  assert.throws(() => f.policy.prepare(selected.id), /available/);
  const changed = await f.selectGroup();
  assert.notEqual(changed.id, selected.id);
  const grant = f.policy.prepare(changed.id);
  f.displays[1].bounds.y = 10;
  let reply;
  await f.policy.consume(f.request(), (value) => {
    reply = value;
  });
  assert.deepEqual(reply, {});
  assert.equal(f.policy.release(grant.id), false);
  assert.throws(() => f.policy.prepare(changed.id), /available/);
  f.native[2].display_id = f.native[1].display_id;
  assert.equal(await f.selectGroup(), undefined);
  assert.equal((await f.policy.discover()).filter(({ type }) => type === 'monitor').length, 2);
});

test('a reused monitor source ID cannot grant a different display', async () => {
  const f = monitorFixture();
  const selected = (await f.policy.discover()).find(({ type }) => type === 'monitor');
  f.policy.prepare(selected.id, { mode: 'watch' });
  f.native[1].display_id = '99';
  await f.policy.consume(f.request(), (reply) => assert.deepEqual(reply, {}));
  assert.equal(f.policy.snapshot().active, false);
  assert.equal(f.policy.diagnostics().lastStop.reason, 'source-unavailable');
});

test('an in-flight monitor sample cannot survive revocation, expiry, a new frame or a topology change', async (t) => {
  const scenarios = {
    cancelled: (f, id) => f.policy.release(id),
    expired: (f) => f.advance(30001),
    'frame-changed': (f) => f.replaceFrame(),
    'source-unavailable': (f) => f.policy.displayTopologyChanged(),
  };
  for (const [reason, invalidate] of Object.entries(scenarios)) {
    await t.test(reason, async () => {
      const f = monitorFixture();
      const selected = await f.selectGroup();
      const grant = f.policy.prepare(selected.id, { mode: 'watch', durationMs: 30000 });
      await f.policy.consume(f.request(), () => {});
      const entered = Promise.withResolvers();
      const resume = Promise.withResolvers();
      let encodeCalls = 0;
      f.sample = async (list) => {
        entered.resolve();
        await resume.promise;
        return list.map((source) => ({
          ...source,
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: 640, height: 360 }),
            toPNG: () => encodeCalls++,
          },
        }));
      };
      const result = f.policy.monitorFrames(grant.id, f.request().frame);
      await entered.promise;
      await assert.rejects(f.policy.monitorFrames(grant.id, f.request().frame), /unavailable/);
      invalidate(f, grant.id);
      resume.resolve();
      await assert.rejects(result, /unavailable/);
      assert.equal(encodeCalls, 0);
      assert.equal(f.policy.snapshot().active, false);
      assert.equal(f.policy.diagnostics().lastStop.reason, reason);
      if (reason === 'source-unavailable')
        assert.throws(() => f.policy.prepare(selected.id), /available/);
    });
  }
});

test('a new monitor found during sampling invalidates the entire sample before encoding', async () => {
  const f = monitorFixture();
  const selected = await f.selectGroup();
  const grant = f.policy.prepare(selected.id, { mode: 'watch' });
  await f.policy.consume(f.request(), () => {});
  f.sample = (list) => {
    f.displays[1].id = 99;
    return [list[0], { id: 'screen:1:0', display_id: '99' }];
  };
  await assert.rejects(f.policy.monitorFrames(grant.id, f.request().frame), /unavailable/);
  assert.equal(f.policy.diagnostics().lastStop.reason, 'source-unavailable');
});

test('invalid PNG dimensions or byte sizes cannot be delivered with other monitors', async () => {
  const f = monitorFixture();
  const selected = await f.selectGroup();
  const grant = f.policy.prepare(selected.id, { mode: 'watch' });
  await f.policy.consume(f.request(), () => {});
  for (const options of [{ width: 1281 }, { bytes: 5 * 1024 * 1024 + 1 }]) {
    f.sample = (list) => [
      { ...list[0], thumbnail: thumbnail(22) },
      { ...list[1], thumbnail: thumbnail(11, options) },
    ];
    await assert.rejects(f.policy.monitorFrames(grant.id, f.request().frame), /unavailable/);
    assert.equal(await f.policy.checkActive(grant.id), true);
  }
  f.policy.release(grant.id);
});
