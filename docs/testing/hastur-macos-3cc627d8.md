# Test results

Latest tested commit on `testing/macos`: [`3cc627d8a535`](https://github.com/CapriChooms/Capri/commit/3cc627d8a5356ed953509008b391f39e44f0bc34), tested 2026-12-06 18:40 UTC.

Each machine runs `npm ci`, the Electron install, `npm test`, the platform package build and a 60-second launch check of the built app.

| Machine                | Result | Tests (pass / fail / skip) | Build | Launch                              | Time   |
| ---------------------- | ------ | -------------------------- | ----- | ----------------------------------- | ------ |
| macOS 26 Apple Silicon | fail   | 2847 / 58 / 153            | pass  | skipped (console session is locked) | 2m 24s |

## macOS 26 Apple Silicon

- Result: **fail**
- System: macOS 26.6, arm64, kernel 25.6.0
- Node: v24.22.3
- Run time: 2m 24s

| Step             | Status | Exit code | Duration |
| ---------------- | ------ | --------- | -------- |
| extract          | pass   | 0         | 3s       |
| node-setup       | pass   | 0         | 3s       |
| npm-ci           | pass   | 0         | 10s      |
| electron-install | pass   | 0         | 3s       |
| npm-test         | fail   | 1         | 37s      |
| build            | pass   | 0         | 1m 28s   |

**Tests:** 3058 total, 2847 passed, 58 failed, 0 cancelled, 153 skipped, 0 todo.

Failing tests (first 50):

- `tests/avatar-colors.test.mjs > the real eye art keeps every green ring pixel in the green-body color`
- `tests/avatar-installation.test.mjs > installed Capri serves the active portrait and reviewed pose PNGs`
- `tests/avatar-installation.test.mjs > a missing character catalog is explicitly diagnosed and installing the pack restores Capri`
- `tests/avatar-installation.test.mjs > a missing frame or checksum mismatch cannot be mistaken for a valid installed avatar`
- `tests/avatar-recolor.test.mjs > avatar resource requests isolate concurrent palettes and preserve the default WebP`
- `tests/avatar-recolor.test.mjs > recolored atlas output obeys the encoded cache byte limit`
- `tests/avatar-recolor.test.mjs > matte hair exposed by the ledge animation uses the hair color`
- `tests/avatar-surface-landing.test.mjs > tests/avatar-surface-landing.test.mjs`
- `tests/build-sprite-catalog.test.mjs > the build command exits 1 with the message and leaves the committed catalog untouched`
- `tests/character-avatar.test.mjs > desktop resource routing is restricted to the active rig assets and fixed catalog previews`
- `tests/coding-mode.test.mjs > monitor reports saved paths, skips ignores and stops on revoking the project`
- `tests/computer-agent-replanning.test.mjs > a requested taskbar switch rebinds to the verified foreground before the next click`
- `tests/desktop-avatar-layout.test.mjs > reset fits all visible sprite bounds at tall, short and horizontal portrait sizes`
- `tests/desktop-avatar-layout.test.mjs > the home camera centers the authored face of every portrait and music pose at every zoom`
- `tests/installer.test.mjs > installation rejects an insufficient disk probe before writing or running dependencies`
- `tests/installer.test.mjs > a missing included reference is rejected before installing dependencies`
- `tests/installer.test.mjs > upgrade applies the newly selected model before downloading it and preserves ports and context`
- `tests/installer.test.mjs > Setup reports missing Windows libraries before downloads and preserves the installed model`
- `tests/installer.test.mjs > a native ONNX loader failure leaves an upgraded installation usable without the optional classifier`
- `tests/installer.test.mjs > interrupted upgrade model download restores the previously selected model`
- `tests/installer.test.mjs > installer applies CPU before preparing models and retains the voice device`
- `tests/installer.test.mjs > installer does not overwrite a device in API mode and restores it on cancellation`
- `tests/installer.test.mjs > upgrade persists Russian conversation and interface selections while keeping automatic recognition`
- `tests/installer.test.mjs > interrupted upgrade leaves the previous conversation and interface languages intact`
- `tests/installer.test.mjs > an upgrade can retain a custom conversation language from the app`
- `tests/interface-locales.test.mjs > every bundled pose and animation shown in Avatar gallery has a source label`
- `tests/music-animation.test.mjs > the exposed hair beneath both ceiling arms and the crossed wall locks has continuous colour`
- `tests/music-animation.test.mjs > every installed pose has a four-beat loop with a fixed contact and a bounded silhouette`
- `tests/music-artwork.test.mjs > reviewed music pack ships only two aligned masters and four small transparent note sprites`
- `tests/music-artwork.test.mjs > music artwork rejects unknown paths, duplicate identities, invalid dimensions and generation metadata`
- `tests/music-artwork.test.mjs > every music master and note is checksum checked before it becomes an application resource`
- `tests/music-artwork.test.mjs > an artwork link cannot escape the reviewed runtime pack`
- `tests/source-release.test.mjs > standard Git source archives include the validated avatar and keep private directories excluded`
- `tests/speech-install.test.mjs > anonymous`
- `tests/speech-install.test.mjs > unreadable saved access`
- `tests/speech-install.test.mjs > malformed access`
- `tests/speech-install.test.mjs > rejected optional token`
- `tests/speech-install.test.mjs > cancelled credential retrieval`
- `tests/speech-install.test.mjs > provider AbortError`
- `tests/speech-install.test.mjs > metadata path policy failure`
- `tests/speech-install.test.mjs > component repair releases its lock on invalid configuration and never installs voice on an unsupported GPU`
- `tests/speech-install.test.mjs > en`
- `tests/speech-install.test.mjs > pt-BR`
- `tests/speech-install.test.mjs > speech preflight reports required and available space before downloading`
- `tests/speech-install.test.mjs > RX 9070 GRE installs a multilingual voice without downloading English weights`
- `tests/speech-install.test.mjs > an unsupported GPU is shown as a specific voice installation error`
- `tests/speech-install.test.mjs > French voice on an unsupported Radeon stops before disk or network work with an actionable error`
- `tests/startup-intro-assets.test.mjs > reviewed intro is exactly seven transparent 24 fps frames ending on the unchanged main artwork`
- `tests/startup-intro-assets.test.mjs > desktop protocol exposes exact reviewed intro PNGs, never authoring material`
- `tests/startup-intro-assets.test.mjs > missing or damaged optional intro disables itself without breaking desktop resources`

**Launch smoke:** skipped, console session is locked.

<details><summary>npm-test log (last 200 lines)</summary>

```text
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'Automatic installation of downloadable speech components is available on Windows. See Spoken replies for voice options on this platform.',
    expected: 'Voice needs NVIDIA CUDA or a supported AMD ROCm GPU on Windows 11 (experimental). This PC can still use text replies and microphone recognition. Integrated graphics and Intel voice acceleration are not supported.',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at tests/speech-install.test.mjs:777:1
✖ French voice on an unsupported Radeon stops before disk or network work with an actionable error (14.737834ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'CAPRI_SPEECH_INSTALL_PLATFORM_UNSUPPORTED'
  - 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED'
           ^

      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/speech-install.test.mjs:804:10)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'CAPRI_SPEECH_INSTALL_PLATFORM_UNSUPPORTED',
    expected: 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at tests/startup-intro-assets.test.mjs:46:1
✖ reviewed intro is exactly seven transparent 24 fps frames ending on the unchanged main artwork (0.794792ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:47:17)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.start (node:internal/test_runner/test:1262:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/startup-intro-assets.test.mjs:63:1
✖ desktop protocol exposes exact reviewed intro PNGs, never authoring material (0.214916ms)
  TypeError [Error]: Cannot read properties of null (reading 'frames')
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:69:23)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3)

test at tests/startup-intro-assets.test.mjs:88:1
✖ missing or damaged optional intro disables itself without breaking desktop resources (0.31225ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at startupIntroSourceFiles (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:193:17)
      at fixture (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:31:17)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:89:16)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/startup-intro-assets.test.mjs:106:1
✖ manifest paths, order, timing and image format cannot widen the intro boundary (0.158959ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at startupIntroSourceFiles (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:193:17)
      at fixture (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:31:17)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:127:18)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/startup-intro-assets.test.mjs:146:1
✖ changed final pose fails closed while public metadata stays minimal (0.146375ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at startupIntroSourceFiles (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:193:17)
      at fixture (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:31:17)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:147:19)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/startup-intro-assets.test.mjs:170:1
✖ hardlinked intro frames cannot introduce data outside the reviewed pack (0.125208ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at startupIntroSourceFiles (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:193:17)
      at fixture (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:31:17)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:171:18)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/startup-intro-assets.test.mjs:188:1
✖ the core installer excludes the reviewed intro and keeps it in the character source inventory (22.759542ms)
  Error: ENOENT: no such file or directory, lstat '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
      at lstatSync (node:fs:1770:25)
      at readAsset (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:37:9)
      at validateStartupIntro (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:89:5)
      at startupIntroSourceFiles (file://~/capri-watch/runs/3cc627d8a535/src/apps/desktop/startup-intro-assets.mjs:193:17)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/startup-intro-assets.test.mjs:195:20)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'lstat',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/capri'
  }

test at tests/v036-features.test.mjs:109:1
✖ existing Johnny packs use the new factory personality and custom edits survive migration (3.411625ms)
  Error: ENOENT: no such file or directory, open '~/capri-watch/runs/3cc627d8a535/src/assets/character-sources/johnny/Personality/default.md'
      at readFileSync (node:fs:483:20)
      at TestContext.<anonymous> (file://~/capri-watch/runs/3cc627d8a535/src/tests/v036-features.test.mjs:111:19)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    errno: -2,
    code: 'ENOENT',
    syscall: 'open',
    path: '~/capri-watch/runs/3cc627d8a535/src/assets/character-sources/johnny/Personality/default.md'
  }
﹣ first action builds a missing/upgraded helper but rejects tampering with its current executable (0.297625ms) # SKIP
﹣ native UI attachment tolerates a brief exclusive control-file lock without losing ownership (0.414583ms) # SKIP
﹣ launcher reports startup errors but releases a lost wizard that already handed off its worker (0.049ms) # SKIP
﹣ launcher removes extracted setup files only after the last launcher and active session release them (0.039833ms) # SKIP
﹣ launcher recognizes an older updater only within the exact managed download cache (0.03675ms) # SKIP
﹣ folder provisioning grants inherited write access only to the setup user and preserves existing ACLs (0.043333ms) # SKIP
﹣ resume, brief heartbeat delays, clock adjustments and busy control locks never pause a responsive owner (0.033792ms) # SKIP
﹣ power-loss damage to UI JSON is archived and repaired without discarding the request or partial downloads (0.034042ms) # SKIP
﹣ UI JSON recovery cannot follow links or quarantine files outside its session (0.038292ms) # SKIP
﹣ losing the real UI process pauses its worker; reattachment requires explicit resume (0.052334ms) # SKIP
﹣ a live but unresponsive UI also pauses; stale/reused identities cannot retain control (0.072833ms) # SKIP
﹣ an invisible UI cannot keep an installation running unattended (0.039833ms) # SKIP
﹣ native UI reconnects manually after a logged failure and restores progress, pause and cancellation (0.0335ms) # SKIP
﹣ native UI automatically reopens after termination and restores progress, pause and cancellation (0.03025ms) # SKIP
﹣ UI initialization exceptions are saved independently of the background installation log (0.021333ms) # SKIP
✔ component changes reuse an intact npm tree and repair a broken one (2.283625ms)
✔ npm failure classification uses fatal codes and never mistakes cleanup warnings for the cause (0.344375ms)
✔ transient npm failure retries the same locked installation with cached packages and lower concurrency (0.510708ms)
✔ persistent network failure stops after three attempts and retains its actual npm cause (0.28825ms)
✔ permanent failure and user cancellation never trigger dependency replay (0.330958ms)
✔ package progress follows distinct locked archives and survives a stalled npm retry (0.66125ms)
✔ a silent lifecycle script ends setup without automatically replaying it (0.10775ms)
﹣ real npm recovers from a mid-body reset, verifies the package, then installs offline from its cache (0.043041ms) # SKIP
✔ Setup uses only a bundled uv archive matching the pinned length and checksum (3.733708ms)
﹣ a missing private uv is restored by bundled Node; no Node gives an actionable Setup repair error (0.173167ms) # SKIP
ℹ tests 25
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 17
ℹ todo 0
ℹ duration_ms 231.724167
```

</details>
