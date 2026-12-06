import {
  resolveThreadProviderStack,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { orderPinnedEnvironmentsFirst } from "@t3tools/client-runtime/state/presentation";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { m, type MessageResolver } from "../../i18n/messages";
import type { ThreadListStatusFilter } from "../../persistence/mobile-preferences";
import type { ThreadListProvider } from "../../state/thread-list-environments";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";
import {
  resolveThreadListV2RowStatus,
  resolveThreadListV2WokeAt,
  threadHasUnseenCompletion,
} from "../threads/threadListV2";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return orderPinnedEnvironmentsFirst(
    Arr.sort(
      environments
        .filter((environment) => environment.isEnabled)
        .map((environment) => ({
          environmentId: environment.environmentId,
          label: environment.environmentLabel,
          connectionState: environment.connectionState,
          isPinned: environment.isPinned,
        })),
      Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
    ),
    (environment) => environment.isPinned,
  );
}

export interface HomeListFilterMenuProject {
  readonly key: string;
  readonly label: string;
}

export interface HomeListFilterMenuProvider {
  readonly key: string;
  readonly label: string;
}

export const HOME_LIST_STATUS_FILTERS = [
  {
    value: "attention" as const,
    label: msg({ context: "sidebar thread status filter" })`Needs attention`,
  },
  { value: "working" as const, label: msg({ context: "sidebar thread status filter" })`Working` },
  { value: "unread" as const, label: msg({ context: "sidebar thread status filter" })`Unread` },
  { value: "has-pr" as const, label: msg({ context: "sidebar thread status filter" })`Has PR` },
] satisfies ReadonlyArray<{
  readonly value: ThreadListStatusFilter;
  readonly label: Parameters<MessageResolver>[0];
}>;

function homeListFilterProviderKey(provider: ThreadListProvider): string {
  const label = resolveProviderInstanceDisplayName(provider).trim().toLowerCase();
  return `${provider.driver}:${label}`;
}

export function resolveMobileThreadProviderFilterKey(
  thread: EnvironmentThreadShell,
  providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ThreadListProvider>>,
): string {
  const stack = resolveThreadProviderStack(thread);
  const currentInstanceId = stack[stack.length - 1] ?? thread.providerInstanceId;
  const provider = providersByEnvironmentId
    .get(thread.environmentId)
    ?.find((candidate) => candidate.instanceId === currentInstanceId);
  return provider ? homeListFilterProviderKey(provider) : `instance:${currentInstanceId}`;
}

export function homeListFilterProviders(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ThreadListProvider>>;
  readonly selectedProviderKey: string | null;
}) {
  const byKey = new Map<string, string>();
  for (const providers of input.providersByEnvironmentId.values()) {
    for (const provider of providers) {
      const key = homeListFilterProviderKey(provider);
      if (provider.enabled || input.selectedProviderKey === key) {
        if (!byKey.has(key)) byKey.set(key, resolveProviderInstanceDisplayName(provider));
      }
    }
  }
  for (const thread of input.threads) {
    if (thread.archivedAt !== null) continue;
    const stack = resolveThreadProviderStack(thread);
    const currentInstanceId = stack[stack.length - 1] ?? thread.providerInstanceId;
    const provider = input.providersByEnvironmentId
      .get(thread.environmentId)
      ?.find((candidate) => candidate.instanceId === currentInstanceId);
    if (provider) {
      const key = homeListFilterProviderKey(provider);
      if (!byKey.has(key)) byKey.set(key, resolveProviderInstanceDisplayName(provider));
    } else {
      const fallbackKey = `instance:${currentInstanceId}`;
      if (!byKey.has(fallbackKey)) byKey.set(fallbackKey, currentInstanceId);
    }
  }
  const providers: ReadonlyArray<HomeListFilterMenuProvider> = [...byKey.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((left, right) =>
      left.label.localeCompare(right.label, undefined, { sensitivity: "base" }),
    );
  return {
    providers,
    selectedProviderKey:
      input.selectedProviderKey !== null && byKey.has(input.selectedProviderKey)
        ? input.selectedProviderKey
        : null,
  };
}

export function matchesMobileThreadStatusFilter(
  thread: EnvironmentThreadShell,
  status: ThreadListStatusFilter,
  now: string,
): boolean {
  if (status === "has-pr") {
    return (
      resolveThreadCurrentPullRequestLink(thread.pullRequests) !== null ||
      thread.linkedPullRequest != null ||
      thread.branchPullRequest != null
    );
  }
  const resolved = resolveThreadListV2RowStatus(thread);
  if (status === "attention") {
    return (
      resolved === "approval" ||
      resolved === "input" ||
      resolved === "request" ||
      resolved === "failed" ||
      resolved === "limited" ||
      resolveThreadListV2WokeAt(thread, { now }) !== null
    );
  }
  if (status === "working") {
    return resolved === "working";
  }
  return resolved === "ready" && threadHasUnseenCompletion(thread);
}

export function buildHomeListFilterMenuItems(
  props: {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
    readonly providers?: ReadonlyArray<HomeListFilterMenuProvider>;
    readonly selectedEnvironmentId: EnvironmentId | null;
    readonly selectedProjectKey: string | null;
    readonly selectedProviderKey?: string | null;
    readonly selectedStatus?: ThreadListStatusFilter | null;
    readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
    readonly onProjectChange: (projectKey: string | null) => void;
    readonly onProviderChange?: (providerKey: string | null) => void;
    readonly onStatusChange?: (status: ThreadListStatusFilter | null) => void;
  },
  resolve: MessageResolver = m,
): AppBarMenuItem[] {
  const items: AppBarMenuItem[] = [
    {
      id: "environment",
      title: resolve(msg({ context: "filter menu heading" })`Environment`),
      items: [
        {
          id: "all-environments",
          title: resolve(msg("All environments")),
          subtitle: resolve(msg("Show threads from every environment")),
          selected: props.selectedEnvironmentId === null,
          onPress: () => props.onEnvironmentChange(null),
        },
        ...props.environments.map((environment) => ({
          id: `environment:${environment.environmentId}`,
          title: environment.label,
          selected: props.selectedEnvironmentId === environment.environmentId,
          onPress: () => props.onEnvironmentChange(environment.environmentId),
        })),
      ],
    },
  ];

  if (props.projects.length > 0) {
    items.push({
      id: "project",
      title: resolve(msg({ context: "filter menu heading" })`Project`),
      items: [
        {
          id: "project:all",
          title: resolve(msg("All projects")),
          subtitle: resolve(msg("Show threads from every project")),
          selected: props.selectedProjectKey === null,
          onPress: () => props.onProjectChange(null),
        },
        ...props.projects.map((project) => ({
          id: `project:${project.key}`,
          title: project.label,
          selected: props.selectedProjectKey === project.key,
          onPress: () => props.onProjectChange(project.key),
        })),
      ],
    });
  }

  if (props.providers && props.providers.length > 0 && props.onProviderChange) {
    const onProviderChange = props.onProviderChange;
    const selectedProviderKey = props.selectedProviderKey ?? null;
    items.push({
      id: "provider",
      title: resolve(msg({ context: "filter menu heading" })`Provider`),
      items: [
        {
          id: "provider:all",
          title: resolve(msg`All providers`),
          subtitle: resolve(msg`Show threads from every provider`),
          selected: selectedProviderKey === null,
          onPress: () => onProviderChange(null),
        },
        ...props.providers.map((provider) => ({
          id: `provider:${provider.key}`,
          title: provider.label,
          selected: selectedProviderKey === provider.key,
          onPress: () => onProviderChange(provider.key),
        })),
      ],
    });
  }

  if (props.onStatusChange) {
    const onStatusChange = props.onStatusChange;
    const selectedStatus = props.selectedStatus ?? null;
    items.push({
      id: "status",
      title: resolve(msg({ context: "filter menu heading" })`Status`),
      items: [
        {
          id: "status:all",
          title: resolve(msg`Any status`),
          subtitle: resolve(msg`Show threads with any status`),
          selected: selectedStatus === null,
          onPress: () => onStatusChange(null),
        },
        ...HOME_LIST_STATUS_FILTERS.map((status) => ({
          id: `status:${status.value}`,
          title: resolve(status.label),
          selected: selectedStatus === status.value,
          onPress: () => onStatusChange(status.value),
        })),
      ],
    });
  }

  return items;
}
