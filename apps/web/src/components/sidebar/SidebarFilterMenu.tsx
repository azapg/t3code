import type {
  EnvironmentId,
  EnvironmentMachineKind,
  ResolvedKeybindingsConfig,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ClockIcon,
  CpuIcon,
  FolderIcon,
  FolderPlusIcon,
  ListFilterIcon,
  RotateCcwIcon,
  ServerIcon,
  SettingsIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProjectRowActions } from "../ProjectComboboxRow";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
import { ProjectFavicon } from "../ProjectFavicon";
import { isProjectPinShortcut, ProjectPinButton } from "../ProjectPinButton";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { SIDEBAR_STATUS_FILTERS, type SidebarStatusFilter } from "../../uiStateStore";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSearchInput,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";
import {
  countSidebarFilterMatches,
  type SidebarFilterFacet,
  type SidebarProviderFilterChoice,
} from "./sidebarFilters.logic";

export interface SidebarEnvironmentFilterChoice {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machineKind: EnvironmentMachineKind;
}

const STATUS_FILTER_META: Record<
  SidebarStatusFilter,
  {
    readonly label: string;
    readonly dotClass?: string;
    readonly isPr?: boolean;
  }
> = {
  attention: {
    label: msg("Needs attention", { $context: "sidebar thread status filter" }),
    dotClass: "bg-amber-500 dark:bg-amber-300/90",
  },
  working: {
    label: msg("Working", { $context: "sidebar thread status filter" }),
    dotClass: "bg-sky-500 dark:bg-sky-300/90",
  },
  unread: {
    label: msg("Unread", { $context: "sidebar thread status filter" }),
    dotClass: "bg-emerald-500 dark:bg-emerald-300/90",
  },
  "has-pr": {
    label: msg("Has PR", { $context: "sidebar thread status filter" }),
    isPr: true,
  },
};

function StatusFilterGlyph({ status }: { readonly status: SidebarStatusFilter }) {
  const meta = STATUS_FILTER_META[status];
  if (meta.isPr) {
    return (
      <PullRequestGlyph.pullRequest aria-hidden className="size-3 shrink-0 text-muted-foreground" />
    );
  }
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", meta.dotClass)} />;
}

function toggleKey<T extends string>(keys: readonly T[], value: T): T[] {
  return keys.includes(value) ? keys.filter((candidate) => candidate !== value) : [...keys, value];
}

interface SidebarFilterMenuProps {
  readonly projects: readonly SidebarProjectSnapshot[];
  readonly selectedProjectKeys: readonly string[];
  readonly onProjectKeysChange: (keys: readonly string[]) => void;
  readonly filterContext: Omit<
    Parameters<typeof countSidebarFilterMatches>[0],
    "facet" | "projectKeysByGroupKey"
  >;
  readonly showProjectEnvironments: boolean;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly canPinProject: (project: SidebarProjectSnapshot) => boolean;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly pinShortcutLabel: string | null | undefined;
  readonly onToggleProjectPin: (project: SidebarProjectSnapshot) => void;
  readonly onOpenProjectSettings: (project: SidebarProjectSnapshot) => void;
  readonly onAddProject: () => void;
  readonly environments: readonly SidebarEnvironmentFilterChoice[];
  readonly selectedEnvironmentIds: readonly string[];
  readonly onEnvironmentIdsChange: (environmentIds: readonly string[]) => void;
  readonly providers: readonly SidebarProviderFilterChoice[];
  readonly selectedProviderKeys: readonly string[];
  readonly onProviderKeysChange: (providerKeys: readonly string[]) => void;
  readonly selectedStatuses: readonly SidebarStatusFilter[];
  readonly onStatusesChange: (statuses: readonly SidebarStatusFilter[]) => void;
  readonly onResetAll: () => void;
}

export function SidebarFilterMenu(props: SidebarFilterMenuProps) {
  const gt = useGT();
  const resolve = useMessages();
  const [open, setOpen] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const orderedProjects = useOrderWhileOpen(props.projects, (project) => project.projectKey, open);
  const projectKeysByGroupKey = open
    ? new Map(
        props.projects.map((project) => [
          project.projectKey,
          new Set(project.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`)),
        ]),
      )
    : undefined;
  const countMatches = (facet: SidebarFilterFacet) =>
    open
      ? countSidebarFilterMatches({
          ...props.filterContext,
          facet,
          ...(facet === "project" && projectKeysByGroupKey ? { projectKeysByGroupKey } : {}),
        })
      : undefined;
  const projectCounts = countMatches("project");
  const environmentCounts = countMatches("environment");
  const providerCounts = countMatches("provider");
  const statusCounts = countMatches("status");

  const selectedProjects = props.projects.filter((project) =>
    props.selectedProjectKeys.includes(project.projectKey),
  );
  const selectedEnvironments = props.environments.filter((environment) =>
    props.selectedEnvironmentIds.includes(environment.environmentId),
  );
  const selectedProviders = props.providers.filter((provider) =>
    props.selectedProviderKeys.includes(provider.key),
  );

  const activeCount =
    selectedProjects.length +
    selectedEnvironments.length +
    selectedProviders.length +
    props.selectedStatuses.length;

  const projectSummary =
    selectedProjects.length === 0
      ? gt("All", { $context: "sidebar filter value" })
      : selectedProjects.length === 1
        ? selectedProjects[0]!.displayName
        : gt("{count} selected", { count: selectedProjects.length });
  const environmentSummary =
    selectedEnvironments.length === 0
      ? gt("All", { $context: "sidebar filter value" })
      : selectedEnvironments.length === 1
        ? selectedEnvironments[0]!.label
        : gt("{count} selected", { count: selectedEnvironments.length });
  const providerSummary =
    selectedProviders.length === 0
      ? gt("All", { $context: "sidebar filter value" })
      : selectedProviders.length === 1
        ? selectedProviders[0]!.displayName
        : gt("{count} selected", { count: selectedProviders.length });
  const statusSummary =
    props.selectedStatuses.length === 0
      ? gt("Any", { $context: "sidebar status filter value" })
      : props.selectedStatuses.length === 1
        ? resolve(STATUS_FILTER_META[props.selectedStatuses[0]!].label)
        : gt("{count} selected", { count: props.selectedStatuses.length });

  const normalizedQuery = projectQuery.trim().toLowerCase();
  const visibleProjects =
    normalizedQuery.length === 0
      ? orderedProjects
      : orderedProjects.filter((project) =>
          project.displayName.toLowerCase().includes(normalizedQuery),
        );

  const triggerLabel =
    activeCount > 0 ? gt("Filters ({count})", { count: activeCount }) : gt("Filter threads");
  const openProjectSettings = (project: SidebarProjectSnapshot) => {
    setOpen(false);
    setProjectQuery("");
    props.onOpenProjectSettings(project);
  };

  return (
    <Menu
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setProjectQuery("");
      }}
    >
      <MenuTrigger
        render={
          <SidebarHeaderIconButton label={triggerLabel} data-testid="sidebar-filter-trigger" />
        }
      >
        <ListFilterIcon className="size-4" />
        {activeCount > 0 ? (
          <span
            aria-hidden
            data-testid="sidebar-filter-count"
            className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-3xs font-semibold leading-none text-primary-foreground tabular-nums ring-2 ring-sidebar"
          >
            {activeCount}
          </span>
        ) : null}
      </MenuTrigger>
      <MenuPopup align="start" side="bottom" className="w-58">
        {open ? (
          <>
            {props.projects.length > 0 ? (
              <MenuSub>
                <MenuSubTrigger>
                  <FolderIcon aria-hidden className="size-3.5" />
                  <span className="flex-1">
                    <T context="sidebar filter category">Project</T>
                  </span>
                  <span
                    className={cn(
                      "min-w-0 max-w-28 truncate text-xs",
                      selectedProjects.length > 0 ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {projectSummary}
                  </span>
                </MenuSubTrigger>
                <MenuSubPopup className="w-[min(18rem,var(--available-width))]">
                  <MenuSearchInput
                    autoFocus
                    value={projectQuery}
                    onChange={(event) => setProjectQuery(event.currentTarget.value)}
                    placeholder={gt("Search projects...")}
                    aria-label={gt("Search projects")}
                  />
                  {normalizedQuery.length === 0 ? (
                    <>
                      <MenuCheckboxItem
                        checked={props.selectedProjectKeys.length === 0}
                        closeOnClick={false}
                        onCheckedChange={() => props.onProjectKeysChange([])}
                      >
                        <T>All projects</T>
                      </MenuCheckboxItem>
                      <MenuSeparator />
                    </>
                  ) : null}
                  {visibleProjects.length === 0 ? (
                    <MenuItem disabled>
                      <T>No matching projects.</T>
                    </MenuItem>
                  ) : null}
                  {visibleProjects.map((project) => {
                    const checked = props.selectedProjectKeys.includes(project.projectKey);
                    const count = projectCounts?.get(project.projectKey) ?? 0;
                    return (
                      <MenuCheckboxItem
                        key={project.projectKey}
                        checked={checked}
                        closeOnClick={false}
                        onCheckedChange={() =>
                          props.onProjectKeysChange(
                            toggleKey(props.selectedProjectKeys, project.projectKey),
                          )
                        }
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          openProjectSettings(project);
                        }}
                        onKeyDown={(event) => {
                          if (event.defaultPrevented || event.nativeEvent.isComposing) return;
                          if (
                            props.canPinProject(project) &&
                            isProjectPinShortcut(event, props.keybindings)
                          ) {
                            event.preventDefault();
                            event.stopPropagation();
                            props.onToggleProjectPin(project);
                          } else if (
                            event.key === "ContextMenu" ||
                            (event.shiftKey && event.key === "F10")
                          ) {
                            event.preventDefault();
                            event.stopPropagation();
                            openProjectSettings(project);
                          }
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ProjectFavicon project={project} className="size-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{project.displayName}</span>
                          {props.showProjectEnvironments ? (
                            <ProjectEnvironmentBadge
                              group={project}
                              primaryEnvironmentId={props.primaryEnvironmentId}
                              machineByEnvironmentId={props.environmentMachineById}
                            />
                          ) : null}
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums pointer-fine:in-data-highlighted:hidden">
                            {count}
                          </span>
                          <span className="hidden shrink-0 items-center pointer-coarse:flex pointer-fine:in-data-highlighted:flex">
                            <ProjectRowActions
                              pin={
                                props.canPinProject(project) ? (
                                  <ProjectPinButton
                                    name={project.displayName}
                                    pinned={project.pinned}
                                    {...(props.pinShortcutLabel !== undefined
                                      ? { shortcutLabel: props.pinShortcutLabel }
                                      : {})}
                                    onToggle={() => props.onToggleProjectPin(project)}
                                  />
                                ) : null
                              }
                              settings={
                                <Button
                                  size="icon-xs"
                                  variant="ghost-muted"
                                  tabIndex={-1}
                                  aria-hidden="true"
                                  title={gt("Project settings for {project}", {
                                    project: project.displayName,
                                  })}
                                  onPointerDown={(event) => event.stopPropagation()}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openProjectSettings(project);
                                  }}
                                >
                                  <SettingsIcon className="size-3.5" />
                                </Button>
                              }
                            />
                          </span>
                        </span>
                      </MenuCheckboxItem>
                    );
                  })}
                </MenuSubPopup>
              </MenuSub>
            ) : null}

            {props.environments.length > 0 ? (
              <MenuSub>
                <MenuSubTrigger>
                  <ServerIcon aria-hidden className="size-3.5" />
                  <span className="flex-1">
                    <T context="sidebar filter category">Environment</T>
                  </span>
                  <span
                    className={cn(
                      "min-w-0 max-w-28 truncate text-xs",
                      selectedEnvironments.length > 0 ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {environmentSummary}
                  </span>
                </MenuSubTrigger>
                <MenuSubPopup className="w-56">
                  <MenuCheckboxItem
                    checked={props.selectedEnvironmentIds.length === 0}
                    closeOnClick={false}
                    onCheckedChange={() => props.onEnvironmentIdsChange([])}
                  >
                    <T>All environments</T>
                  </MenuCheckboxItem>
                  <MenuSeparator />
                  {props.environments.map((environment) => {
                    const checked = props.selectedEnvironmentIds.includes(
                      environment.environmentId,
                    );
                    const count = environmentCounts?.get(environment.environmentId) ?? 0;
                    return (
                      <MenuCheckboxItem
                        key={environment.environmentId}
                        checked={checked}
                        closeOnClick={false}
                        onCheckedChange={() =>
                          props.onEnvironmentIdsChange(
                            toggleKey(props.selectedEnvironmentIds, environment.environmentId),
                          )
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <EnvironmentMachineIcon
                            aria-hidden
                            kind={environment.machineKind}
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 flex-1 truncate">{environment.label}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {count}
                          </span>
                        </span>
                      </MenuCheckboxItem>
                    );
                  })}
                </MenuSubPopup>
              </MenuSub>
            ) : null}

            {props.providers.length > 0 ? (
              <MenuSub>
                <MenuSubTrigger>
                  <CpuIcon aria-hidden className="size-3.5" />
                  <span className="flex-1">
                    <T context="sidebar filter category">Provider</T>
                  </span>
                  <span
                    className={cn(
                      "min-w-0 max-w-28 truncate text-xs",
                      selectedProviders.length > 0 ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {providerSummary}
                  </span>
                </MenuSubTrigger>
                <MenuSubPopup className="w-56">
                  <MenuCheckboxItem
                    checked={props.selectedProviderKeys.length === 0}
                    closeOnClick={false}
                    onCheckedChange={() => props.onProviderKeysChange([])}
                  >
                    <T>All providers</T>
                  </MenuCheckboxItem>
                  <MenuSeparator />
                  {props.providers.map((provider) => {
                    const checked = props.selectedProviderKeys.includes(provider.key);
                    const count = providerCounts?.get(provider.key) ?? 0;
                    return (
                      <MenuCheckboxItem
                        key={provider.key}
                        checked={checked}
                        closeOnClick={false}
                        onCheckedChange={() =>
                          props.onProviderKeysChange(
                            toggleKey(props.selectedProviderKeys, provider.key),
                          )
                        }
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {provider.driverKind !== null ? (
                            <ProviderInstanceIcon
                              driverKind={provider.driverKind}
                              displayName={provider.displayName}
                              accentColor={provider.accentColor}
                              acpRegistryAgentId={provider.acpRegistryAgentId}
                              acpRegistryIconUrl={provider.acpRegistryIconUrl}
                              size="compact"
                              className="shrink-0"
                            />
                          ) : (
                            <CpuIcon
                              aria-hidden
                              className="size-3.5 shrink-0 text-muted-foreground"
                            />
                          )}
                          <span className="min-w-0 flex-1 truncate">{provider.displayName}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {count}
                          </span>
                        </span>
                      </MenuCheckboxItem>
                    );
                  })}
                </MenuSubPopup>
              </MenuSub>
            ) : null}

            <MenuSub>
              <MenuSubTrigger>
                <ClockIcon aria-hidden className="size-3.5" />
                <span className="flex-1">
                  <T context="sidebar filter category">Status</T>
                </span>
                <span
                  className={cn(
                    "min-w-0 max-w-28 truncate text-xs",
                    props.selectedStatuses.length > 0 ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {statusSummary}
                </span>
              </MenuSubTrigger>
              <MenuSubPopup className="w-56">
                <MenuCheckboxItem
                  checked={props.selectedStatuses.length === 0}
                  closeOnClick={false}
                  onCheckedChange={() => props.onStatusesChange([])}
                >
                  <T>Any status</T>
                </MenuCheckboxItem>
                <MenuSeparator />
                {SIDEBAR_STATUS_FILTERS.map((status) => {
                  const checked = props.selectedStatuses.includes(status);
                  const count = statusCounts?.get(status) ?? 0;
                  return (
                    <MenuCheckboxItem
                      key={status}
                      checked={checked}
                      closeOnClick={false}
                      onCheckedChange={() =>
                        props.onStatusesChange(toggleKey(props.selectedStatuses, status))
                      }
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <StatusFilterGlyph status={status} />
                        <span className="min-w-0 flex-1 truncate">
                          {resolve(STATUS_FILTER_META[status].label)}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {count}
                        </span>
                      </span>
                    </MenuCheckboxItem>
                  );
                })}
              </MenuSubPopup>
            </MenuSub>

            <MenuSeparator />
            <MenuItem
              onClick={() => {
                setOpen(false);
                props.onAddProject();
              }}
            >
              <FolderPlusIcon aria-hidden className="size-3.5" />
              <T>Add project</T>
            </MenuItem>
            {activeCount > 0 ? (
              <MenuItem
                onClick={() => {
                  props.onResetAll();
                }}
              >
                <RotateCcwIcon aria-hidden className="size-3.5" />
                <T>Reset filters</T>
                <MenuItemDetail>{activeCount}</MenuItemDetail>
              </MenuItem>
            ) : null}
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

export function SidebarActiveFilterChips(props: {
  readonly selectedProjects: readonly SidebarProjectSnapshot[];
  readonly selectedEnvironments: readonly SidebarEnvironmentFilterChoice[];
  readonly selectedProviders: readonly SidebarProviderFilterChoice[];
  readonly selectedStatuses: readonly SidebarStatusFilter[];
  readonly onRemoveProject: (projectKey: string) => void;
  readonly onRemoveEnvironment: (environmentId: string) => void;
  readonly onRemoveProvider: (providerKey: string) => void;
  readonly onRemoveStatus: (status: SidebarStatusFilter) => void;
  readonly onResetAll: () => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const total =
    props.selectedProjects.length +
    props.selectedEnvironments.length +
    props.selectedProviders.length +
    props.selectedStatuses.length;
  if (total === 0) return null;

  return (
    <div
      data-testid="sidebar-active-filter-chips"
      className="flex flex-wrap items-center gap-1 pt-1.5"
    >
      {props.selectedProjects.map((project) => (
        <span
          key={`project:${project.projectKey}`}
          className="inline-flex h-5.5 max-w-full items-center gap-1 rounded-md border border-sidebar-border/80 bg-sidebar-control-surface/70 py-0.5 ps-1.5 pe-0.5 text-2xs font-medium text-sidebar-foreground"
        >
          <ProjectFavicon project={project} className="size-3 shrink-0" />
          <span className="min-w-0 max-w-28 truncate">{project.displayName}</span>
          <Button
            size="icon-tiny"
            variant="ghost-muted"
            aria-label={gt("Remove {filter} filter", { filter: project.displayName })}
            onClick={() => props.onRemoveProject(project.projectKey)}
          >
            <XIcon />
          </Button>
        </span>
      ))}
      {props.selectedEnvironments.map((environment) => (
        <span
          key={`env:${environment.environmentId}`}
          className="inline-flex h-5.5 max-w-full items-center gap-1 rounded-md border border-sidebar-border/80 bg-sidebar-control-surface/70 py-0.5 ps-1.5 pe-0.5 text-2xs font-medium text-sidebar-foreground"
        >
          <EnvironmentMachineIcon
            aria-hidden
            kind={environment.machineKind}
            className="size-3 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 max-w-28 truncate">{environment.label}</span>
          <Button
            size="icon-tiny"
            variant="ghost-muted"
            aria-label={gt("Remove {filter} filter", { filter: environment.label })}
            onClick={() => props.onRemoveEnvironment(environment.environmentId)}
          >
            <XIcon />
          </Button>
        </span>
      ))}
      {props.selectedProviders.map((provider) => (
        <span
          key={`provider:${provider.key}`}
          className="inline-flex h-5.5 max-w-full items-center gap-1 rounded-md border border-sidebar-border/80 bg-sidebar-control-surface/70 py-0.5 ps-1.5 pe-0.5 text-2xs font-medium text-sidebar-foreground"
        >
          {provider.driverKind !== null ? (
            <ProviderInstanceIcon
              driverKind={provider.driverKind}
              displayName={provider.displayName}
              accentColor={provider.accentColor}
              acpRegistryAgentId={provider.acpRegistryAgentId}
              acpRegistryIconUrl={provider.acpRegistryIconUrl}
              size="compact"
              className="shrink-0"
              iconClassName="size-3"
            />
          ) : (
            <CpuIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 max-w-28 truncate">{provider.displayName}</span>
          <Button
            size="icon-tiny"
            variant="ghost-muted"
            aria-label={gt("Remove {filter} filter", { filter: provider.displayName })}
            onClick={() => props.onRemoveProvider(provider.key)}
          >
            <XIcon />
          </Button>
        </span>
      ))}
      {props.selectedStatuses.map((status) => {
        const label = resolve(STATUS_FILTER_META[status].label);
        return (
          <span
            key={`status:${status}`}
            className="inline-flex h-5.5 max-w-full items-center gap-1 rounded-md border border-sidebar-border/80 bg-sidebar-control-surface/70 py-0.5 ps-1.5 pe-0.5 text-2xs font-medium text-sidebar-foreground"
          >
            <StatusFilterGlyph status={status} />
            <span className="min-w-0 max-w-28 truncate">{label}</span>
            <Button
              size="icon-tiny"
              variant="ghost-muted"
              aria-label={gt("Remove {filter} filter", { filter: label })}
              onClick={() => props.onRemoveStatus(status)}
            >
              <XIcon />
            </Button>
          </span>
        );
      })}
      <Button
        size="micro"
        variant="ghost-muted"
        aria-label={gt("Clear all filters")}
        onClick={props.onResetAll}
      >
        <T context="clear active filters">Clear</T>
      </Button>
    </div>
  );
}
