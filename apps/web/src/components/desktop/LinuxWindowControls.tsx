import type { DesktopWindowControlAction, DesktopWindowControlButton } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";

import { getDesktopWindowControlsLayout } from "~/lib/windowControlsOverlay";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function subscribeToWindowMaximized(onChange: () => void): () => void {
  const onChangeBridge = window.desktopBridge?.onWindowMaximizedStateChange;
  return typeof onChangeBridge === "function" ? onChangeBridge(() => onChange()) : () => {};
}

function readWindowMaximized(): boolean {
  const getMaximized = window.desktopBridge?.getWindowMaximizedState;
  return typeof getMaximized === "function" ? getMaximized() : false;
}

function subscribeToWindowFullscreen(onChange: () => void): () => void {
  const onChangeBridge = window.desktopBridge?.onWindowFullscreenStateChange;
  return typeof onChangeBridge === "function" ? onChangeBridge(() => onChange()) : () => {};
}

function readWindowFullscreen(): boolean {
  const getFullscreen = window.desktopBridge?.getWindowFullscreenState;
  return typeof getFullscreen === "function" ? getFullscreen() : false;
}

function MinimizeWindowIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
    >
      <line x1="5" x2="19" y1="12" y2="12" />
    </svg>
  );
}

function MaximizeWindowIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
    >
      <rect height="15" rx="2" width="15" x="4.5" y="4.5" />
    </svg>
  );
}

function RestoreWindowIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
    >
      <rect height="12.5" rx="1.75" width="12.5" x="4" y="7.5" />
      <path d="M7.5 7.5V5.75A1.75 1.75 0 0 1 9.25 4h9A1.75 1.75 0 0 1 20 5.75v9a1.75 1.75 0 0 1-1.75 1.75H16.5" />
    </svg>
  );
}

function CloseWindowIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
      viewBox="0 0 24 24"
    >
      <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />
    </svg>
  );
}

function WindowControlGroup({
  buttons,
  isMaximized,
  onAction,
  side,
}: {
  readonly buttons: readonly DesktopWindowControlButton[];
  readonly isMaximized: boolean;
  readonly onAction: (action: DesktopWindowControlAction) => void;
  readonly side: "left" | "right";
}) {
  const gt = useGT();
  if (buttons.length === 0) return null;

  return (
    <div
      aria-label={gt("Window controls")}
      className={
        side === "left"
          ? "fixed top-[var(--workspace-controls-top)] left-[calc(env(safe-area-inset-left)+0.75rem)] z-[65] flex h-[var(--workspace-topbar-height)] items-center gap-1 [-webkit-app-region:no-drag]"
          : "fixed top-[var(--workspace-controls-top)] right-[calc(env(safe-area-inset-right)+0.75rem)] z-[65] flex h-[var(--workspace-topbar-height)] items-center gap-1 [-webkit-app-region:no-drag]"
      }
      data-linux-window-controls=""
      data-linux-window-controls-side={side}
      role="group"
    >
      {buttons.map((button) => {
        if (button === "minimize") {
          const label = gt("Minimize", { $context: "window control button" });
          return (
            <SharedTooltipTrigger
              key={button}
              label={label}
              side="bottom"
              render={
                <Button
                  aria-label={label}
                  className="[-webkit-app-region:no-drag]"
                  data-window-control="minimize"
                  onClick={() => onAction("minimize")}
                  size="icon-sm"
                  variant="ghost"
                />
              }
            >
              <MinimizeWindowIcon />
            </SharedTooltipTrigger>
          );
        }

        if (button === "maximize") {
          const label = isMaximized
            ? gt("Restore", { $context: "window control button, unmaximize window" })
            : gt("Maximize", { $context: "window control button" });
          return (
            <SharedTooltipTrigger
              key={button}
              label={label}
              side="bottom"
              render={
                <Button
                  aria-label={label}
                  className="[-webkit-app-region:no-drag]"
                  data-window-control="maximize"
                  onClick={() => onAction("toggle-maximize")}
                  size="icon-sm"
                  variant="ghost"
                />
              }
            >
              {isMaximized ? <RestoreWindowIcon /> : <MaximizeWindowIcon />}
            </SharedTooltipTrigger>
          );
        }

        const label = gt("Close", { $context: "window control button, closes the window" });
        return (
          <SharedTooltipTrigger
            key={button}
            label={label}
            side="bottom"
            render={
              <Button
                aria-label={label}
                className="[-webkit-app-region:no-drag]"
                data-window-control="close"
                onClick={() => onAction("close")}
                size="icon-sm"
                variant="ghost-destructive"
              />
            }
          >
            <CloseWindowIcon />
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}

export function LinuxWindowControls() {
  const layout = getDesktopWindowControlsLayout();
  const isMaximized = useSyncExternalStore(
    subscribeToWindowMaximized,
    readWindowMaximized,
    () => false,
  );
  const isFullscreen = useSyncExternalStore(
    subscribeToWindowFullscreen,
    readWindowFullscreen,
    () => false,
  );

  if (layout === null || isFullscreen) return null;
  if (layout.left.length === 0 && layout.right.length === 0) return null;

  const handleAction = (action: DesktopWindowControlAction) => {
    void window.desktopBridge?.performWindowControlAction?.(action);
  };

  return (
    <>
      <WindowControlGroup
        buttons={layout.left}
        isMaximized={isMaximized}
        onAction={handleAction}
        side="left"
      />
      <WindowControlGroup
        buttons={layout.right}
        isMaximized={isMaximized}
        onAction={handleAction}
        side="right"
      />
    </>
  );
}
