# Z5 custom frontend

T3 Code supplies the desktop shell, window controls and server. Z5 adds the model picker, effort slider, sidebar filters and Gemini usage display. The initial patch was tested on T3 Code Desktop `0.1.16-nightly.20261211.6081`.

## Publishing

The [frontend workflow](../../.github/workflows/z5-frontend.yml) checks the newest upstream nightly hourly. A manual run accepts a published desktop version without the leading `v`. It applies `frontend.patch` to that upstream tag, tests the affected UI, and publishes a GitHub-attested archive under `frontend-v<version>`. A published version is skipped. On failure, the workflow sends the version, source revision and run identifiers to the T3 Code scheduled task via the `Z5_FRONTEND_WEBHOOK` Actions secret. Keep that URL private. Repeated failures of the same version and revision share a deduplication key.

If a patch conflicts, port it on the matching upstream tag, run the targeted tests and regenerate the patch with `git diff --cached --binary --src-prefix=a/ --dst-prefix=b/` from that checkout. Rerun the workflow on main for the affected version. The workflow must actually start to send a failure notification.

## Linux updater

The user timer checks the installed desktop version every 15 minutes. When the local version already matches, it skips GitHub. Otherwise it requests a missing build once, verifies the archive's provenance against the workflow on main, checks the embedded version and manifest, and exchanges the staged folder with the active one. Desktop watches the folder and reloads. The previous build stays in `.z5-previous`. Failed verification leaves the live build in place. If GitHub disables Actions, release checks continue and new dispatches back off for six hours.

The units target `~/Projects/Z5/z5/frontend/dist` and the desktop-provided `~/.local/bin/t3`. They require Python 3.12+, Linux with renameat2, and an authenticated GitHub CLI with attestation support and access to dispatch the workflow. Install from this directory with an existing frontend in `dist`.

```sh
install -Dm755 update.py ~/.local/lib/z5/update.py
install -Dm644 -t ~/.config/systemd/user z5-frontend.service z5-frontend.timer
systemctl --user daemon-reload
systemctl --user enable --now z5-frontend.timer
```

Inspect the last check with `journalctl --user -u z5-frontend.service -n 10`. Pause with `systemctl --user disable --now z5-frontend.timer`. For immediate recovery, choose **View → Restore Bundled Frontend** in T3 Code. Run the isolated tests here with `python3 -m unittest test_update`.
