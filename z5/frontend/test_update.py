import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import update


class FrontendUpdate(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.live = self.root / "dist"
        self.live.mkdir()
        (self.live / "index.html").write_text("working")
        self.archive = self.root / "frontend.tar.gz"
        self.version = "0.1.16-nightly.20261211.6081"
        self.files = {
            "index.html": "new",
            "z5-version": self.version,
            ".vite/manifest.json": json.dumps({"index.html": {"file": "assets/app.js"}}),
            "assets/app.js": "app",
        }
        self.gh = self.enterContext(patch.object(update.subprocess, "run"))
        self.enterContext(patch.object(update, "desktop_version", return_value=self.version))
        self.enterContext(patch.object(update, "STATE", self.root))

    def install(self):
        with tarfile.open(self.archive, "w:gz") as bundle:
            for name, content in self.files.items():
                info = tarfile.TarInfo("./" + name)
                info.size = len(content)
                bundle.addfile(info, io.BytesIO(content.encode()))
        update.install(self.archive, self.live, self.version)

    def test_swap_backup_and_skip_current_version(self):
        self.install()
        self.assertEqual((self.live / "index.html").read_text(), "new")
        self.assertEqual((self.root / ".z5-previous/index.html").read_text(), "working")
        self.assertIn("--signer-workflow", self.gh.call_args.args[0])
        self.gh.reset_mock()
        update.update(self.live)
        self.gh.assert_not_called()

    def test_bad_signature(self):
        self.gh.side_effect = subprocess.CalledProcessError(1, "gh")
        with self.assertRaises(subprocess.CalledProcessError):
            self.install()
        self.assertEqual((self.live / "index.html").read_text(), "working")

    def test_wrong_version_or_incomplete_bundle(self):
        for name in ("z5-version", "assets/app.js"):
            with self.subTest(name=name), patch.dict(self.files):
                if name == "z5-version":
                    self.files[name] = "other"
                else:
                    del self.files[name]
                with self.assertRaises(ValueError):
                    self.install()
                self.assertEqual((self.live / "index.html").read_text(), "working")

    def test_no_archive_escape(self):
        self.files["../escape"] = "invalid"
        with self.assertRaises(tarfile.FilterError):
            self.install()
        self.assertEqual((self.live / "index.html").read_text(), "working")

    def test_missing_version_requests_one_build(self):
        missing = subprocess.CompletedProcess([], 1, stderr="HTTP 404")
        self.gh.side_effect = [missing, subprocess.CompletedProcess([], 0), missing]
        update.update(self.live)
        update.update(self.live)
        self.assertEqual([c.args[0][1] for c in self.gh.call_args_list], ["api", "workflow", "api"])

    def test_disabled_actions_keeps_checking_releases_without_repeated_dispatch(self):
        missing = subprocess.CompletedProcess([], 1, stderr="HTTP 404")
        disabled = subprocess.CompletedProcess([], 1, stderr="Actions has been disabled")
        self.gh.side_effect = [missing, disabled, missing]
        update.update(self.live)
        update.update(self.live)
        self.assertTrue((self.root / "actions-disabled").exists())
        self.assertFalse((self.root / "requested-version").exists())
        self.assertEqual((self.live / "index.html").read_text(), "working")

    def test_pruned_worker_only_allowed_when_unreferenced(self):
        manifest = json.loads(self.files[".vite/manifest.json"])
        manifest["worker"] = {"file": "assets/worker.js", "isWorkerEntry": True}
        self.files[".vite/manifest.json"] = json.dumps(manifest)
        self.files["assets/app.js"] = 'new Worker("worker.js")'
        with self.assertRaises(ValueError):
            self.install()
        self.files["assets/app.js"] = "app"
        self.install()
        self.assertEqual((self.live / "index.html").read_text(), "new")
