# Test results

Latest tested commit on `testing/linux`: [`4b7e9ae34e89`](https://github.com/CapriChooms/Capri/commit/4b7e9ae34e897593f9019e96af319c6f51ca7807), tested 2026-12-14 15:14 UTC.

Each machine runs `npm ci`, the Electron install, `npm test`, the platform package build and a 60-second launch check of the built app.

| Machine                    | Result | Tests (pass / fail / skip) | Build                                                      | Launch                                                                           | Time   |
| -------------------------- | ------ | -------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------- | ------ |
| Ubuntu 26.04 x86-64        | pass   | 2924 / 0 / 201             | pass                                                       | pass                                                                             | 2m 27s |
| Debian 12 arm64 (RK3588S2) | pass   | 2924 / 0 / 201             | skipped (the platform build needs a native linux:x64 host) | skipped (no package was built: the platform build needs a native linux:x64 host) | 3m 46s |

## Ubuntu 26.04 x86-64

- Result: **pass**
- System: Ubuntu 26.04, x86_64, kernel 7.0.0-38-generic
- Node: v24.22.3
- Run time: 2m 27s

| Step             | Status | Exit code | Duration |
| ---------------- | ------ | --------- | -------- |
| extract          | pass   | 0         | 3s       |
| node-setup       | pass   | 0         | 3s       |
| npm-ci           | pass   | 0         | 12s      |
| electron-install | pass   | 0         | 3s       |
| npm-test         | pass   | 0         | 44s      |
| build            | pass   | 0         | 3s       |

**Tests:** 3125 total, 2924 passed, 0 failed, 0 cancelled, 201 skipped, 0 todo.

**Launch smoke:** pass, still running after 60 s, stopped cleanly.

## Debian 12 arm64 (RK3588S2)

- Result: **pass**
- System: Debian GNU/Linux 12, aarch64, kernel 6.1.84-9-rk2410
- Node: v24.22.3
- Run time: 3m 46s

| Step             | Status                                                     | Exit code | Duration |
| ---------------- | ---------------------------------------------------------- | --------- | -------- |
| extract          | pass                                                       | 0         | 3s       |
| node-setup       | pass                                                       | 0         | 3s       |
| npm-ci           | pass                                                       | 0         | 37s      |
| electron-install | pass                                                       | 0         | 4s       |
| npm-test         | pass                                                       | 0         | 2m 56s   |
| build            | skipped (the platform build needs a native linux:x64 host) | 1         | 3s       |

**Tests:** 3125 total, 2924 passed, 0 failed, 0 cancelled, 201 skipped, 0 todo.

**Launch smoke:** skipped, no package was built: the platform build needs a native linux:x64 host.
