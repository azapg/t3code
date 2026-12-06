import {
  ANTIGRAVITY_DEFAULT_MODEL,
  MODEL_PICKER_JUMP_KEYBINDING_COMMANDS,
  PROVIDER_DISPLAY_NAMES,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import { resolveSelectableModel } from "@t3tools/shared/model";
import { rankModelPickerSearch } from "@t3tools/client-runtime/model-search";
import { formatProviderUpdateRequiredNotice } from "@t3tools/client-runtime/providerUpdateRequiredModels";
import { useAtomValue } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ListFilterIcon,
  StarIcon,
} from "lucide-react";
import { type ComponentProps, memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  useEnvironmentModelPreferences,
  useToggleEnvironmentModelFavorite,
} from "~/hooks/useSettings";
import { announce } from "~/lib/announce";
import { cn } from "~/lib/utils";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { modelPickerJumpIndexFromCommand, resolveShortcutCommand } from "../keybindings";
import { registerModelPickerContent } from "../modelPickerVisibility";
import { providerModelKey } from "../modelOrdering";
import {
  isProviderInstancePickerReady,
  isProviderInstancePickerVisible,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../providerInstances";
import { primaryServerKeybindingsAtom } from "../state/server";
import { Button } from "../components/ui/button";
import { Combobox, ComboboxItem, ComboboxSearchInput } from "../components/ui/combobox";
import { Kbd } from "../components/ui/kbd";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { composerFloatingLayerProps } from "../components/chat/composerEventScope";
import {
  type ModelPickerContent,
  type ModelPickerItem,
  ModelPickerList,
  ModelPickerProviderNotices,
  modelJumpLabelsByKey,
  resolveModelPickerSelectedModel,
  shouldIncludeModelPickerOption,
  shouldOfferModelPickerSetup,
  WindowKeyDownListener,
} from "../components/chat/ModelPickerContent";
import { modelPickerModelKey, parseModelPickerModelKey } from "../components/chat/modelPickerKeys";
import { ProviderInstanceIcon } from "../components/chat/ProviderInstanceIcon";
import { getDisplayModelName } from "../components/chat/providerIconUtils";

/**
 * Mod: one row per model; the provider is a remembered side-menu choice. Stars apply to the model.
 * Opens on starred models, else every model grouped by provider. Jump hints show while Ctrl is held.
 */

type Props = ComponentProps<typeof ModelPickerContent>;

type AggregatedModel = {
  key: string;
  name: string;
  /** Every instance serving this model, primary first. */
  routes: ReadonlyArray<ModelPickerItem>;
  groupKey: string;
  isLegacy: boolean;
};

type ProviderGroup = { key: string; label: string };

type PickerPrefs = {
  starredOnly: boolean;
  routes: Record<string, string>;
  collapsed: ReadonlyArray<string>;
};

const PREFS_KEY = "t3code:mod:minimal-model-picker:v1";
const DEFAULT_PREFS: PickerPrefs = { starredOnly: true, routes: {}, collapsed: [] };
const GROUP_KEY_PREFIX = "mod-group:";
const AGGREGATOR_DRIVERS: ReadonlySet<string> = new Set(["opencode"]);
const GROUP_LABEL_OVERRIDES: Readonly<Record<string, string>> = { claudeAgent: "Claude Code" };

function readPrefs(): PickerPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PickerPrefs>;
    return {
      starredOnly: parsed.starredOnly ?? DEFAULT_PREFS.starredOnly,
      routes: parsed.routes ?? {},
      collapsed: parsed.collapsed ?? [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(prefs: PickerPrefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private windows can refuse storage; the picker still works for this session.
  }
}

/** Same model across providers: "claude-opus-5-5" and "github-copilot/claude-opus-5.5" match. */
function canonicalModelKey(slug: string): string {
  const tail = slug.split("/").pop() ?? slug;
  return tail.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function groupForEntry(
  entry: Pick<ModelPickerItem, "driverKind" | "acpRegistryAgentId" | "instanceDisplayName">,
): ProviderGroup {
  if (entry.acpRegistryAgentId) {
    return { key: `acp:${entry.acpRegistryAgentId}`, label: entry.instanceDisplayName };
  }
  return {
    key: entry.driverKind,
    label:
      GROUP_LABEL_OVERRIDES[entry.driverKind] ??
      PROVIDER_DISPLAY_NAMES[entry.driverKind] ??
      entry.instanceDisplayName,
  };
}

/** "Claude Nightingale" and "Codex Office" read as "Nightingale" and "Office" beside the model. */
function shortRouteLabel(route: ModelPickerItem): string {
  const prefix = (PROVIDER_DISPLAY_NAMES[route.driverKind] ?? "").split(" ")[0];
  const name = route.instanceDisplayName;
  return prefix && name.startsWith(`${prefix} `) ? name.slice(prefix.length + 1) : name;
}

function routeIcon(route: ModelPickerItem, showBadge: boolean, className = "size-4") {
  return (
    <ProviderInstanceIcon
      driverKind={route.driverKind}
      displayName={route.instanceDisplayName}
      accentColor={route.instanceAccentColor}
      acpRegistryAgentId={route.acpRegistryAgentId}
      acpRegistryIconUrl={route.acpRegistryIconUrl}
      showBadge={showBadge}
      className={className}
      iconClassName={className}
      indicatorBackground="var(--popover)"
      badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
    />
  );
}

function useModifierHeld() {
  const [held, setHeld] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks Ctrl/Cmd for the jump hints while the picker is open
  useEffect(() => {
    const update = (event: KeyboardEvent) => setHeld(event.ctrlKey || event.metaKey);
    const clear = () => setHeld(false);
    window.addEventListener("keydown", update, true);
    window.addEventListener("keyup", update, true);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", update, true);
      window.removeEventListener("keyup", update, true);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return held;
}

export const MinimalModelPickerContent = memo(function MinimalModelPickerContent(props: Props) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const {
    searchInputRef,
    modelOptionsByInstance,
    instanceEntries,
    getModelDisabledReason,
    onInstanceModelChange,
    onToggleModel,
    onRequestClose,
    onOpenProviderSetup,
  } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes this picker's mount to global keydown handlers
  useLayoutEffect(() => registerModelPickerContent(), []);
  const listRef = useRef<LegendListRef | null>(null);
  const highlightedKeyRef = useRef<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [prefs, setPrefsState] = useState(readPrefs);
  const [providerFilter, setProviderFilter] = useState<ProviderInstanceId | null>(null);
  const modifierHeld = useModifierHeld();
  const serverKeybindings = useAtomValue(primaryServerKeybindingsAtom);
  const keybindings = props.keybindings ?? serverKeybindings;
  const { favorites } = useEnvironmentModelPreferences(props.environmentId);
  const toggleFavorite = useToggleEnvironmentModelFavorite(props.environmentId);
  const favoritesSet = new Set(favorites.map((fav) => providerModelKey(fav.provider, fav.model)));

  const setPrefs = (update: (current: PickerPrefs) => PickerPrefs) => {
    setPrefsState((current) => {
      const next = update(current);
      writePrefs(next);
      return next;
    });
  };

  const entryByInstanceId = new Map(instanceEntries.map((entry) => [entry.instanceId, entry]));
  const instanceOrder = new Map(instanceEntries.map((entry, index) => [entry.instanceId, index]));
  const activeEntry = entryByInstanceId.get(props.activeInstanceId);
  const activeModel = resolveModelPickerSelectedModel({
    driverKind: activeEntry?.driverKind,
    model: props.model,
    options: modelOptionsByInstance.get(props.activeInstanceId) ?? [],
  });
  const activeModelSlug =
    activeModel?.slug ?? (props.model === ANTIGRAVITY_DEFAULT_MODEL ? "" : props.model);
  const activeRouteKey = activeModelSlug
    ? modelPickerModelKey(props.activeInstanceId, activeModelSlug)
    : null;
  const selectedRouteKeys = new Set(
    props.selectedModels?.map((selection) => {
      const entry = entryByInstanceId.get(selection.instanceId);
      const model = resolveModelPickerSelectedModel({
        driverKind: entry?.driverKind,
        model: selection.model,
        options: modelOptionsByInstance.get(selection.instanceId) ?? [],
      });
      return modelPickerModelKey(selection.instanceId, model?.slug ?? selection.model);
    }) ?? (activeRouteKey ? [activeRouteKey] : []),
  );

  const { lockedProvider, lockedContinuationGroupKey } = props;
  const matchesLockedProvider = (
    entry: Pick<ProviderInstanceEntry, "driverKind" | "continuationGroupKey">,
  ) => {
    if (lockedProvider === null) return true;
    if (entry.driverKind !== lockedProvider) return false;
    if (!lockedContinuationGroupKey) return true;
    return entry.continuationGroupKey === lockedContinuationGroupKey;
  };

  // Every selectable (instance, model) pair, as the stock picker builds them.
  const flatRoutes: ModelPickerItem[] = [];
  for (const [instanceId, models] of modelOptionsByInstance) {
    const entry = entryByInstanceId.get(instanceId);
    if (!entry || !matchesLockedProvider(entry)) continue;
    for (const model of models) {
      if (
        !shouldIncludeModelPickerOption({
          entry,
          option: model,
          activeInstanceId: props.activeInstanceId,
          activeModel: activeModelSlug,
        })
      ) {
        continue;
      }
      flatRoutes.push({
        slug: model.slug,
        name: model.name,
        ...(model.shortName ? { shortName: model.shortName } : {}),
        ...(model.subProvider ? { subProvider: model.subProvider } : {}),
        ...(model.badge ? { badge: model.badge } : {}),
        ...(model.isLegacy ? { isLegacy: true } : {}),
        ...(model.isUnavailable ? { isUnavailable: true } : {}),
        instanceId,
        driverKind: entry.driverKind,
        instanceDisplayName: entry.displayName,
        ...(entry.accentColor ? { instanceAccentColor: entry.accentColor } : {}),
        ...(entry.acpRegistryAgentId ? { acpRegistryAgentId: entry.acpRegistryAgentId } : {}),
        ...(entry.acpRegistryIconUrl ? { acpRegistryIconUrl: entry.acpRegistryIconUrl } : {}),
        ...(entry.continuationGroupKey ? { continuationGroupKey: entry.continuationGroupKey } : {}),
      });
    }
  }

  // Collapse routes into models. Aggregators such as OpenCode never own a model another
  // provider also serves, so Opus groups under Claude Code rather than OpenCode.
  const groups: ProviderGroup[] = [];
  const models: AggregatedModel[] = (() => {
    const byKey = new Map<string, ModelPickerItem[]>();
    for (const route of flatRoutes) {
      const key = canonicalModelKey(route.slug);
      const routes = byKey.get(key);
      if (routes) {
        if (!routes.some((candidate) => candidate.instanceId === route.instanceId)) {
          routes.push(route);
        }
      } else {
        byKey.set(key, [route]);
      }
    }
    const out: AggregatedModel[] = [];
    for (const [key, routes] of byKey) {
      routes.sort((left, right) => {
        const leftAggregator = AGGREGATOR_DRIVERS.has(left.driverKind) ? 1 : 0;
        const rightAggregator = AGGREGATOR_DRIVERS.has(right.driverKind) ? 1 : 0;
        if (leftAggregator !== rightAggregator) return leftAggregator - rightAggregator;
        return (
          (instanceOrder.get(left.instanceId) ?? 0) - (instanceOrder.get(right.instanceId) ?? 0)
        );
      });
      const primary = routes[0]!;
      const group = groupForEntry(primary);
      if (!groups.some((candidate) => candidate.key === group.key)) groups.push(group);
      out.push({
        key,
        name: getDisplayModelName(primary),
        routes,
        groupKey: group.key,
        isLegacy: routes.every((route) => route.isLegacy),
      });
    }
    return out;
  })();
  groups.sort((left, right) => {
    const first = (key: string) =>
      Math.min(
        ...models
          .filter((model) => model.groupKey === key)
          .map((model) => instanceOrder.get(model.routes[0]!.instanceId) ?? 0),
      );
    return first(left.key) - first(right.key);
  });

  const isStarred = (model: AggregatedModel) =>
    model.routes.some((route) => favoritesSet.has(providerModelKey(route.instanceId, route.slug)));
  const routeKey = (route: ModelPickerItem) => modelPickerModelKey(route.instanceId, route.slug);

  /** The route a click on the row uses: the live selection, else the remembered one. */
  const routeFor = (model: AggregatedModel): ModelPickerItem => {
    if (providerFilter) {
      const filtered = model.routes.find((route) => route.instanceId === providerFilter);
      if (filtered) return filtered;
    }
    const selected = model.routes.find((route) => selectedRouteKeys.has(routeKey(route)));
    if (selected) return selected;
    const remembered = model.routes.find((route) => route.instanceId === prefs.routes[model.key]);
    if (remembered) return remembered;
    const favorite = model.routes.find((route) =>
      favoritesSet.has(providerModelKey(route.instanceId, route.slug)),
    );
    return favorite ?? model.routes[0]!;
  };

  const hasStarred = models.some(isStarred);
  const isSearching = searchQuery.trim().length > 0;
  const view: "search" | "provider" | "starred" | "all" = isSearching
    ? "search"
    : providerFilter
      ? "provider"
      : prefs.starredOnly && hasStarred
        ? "starred"
        : "all";

  const groupOrder = new Map(groups.map((group, index) => [group.key, index]));
  const byGroupThenCatalog = (list: AggregatedModel[]) =>
    list
      .map((model, index) => ({ model, index }))
      .sort(
        (left, right) =>
          (groupOrder.get(left.model.groupKey) ?? 0) -
            (groupOrder.get(right.model.groupKey) ?? 0) || left.index - right.index,
      )
      .map(({ model }) => model);

  // Rows in display order; group headings only in the full list.
  type Row =
    | { kind: "group"; group: ProviderGroup; collapsed: boolean }
    | { kind: "model"; model: AggregatedModel };
  const rows: Row[] = (() => {
    if (view === "search") {
      return rankModelPickerSearch(models, searchQuery, (model) => {
        const primary = model.routes[0]!;
        return {
          name: model.name,
          slug: primary.slug,
          ...(primary.shortName ? { shortName: primary.shortName } : {}),
          ...(primary.subProvider ? { subProvider: primary.subProvider } : {}),
          driverKind: primary.driverKind,
          providerDisplayName: model.routes.map((route) => route.instanceDisplayName).join(" "),
          isFavorite: isStarred(model),
        };
      }).map((model) => ({ kind: "model" as const, model }));
    }
    if (view === "provider") {
      return byGroupThenCatalog(
        models.filter((model) => model.routes.some((route) => route.instanceId === providerFilter)),
      ).map((model) => ({ kind: "model" as const, model }));
    }
    if (view === "starred") {
      return byGroupThenCatalog(models.filter(isStarred)).map((model) => ({
        kind: "model" as const,
        model,
      }));
    }
    const out: Row[] = [];
    for (const group of groups) {
      // Older models stay reachable through search and the provider filter.
      const groupModels = models.filter(
        (model) => model.groupKey === group.key && (!model.isLegacy || isStarred(model)),
      );
      if (groupModels.length === 0) continue;
      const collapsed = prefs.collapsed.includes(group.key);
      out.push({ kind: "group", group, collapsed });
      if (!collapsed) for (const model of groupModels) out.push({ kind: "model", model });
    }
    return out;
  })();

  const rowKey = (row: Row) =>
    row.kind === "group" ? `${GROUP_KEY_PREFIX}${row.group.key}` : routeKey(routeFor(row.model));
  const rowKeys = rows.map(rowKey);
  const rowByKey = new Map(rows.map((row) => [rowKey(row), row] as const));
  const modelRows = rows.filter(
    (row): row is Extract<Row, { kind: "model" }> => row.kind === "model",
  );
  const jumpKeys = modelRows
    .map((row) => routeFor(row.model))
    .filter((route) => !getModelDisabledReason?.(route.instanceId, route.slug))
    .slice(0, MODEL_PICKER_JUMP_KEYBINDING_COMMANDS.length)
    .map(routeKey);
  const jumpLabelByKey = modelJumpLabelsByKey(jumpKeys, keybindings, props.terminalOpen);
  const selectedRowKeys = modelRows
    .filter((row) => row.model.routes.some((route) => selectedRouteKeys.has(routeKey(route))))
    .map(rowKey);
  const activeRowKey = selectedRowKeys[0] ?? null;

  const handleModelSelect = (
    slug: string,
    instanceId: ProviderInstanceId,
    additive = false,
  ): string | null => {
    if (getModelDisabledReason?.(instanceId, slug)) return null;
    const options = modelOptionsByInstance.get(instanceId);
    const entry = entryByInstanceId.get(instanceId);
    if (!options || !entry) return null;
    const resolved = resolveSelectableModel(entry.driverKind, slug, options);
    if (!resolved) return null;
    const key = canonicalModelKey(slug);
    setPrefs((current) => ({ ...current, routes: { ...current.routes, [key]: instanceId } }));
    if (additive && onToggleModel) onToggleModel(instanceId, resolved);
    else onInstanceModelChange(instanceId, resolved);
    return resolved;
  };

  const toggleStar = async (model: AggregatedModel) => {
    const starred = model.routes.filter((route) =>
      favoritesSet.has(providerModelKey(route.instanceId, route.slug)),
    );
    // Unstar every route; star only the route this model uses.
    const targets = starred.length > 0 ? starred : [routeFor(model)];
    for (const route of targets) await toggleFavorite(route.instanceId, route.slug);
  };

  const toggleGroup = (key: string) => {
    setPrefs((current) => ({
      ...current,
      collapsed: current.collapsed.includes(key)
        ? current.collapsed.filter((candidate) => candidate !== key)
        : [...current.collapsed, key],
    }));
  };

  const pickKey = (key: string, additive: boolean) => {
    if (key.startsWith(GROUP_KEY_PREFIX)) {
      toggleGroup(key.slice(GROUP_KEY_PREFIX.length));
      return;
    }
    const parsed = parseModelPickerModelKey(key);
    if (parsed) handleModelSelect(parsed.slug, parsed.instanceId, additive);
  };

  const filterEntries = instanceEntries.filter(
    (entry) =>
      isProviderInstancePickerVisible(entry) &&
      matchesLockedProvider(entry) &&
      (isProviderInstancePickerReady(entry) ||
        (onOpenProviderSetup !== undefined &&
          shouldOfferModelPickerSetup(entry, modelOptionsByInstance.get(entry.instanceId) ?? []))),
  );
  const badgedInstanceIds = new Set(
    instanceEntries
      .filter((entry) => shouldShowInstanceBadge(entry, instanceEntries))
      .map((entry) => entry.instanceId),
  );
  const filteredEntry = providerFilter ? entryByInstanceId.get(providerFilter) : undefined;
  const setupEntries =
    !isSearching && onOpenProviderSetup
      ? instanceEntries.filter(
          (entry) =>
            matchesLockedProvider(entry) &&
            shouldOfferModelPickerSetup(
              entry,
              modelOptionsByInstance.get(entry.instanceId) ?? [],
            ) &&
            (filteredEntry ? entry.instanceId === filteredEntry.instanceId : rows.length === 0),
        )
      : [];
  const updateRequiredNotices = instanceEntries.flatMap((entry) => {
    const shown = isSearching ? matchesLockedProvider(entry) : entry.instanceId === providerFilter;
    const notice = shown
      ? formatProviderUpdateRequiredNotice(entry.snapshot, searchQuery, messages, locale)
      : null;
    return notice ? [{ instanceId: entry.instanceId, notice, canUpdateInSettings: true }] : [];
  });

  const cycleFilter = (direction: 1 | -1) => {
    const stops: Array<"starred" | "all" | ProviderInstanceId> = [
      ...(hasStarred ? (["starred"] as const) : []),
      "all",
      ...filterEntries.map((entry) => entry.instanceId),
    ];
    const current = providerFilter ?? (view === "starred" ? "starred" : "all");
    const index = stops.indexOf(current);
    const next = stops[(index + direction + stops.length) % stops.length]!;
    applyFilter(next);
    announce(
      next === "starred"
        ? gt`Starred`
        : next === "all"
          ? gt`All providers`
          : (entryByInstanceId.get(next)?.displayName ?? next),
      "model-picker",
    );
  };

  const applyFilter = (next: "starred" | "all" | ProviderInstanceId) => {
    setSearchQuery("");
    if (next === "starred" || next === "all") {
      setProviderFilter(null);
      setPrefs((current) => ({ ...current, starredOnly: next === "starred" }));
    } else {
      setProviderFilter(next);
    }
  };

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.keyCode === 229 ||
      isCommandPaletteOpen()
    ) {
      return;
    }
    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      context: { terminalFocus: false, terminalOpen: props.terminalOpen, modelPickerOpen: true },
    });
    if (command === "modelPicker.previousProvider" || command === "modelPicker.nextProvider") {
      event.preventDefault();
      event.stopPropagation();
      cycleFilter(command === "modelPicker.nextProvider" ? 1 : -1);
      return;
    }
    const jumpIndex = modelPickerJumpIndexFromCommand(command ?? "");
    if (jumpIndex === null) return;
    event.preventDefault();
    event.stopPropagation();
    const target = jumpKeys[jumpIndex];
    const parsed = target ? parseModelPickerModelKey(target) : null;
    if (!parsed) return;
    const selected = handleModelSelect(parsed.slug, parsed.instanceId);
    if (selected === null) return;
    const name = flatRoutes.find(
      (route) => route.slug === selected && route.instanceId === parsed.instanceId,
    )?.name;
    announce(gt`Model: ${{ name: name ?? selected }}`, "model-picker");
  };

  const starFilterOn = view === "starred";
  const listExtraData = { prefs, favorites, modifierHeld, selectedRowKeys, providerFilter };

  return (
    <>
      <WindowKeyDownListener onKeyDown={onWindowKeyDown} />
      <div
        className={cn(
          "relative flex w-screen max-w-90 flex-row overflow-hidden",
          props.docked ? "max-sm:h-56 max-sm:w-full max-sm:max-w-none" : "max-h-86.5",
        )}
        data-model-picker-content="true"
      >
        <Combobox<string, boolean>
          inline
          items={rowKeys}
          filteredItems={rowKeys}
          filter={null}
          autoHighlight
          open
          virtualized
          multiple={onToggleModel !== undefined}
          value={onToggleModel ? selectedRowKeys : activeRowKey}
          onItemHighlighted={(key, details) => {
            highlightedKeyRef.current = typeof key === "string" ? key : null;
            if (details.reason === "keyboard" && details.index >= 0) {
              void listRef.current?.scrollIndexIntoView?.({
                index: details.index,
                animated: false,
              });
            }
          }}
          onValueChange={(value, details) => {
            const key = Array.isArray(value)
              ? (value.find((candidate) => !selectedRowKeys.includes(candidate)) ??
                selectedRowKeys.find((candidate) => !value.includes(candidate)))
              : value;
            if (typeof key !== "string") return;
            pickKey(key, "shiftKey" in details.event && details.event.shiftKey === true);
          }}
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/40">
            {/* One rule under the search and its filter buttons; the input's own rule is dropped. */}
            <div className="mx-3 mt-2.5 flex shrink-0 items-center gap-0.5 border-b border-border/70 transition-colors focus-within:border-ring [&>div>label]:p-0 [&>div>label>div]:translate-y-0 [&>div>label>div]:border-0 [&>div>label>div]:pb-1">
              <div className="min-w-0 flex-1">
                <ComboboxSearchInput
                  ref={searchInputRef}
                  placeholder={gt`Search models...`}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) {
                      (
                        event as typeof event & { preventBaseUIHandler?: () => void }
                      ).preventBaseUIHandler?.();
                      event.stopPropagation();
                      return;
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      onRequestClose?.();
                      return;
                    }
                    if (
                      props.onFocusEffort &&
                      event.key === "ArrowRight" &&
                      !event.altKey &&
                      !event.ctrlKey &&
                      !event.metaKey &&
                      !event.shiftKey &&
                      event.currentTarget.selectionStart === searchQuery.length
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      props.onFocusEffort();
                      return;
                    }
                    if (event.key === "Enter" && highlightedKeyRef.current) {
                      (
                        event as typeof event & { preventBaseUIHandler?: () => void }
                      ).preventBaseUIHandler?.();
                      event.preventDefault();
                      event.stopPropagation();
                      pickKey(highlightedKeyRef.current, event.shiftKey);
                      return;
                    }
                    event.stopPropagation();
                  }}
                  onMouseDown={(event) => event.stopPropagation()}
                  onTouchStart={(event) => event.stopPropagation()}
                />
              </div>
              <div className="flex shrink-0 items-center gap-0.5 pb-1">
                <SharedTooltipTrigger
                  render={
                    <Button
                      size="icon-xs"
                      variant={starFilterOn ? "secondary" : "ghost-muted"}
                      aria-pressed={starFilterOn}
                      aria-label={gt`Starred models only`}
                      onClick={() =>
                        applyFilter(providerFilter || !starFilterOn ? "starred" : "all")
                      }
                    />
                  }
                  label={starFilterOn ? gt`Show all models` : gt`Show starred models`}
                >
                  <StarIcon className={cn("size-3.5", starFilterOn && "fill-current")} />
                </SharedTooltipTrigger>
                <FilterMenu
                  entries={filterEntries}
                  providerFilter={providerFilter}
                  view={view}
                  hasStarred={hasStarred}
                  badgedInstanceIds={badgedInstanceIds}
                  onPick={applyFilter}
                />
              </div>
            </div>

            <ModelPickerList
              listRef={listRef}
              itemKeys={rowKeys}
              extraData={listExtraData}
              renderItem={({ item: key, index }) => {
                const row = rowByKey.get(key);
                if (!row) return null;
                if (row.kind === "group") {
                  return (
                    <ComboboxItem
                      hideIndicator
                      selectedFill={false}
                      index={index}
                      value={key}
                      aria-expanded={!row.collapsed}
                      className="group w-full cursor-pointer"
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground group-hover:text-foreground group-data-highlighted:text-foreground">
                        {row.group.label}
                      </span>
                      <ChevronDownIcon
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 transition-transform",
                          row.collapsed && "-rotate-90",
                        )}
                      />
                    </ComboboxItem>
                  );
                }
                const route = routeFor(row.model);
                return (
                  <AggregatedModelRow
                    index={index}
                    rowKey={key}
                    model={row.model}
                    route={route}
                    starred={isStarred(row.model)}
                    starOnHover={view === "starred"}
                    selected={selectedRowKeys.includes(key)}
                    jumpLabel={modifierHeld ? (jumpLabelByKey.get(key) ?? null) : null}
                    showRoutes={providerFilter === null}
                    badgedInstanceIds={badgedInstanceIds}
                    disabledReason={getModelDisabledReason?.(route.instanceId, route.slug) ?? null}
                    onToggleStar={() => void toggleStar(row.model)}
                    onPickRoute={(picked) => handleModelSelect(picked.slug, picked.instanceId)}
                  />
                );
              }}
            />
            <ModelPickerProviderNotices
              setupEntries={setupEntries}
              updateRequiredNotices={updateRequiredNotices}
              emptyLabel={gt`No models found`}
              onRequestClose={onRequestClose}
              onOpenProviderSetup={onOpenProviderSetup}
            />
            {props.listFooter}
          </div>
        </Combobox>
      </div>
    </>
  );
});

function FilterMenu(props: {
  entries: ReadonlyArray<ProviderInstanceEntry>;
  providerFilter: ProviderInstanceId | null;
  view: "search" | "provider" | "starred" | "all";
  hasStarred: boolean;
  badgedInstanceIds: ReadonlySet<ProviderInstanceId>;
  onPick: (next: "starred" | "all" | ProviderInstanceId) => void;
}) {
  const gt = useGT();
  const active = props.providerFilter
    ? props.entries.find((entry) => entry.instanceId === props.providerFilter)
    : undefined;
  const value = props.providerFilter ?? (props.view === "starred" ? "starred" : "all");
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={
          <Button
            size="icon-xs"
            variant={active ? "secondary" : "ghost-muted"}
            aria-label={gt`Filter by provider`}
          />
        }
      >
        {active ? (
          <ProviderInstanceIcon
            driverKind={active.driverKind}
            displayName={active.displayName}
            accentColor={active.accentColor}
            acpRegistryAgentId={active.acpRegistryAgentId}
            acpRegistryIconUrl={active.acpRegistryIconUrl}
            showBadge={props.badgedInstanceIds.has(active.instanceId)}
            className="size-3.5"
            iconClassName="size-3.5"
            indicatorBackground="var(--popover)"
            badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
          />
        ) : (
          <ListFilterIcon className="size-3.5" />
        )}
      </MenuTrigger>
      <MenuPopup
        align="end"
        sideOffset={6}
        data-model-picker-option-menu
        {...composerFloatingLayerProps}
      >
        <MenuRadioGroup
          value={value}
          onValueChange={(next: string) =>
            props.onPick(next as "starred" | "all" | ProviderInstanceId)
          }
        >
          {props.hasStarred ? (
            <MenuRadioItem value="starred" closeOnClick>
              <span className="flex items-center gap-2">
                <StarIcon className="size-4 fill-current text-muted-foreground" />
                <span className="flex-1">{gt`Starred`}</span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ) : null}
          <MenuRadioItem value="all" closeOnClick>
            <span className="flex items-center gap-2">
              <ListFilterIcon className="size-4 text-muted-foreground" />
              <span className="flex-1">{gt`All providers`}</span>
              <MenuRadioItemIndicator />
            </span>
          </MenuRadioItem>
          <MenuSeparator />
          {props.entries.map((entry) => (
            <MenuRadioItem key={entry.instanceId} value={entry.instanceId} closeOnClick>
              <span className="flex items-center gap-2">
                <ProviderInstanceIcon
                  driverKind={entry.driverKind}
                  displayName={entry.displayName}
                  accentColor={entry.accentColor}
                  acpRegistryAgentId={entry.acpRegistryAgentId}
                  acpRegistryIconUrl={entry.acpRegistryIconUrl}
                  showBadge={props.badgedInstanceIds.has(entry.instanceId)}
                  className="size-4"
                  iconClassName="size-4"
                  indicatorBackground="var(--popover)"
                  badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
                />
                <span className="flex-1 truncate">{entry.displayName}</span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

const AggregatedModelRow = memo(function AggregatedModelRow(props: {
  index: number;
  rowKey: string;
  model: AggregatedModel;
  route: ModelPickerItem;
  starred: boolean;
  starOnHover: boolean;
  selected: boolean;
  jumpLabel: string | null;
  showRoutes: boolean;
  badgedInstanceIds: ReadonlySet<ProviderInstanceId>;
  disabledReason: string | null;
  onToggleStar: () => void;
  onPickRoute: (route: ModelPickerItem) => void;
}) {
  const gt = useGT();
  const { model, route } = props;
  const primary = model.routes[0]!;
  const multiRoute = props.showRoutes && model.routes.length > 1;
  const row = (
    <ComboboxItem
      hideIndicator
      selectedFill={false}
      index={props.index}
      value={props.rowKey}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {/* The model's own brand; the provider it runs on sits on the right. */}
      {routeIcon(primary, false)}
      <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <div className="min-w-0 truncate text-sm font-normal leading-snug">
          {model.name}
          <span className="sr-only">, {route.instanceDisplayName}</span>
        </div>
        {props.selected ? <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
        {route.badge === "new" ? (
          <span className="shrink-0 text-update-foreground text-xs">
            {gt({ context: "badge on a newly added model" })`New`}
          </span>
        ) : null}
        {route.isUnavailable ? (
          <span className="shrink-0 text-muted-foreground text-xs">
            {gt({ context: "badge on a model that cannot be selected" })`Unavailable`}
          </span>
        ) : null}
      </div>
      <div className="flex min-h-6 shrink-0 items-center gap-1">
        {props.jumpLabel ? (
          <Kbd aria-hidden>{props.jumpLabel}</Kbd>
        ) : (
          <>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              onClick={(event) => {
                event.stopPropagation();
                props.onToggleStar();
              }}
              onKeyDown={(event) => event.stopPropagation()}
              disabled={Boolean(props.disabledReason)}
              aria-label={props.starred ? gt`Remove from favorites` : gt`Add to favorites`}
            >
              <StarIcon
                className={cn(
                  "size-3.5 sm:size-3",
                  props.starred && "fill-current text-warning",
                  (!props.starred || props.starOnHover) &&
                    "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              />
            </Button>
            {multiRoute ? (
              <RouteMenu
                model={model}
                route={route}
                badgedInstanceIds={props.badgedInstanceIds}
                onPick={props.onPickRoute}
              />
            ) : null}
          </>
        )}
      </div>
    </ComboboxItem>
  );
  if (!props.disabledReason) return row;
  return (
    <SharedTooltipTrigger render={row} label={props.disabledReason} side="left" align="center" />
  );
});

function RouteMenu(props: {
  model: AggregatedModel;
  route: ModelPickerItem;
  badgedInstanceIds: ReadonlySet<ProviderInstanceId>;
  onPick: (route: ModelPickerItem) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Menu open={open} onOpenChange={setOpen} modal={false}>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label={gt`Provider: ${{ provider: props.route.instanceDisplayName }}`}
            className="flex h-6 max-w-28 cursor-pointer items-center gap-0.5 rounded-sm ps-1.5 pe-1 text-muted-foreground text-xs outline-none hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-foreground/[0.09] data-popup-open:text-foreground"
            // Inside a combobox row the trigger's own press handling never fires, so open here.
            onClick={(event) => {
              event.stopPropagation();
              setOpen(true);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter" || event.key === " " || event.key === "ArrowRight") {
                event.preventDefault();
                setOpen(true);
              }
            }}
          />
        }
      >
        <span className="truncate">{shortRouteLabel(props.route)}</span>
        <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0" />
      </MenuTrigger>
      <MenuPopup
        side="right"
        align="start"
        sideOffset={6}
        collisionAvoidance={{ fallbackAxisSide: "end" }}
        data-model-picker-option-menu
        {...composerFloatingLayerProps}
        // React bubbles portal events to the row, which would pick the row's current provider.
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <MenuRadioGroup
          aria-label={gt`Provider`}
          value={props.route.instanceId}
          onValueChange={(next: string) => {
            const picked = props.model.routes.find((route) => route.instanceId === next);
            if (picked) props.onPick(picked);
          }}
        >
          {props.model.routes.map((route) => (
            <MenuRadioItem key={route.instanceId} value={route.instanceId} closeOnClick>
              <span className="flex items-center gap-2">
                {routeIcon(route, props.badgedInstanceIds.has(route.instanceId))}
                <span className="flex-1 truncate">{route.instanceDisplayName}</span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
