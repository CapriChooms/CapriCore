# Linux and macOS builds

Each platform builds from the same Capri release snapshot as Windows. A platform build uses the Node version in `.node-version`, the shared `package-lock.json`, and the versions in `config/release.json` and the package manifests. Keep the Linux and Mac changes in the shared source tree.

## Private testing branches

In the private `CapriChooms/Capri` repository, `testing/candidate` is the input for platform validation. Base an update on the current candidate so that publishing the snapshot is a fast-forward. Push it from a reviewed commit with:

```sh
git push origin HEAD:refs/heads/testing/candidate
```

The **Capri platform previews** workflow builds the snapshot and launches the app on Ubuntu x86-64 and Apple Silicon. Each successful platform run advances its own branch to the tested commit. A failed platform run keeps that branch at its previous commit. The candidate runs use temporary build packages on the runners. Use [the release-build workflow below](#build-all-platforms) when downloadable archives are needed.

On each test machine, clone the branch once with an account that can read the private repository:

```sh
# Apple Silicon
git clone --branch testing/macos --single-branch https://github.com/CapriChooms/Capri.git Capri-macos

# Linux x86-64
git clone --branch testing/linux --single-branch https://github.com/CapriChooms/Capri.git Capri-linux
```

From the clone, run `git pull --ff-only` before testing. Keep local changes in a separate branch or clone. Include `git rev-parse HEAD`, the OS and architecture, and the failing test or log in any report.

Install the Node version in `.node-version`, then follow the local build steps below. For a source snapshot, cache the character archives from the private release listed in `packages/characters/catalog.json` in the ignored `.runtime/character-artifacts` directory and pass that directory as `--character-artifacts` to the packager. The [Linux guide](LINUX-PREVIEW.md) and [macOS guide](macos.md) cover launching and testing the resulting app.

## Build all platforms

Push the release snapshot to a branch named `codex/ports-<version>` to run **Capri platform previews**. The workflow builds and launches CapriCore on Ubuntu x86-64, Apple Silicon, and Intel macOS. It verifies the SHA-256 checksums and uploads the archives and checksum files as workflow artifacts. You can also select the release snapshot branch with **Run workflow** once the workflow has landed on the default branch.

## Build one locally

Run `npm ci` and `node node_modules/electron/install.js` from the release snapshot. Match the build host and command to the platform.

| Host                | Command                                               | Result                                                                   |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Linux x86-64        | `node tools/release/build-platform-preview.mjs linux` | Source archive with an executable launcher                               |
| macOS Apple Silicon | `node tools/release/build-platform-preview.mjs macos` | ZIP with a signed CapriCore.app and bundled runtime                      |
| macOS Intel         | `node tools/release/build-platform-preview.mjs macos` | Separate `macOS-x64.zip` with a signed CapriCore.app and bundled runtime |

Both commands accept `--output <directory>`. The default folder is `release/platform-previews`. The macOS build uses an ad hoc signature. See the [Linux install guide](LINUX-PREVIEW.md) and [macOS guide](macos.md) for requirements.

CapriCore 1.4 outputs the character archives separately. Each build checks that the generated art matches the built-in catalog and copies any verified voice archives from `.runtime/character-artifacts`. Attach each matching archive once per release. Generate updated packages with `tools/release/character-pack-export.mjs` and confirm that the approval tag and artifact hashes match the release before building the platform archives.

For experimental builds, attach the platform archives and checksum sidecars to the private Windows preview release and the matching public pre-release. For a stable build, attach them to the public release alongside the Windows files. A draft keeps the assets invisible to the updater until publication. Published clients look for the archive for their own architecture. The Windows updater recognizes the Windows setup and source update names.
