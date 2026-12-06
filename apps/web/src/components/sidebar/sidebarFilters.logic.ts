import {
  resolveThreadProviderStack,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { ProviderDriverKind } from "@t3tools/contracts";
import { SIDEBAR_STATUS_FILTERS, type SidebarStatusFilter } from "../../uiStateStore";

import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

export type SidebarFilterFacet = "project" | "environment" | "provider" | "status";

export interface SidebarThreadFilters {
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly environmentIds: ReadonlySet<string> | null;
  readonly providerKeys: ReadonlySet<string> | null;
  readonly statuses: ReadonlySet<SidebarStatusFilter> | null;
}

export interface SidebarProviderFilterChoice {
  readonly key: string;
  readonly driverKind: ProviderDriverKind | null;
  readonly displayName: string;
  readonly accentColor?: string | undefined;
  readonly acpRegistryAgentId?: string | undefined;
  readonly acpRegistryIconUrl?: string | undefined;
}

export function sidebarProviderFilterKey(
  entry: Pick<SidebarProviderEntry, "driverKind" | "displayName" | "acpRegistryAgentId">,
): string {
  const normalizedName = entry.displayName.trim().toLowerCase();
  if (entry.driverKind === "acpRegistry") {
    const agentKey = entry.acpRegistryAgentId?.trim().toLowerCase() || normalizedName;
    return `acp:${agentKey}`;
  }
  return `${entry.driverKind}:${normalizedName}`;
}

export function resolveThreadProviderFilterKey(
  thread: Pick<
    EnvironmentThreadShell,
    | "environmentId"
    | "providerInstanceId"
    | "providerInstanceHistory"
    | "modelSelection"
    | "runtime"
  >,
  providerEntriesByEnvironment: ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>,
): string {
  const stack = resolveThreadProviderStack(thread);
  const currentInstanceId = stack[stack.length - 1] ?? thread.providerInstanceId;
  const entry = providerEntriesByEnvironment.get(thread.environmentId)?.get(currentInstanceId);
  return entry ? sidebarProviderFilterKey(entry) : `instance:${currentInstanceId}`;
}

export function matchesSidebarStatusFilter(
  thread: EnvironmentThreadShell,
  status: SidebarStatusFilter,
  now: string,
  threadLastVisitedAtById?: Readonly<Record<string, string>>,
): boolean {
  if (status === "has-pr") {
    return (
      resolveThreadCurrentPullRequestLink(thread.pullRequests) !== null ||
      thread.linkedPullRequest != null ||
      thread.branchPullRequest != null
    );
  }
  const lastVisitedAt = resolveThreadLastVisitedAt(
    thread.lastVisitedAt,
    threadLastVisitedAtById?.[thread.id],
  );
  const resolvedThread =
    lastVisitedAt === thread.lastVisitedAt ? thread : { ...thread, lastVisitedAt };
  const rowStatus = resolveThreadListStatus(resolvedThread);
  if (status === "attention") {
    const wokeAt = threadWokeAt(thread, { now });
    const wokeAtMs = Date.parse(wokeAt ?? "");
    const visitedAtMs = Date.parse(lastVisitedAt ?? "");
    return (
      rowStatus === "approval" ||
      rowStatus === "input" ||
      rowStatus === "request" ||
      rowStatus === "failed" ||
      rowStatus === "limited" ||
      (thread.settledOverride !== "settled" &&
        !Number.isNaN(wokeAtMs) &&
        (Number.isNaN(visitedAtMs) || visitedAtMs < wokeAtMs))
    );
  }
  if (status === "working") {
    return rowStatus === "working" || rowStatus === "preparing";
  }
  return rowStatus === "ready" && hasUnseenCompletion(resolvedThread);
}

export function matchesSidebarThreadFilters(input: {
  readonly thread: EnvironmentThreadShell;
  readonly filters: SidebarThreadFilters;
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarProviderEntry>
  >;
  readonly now: string;
  readonly threadLastVisitedAtById?: Readonly<Record<string, string>>;
  readonly ignoreFacet?: SidebarFilterFacet;
}): boolean {
  const {
    thread,
    filters,
    providerEntriesByEnvironment,
    now,
    threadLastVisitedAtById,
    ignoreFacet,
  } = input;
  if (
    ignoreFacet !== "project" &&
    filters.scopedProjectKeys !== null &&
    !filters.scopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`)
  ) {
    return false;
  }
  if (
    ignoreFacet !== "environment" &&
    filters.environmentIds !== null &&
    !filters.environmentIds.has(thread.environmentId)
  ) {
    return false;
  }
  if (ignoreFacet !== "provider" && filters.providerKeys !== null) {
    const providerKey = resolveThreadProviderFilterKey(thread, providerEntriesByEnvironment);
    if (!filters.providerKeys.has(providerKey)) {
      return false;
    }
  }
  if (ignoreFacet !== "status" && filters.statuses !== null) {
    let matched = false;
    for (const status of filters.statuses) {
      if (matchesSidebarStatusFilter(thread, status, now, threadLastVisitedAtById)) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

export function hasAnySidebarThreadFilter(filters: SidebarThreadFilters): boolean {
  return (
    filters.scopedProjectKeys !== null ||
    filters.environmentIds !== null ||
    filters.providerKeys !== null ||
    filters.statuses !== null
  );
}

export function buildSidebarProviderFilterChoices(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarProviderEntry>
  >;
  readonly selectedProviderKeys: ReadonlySet<string>;
}): readonly SidebarProviderFilterChoice[] {
  const byKey = new Map<string, SidebarProviderFilterChoice>();
  const registerEntry = (entry: SidebarProviderEntry) => {
    const key = sidebarProviderFilterKey(entry);
    const existing = byKey.get(key);
    if (existing && existing.driverKind !== null) return;
    byKey.set(key, {
      key,
      driverKind: entry.driverKind,
      displayName: entry.displayName,
      accentColor: entry.accentColor,
      acpRegistryAgentId: entry.acpRegistryAgentId,
      acpRegistryIconUrl: entry.acpRegistryIconUrl,
    });
  };

  for (const entries of input.providerEntriesByEnvironment.values()) {
    for (const entry of entries.values()) {
      const key = sidebarProviderFilterKey(entry);
      if (entry.enabled || input.selectedProviderKeys.has(key)) {
        registerEntry(entry);
      }
    }
  }

  for (const thread of input.threads) {
    const stack = resolveThreadProviderStack(thread);
    const currentInstanceId = stack[stack.length - 1] ?? thread.providerInstanceId;
    const entry = input.providerEntriesByEnvironment
      .get(thread.environmentId)
      ?.get(currentInstanceId);
    if (entry) {
      registerEntry(entry);
    } else {
      const fallbackKey = `instance:${currentInstanceId}`;
      if (!byKey.has(fallbackKey)) {
        byKey.set(fallbackKey, {
          key: fallbackKey,
          driverKind: null,
          displayName: currentInstanceId,
        });
      }
    }
  }

  return [...byKey.values()].toSorted((left, right) =>
    left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" }),
  );
}

export function countSidebarFilterMatches(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly filters: SidebarThreadFilters;
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarProviderEntry>
  >;
  readonly now: string;
  readonly threadLastVisitedAtById?: Readonly<Record<string, string>>;
  readonly facet: SidebarFilterFacet;
  readonly projectKeysByGroupKey?: ReadonlyMap<string, ReadonlySet<string>>;
}): ReadonlyMap<string, number> {
  const { threads, filters, providerEntriesByEnvironment, now, threadLastVisitedAtById, facet } =
    input;
  const counts = new Map<string, number>();
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

  const projectGroupByMemberKey =
    facet === "project" && input.projectKeysByGroupKey
      ? (() => {
          const reverse = new Map<string, string[]>();
          for (const [groupKey, memberKeys] of input.projectKeysByGroupKey) {
            for (const memberKey of memberKeys) {
              const list = reverse.get(memberKey);
              if (list) list.push(groupKey);
              else reverse.set(memberKey, [groupKey]);
            }
          }
          return reverse;
        })()
      : null;

  for (const thread of threads) {
    if (
      !matchesSidebarThreadFilters({
        thread,
        filters,
        providerEntriesByEnvironment,
        now,
        ...(threadLastVisitedAtById ? { threadLastVisitedAtById } : {}),
        ignoreFacet: facet,
      })
    ) {
      continue;
    }
    if (facet === "project") {
      const groupKeys = projectGroupByMemberKey?.get(`${thread.environmentId}:${thread.projectId}`);
      if (groupKeys) {
        for (const groupKey of groupKeys) bump(groupKey);
      }
    } else if (facet === "environment") {
      bump(thread.environmentId);
    } else if (facet === "provider") {
      bump(resolveThreadProviderFilterKey(thread, providerEntriesByEnvironment));
    } else {
      for (const status of SIDEBAR_STATUS_FILTERS) {
        if (matchesSidebarStatusFilter(thread, status, now, threadLastVisitedAtById)) {
          bump(status);
        }
      }
    }
  }

  return counts;
}
