# Z5 release builds

GitHub Actions builds Z5 directly from `azapg/t3code` `main` (with Z5's features committed on `main` and `z5/brand.py` applied during packaging). Each release builds and smoke-tests both the Linux x64 AppImage and the Windows x64 installer (including a matching Linux CLI archive for the bundled WSL runtime) before publishing.

## Automatic updates

Builds keep `GITHUB_REPOSITORY` and `T3CODE_DESKTOP_UPDATE_REPOSITORY` pointed at `azapg/t3code` so Electron Builder bakes `resources/app-update.yml` into each app and generates updater manifests (`latest-linux.yml` / `nightly-linux.yml` for Linux, `latest.yml` / `nightly.yml` + `.blockmap` for Windows). Releases use standard semver tags (`v<version>`), and nightly releases also update the `update-feed` release (`nightly.json`) so desktop installs find the newest nightly reliably.

## Triggering a release

Use **Run workflow** under **Z5 releases** (`z5-release.yml`) to cut a `nightly` (default) or `stable` release immediately, or let the daily schedule publish a nightly whenever `main` has new commits. With **Publish** off, the installers are uploaded as Actions artifacts without creating a GitHub Release.

## Data compatibility

The packages keep upstream's local data layout and `t3code:` link scheme for compatibility. Quit an existing desktop instance before starting Z5 with the same data. On Linux the internal keyring name is preserved for each channel so existing Connect sessions reconnect after restart.
