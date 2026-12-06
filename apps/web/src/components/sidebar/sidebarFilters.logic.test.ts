import {
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import type { SidebarProviderEntry } from "./SidebarThreadRow";
import {
  buildSidebarProviderFilterChoices,
  countSidebarFilterMatches,
  matchesSidebarStatusFilter,
  matchesSidebarThreadFilters,
  resolveThreadProviderFilterKey,
  sidebarProviderFilterKey,
  type SidebarThreadFilters,
} from "./sidebarFilters.logic";

function makeProviderEntry(instanceId: string, displayName: string): SidebarProviderEntry {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driverKind: ProviderDriverKind.make(instanceId),
    displayName,
    enabled: true,
    models: [],
  };
}

describe("sidebarFilters.logic", () => {
  const localEnv = EnvironmentId.make("local");
  const devboxEnv = EnvironmentId.make("devbox");

  const claude = makeProviderEntry("claudeAgent", "Claude Code");
  const codex = makeProviderEntry("codex", "Codex");

  const providerEntriesByEnvironment = new Map<string, ReadonlyMap<string, SidebarProviderEntry>>([
    [localEnv, new Map([[claude.instanceId, claude]])],
    [
      devboxEnv,
      new Map([
        [claude.instanceId, claude],
        [codex.instanceId, codex],
      ]),
    ],
  ]);

  const now = "2026-04-10T12:00:00.000Z";

  it("collapses matching providers across environments into one filter choice", () => {
    const localClaude = makeThreadFixture({
      id: ThreadId.make("t-1"),
      environmentId: localEnv,
      projectId: ProjectId.make("p-1"),
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet",
      },
    });
    const devboxClaude = makeThreadFixture({
      id: ThreadId.make("t-2"),
      environmentId: devboxEnv,
      projectId: ProjectId.make("p-2"),
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet",
      },
    });

    const choices = buildSidebarProviderFilterChoices({
      threads: [localClaude, devboxClaude],
      providerEntriesByEnvironment,
      selectedProviderKeys: new Set(),
    });

    expect(choices.map((choice) => choice.displayName)).toEqual(["Claude Code", "Codex"]);
    expect(resolveThreadProviderFilterKey(localClaude, providerEntriesByEnvironment)).toBe(
      resolveThreadProviderFilterKey(devboxClaude, providerEntriesByEnvironment),
    );
  });

  it("matches attention, working, unread, and has-pr status filters", () => {
    const approvalThread = makeThreadFixture({
      id: ThreadId.make("t-approval"),
      hasPendingApprovals: true,
    });
    const workingThread = makeThreadFixture({
      id: ThreadId.make("t-working"),
      runtime: {
        status: "running",
        providerInstanceId: ProviderInstanceId.make("claudeAgent"),
        updatedAt: "2026-04-10T11:55:00.000Z",
        activeRunId: null,
        providerName: "Claude Code",
        lastError: null,
      },
    });
    const unreadThread = makeThreadFixture({
      id: ThreadId.make("t-unread"),
      lastVisitedAt: "2026-04-10T11:00:00.000Z",
      runtime: null,
      latestRun: {
        runId: RunId.make("run-1"),
        status: "completed",
        requestedAt: "2026-04-10T11:05:00.000Z",
        startedAt: "2026-04-10T11:05:00.000Z",
        completedAt: "2026-04-10T11:10:00.000Z",
        assistantMessageId: null,
      },
    });
    const legacyUnreadThread = makeThreadFixture({
      id: ThreadId.make("t-legacy-unread"),
      runtime: null,
      latestRun: unreadThread.latestRun,
    });
    const prThread = makeThreadFixture({
      id: ThreadId.make("t-pr"),
      branchPullRequest: {
        projectId: ProjectId.make("p-1"),
        repository: "pingdotgg/t3code",
        number: 42,
        url: "https://github.com/pingdotgg/t3code/pull/42",
      },
    });

    expect(matchesSidebarStatusFilter(approvalThread, "attention", now)).toBe(true);
    expect(matchesSidebarStatusFilter(approvalThread, "working", now)).toBe(false);
    const wokenThread = makeThreadFixture({
      snoozedUntil: "2026-04-10T11:30:00.000Z",
      lastVisitedAt: "2026-04-10T11:00:00.000Z",
    });
    expect(matchesSidebarStatusFilter(wokenThread, "attention", now)).toBe(true);
    expect(
      matchesSidebarStatusFilter({ ...wokenThread, lastVisitedAt: now }, "attention", now),
    ).toBe(false);
    expect(matchesSidebarStatusFilter(workingThread, "working", now)).toBe(true);
    expect(matchesSidebarStatusFilter(unreadThread, "unread", now)).toBe(true);
    expect(
      matchesSidebarStatusFilter(legacyUnreadThread, "unread", now, {
        [legacyUnreadThread.id]: "2026-04-10T11:00:00.000Z",
      }),
    ).toBe(true);
    expect(matchesSidebarStatusFilter(prThread, "has-pr", now)).toBe(true);
  });

  it("intersects different facets while keeping per-facet counts relative to other active filters", () => {
    const t1 = makeThreadFixture({
      id: ThreadId.make("t-1"),
      environmentId: localEnv,
      projectId: ProjectId.make("p-1"),
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet",
      },
    });
    const t2 = makeThreadFixture({
      id: ThreadId.make("t-2"),
      environmentId: devboxEnv,
      projectId: ProjectId.make("p-1"),
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet",
      },
    });
    const t3 = makeThreadFixture({
      id: ThreadId.make("t-3"),
      environmentId: devboxEnv,
      projectId: ProjectId.make("p-2"),
      providerInstanceId: ProviderInstanceId.make("codex"),
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
    });

    const claudeKey = sidebarProviderFilterKey(claude);
    const codexKey = sidebarProviderFilterKey(codex);
    const filters: SidebarThreadFilters = {
      scopedProjectKeys: null,
      environmentIds: new Set([devboxEnv]),
      providerKeys: new Set([claudeKey]),
      statuses: null,
    };

    const threads = [t1, t2, t3];
    const matched = threads.filter((thread) =>
      matchesSidebarThreadFilters({
        thread,
        filters,
        providerEntriesByEnvironment,
        now,
      }),
    );
    expect(matched.map((thread) => thread.id)).toEqual([t2.id]);

    // Provider counts apply the environment filter (devbox), ignoring provider itself.
    const providerCounts = countSidebarFilterMatches({
      threads,
      filters,
      providerEntriesByEnvironment,
      now,
      facet: "provider",
    });
    expect(providerCounts.get(claudeKey)).toBe(1);
    expect(providerCounts.get(codexKey)).toBe(1);

    // Environment counts apply the provider filter (Claude), ignoring environment itself.
    const envCounts = countSidebarFilterMatches({
      threads,
      filters,
      providerEntriesByEnvironment,
      now,
      facet: "environment",
    });
    expect(envCounts.get(localEnv)).toBe(1);
    expect(envCounts.get(devboxEnv)).toBe(1);
  });
});
