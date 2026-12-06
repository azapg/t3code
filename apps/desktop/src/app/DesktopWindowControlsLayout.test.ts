import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";

import {
  DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT,
  parseGtkSettingsDecorationLayout,
  parseLinuxWindowControlsLayout,
  readLinuxWindowControlsLayout,
} from "./DesktopWindowControlsLayout.ts";

const encoder = new TextEncoder();

const spawnerWithStdout = (
  stdout: Stream.Stream<Uint8Array> | ((command: string) => Stream.Stream<Uint8Array>),
) =>
  ChildProcessSpawner.make((command) =>
    Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
        exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout:
          typeof stdout === "function"
            ? stdout(command._tag === "StandardCommand" ? command.command : "")
            : stdout,
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    ),
  );

const notFound = PlatformError.systemError({
  _tag: "NotFound",
  module: "ChildProcess",
  method: "spawn",
  description: "not found",
});

const memoryFileSystem = (files: Readonly<Record<string, string>> = {}) =>
  FileSystem.makeNoop({
    readFileString: (filePath) => {
      const content = files[filePath];
      return content === undefined
        ? Effect.fail(
            PlatformError.systemError({
              _tag: "NotFound",
              module: "FileSystem",
              method: "readFileString",
              pathOrDescriptor: filePath,
              description: "not found",
            }),
          )
        : Effect.succeed(content);
    },
  });

const read = (options: {
  readonly spawner: ChildProcessSpawner.ChildProcessSpawner["Service"];
  readonly desktop?: string;
  readonly configHome?: string;
  readonly files?: Readonly<Record<string, string>>;
}) =>
  readLinuxWindowControlsLayout.pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, options.spawner),
    Effect.provideService(FileSystem.FileSystem, memoryFileSystem(options.files)),
    Effect.provideService(HostProcess.Environment, {
      ...(options.desktop === undefined ? {} : { XDG_CURRENT_DESKTOP: options.desktop }),
      ...(options.configHome === undefined ? {} : { XDG_CONFIG_HOME: options.configHome }),
    }),
    Effect.provideService(HostProcess.HomeDirectory, "/home/tester"),
    Effect.provide(Path.layer),
  );

describe("parseLinuxWindowControlsLayout", () => {
  it("parses standard right-aligned, left-aligned, split, and partial layouts", () => {
    assert.deepEqual(parseLinuxWindowControlsLayout("':minimize,maximize,close'\n"), {
      left: [],
      right: ["minimize", "maximize", "close"],
    });
    assert.deepEqual(parseLinuxWindowControlsLayout("'close,minimize,maximize:'"), {
      left: ["close", "minimize", "maximize"],
      right: [],
    });
    assert.deepEqual(parseLinuxWindowControlsLayout("'appmenu:close'"), {
      left: [],
      right: ["close"],
    });
    assert.deepEqual(parseLinuxWindowControlsLayout("close:minimize,maximize"), {
      left: ["close"],
      right: ["minimize", "maximize"],
    });
    assert.deepEqual(parseLinuxWindowControlsLayout("':'"), {
      left: [],
      right: [],
    });
  });

  it("ignores unknown tokens, deduplicates buttons, and rejects empty or unrecognized strings", () => {
    assert.deepEqual(
      parseLinuxWindowControlsLayout("'menu,close,spacer:minimize,close,maximize'"),
      {
        left: ["close"],
        right: ["minimize", "maximize"],
      },
    );
    assert.deepEqual(parseLinuxWindowControlsLayout("minimize,maximize,close"), {
      left: ["minimize", "maximize", "close"],
      right: [],
    });
    assert.isNull(parseLinuxWindowControlsLayout(""));
    assert.isNull(parseLinuxWindowControlsLayout("''"));
    assert.isNull(parseLinuxWindowControlsLayout("menu,icon"));
  });
});

describe("parseGtkSettingsDecorationLayout", () => {
  it("extracts gtk-decoration-layout from the [Settings] section only", () => {
    assert.equal(
      parseGtkSettingsDecorationLayout(
        [
          "# comment",
          "[Other]",
          "gtk-decoration-layout=close:",
          "[Settings]",
          "gtk-theme-name=Adwaita",
          "gtk-decoration-layout = :minimize,maximize,close",
        ].join("\n"),
      ),
      ":minimize,maximize,close",
    );
    assert.isNull(parseGtkSettingsDecorationLayout("[Settings]\ngtk-theme-name=Adwaita\n"));
  });
});

describe("readLinuxWindowControlsLayout", () => {
  it.effect("uses gsettings on GNOME desktops", () =>
    Effect.gen(function* () {
      const spawner = spawnerWithStdout((command) =>
        command === "gsettings" ? Stream.make(encoder.encode("'appmenu:close'\n")) : Stream.empty,
      );
      assert.deepEqual(yield* read({ spawner, desktop: "ubuntu:GNOME" }), {
        left: [],
        right: ["close"],
      });
    }),
  );

  it.effect("honors explicit dconf overrides on non-GNOME desktops like Hyprland", () =>
    Effect.gen(function* () {
      const spawner = spawnerWithStdout((command) =>
        command === "dconf"
          ? Stream.make(encoder.encode("'close,minimize,maximize:'\n"))
          : Stream.make(encoder.encode("'appmenu:close'\n")),
      );
      assert.deepEqual(yield* read({ spawner, desktop: "Hyprland" }), {
        left: ["close", "minimize", "maximize"],
        right: [],
      });
    }),
  );

  it.effect("falls back to GTK settings.ini when dconf has no explicit value", () =>
    Effect.gen(function* () {
      const spawner = spawnerWithStdout((command) =>
        command === "gsettings" ? Stream.make(encoder.encode("'appmenu:close'\n")) : Stream.empty,
      );
      assert.deepEqual(
        yield* read({
          spawner,
          desktop: "KDE",
          files: {
            "/home/tester/.config/gtk-4.0/settings.ini":
              "[Settings]\ngtk-decoration-layout=close:minimize,maximize\n",
          },
        }),
        {
          left: ["close"],
          right: ["minimize", "maximize"],
        },
      );
    }),
  );

  it.effect(
    "falls back to :minimize,maximize,close on non-GNOME desktops when dconf is unset and GTK has no override",
    () =>
      Effect.gen(function* () {
        // gsettings would return GNOME's close-only schema default; ignore it when dconf ran and returned empty.
        const spawner = spawnerWithStdout((command) =>
          command === "gsettings" ? Stream.make(encoder.encode("'appmenu:close'\n")) : Stream.empty,
        );
        assert.deepEqual(
          yield* read({ spawner, desktop: "Hyprland" }),
          DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT,
        );
      }),
  );

  it.effect("uses gsettings when dconf-cli is missing and GTK has no override", () =>
    Effect.gen(function* () {
      const noDconf = ChildProcessSpawner.make((command) =>
        command._tag === "StandardCommand" && command.command === "dconf"
          ? Effect.fail(notFound)
          : spawnerWithStdout(Stream.make(encoder.encode("'close:'\n"))).spawn(command),
      );
      assert.deepEqual(yield* read({ spawner: noDconf, desktop: "XFCE" }), {
        left: ["close"],
        right: [],
      });
    }),
  );

  it.effect("respects explicit empty layout ':'", () =>
    Effect.gen(function* () {
      const spawner = spawnerWithStdout((command) =>
        command === "dconf" ? Stream.make(encoder.encode("':'\n")) : Stream.empty,
      );
      assert.deepEqual(yield* read({ spawner, desktop: "Hyprland" }), {
        left: [],
        right: [],
      });
    }),
  );

  it.effect("falls back to default when commands hang", () =>
    Effect.gen(function* () {
      const fiber = yield* read({
        spawner: spawnerWithStdout(Stream.never),
        desktop: "GNOME",
      }).pipe(Effect.forkChild);
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(yield* Fiber.join(fiber), DEFAULT_LINUX_WINDOW_CONTROLS_LAYOUT);
    }),
  );
});
