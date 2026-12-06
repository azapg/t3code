import { useGT, useMessages } from "gt-react-native";
import { Pressable, ScrollView } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import type { EnvironmentId } from "@t3tools/contracts";
import type { ThreadListStatusFilter } from "../../persistence/mobile-preferences";
import {
  HOME_LIST_STATUS_FILTERS,
  type HomeListFilterMenuEnvironment,
  type HomeListFilterMenuProject,
  type HomeListFilterMenuProvider,
} from "./home-list-filter-menu";

export function ThreadListFilters(props: {
  readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
  readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
  readonly providers: ReadonlyArray<HomeListFilterMenuProvider>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  readonly selectedProviderKey: string | null;
  readonly selectedStatus: ThreadListStatusFilter | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly onProviderChange: (providerKey: string | null) => void;
  readonly onStatusChange: (status: ThreadListStatusFilter | null) => void;
  readonly onResetFilters: () => void;
  /** List padding the scroller bleeds through so pills start where row content does. */
  readonly gutter: number;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const selectedEnvironment = props.environments.find(
    (environment) => environment.environmentId === props.selectedEnvironmentId,
  );
  const selectedProject = props.projects.find(
    (project) => project.key === props.selectedProjectKey,
  );
  const selectedProvider = props.providers.find(
    (provider) => provider.key === props.selectedProviderKey,
  );
  const selectedStatusOption = HOME_LIST_STATUS_FILTERS.find(
    (status) => status.value === props.selectedStatus,
  );
  const hasAnyFilter =
    props.selectedEnvironmentId !== null ||
    props.selectedProjectKey !== null ||
    props.selectedProviderKey !== null ||
    props.selectedStatus !== null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -props.gutter, overflow: "visible" }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10, gap: 8 }}
    >
      <ListFilterMenu
        label={selectedEnvironment?.label ?? gt("All environments")}
        accessibilityLabel={gt("Filter threads by environment")}
        active={selectedEnvironment !== undefined}
        actions={[
          {
            id: "all",
            title: gt("All environments"),
            state: props.selectedEnvironmentId === null ? "on" : "off",
          },
          ...props.environments.map((environment) => ({
            id: JSON.stringify(environment.environmentId),
            title: environment.label,
            state:
              environment.environmentId === props.selectedEnvironmentId
                ? ("on" as const)
                : ("off" as const),
          })),
        ]}
        onSelect={(id) => {
          if (id === "all") props.onEnvironmentChange(null);
          else {
            const environment = props.environments.find(
              (candidate) => JSON.stringify(candidate.environmentId) === id,
            );
            if (environment) props.onEnvironmentChange(environment.environmentId);
          }
        }}
      />
      <ListFilterMenu
        label={selectedProject?.label ?? gt("All projects")}
        accessibilityLabel={gt("Filter threads by project")}
        active={selectedProject !== undefined}
        actions={[
          {
            id: "all",
            title: gt("All projects"),
            state: props.selectedProjectKey === null ? "on" : "off",
          },
          ...props.projects.map((project) => ({
            id: JSON.stringify(project.key),
            title: project.label,
            state: project.key === props.selectedProjectKey ? ("on" as const) : ("off" as const),
          })),
        ]}
        onSelect={(id) => {
          if (id === "all") props.onProjectChange(null);
          else {
            const project = props.projects.find(
              (candidate) => JSON.stringify(candidate.key) === id,
            );
            if (project) props.onProjectChange(project.key);
          }
        }}
      />
      {props.providers.length > 0 ? (
        <ListFilterMenu
          label={selectedProvider?.label ?? gt("All providers")}
          accessibilityLabel={gt("Filter threads by provider")}
          active={selectedProvider !== undefined}
          actions={[
            {
              id: "all",
              title: gt("All providers"),
              state: props.selectedProviderKey === null ? "on" : "off",
            },
            ...props.providers.map((provider) => ({
              id: JSON.stringify(provider.key),
              title: provider.label,
              state:
                provider.key === props.selectedProviderKey ? ("on" as const) : ("off" as const),
            })),
          ]}
          onSelect={(id) => {
            if (id === "all") props.onProviderChange(null);
            else {
              const provider = props.providers.find(
                (candidate) => JSON.stringify(candidate.key) === id,
              );
              if (provider) props.onProviderChange(provider.key);
            }
          }}
        />
      ) : null}
      <ListFilterMenu
        label={selectedStatusOption ? resolve(selectedStatusOption.label) : gt("Any status")}
        accessibilityLabel={gt("Filter threads by status")}
        active={selectedStatusOption !== undefined}
        actions={[
          {
            id: "all",
            title: gt("Any status"),
            state: props.selectedStatus === null ? "on" : "off",
          },
          ...HOME_LIST_STATUS_FILTERS.map((status) => ({
            id: status.value,
            title: resolve(status.label),
            state: status.value === props.selectedStatus ? ("on" as const) : ("off" as const),
          })),
        ]}
        onSelect={(id) => {
          if (id === "all") props.onStatusChange(null);
          else {
            const status = HOME_LIST_STATUS_FILTERS.find((candidate) => candidate.value === id);
            if (status) props.onStatusChange(status.value);
          }
        }}
      />
      {hasAnyFilter ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Reset thread filters")}
          className="h-8 w-8 items-center justify-center"
          onPress={props.onResetFilters}
        >
          <SymbolView name="xmark.circle.fill" size={18} tintColorClassName="accent-icon-muted" />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
