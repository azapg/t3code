# Z5 release builds

GitHub Actions checks the latest published stable and nightly tags hourly, resolves each to its upstream commit, and applies the picker and branding changes. Each channel publishes only after its Linux and Windows installers build and launch. A failed build leaves the last successful release available and is retried on the next check if it is still current. GitHub can delay scheduled runs.

The Windows build uses the upstream Linux CLI archive from the same release for its bundled WSL runtime and checks its GitHub SHA-256 digest. The GitHub release identifies the upstream commit and the Z5 configuration commit. Builds use GitHub-hosted runners and require no signing or Connect secrets.

The picker patch uses upstream commit `ea96d22eeb340003703902f044aab2b32c633f9e` as its merge base. If it stops applying, port the picker to the current stable and nightly tags and update the patch and merge-base reference together. The branding script fails when an expected upstream branding hook changes.

Use **Run workflow** under **Z5 upstream releases** for an immediate check. With **Publish** off, the installers are available as Actions artifacts. With **Publish** on, it skips tags already published by Z5 and publishes the rest once both builds pass. After long inactivity GitHub may pause the fork's scheduled workflow. Re-enable it from the Actions page.

The packages keep upstream's local data layout and `t3code:` link scheme for compatibility. Quit an existing desktop instance before starting Z5 with the same data. Stable and nightly share that data by default. Choose one channel per machine unless you configure separate data directories. On Linux the internal keyring name is preserved for each channel. Z5 reads the existing host ID and Connect configuration from the same data directory, allowing the existing host link to reconnect after restart. Starting with a fresh configuration creates a different host identity. The automated launch tests use temporary profiles and skip account sign-in.
