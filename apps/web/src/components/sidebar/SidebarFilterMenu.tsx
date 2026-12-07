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
} from "lucide-react";
import { useState, type ReactNode } from "react";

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
    readonly label: Parameters<ReturnType<typeof useMessages>>[0];
    readonly dotClass?: string;
    readonly isPr?: boolean;
  }
> = {
  attention: {
    label: msg({ context: "sidebar thread status filter" })`Needs attention`,
    dotClass: "bg-amber-500 dark:bg-amber-300/90",
  },
  working: {
    label: msg({ context: "sidebar thread status filter" })`Working`,
    dotClass: "bg-sky-500 dark:bg-sky-300/90",
  },
  unread: {
    label: msg({ context: "sidebar thread status filter" })`Unread`,
    dotClass: "bg-emerald-500 dark:bg-emerald-300/90",
  },
  "has-pr": {
    label: msg({ context: "sidebar thread status filter" })`Has PR`,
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

function FilterFacet(props: {
  readonly icon: ReactNode;
  readonly label: ReactNode;
  readonly summary: ReactNode;
  readonly active: boolean;
  readonly allLabel: ReactNode;
  readonly onSelectAll: () => void;
  readonly showAll?: boolean;
  readonly search?: ReactNode;
  readonly wide?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <MenuSub>
      <MenuSubTrigger>
        {props.icon}
        <span className="flex-1">{props.label}</span>
        <span
          className={cn(
            "min-w-0 max-w-28 truncate text-xs",
            props.active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {props.summary}
        </span>
      </MenuSubTrigger>
      <MenuSubPopup className={props.wide ? "w-[min(18rem,var(--available-width))]" : "w-56"}>
        {props.search}
        {props.showAll === false ? null : (
          <>
            <MenuCheckboxItem
              checked={!props.active}
              closeOnClick={false}
              onCheckedChange={props.onSelectAll}
            >
              {props.allLabel}
            </MenuCheckboxItem>
            <MenuSeparator />
          </>
        )}
        {props.children}
      </MenuSubPopup>
    </MenuSub>
  );
}

function FilterOption(props: {
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly icon: ReactNode;
  readonly label: ReactNode;
  readonly count: number;
}) {
  return (
    <MenuCheckboxItem checked={props.checked} closeOnClick={false} onCheckedChange={props.onToggle}>
      <span className="flex min-w-0 items-center gap-2">
        {props.icon}
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{props.count}</span>
      </span>
    </MenuCheckboxItem>
  );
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
  // Counts walk every thread, so they are only computed while the menu is open.
  const countMatches = (facet: SidebarFilterFacet) =>
    open
      ? countSidebarFilterMatches({
          ...props.filterContext,
          facet,
          ...(facet === "project"
            ? {
                projectKeysByGroupKey: new Map(
                  props.projects.map((project) => [
                    project.projectKey,
                    new Set(
                      project.memberProjectRefs.map(
                        (ref) => `${ref.environmentId}:${ref.projectId}`,
                      ),
                    ),
                  ]),
                ),
              }
            : {}),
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

  const allLabel = gt({ context: "sidebar filter value" })`All`;
  const summarize = (names: readonly ReactNode[], noneLabel = allLabel) =>
    names.length === 0
      ? noneLabel
      : names.length === 1
        ? names[0]!
        : gt`${{ count: names.length }} selected`;

  const normalizedQuery = projectQuery.trim().toLowerCase();
  const visibleProjects =
    normalizedQuery.length === 0
      ? orderedProjects
      : orderedProjects.filter((project) =>
          project.displayName.toLowerCase().includes(normalizedQuery),
        );

  const triggerLabel =
    activeCount > 0 ? gt`Filters (${{ count: activeCount }})` : gt`Filter threads`;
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
              <FilterFacet
                icon={<FolderIcon aria-hidden className="size-3.5" />}
                label={<T context="sidebar filter category">Project</T>}
                summary={summarize(selectedProjects.map((project) => project.displayName))}
                active={selectedProjects.length > 0}
                allLabel={<T>All projects</T>}
                onSelectAll={() => props.onProjectKeysChange([])}
                showAll={normalizedQuery.length === 0}
                wide
                search={
                  <MenuSearchInput
                    autoFocus
                    value={projectQuery}
                    onChange={(event) => setProjectQuery(event.currentTarget.value)}
                    placeholder={gt`Search projects...`}
                    aria-label={gt`Search projects`}
                  />
                }
              >
                {visibleProjects.length === 0 ? (
                  <MenuItem disabled>
                    <T>No matching projects.</T>
                  </MenuItem>
                ) : null}
                {visibleProjects.map((project) => (
                  <MenuCheckboxItem
                    key={project.projectKey}
                    checked={props.selectedProjectKeys.includes(project.projectKey)}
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
                        {projectCounts?.get(project.projectKey) ?? 0}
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
                              title={gt`Project settings for ${{ project: project.displayName }}`}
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
                ))}
              </FilterFacet>
            ) : null}

            {props.environments.length > 0 ? (
              <FilterFacet
                icon={<ServerIcon aria-hidden className="size-3.5" />}
                label={<T context="sidebar filter category">Environment</T>}
                summary={summarize(selectedEnvironments.map((environment) => environment.label))}
                active={selectedEnvironments.length > 0}
                allLabel={<T>All environments</T>}
                onSelectAll={() => props.onEnvironmentIdsChange([])}
              >
                {props.environments.map((environment) => (
                  <FilterOption
                    key={environment.environmentId}
                    checked={props.selectedEnvironmentIds.includes(environment.environmentId)}
                    onToggle={() =>
                      props.onEnvironmentIdsChange(
                        toggleKey(props.selectedEnvironmentIds, environment.environmentId),
                      )
                    }
                    icon={
                      <EnvironmentMachineIcon
                        aria-hidden
                        kind={environment.machineKind}
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    }
                    label={environment.label}
                    count={environmentCounts?.get(environment.environmentId) ?? 0}
                  />
                ))}
              </FilterFacet>
            ) : null}

            {props.providers.length > 0 ? (
              <FilterFacet
                icon={<CpuIcon aria-hidden className="size-3.5" />}
                label={<T context="sidebar filter category">Provider</T>}
                summary={summarize(selectedProviders.map((provider) => provider.displayName))}
                active={selectedProviders.length > 0}
                allLabel={<T>All providers</T>}
                onSelectAll={() => props.onProviderKeysChange([])}
              >
                {props.providers.map((provider) => (
                  <FilterOption
                    key={provider.key}
                    checked={props.selectedProviderKeys.includes(provider.key)}
                    onToggle={() =>
                      props.onProviderKeysChange(
                        toggleKey(props.selectedProviderKeys, provider.key),
                      )
                    }
                    icon={
                      provider.driverKind !== null ? (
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
                        <CpuIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      )
                    }
                    label={provider.displayName}
                    count={providerCounts?.get(provider.key) ?? 0}
                  />
                ))}
              </FilterFacet>
            ) : null}

            <FilterFacet
              icon={<ClockIcon aria-hidden className="size-3.5" />}
              label={<T context="sidebar filter category">Status</T>}
              summary={summarize(
                props.selectedStatuses.map((status) => resolve(STATUS_FILTER_META[status].label)),
                gt({ context: "sidebar status filter value" })`Any`,
              )}
              active={props.selectedStatuses.length > 0}
              allLabel={<T>Any status</T>}
              onSelectAll={() => props.onStatusesChange([])}
            >
              {SIDEBAR_STATUS_FILTERS.map((status) => (
                <FilterOption
                  key={status}
                  checked={props.selectedStatuses.includes(status)}
                  onToggle={() => props.onStatusesChange(toggleKey(props.selectedStatuses, status))}
                  icon={<StatusFilterGlyph status={status} />}
                  label={resolve(STATUS_FILTER_META[status].label)}
                  count={statusCounts?.get(status) ?? 0}
                />
              ))}
            </FilterFacet>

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
              <MenuItem onClick={props.onResetAll}>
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
