# Linux and macOS fix results for 1.4.0

Results for the fixes in #87 (into `testing/linux`) and #88 (into `testing/macos`). Both branches start from `testing/linux` and `testing/macos` at `3cc627d8a535`. Issue IDs refer to #86.

## Test suite

`npm test`, base `3cc627d8a535` against the fix branches:

| Platform                   | Code tested          | Tests | Passed | Failed | Skipped |
| -------------------------- | -------------------- | ----- | ------ | ------ | ------- |
| Ubuntu 26.04 x86-64        | base                 | 3033  | 2836   | 57     | 140     |
| Ubuntu 26.04 x86-64        | #87                  | 3100  | 2916   | 1      | 183     |
| Debian 12 arm64 (RK3588S2) | #87                  | 3125  | 2924   | 1      | 200     |
| macOS 26 Apple Silicon     | base                 | 3033  | 2839   | 58     | 136     |
| macOS 26 Apple Silicon     | #88 alone            | 3036  | 2842   | 58     | 136     |
| macOS 26 Apple Silicon     | #87 and #88 together | 3128  | 2931   | 1      | 196     |
| Windows 10 x64             | base                 | 3038  | 2978   | 39     | 21      |
| Windows 10 x64             | #87                  | 3105  | 3039   | 11     | 55      |

- The single failure left on Linux and macOS was the Windows taskbar test `a requested taskbar switch rebinds to the verified foreground before the next click`. The last commit in #87 skips it outside Windows, where computer control is not available. With that commit, `tests/computer-agent-replanning.test.mjs` shows 49 tests, 48 passed and 1 skipped on Debian arm64 and on macOS, and 49 passed on Windows.
- #88 alone leaves the macOS count unchanged, because the shared fixes behind most of those failures are in #87.
- On Windows, 10 of the 11 failures also fail on the base. The 11th checks the Node executable and passes with the Node version in `.node-version`.
- #87 and #88 both add an import at the top of `packages/runtime/src/hardware/probe.mjs`. Whichever is merged second needs both import lines kept.

## Checks of each fix

Each item was reproduced on the unchanged base first, then checked again with the fix.

| ID        | Platform                     | Before                                                                | After                                                                                                 |
| --------- | ---------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| T3        | Windows, Ubuntu              | verify scripts launched Electron with `--no-sandbox`                  | every verify script launches with the Chromium sandbox; `--no-sandbox` is refused                     |
| S1        | Ubuntu                       | "Load control requires Windows"                                       | CPU limit applied through CPU affinity                                                                |
| S2        | Ubuntu                       | a busy llama runner blocked shutdown (`shutdown failed: llama`)       | released on abort and shutdown                                                                        |
| S3        | Ubuntu                       | SIGTERM ignored for 20 to 75 s                                        | prompt exit                                                                                           |
| X1        | Windows build, macOS extract | `unzip` warned about backslashes; `start-capri.sh` was not executable | `unzip` and `ditto` exit 0; paths use `/`; the launcher is `-rwxr-xr-x`                               |
| X2        | Ubuntu                       | time, timer, app and file requests became web searches                | routed to the enabled local skill                                                                     |
| X4        | Ubuntu                       | fixed 120 s first-text deadline                                       | deadline follows measured prefill speed                                                               |
| X5        | Ubuntu                       | Quit dialog opened in a hidden or different window                    | opens in the window that asked                                                                        |
| X8        | Ubuntu                       | `models --help` printed `Invalid model name`, exit 1                  | prints usage, exit 0; the service it started is stopped                                               |
| L1        | Ubuntu (KDE Plasma)          | the KDE Wallet wait never ended                                       | times out and reports secure storage as unavailable                                                   |
| L2, M1    | Ubuntu (Wayland), macOS      | screen source listing never resolved; macOS failed silently           | listing is bounded at 20 s, with portal guidance on Wayland and the Screen Recording setting on macOS |
| L3, M3    | Debian arm64                 | no voice available, "Text replies only"                               | eSpeak NG used by default; voice input is not offered where it cannot be installed                    |
| L4, M2    | Windows                      | Application access and YouTube Music could be turned on elsewhere     | shown as Windows-only                                                                                 |
| L5        | Debian arm64                 | `This preview uses Linux x86-64.`                                     | passes the architecture check                                                                         |
| L6        | Ubuntu                       | WM_CLASS `electron`                                                   | WM_CLASS `capricore`                                                                                  |
| L7, M7    | Ubuntu, macOS                | Windows wording in doctor, start, status, terminal chat and settings  | names the right platform and launcher                                                                 |
| M4        | macOS                        | the bundled CLI planned `qwen3.5:2b` with 32768 context               | plans `qwen3.5:0.8b` with 16384, matching the app                                                     |
| M6        | macOS (8 GB)                 | `doctor` reported 186 MB available                                    | reports 2.48 GB                                                                                       |
| X3 (part) | Windows                      | calculator showed `7.006652e+6`                                       | shows `7006652`                                                                                       |

## Not covered

- Fixes that need a product decision, and items that were not reached in this round, are listed in #87 and #88.
- The full suite was not rerun on Ubuntu x86-64 after the last commit in #87, which only adds the Windows skip to one test.
- On-screen checks of S1, S2 and X5 were done on the earlier build of each fix, not repeated on the final branch.
