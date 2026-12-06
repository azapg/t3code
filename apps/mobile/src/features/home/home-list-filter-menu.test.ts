import type { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import type { WorkspaceEnvironment } from "../../state/workspaceModel";
import { buildHomeListFilterMenuItems, homeListFilterEnvironments } from "./home-list-filter-menu";

function environment(
  environmentId: string,
  environmentLabel: string,
  isEnabled: boolean,
): WorkspaceEnvironment {
  return {
    environmentId: environmentId as EnvironmentId,
    environmentLabel,
    displayUrl: "",
    isRelayManaged: false,
    isEnabled,
    connectionState: isEnabled ? "connected" : "available",
    connectionError: null,
    connectionErrorTraceId: null,
  };
}

it("offers only switched-on environments, sorted by label", () => {
  expect(
    homeListFilterEnvironments([
      environment("env-studio", "Studio", true),
      environment("env-laptop", "Laptop", false),
      environment("env-desk", "Desk", true),
    ]),
  ).toEqual([
    { environmentId: "env-desk", label: "Desk", connectionState: "connected" },
    { environmentId: "env-studio", label: "Studio", connectionState: "connected" },
  ]);
});

it("includes provider and status filter groups when handlers are passed", () => {
  const onProviderChange = vi.fn();
  const onStatusChange = vi.fn();
  const items = buildHomeListFilterMenuItems({
    environments: [{ environmentId: "env-1" as EnvironmentId, label: "devbox" }],
    projects: [{ key: "p-1", label: "Z5" }],
    providers: [{ key: "claudeAgent:claude code", label: "Claude Code" }],
    selectedEnvironmentId: null,
    selectedProjectKey: null,
    selectedProviderKey: "claudeAgent:claude code",
    selectedStatus: "working",
    onEnvironmentChange: vi.fn(),
    onProjectChange: vi.fn(),
    onProviderChange,
    onStatusChange,
  });

  expect(items.map((item) => item.id)).toEqual(["environment", "project", "provider", "status"]);
  const providerGroup = items[2]!;
  expect("items" in providerGroup).toBe(true);
  if ("items" in providerGroup) {
    const selectedProvider = providerGroup.items.find(
      (item) => item.id === "provider:claudeAgent:claude code",
    );
    expect(
      selectedProvider && "selected" in selectedProvider ? selectedProvider.selected : false,
    ).toBe(true);
  }
  const statusGroup = items[3]!;
  expect("items" in statusGroup).toBe(true);
  if ("items" in statusGroup) {
    const selectedStatus = statusGroup.items.find((item) => item.id === "status:working");
    expect(selectedStatus && "selected" in selectedStatus ? selectedStatus.selected : false).toBe(
      true,
    );
    const allStatus = statusGroup.items.find((item) => item.id === "status:all");
    if (allStatus && "onPress" in allStatus) {
      allStatus.onPress?.();
    }
  }
  expect(onStatusChange).toHaveBeenCalledWith(null);
});
