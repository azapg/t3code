import {
  DEFAULT_CLIENT_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { ProviderModelPicker } from "./ProviderModelPicker";

it("scrolls the model list after switching from favorites to all models", async () => {
  const instanceId = ProviderInstanceId.make("codex");
  const models = Array.from({ length: 40 }, (_, index) => ({
    slug: `scroll-model-${index}`,
    name: `Scroll model ${index}`,
    isCustom: false,
    capabilities: {},
  }));
  const entries = deriveProviderInstanceEntries([
    {
      instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models,
      slashCommands: [],
      skills: [],
    },
  ]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    favorites: [{ provider: instanceId, model: "scroll-model-0" }],
  });
  const prefsKey = "t3code:mod:minimal-model-picker:v1";
  const previousPrefs = localStorage.getItem(prefsKey);
  localStorage.removeItem(prefsKey);
  using _settings = {
    [Symbol.dispose]() {
      __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
      if (previousPrefs === null) localStorage.removeItem(prefsKey);
      else localStorage.setItem(prefsKey, previousPrefs);
    },
  };

  await using screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={instanceId}
      model="scroll-model-0"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={new Map([[instanceId, models]])}
      triggerAriaLabel="Choose model"
      onInstanceModelChange={() => {}}
    />,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  const favorites = page.getByRole("button", { name: "Starred models only" });
  await expect.element(favorites).toHaveAttribute("aria-pressed", "true");
  await favorites.click();
  const scroller = page
    .getByRole("listbox")
    .element()
    .querySelector<HTMLElement>(".scrollbar-gutter-stable")!;
  const search = page.getByPlaceholder("Search models...").element();
  await vi.waitFor(() => {
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(scroller.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      search.closest("[data-model-picker-content]")!.getBoundingClientRect().bottom + 1,
    );
  });

  scroller.scrollTop = scroller.scrollHeight;
  await vi.waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
  await expect.element(page.getByRole("option", { name: /Scroll model 39/ })).toBeVisible();
});

it("merges the same model from both providers and selects the chosen provider", async () => {
  const entries = deriveProviderInstanceEntries(
    ["C1", "C2"].map((displayName) => ({
      instanceId: ProviderInstanceId.make(displayName.toLowerCase()),
      driver: ProviderDriverKind.make("codex"),
      displayName,
      enabled: true,
      installed: true,
      version: null,
      status: "ready" as const,
      auth: { status: "authenticated" as const },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [{ slug: "sol", name: "Sol", isCustom: false, capabilities: {} }],
      slashCommands: [],
      skills: [],
    })),
  );
  const onInstanceModelChange = vi.fn();
  await using screen = await render(
    <ProviderModelPicker
      environmentId={null}
      activeInstanceId={entries[0]!.instanceId}
      model="sol"
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={new Map(entries.map((entry) => [entry.instanceId, entry.models]))}
      triggerAriaLabel="Choose model"
      onInstanceModelChange={onInstanceModelChange}
    />,
  );
  await screen.getByRole("button", { name: "Choose model" }).click();
  const sol = page.getByRole("option", { name: /Sol/ });
  await expect.element(sol).toBeVisible();
  await sol.getByRole("button", { name: "Provider: C1" }).click();
  await page.getByRole("menuitemradio", { name: "C2" }).click();
  expect(onInstanceModelChange).toHaveBeenCalledExactlyOnceWith(entries[1]!.instanceId, "sol");
});
