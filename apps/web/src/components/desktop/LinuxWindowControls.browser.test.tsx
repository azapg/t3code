import type {
  DesktopBridge,
  DesktopWindowControlAction,
  DesktopWindowControlsLayout,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import {
  syncDocumentLinuxWindowControls,
  useNativeTitlebarHeight,
} from "../../lib/windowControlsOverlay";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import { LinuxWindowControls } from "./LinuxWindowControls";

import "~/index.css";

interface FakeWindowBridgeController extends Disposable {
  readonly actions: DesktopWindowControlAction[];
  setMaximized: (maximized: boolean) => void;
  setFullscreen: (fullscreen: boolean) => void;
}

function installFakeDesktopBridge(options: {
  readonly layout: DesktopWindowControlsLayout | null;
  readonly maximized?: boolean;
  readonly fullscreen?: boolean;
}): FakeWindowBridgeController {
  const previousBridge = window.desktopBridge;
  let maximized = options.maximized ?? false;
  let fullscreen = options.fullscreen ?? false;
  const actions: DesktopWindowControlAction[] = [];
  const maximizedListeners = new Set<(value: boolean) => void>();
  const fullscreenListeners = new Set<(value: boolean) => void>();

  window.desktopBridge = {
    getWindowControlsLayout: () => options.layout,
    getWindowMaximizedState: () => maximized,
    onWindowMaximizedStateChange: (listener: (value: boolean) => void) => {
      maximizedListeners.add(listener);
      return () => maximizedListeners.delete(listener);
    },
    getWindowFullscreenState: () => fullscreen,
    onWindowFullscreenStateChange: (listener: (value: boolean) => void) => {
      fullscreenListeners.add(listener);
      return () => fullscreenListeners.delete(listener);
    },
    performWindowControlAction: vi.fn(async (action: DesktopWindowControlAction) => {
      actions.push(action);
    }),
  } as unknown as DesktopBridge;

  return {
    actions,
    setMaximized: (next) => {
      maximized = next;
      for (const listener of maximizedListeners) listener(next);
    },
    setFullscreen: (next) => {
      fullscreen = next;
      for (const listener of fullscreenListeners) listener(next);
    },
    [Symbol.dispose]: () => {
      if (previousBridge === undefined) {
        delete window.desktopBridge;
      } else {
        window.desktopBridge = previousBridge;
      }
      document.documentElement.classList.remove("desktop-window-controls-right");
      document.documentElement.style.removeProperty("--native-titlebar-height");
      document.documentElement.style.removeProperty("--workspace-controls-left");
      document.documentElement.style.removeProperty("--workspace-controls-right");
      document.documentElement.style.removeProperty("--workspace-native-controls-inset");
    },
  };
}

function TitlebarHeightProbe() {
  const height = useNativeTitlebarHeight();
  return <output data-testid="titlebar-height">{height}</output>;
}

describe("LinuxWindowControls", () => {
  it("renders nothing when layout is null or empty", async () => {
    {
      using _bridge = installFakeDesktopBridge({ layout: null });
      await using nullScreen = await render(
        <SharedTooltipProvider>
          <LinuxWindowControls />
        </SharedTooltipProvider>,
      );
      expect(nullScreen.container.querySelector("[data-linux-window-controls]")).toBeNull();
    }

    {
      using _bridge = installFakeDesktopBridge({ layout: { left: [], right: [] } });
      await using emptyScreen = await render(
        <SharedTooltipProvider>
          <LinuxWindowControls />
        </SharedTooltipProvider>,
      );
      expect(emptyScreen.container.querySelector("[data-linux-window-controls]")).toBeNull();
    }
  });

  it("renders right-aligned buttons in configured order, dispatches actions, and tracks maximize state", async () => {
    using controller = installFakeDesktopBridge({
      layout: { left: [], right: ["minimize", "maximize", "close"] },
    });

    await using screen = await render(
      <SharedTooltipProvider>
        <LinuxWindowControls />
      </SharedTooltipProvider>,
    );

    const group = screen.container.querySelector('[data-linux-window-controls-side="right"]');
    expect(group).not.toBeNull();
    expect(screen.container.querySelector('[data-linux-window-controls-side="left"]')).toBeNull();

    const ordered = Array.from(group!.querySelectorAll("[data-window-control]")).map((el) =>
      el.getAttribute("data-window-control"),
    );
    expect(ordered).toEqual(["minimize", "maximize", "close"]);

    await userEvent.click(page.getByRole("button", { name: "Minimize" }));
    await userEvent.click(page.getByRole("button", { name: "Maximize" }));
    await userEvent.click(page.getByRole("button", { name: "Close" }));
    expect(controller.actions).toEqual(["minimize", "toggle-maximize", "close"]);

    await act(async () => {
      controller.setMaximized(true);
    });
    await expect.element(page.getByRole("button", { name: "Restore" })).toBeVisible();

    await act(async () => {
      controller.setMaximized(false);
    });
    await expect.element(page.getByRole("button", { name: "Maximize" })).toBeVisible();
  });

  it("supports left-aligned and split button layouts and hides in fullscreen", async () => {
    using controller = installFakeDesktopBridge({
      layout: { left: ["close"], right: ["minimize", "maximize"] },
    });

    await using screen = await render(
      <SharedTooltipProvider>
        <LinuxWindowControls />
        <TitlebarHeightProbe />
      </SharedTooltipProvider>,
    );

    const leftGroup = screen.container.querySelector('[data-linux-window-controls-side="left"]');
    const rightGroup = screen.container.querySelector('[data-linux-window-controls-side="right"]');
    expect(
      Array.from(leftGroup!.querySelectorAll("[data-window-control]")).map((el) =>
        el.getAttribute("data-window-control"),
      ),
    ).toEqual(["close"]);
    expect(
      Array.from(rightGroup!.querySelectorAll("[data-window-control]")).map((el) =>
        el.getAttribute("data-window-control"),
      ),
    ).toEqual(["minimize", "maximize"]);
    expect(screen.getByTestId("titlebar-height").element().textContent).toBe("52");

    await act(async () => {
      controller.setFullscreen(true);
    });
    expect(screen.container.querySelector("[data-linux-window-controls]")).toBeNull();
    expect(screen.getByTestId("titlebar-height").element().textContent).toBe("0");

    await act(async () => {
      controller.setFullscreen(false);
    });
    expect(
      screen.container.querySelector('[data-linux-window-controls-side="left"]'),
    ).not.toBeNull();
    expect(screen.getByTestId("titlebar-height").element().textContent).toBe("52");
  });

  it("syncs document CSS classes and insets for right-only, left-only, and fullscreen states", () => {
    using controller = installFakeDesktopBridge({
      layout: { left: ["close"], right: ["minimize", "maximize"] },
    });

    const stop = syncDocumentLinuxWindowControls();
    expect(document.documentElement.classList.contains("desktop-window-controls-right")).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-left")).toContain(
      "1 * var(--workspace-titlebar-control-size)",
    );
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-right")).toContain(
      "2 * var(--workspace-titlebar-control-size)",
    );
    expect(document.documentElement.style.getPropertyValue("--native-titlebar-height")).toBe(
      "var(--workspace-topbar-height)",
    );

    controller.setFullscreen(true);
    expect(document.documentElement.classList.contains("desktop-window-controls-right")).toBe(
      false,
    );
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-left")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-right")).toBe("");

    controller.setFullscreen(false);
    expect(document.documentElement.classList.contains("desktop-window-controls-right")).toBe(true);

    stop();
    expect(document.documentElement.classList.contains("desktop-window-controls-right")).toBe(
      false,
    );
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-left")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--workspace-controls-right")).toBe("");
  });
});
