import type {
  DesktopWindowControlButton,
  DesktopWindowControlsLayout as DesktopWindowControlsLayoutContract,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

export const DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT: DesktopWindowControlsLayoutContract = {
  left: [],
  right: ["minimize", "maximize", "close"],
};

export class DesktopWindowControlsLayout extends Context.Service<
  DesktopWindowControlsLayout,
  {
    readonly layout: DesktopWindowControlsLayoutContract | null;
  }
>()("@t3tools/desktop/app/DesktopWindowControlsLayout") {}

const SUPPORTED_BUTTONS = new Set<DesktopWindowControlButton>(["minimize", "maximize", "close"]);

const gsettingsQuery = ChildProcess.make(
  "gsettings",
  ["get", "org.gnome.desktop.wm.preferences", "button-layout"],
  { stdin: "ignore", stderr: "ignore" },
);
const dconfQuery = ChildProcess.make(
  "dconf",
  ["read", "/org/gnome/desktop/wm/preferences/button-layout"],
  { stdin: "ignore", stderr: "ignore" },
);

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"')))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseButtonList(
  raw: string,
  seen: Set<DesktopWindowControlButton>,
): DesktopWindowControlButton[] {
  const result: DesktopWindowControlButton[] = [];
  for (const token of raw.split(",")) {
    const normalized = token.trim().toLowerCase() as DesktopWindowControlButton;
    if (SUPPORTED_BUTTONS.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Parses a GNOME `button-layout` or GTK `gtk-decoration-layout` value such as
 * `":minimize,maximize,close"` or `"close,minimize,maximize:"`.
 * Returns `null` when empty or unrecognized so callers can fall through to the next source.
 */
export function parseLinuxWindowControlsLayout(
  raw: string,
): DesktopWindowControlsLayoutContract | null {
  const value = stripSurroundingQuotes(raw);
  if (value.length === 0) return null;

  const seen = new Set<DesktopWindowControlButton>();
  const colonIndex = value.indexOf(":");
  if (colonIndex === -1) {
    const left = parseButtonList(value, seen);
    return left.length > 0 ? { left, right: [] } : null;
  }

  const left = parseButtonList(value.slice(0, colonIndex), seen);
  const right = parseButtonList(value.slice(colonIndex + 1), seen);
  return { left, right };
}

/** Reads `gtk-decoration-layout` from the `[Settings]` section of a GTK `settings.ini`. */
export function parseGtkSettingsDecorationLayout(iniText: string): string | null {
  let inSettings = false;
  let value: string | null = null;
  for (const rawLine of iniText.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#") || line.startsWith(";")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      inSettings = line.slice(1, -1).trim().toLowerCase() === "settings";
      continue;
    }
    if (!inSettings) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim().toLowerCase();
    if (key === "gtk-decoration-layout") {
      value = line.slice(eqIndex + 1).trim();
    }
  }
  return value;
}

const readGtkSettingsFiles = Effect.gen(function* () {
  const env = yield* HostProcess.Environment;
  const homeDirectory = yield* HostProcess.HomeDirectory;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const configHome =
    env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim().length > 0
      ? env.XDG_CONFIG_HOME.trim()
      : path.join(homeDirectory, ".config");

  for (const dir of ["gtk-4.0", "gtk-3.0"]) {
    const filePath = path.join(configHome, dir, "settings.ini");
    const text = yield* fileSystem.readFileString(filePath).pipe(Effect.orElseSucceed(() => null));
    if (text === null) continue;
    const raw = parseGtkSettingsDecorationLayout(text);
    if (raw === null) continue;
    const parsed = parseLinuxWindowControlsLayout(raw);
    if (parsed !== null) return parsed;
  }
  return null;
});

const runQuery = Effect.fn("DesktopWindowControlsLayout.runQuery")(function* (
  command: ChildProcess.Command,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* spawner.string(command).pipe(
    Effect.timeout("2 seconds"),
    Effect.map((stdout) => ({ ok: true as const, stdout })),
    Effect.orElseSucceed(() => ({ ok: false as const, stdout: "" })),
  );
});

export const readLinuxWindowControlsLayout = Effect.gen(function* () {
  const env = yield* HostProcess.Environment;
  const isGnome = env.XDG_CURRENT_DESKTOP?.split(":").includes("GNOME") === true;

  if (isGnome) {
    const gsettings = yield* runQuery(gsettingsQuery);
    const parsed = gsettings.ok ? parseLinuxWindowControlsLayout(gsettings.stdout) : null;
    if (parsed !== null) return parsed;
    const gtkLayout = yield* readGtkSettingsFiles;
    return gtkLayout ?? DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT;
  }

  // Outside GNOME, only honor an explicit dconf override; GNOME's schema default hides
  // minimize/maximize on non-GNOME desktops. Fall back to gsettings only if dconf-cli is absent.
  const dconf = yield* runQuery(dconfQuery);
  if (dconf.ok) {
    const parsed = parseLinuxWindowControlsLayout(dconf.stdout);
    if (parsed !== null) return parsed;
  }

  const gtkLayout = yield* readGtkSettingsFiles;
  if (gtkLayout !== null) return gtkLayout;

  if (!dconf.ok) {
    const gsettings = yield* runQuery(gsettingsQuery);
    const parsed = gsettings.ok ? parseLinuxWindowControlsLayout(gsettings.stdout) : null;
    if (parsed !== null) return parsed;
  }

  return DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT;
});

const make = Effect.gen(function* () {
  const platform = yield* HostProcess.Platform;
  // Resolved before any window exists so the first preload never sees a provisional value.
  const layout =
    platform === "darwin" || platform === "win32" ? null : yield* readLinuxWindowControlsLayout;
  return DesktopWindowControlsLayout.of({ layout });
});

export const layer = Layer.effect(DesktopWindowControlsLayout, make);
