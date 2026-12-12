"""Linux desktop updater. Only the signed web bundle is installed."""
import ctypes
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

REPO = "azapg/t3code"
WORKFLOW = "z5-frontend.yml"
VERSION = r"\d+\.\d+\.\d+(?:-nightly\.\d{8}\.\d+)?"
STATE = Path.home() / ".local/state/z5"


def desktop_version():
    image = Path.home() / ".local/share/t3code/T3-Code.AppImage"
    cache = STATE / "desktop-version"
    stamp = None
    if image.is_file():
        info = image.stat()
        stamp = f"{info.st_dev}:{info.st_ino}:{info.st_size}:{info.st_ctime_ns}"
        if cache.is_file():
            previous, _, version = cache.read_text().partition(" ")
            if previous == stamp and re.fullmatch(VERSION, version):
                return version
    output = subprocess.check_output([Path.home() / ".local/bin/t3", "--version"], text=True)
    match = re.fullmatch(f"t3 v({VERSION})", output.strip())
    if not match:
        raise ValueError("Unrecognized T3 desktop version")
    if stamp:
        STATE.mkdir(parents=True, exist_ok=True)
        cache.write_text(f"{stamp} {match[1]}")
    return match[1]


def exchange(left, right):
    # Linux RENAME_EXCHANGE keeps dist readable even across a crash.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renameat2(-100, os.fsencode(left), -100, os.fsencode(right), 2):
        raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))


def install(archive, live, version):
    subprocess.run([
        "gh", "attestation", "verify", archive, "--repo", REPO,
        "--signer-workflow", f"{REPO}/.github/workflows/{WORKFLOW}",
        "--source-ref", "refs/heads/main", "--deny-self-hosted-runners",
    ], check=True)
    with tempfile.TemporaryDirectory(dir=live.parent, prefix=".z5-stage-") as temp:
        stage = Path(temp) / "dist"
        stage.mkdir()
        with tarfile.open(archive, "r:gz") as bundle:
            for member in bundle:
                if not (member.isdir() or member.isfile()):
                    raise ValueError("Unsupported archive entry")
                bundle.extract(member, stage, filter="data")
        index = stage / "index.html"
        if (stage / "z5-version").read_text().strip() != version or not index.stat().st_size:
            raise ValueError("Incorrect or incomplete frontend")
        manifest = json.loads((stage / ".vite/manifest.json").read_text())
        if not manifest or "index.html" not in manifest:
            raise ValueError("Missing frontend entry")
        for item in manifest.values():
            # T3's dropUnreferencedAssetsPlugin can prune a worker after Vite lists it.
            worker = stage / item["file"]
            if item.get("isWorkerEntry") and not worker.exists() and worker.resolve().is_relative_to(stage):
                if not any(
                    worker.name.encode() in source.read_bytes()
                    for source in stage.rglob("*")
                    if source.suffix in {".js", ".mjs", ".html", ".css", ".json", ".webmanifest"}
                    and source != stage / ".vite/manifest.json"
                ):
                    continue
            for name in [item["file"], *item.get("css", []), *item.get("assets", [])]:
                asset = stage / name
                if not asset.resolve().is_relative_to(stage) or not asset.is_file():
                    raise ValueError(f"Invalid frontend asset {name}")
        if desktop_version() != version:
            raise ValueError("Desktop changed during download")
        previous = live.parent / ".z5-previous"
        if previous.exists():
            shutil.rmtree(previous)
        index.touch()
        exchange(stage, live)
        stage.rename(previous)
    print(f"Activated Z5 for T3 Code {version}")


def update(live):
    if live.is_symlink() or not (live / "index.html").is_file():
        raise ValueError("Expected the existing Z5 frontend folder")
    version = desktop_version()
    marker = live / "z5-version"
    if marker.is_file() and marker.read_text().strip() == version:
        print(f"Z5 matches T3 Code {version}")
        return
    tag = f"frontend-v{version}"
    result = subprocess.run(["gh", "api", f"repos/{REPO}/releases/tags/{tag}"],
                            capture_output=True, text=True)
    if result.returncode:
        if "HTTP 404" not in result.stderr:
            raise RuntimeError(result.stderr.strip())
        # Nightlies may fall between hourly builds. Request the exact missed tag once.
        STATE.mkdir(parents=True, exist_ok=True)
        requested = STATE / "requested-version"
        if not requested.exists() or requested.read_text() != version:
            blocked = STATE / "actions-disabled"
            if blocked.exists() and time.time() - blocked.stat().st_mtime < 6 * 3600:
                print("GitHub Actions disabled. Still checking for published releases.")
                return
            dispatch = subprocess.run(["gh", "workflow", "run", WORKFLOW, "-R", REPO,
                                       "--ref", "main", "-f", f"version={version}"],
                                      capture_output=True, text=True)
            if dispatch.returncode and "Actions has been disabled" in dispatch.stderr:
                blocked.touch()
                print("GitHub declined the build. Retrying in six hours.", dispatch.stderr.strip())
                return
            dispatch.check_returncode()
            blocked.unlink(missing_ok=True)
            requested.write_text(version)
        print(f"Waiting for {tag}")
        return
    release = json.loads(result.stdout)
    if release["tag_name"] != tag or release["draft"]:
        raise ValueError("Unexpected release")
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / "frontend.tar.gz"
        subprocess.run(["gh", "release", "download", tag, "-R", REPO,
                        "--pattern", archive.name, "--dir", temp], check=True)
        install(archive, live, version)


if __name__ == "__main__":
    update(Path(sys.argv[1]).absolute())
