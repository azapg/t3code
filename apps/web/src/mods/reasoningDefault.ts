import type { ModelCapabilities, ProviderOptionSelection } from "@t3tools/contracts";
import { isReasoningSelect } from "@t3tools/client-runtime/model-traits";

/**
 * Mod: every model starts at High reasoning instead of its provider's default.
 *
 * Applied where the composer resolves a model's option selections, so the picker shows High and
 * the send path dispatches it explicitly. A level the user picked always wins. Models without a
 * "high" stop keep their own default.
 */
const PREFERRED_REASONING_LEVEL = "high";

export function withPreferredReasoningDefault(
  caps: ModelCapabilities,
  selections: ReadonlyArray<ProviderOptionSelection> | undefined,
): ReadonlyArray<ProviderOptionSelection> | undefined {
  const descriptor = caps.optionDescriptors?.find(isReasoningSelect);
  if (!descriptor || descriptor.type !== "select") return selections;
  if (selections?.some((selection) => selection.id === descriptor.id)) return selections;
  const preferred = descriptor.options.find(
    (option) =>
      option.id.toLowerCase() === PREFERRED_REASONING_LEVEL ||
      option.label.toLowerCase() === PREFERRED_REASONING_LEVEL,
  );
  if (!preferred) return selections;
  return [...(selections ?? []), { id: descriptor.id, value: preferred.id }];
}
