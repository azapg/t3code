import type { DesktopWindowControlsLayout } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import { isElectron } from "~/env";

import { isMacPlatform, isWindowsPlatform } from "./utils";

const WCO_CLASS_NAME = "wco";
const DESKTOP_WINDOW_CONTROLS_RIGHT_CLASS_NAME = "desktop-window-controls-right";
const ELECTRON_CLASS_NAME = "electron";
const ELECTRON_WINDOWS_CLASS_NAME = "electron-windows";
// macOS has no overlay API; traffic lights stay inside this topbar at every zoom level.
// Custom Linux window controls also render inside the same 52px workspace topbar.
const WORKSPACE_TOPBAR_HEIGHT = 52;

interface WindowControlsOverlayLike {
  readonly visible: boolean;
  getTitlebarAreaRect(): DOMRect;
  addEventListener(type: "geometrychange", listener: EventListener): void;
  removeEventListener(type: "geometrychange", listener: EventListener): void;
}

interface NavigatorWithWindowControlsOverlay extends Navigator {
  readonly windowControlsOverlay?: WindowControlsOverlayLike;
}

function getWindowControlsOverlay(): WindowControlsOverlayLike | null {
  if (typeof navigator === "undefined") {
    return null;
  }

  return (navigator as NavigatorWithWindowControlsOverlay).windowControlsOverlay ?? null;
}

export function getDesktopWindowControlsLayout(): DesktopWindowControlsLayout | null {
  if (typeof window === "undefined") {
    return null;
  }
  const getLayout = window.desktopBridge?.getWindowControlsLayout;
  return typeof getLayout === "function" ? getLayout() : null;
}

function formatCustomWindowControlsInsetCss(buttonCount: number): string | null {
  if (buttonCount <= 0) return null;
  const gaps = Math.max(0, buttonCount - 1);
  return `calc(1.5rem + ${buttonCount} * var(--workspace-titlebar-control-size) + ${gaps} * 0.25rem)`;
}

function readWindowFullscreenState(): boolean {
  if (typeof window === "undefined") return false;
  const getFullscreen = window.desktopBridge?.getWindowFullscreenState;
  return typeof getFullscreen === "function" ? getFullscreen() : false;
}

function hasVisibleCustomWindowControls(): boolean {
  const layout = getDesktopWindowControlsLayout();
  if (layout === null) return false;
  if (layout.left.length === 0 && layout.right.length === 0) return false;
  return !readWindowFullscreenState();
}

/** Height of the native caption strip drawn over the page, or 0 when the window has none. */
export function windowControlsOverlayHeight(): number {
  if (hasVisibleCustomWindowControls()) {
    return WORKSPACE_TOPBAR_HEIGHT;
  }
  const overlay = getWindowControlsOverlay();
  return overlay?.visible ? overlay.getTitlebarAreaRect().height : 0;
}

export function onWindowControlsOverlayGeometryChange(listener: () => void): () => void {
  const disposers: Array<() => void> = [];
  const overlay = getWindowControlsOverlay();
  if (overlay) {
    overlay.addEventListener("geometrychange", listener);
    disposers.push(() => {
      overlay.removeEventListener("geometrychange", listener);
    });
  }
  if (getDesktopWindowControlsLayout() !== null) {
    const onFullscreen = window.desktopBridge?.onWindowFullscreenStateChange;
    if (typeof onFullscreen === "function") {
      disposers.push(onFullscreen(() => listener()));
    }
  }
  return () => {
    for (const dispose of disposers) dispose();
  };
}

export function syncDocumentWindowControlsOverlayClass(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  const overlay = getWindowControlsOverlay();
  const update = () => {
    document.documentElement.classList.toggle(WCO_CLASS_NAME, overlay !== null && overlay.visible);
  };

  update();
  if (!overlay) {
    return () => {};
  }
  overlay.addEventListener("geometrychange", update);
  return () => {
    overlay.removeEventListener("geometrychange", update);
  };
}

export function syncDocumentLinuxWindowControls(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  const root = document.documentElement;
  const clear = () => {
    root.classList.remove(DESKTOP_WINDOW_CONTROLS_RIGHT_CLASS_NAME);
    root.style.removeProperty("--native-titlebar-height");
    root.style.removeProperty("--workspace-controls-left");
    root.style.removeProperty("--workspace-controls-right");
    root.style.removeProperty("--workspace-native-controls-inset");
  };

  const apply = (fullscreen: boolean) => {
    const layout = getDesktopWindowControlsLayout();
    if (layout === null || fullscreen) {
      clear();
      return;
    }

    const leftInset = formatCustomWindowControlsInsetCss(layout.left.length);
    const rightInset = formatCustomWindowControlsInsetCss(layout.right.length);
    const hasAny = leftInset !== null || rightInset !== null;

    root.classList.toggle(DESKTOP_WINDOW_CONTROLS_RIGHT_CLASS_NAME, rightInset !== null);
    if (hasAny) {
      root.style.setProperty("--native-titlebar-height", "var(--workspace-topbar-height)");
    } else {
      root.style.removeProperty("--native-titlebar-height");
    }

    if (leftInset !== null) {
      root.style.setProperty("--workspace-controls-left", leftInset);
    } else {
      root.style.removeProperty("--workspace-controls-left");
    }

    if (rightInset !== null) {
      root.style.setProperty("--workspace-controls-right", rightInset);
      root.style.setProperty("--workspace-native-controls-inset", rightInset);
    } else {
      root.style.removeProperty("--workspace-controls-right");
      root.style.removeProperty("--workspace-native-controls-inset");
    }
  };

  apply(readWindowFullscreenState());
  const onFullscreen = window.desktopBridge?.onWindowFullscreenStateChange;
  const unsubscribe = typeof onFullscreen === "function" ? onFullscreen(apply) : () => {};
  return () => {
    unsubscribe();
    clear();
  };
}

function subscribeTitlebarArea(listener: () => void): () => void {
  return onWindowControlsOverlayGeometryChange(listener);
}

function getNativeTitlebarHeight(): number {
  if (isElectron && isMacPlatform(navigator.platform)) return WORKSPACE_TOPBAR_HEIGHT;
  if (hasVisibleCustomWindowControls()) return WORKSPACE_TOPBAR_HEIGHT;
  const overlay = getWindowControlsOverlay();
  return overlay?.visible ? overlay.getTitlebarAreaRect().bottom : 0;
}

export function useNativeTitlebarHeight(): number {
  return useSyncExternalStore(subscribeTitlebarArea, getNativeTitlebarHeight, () => 0);
}

function getElectronPlatformClassNames(
  platform: string,
):
  | readonly [typeof ELECTRON_CLASS_NAME]
  | readonly [typeof ELECTRON_CLASS_NAME, typeof ELECTRON_WINDOWS_CLASS_NAME] {
  return isWindowsPlatform(platform)
    ? [ELECTRON_CLASS_NAME, ELECTRON_WINDOWS_CLASS_NAME]
    : [ELECTRON_CLASS_NAME];
}

export function syncDocumentElectronPlatformClasses(platform: string): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  const classNames = getElectronPlatformClassNames(platform);
  document.documentElement.classList.add(...classNames);
  return () => {
    document.documentElement.classList.remove(...classNames);
  };
}
