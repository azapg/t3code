"""Apply the Z5 desktop identity without changing Connect or the storage layout."""

import json
import re
import shutil
from pathlib import Path

ASSETS = Path(__file__).resolve().parent / "icons"


def replace(path, old, new):
    file = Path(path)
    text = file.read_text(encoding="utf-8")
    if old not in text:
        raise SystemExit(f"Upstream branding changed in {path}. Update the Z5 branding step.")
    file.write_text(text.replace(old, new), encoding="utf-8")


def brand_icons():
    asset_paths = Path("scripts/lib/brand-assets.ts").read_text(encoding="utf-8")
    paths = re.findall(r': "(assets/[^"]+\.(?:png|ico))"', asset_paths)
    if not paths:
        raise SystemExit("No upstream icon paths found")
    for path in paths:
        size = next(
            (name for marker, name in {
                ".ico": "icon.ico",
                "favicon-16": "16.png",
                "favicon-32": "32.png",
                "apple-touch": "180.png",
                "192x192": "192.png",
                "512x512": "512.png",
            }.items() if marker in path),
            "1024.png",
        )
        shutil.copyfile(ASSETS / size, path)
    for name, size in {
        "apple-touch-icon.png": "180.png",
        "favicon.ico": "icon.ico",
        "favicon-16x16.png": "16.png",
        "favicon-32x32.png": "32.png",
        "icon-192x192.png": "192.png",
        "icon-512x512.png": "512.png",
    }.items():
        shutil.copyfile(ASSETS / size, Path("apps/web/public") / name)


desktop = "apps/desktop/src/app/"
replace(desktop + "DesktopEnvironment.ts", 'const APP_BASE_NAME = "T3 Code"', 'const APP_BASE_NAME = "Z5"')
replace(
    desktop + "DesktopEnvironment.ts",
    'displayName: `${APP_BASE_NAME} (${stageLabel})`',
    'displayName: stageLabel === "Beta" ? APP_BASE_NAME : `${APP_BASE_NAME} (${stageLabel})`',
)
replace(desktop + "DesktopEnvironment.ts", "com.t3tools.t3code", "org.nightingalelab.z5")
replace(desktop + "DesktopEarlyElectronStartup.ts", "com.t3tools.T3Code", "org.nightingalelab.Z5")

# Electron uses its internal app name for Linux keyring lookup. Keep the
# existing name for this channel while branding windows and the launcher Z5.
replace(
    desktop + "DesktopAppIdentity.ts",
    '`${environment.branding.baseName} ${environment.branding.stageLabel}`,',
    'environment.platform === "linux"\n'
    '        ? `T3 Code ${environment.branding.stageLabel}`\n'
    '        : `${environment.branding.baseName} ${environment.branding.stageLabel}`,',
)

package = Path("apps/desktop/package.json")
metadata = json.loads(package.read_text(encoding="utf-8"))
metadata["productName"] = "Z5"
package.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")

builder = "scripts/build-desktop-artifact.ts"
replace(builder, 'const DESKTOP_APP_ID = "com.t3tools.t3code"', 'const DESKTOP_APP_ID = "org.nightingalelab.z5"')
replace(builder, '"T3 Code (Nightly)"', '"Z5 (Nightly)"')
replace(builder, 'desktopPackageJson.productName ?? "T3 Code"', 'desktopPackageJson.productName ?? "Z5"')
replace(builder, "T3-Code-", "Z5-")
replace(builder, 'target: target === "AppImage" ? [target, "deb"] : [target]', "target: [target]")
replace(builder, '"com.t3tools.T3Code"', '"org.nightingalelab.Z5"')
replace(builder, '"T3 Tools <hello@t3.codes>"', '"Z5"')
replace(builder, 'name: "T3 Code",', 'name: "Z5",')
replace(builder, 'homepage: "https://t3.codes",', 'homepage: "https://github.com/azapg/t3code",')
replace(builder, 'author: "T3 Tools",', 'author: "Z5 contributors",')

# Upstream cross-builds Windows on Linux. A build on Windows has produced
# 108 files, including the platform's native dependencies. Keep a finite
# budget for that build and keep the existing native and WSL validations.
replace(
    builder,
    'const fileLimit = input.fileLimit ?? WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT;',
    'const hostPlatform = yield* HostProcess.Platform;\n'
    '  const fileLimit = input.fileLimit ??\n'
    '    (hostPlatform === "win32" ? 120 : WINDOWS_PACKAGED_PAYLOAD_FILE_LIMIT);',
)
replace(
    builder,
    "T3 Code is an open-source desktop app for coding agents. Work with your existing agent subscriptions, review code changes, and run commands in your projects. Connect from desktop, web, or mobile to continue working remotely.",
    "Z5 is an unofficial desktop fork of T3 Code.",
)

installer = "apps/desktop/resources/installer.nsh"
replace(installer, "T3 Code (Beta)", "Z5")
replace(installer, "T3 Code (Alpha)", "Z5 (Alpha)")
replace(installer, "T3 Code (Nightly)", "Z5 (Nightly)")

replace("apps/web/index.html", "T3 Code", "Z5")
replace("apps/web/vite.config.ts", 'baseName: "T3 Code"', 'baseName: "Z5"')
replace("apps/web/src/branding.ts", '?? "T3 Code"', '?? "Z5"')
replace("apps/web/public/manifest.webmanifest", '"T3 Code"', '"Z5"')
sidebar = "apps/web/src/components/sidebar/SidebarChrome.tsx"
replace(sidebar, 'gt`T3 Code home`', 'gt`Z5 home`')
replace(sidebar, "<SidebarBrandMark onBackdrop={false} />", "<SidebarBrandMark />")
replace(sidebar, "<SidebarBrandMark onBackdrop={onBackdrop} />", "<SidebarBrandMark />")
sidebar_file = Path(sidebar)
sidebar_source = sidebar_file.read_text(encoding="utf-8")
start = sidebar_source.index("function SidebarBrandMark(")
end = sidebar_source.index("function SidebarUtilityItem(", start)
sidebar_file.write_text(
    sidebar_source[:start]
    + 'function SidebarBrandMark() {\n'
    '  return <T3Wordmark aria-label="Z5" className="h-[1cap] w-auto shrink-0" />;\n'
    '}\n\n'
    + sidebar_source[end:],
    encoding="utf-8",
)

standalone = "apps/web/src/components/ui/standalone-page.tsx"
replace(standalone, 'aria-label="T3 Code"', 'aria-label="Z5"')
replace(
    standalone,
    '          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}\n'
    '          <span className="text-lg font-medium tracking-tight">Code</span>\n',
    "",
)
replace(
    "apps/web/src/components/desktopUpdate.logic.ts",
    'const DEFAULT_DESKTOP_RELEASE_REPOSITORY = "pingdotgg/t3code";',
    'const DEFAULT_DESKTOP_RELEASE_REPOSITORY = "azapg/t3code";',
)
replace(
    "apps/desktop/src/app/DesktopStartupRecovery.ts",
    'const RELEASES_URL = "https://github.com/pingdotgg/t3code/releases";',
    'const RELEASES_URL = "https://github.com/azapg/t3code/releases";',
)

wordmark = Path("apps/web/src/components/T3Wordmark.tsx")
source = wordmark.read_text(encoding="utf-8")
source, views = re.subn(r'viewBox="[^"]+"', 'viewBox="0 0 57 36"', source)
source, marks = re.subn(
    r'(?<= d=")[^"]+(?=")',
    "M2 1h24v6L10 29h16v6H1v-6L17 7H2z M31 1h25v6H38l-1 7a13 13 0 1 1-7 17l5-3a7 7 0 1 0 1-8l-6-2z",
    source,
)
if views != 1 or marks != 1:
    raise SystemExit("Upstream wordmark changed")
wordmark.write_text(source, encoding="utf-8")
brand_icons()
