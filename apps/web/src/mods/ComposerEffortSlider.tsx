import { selectableProviderOptionChoices } from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { Switch } from "../components/ui/switch";
import { ComposerControl, type ComposerControlSize } from "../components/chat/ComposerControl";
import {
  columnControls,
  moveBetweenRows,
  OptionMenuRow,
  OptionSwitchRow,
} from "../components/chat/ComposerModelEffort";
import { useComposerMenuProps } from "../components/chat/composerEventScope";
import { type TraitsSelectionInput, useTraitsSelection } from "../components/chat/TraitsPicker";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;
type TraitsSelection = ReturnType<typeof useTraitsSelection>;

/**
 * Mod: reasoning lives in its own small popover next to the model trigger, as a stepped slider,
 * so the model picker stays a plain list. Opens from the effort label and `composer.effort`.
 */
export function ComposerEffortSlider(props: {
  traits: TraitsSelectionInput | null;
  /** The effort word or glyph the trigger shows. */
  label: ReactNode;
  detail: string | null;
  modelLabel: string;
  size: ComposerControlSize;
  disabled?: boolean;
  className?: string;
}) {
  const gt = useGT();
  const menuProps = useComposerMenuProps();
  const [open, setOpen] = useState(false);
  const popupRef = useRef<HTMLDivElement | null>(null);
  if (!props.traits || !props.label) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ComposerControl
            size={props.size}
            disabled={props.disabled}
            data-composer-shortcut="composer.effort"
            aria-label={props.detail ?? gt`Reasoning`}
            className={cn(
              "group/model-trigger shrink-0 whitespace-nowrap data-popup-open:bg-accent data-popup-open:text-foreground",
              props.className,
            )}
          />
        }
      >
        {props.label}
      </PopoverTrigger>
      <PopoverPopup
        {...menuProps}
        ref={popupRef}
        side="top"
        align="end"
        padding="none"
        className="before:hidden"
        initialFocus={() =>
          popupRef.current?.querySelector<HTMLElement>("[data-effort-slider]") ?? true
        }
      >
        <EffortSliderPanel traits={props.traits} modelLabel={props.modelLabel} />
      </PopoverPopup>
    </Popover>
  );
}

function EffortSliderPanel(props: { traits: TraitsSelectionInput; modelLabel: string }) {
  const gt = useGT();
  const traits = useTraitsSelection(props.traits);
  const { effort, others: columnOthers } = columnControls(
    traits.selectDescriptors,
    traits.booleanDescriptors,
  );
  // Ultracode is a reasoning workflow, so it sits here rather than in the picker's footer.
  const ultracode = traits.booleanDescriptors.find((descriptor) => descriptor.id === "ultracode");
  const others = ultracode
    ? [...columnOthers, { kind: "boolean" as const, descriptor: ultracode }]
    : columnOthers;
  return (
    <div className="flex w-72 flex-col gap-2 p-3" data-model-picker-effort>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{effort?.descriptor.label ?? gt`Reasoning`}</span>
        <span className="ms-auto min-w-0 truncate text-muted-foreground text-xs">
          {props.modelLabel}
        </span>
      </div>
      {effort?.kind === "select" ? (
        <StepSlider descriptor={effort.descriptor} traits={traits} />
      ) : effort?.kind === "boolean" ? (
        <label className="flex h-8 items-center justify-between gap-2 px-1 text-sm">
          {effort.descriptor.label}
          <Switch
            size="sm"
            checked={effort.descriptor.currentValue === true}
            onCheckedChange={(next) => traits.changeBoolean(effort.descriptor.id, next)}
            data-effort-slider
          />
        </label>
      ) : (
        <div className="px-1 text-muted-foreground text-sm">{gt`No effort levels`}</div>
      )}
      {others.length > 0 ? (
        <div
          className="-mx-1 flex flex-col gap-0.5 border-t border-border/70 pt-1.5"
          onKeyDownCapture={moveBetweenRows}
        >
          {others.map((control, index) =>
            control.kind === "boolean" ? (
              <OptionSwitchRow
                key={control.descriptor.id}
                descriptor={control.descriptor}
                traits={traits}
                tabStop={index === 0}
              />
            ) : (
              <OptionMenuRow
                key={control.descriptor.id}
                descriptor={control.descriptor}
                traits={traits}
                tabStop={index === 0}
              />
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

const STOP_SIZE = 26;

function StepSlider(props: { descriptor: SelectDescriptor; traits: TraitsSelection }) {
  const { descriptor, traits } = props;
  const choices = selectableProviderOptionChoices(descriptor);
  const value = traits.selectValue(descriptor);
  const found = choices.findIndex((choice) => choice.id === value);
  const index = found < 0 ? 0 : found;
  const trackRef = useRef<HTMLDivElement>(null);
  const locked =
    descriptor.id === traits.primarySelectDescriptor?.id && traits.ultrathinkInBodyText;

  const pick = (next: number) => {
    const clamped = Math.max(0, Math.min(choices.length - 1, next));
    const choice = choices[clamped];
    if (!choice || clamped === index || locked) return;
    traits.changeSelect(descriptor, choice.id);
  };
  const indexAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || choices.length < 2) return 0;
    const usable = rect.width - STOP_SIZE;
    const ratio = (clientX - rect.left - STOP_SIZE / 2) / usable;
    return Math.round(Math.max(0, Math.min(1, ratio)) * (choices.length - 1));
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pick(indexAt(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    pick(indexAt(event.clientX));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -1
          : 0;
    if (event.key === "Home") pick(0);
    else if (event.key === "End") pick(choices.length - 1);
    else if (step !== 0) pick(index + step);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const ratio = choices.length > 1 ? index / (choices.length - 1) : 1;
  const position = `calc(${STOP_SIZE / 2}px + (100% - ${STOP_SIZE}px) * ${ratio})`;
  const current = choices[index];

  return (
    <div className="flex flex-col gap-1.5">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        data-effort-slider
        aria-label={descriptor.label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, choices.length - 1)}
        aria-valuenow={index}
        aria-valuetext={current?.label}
        aria-disabled={locked || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        className={cn(
          "relative h-6.5 w-full cursor-pointer touch-none rounded-full bg-input/60 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          locked && "cursor-not-allowed opacity-64",
        )}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: `calc(${position} + ${STOP_SIZE / 2}px)` }}
        />
        {choices.map((choice, stop) => {
          const stopRatio = choices.length > 1 ? stop / (choices.length - 1) : 1;
          return (
            <span
              key={choice.id}
              aria-hidden="true"
              className={cn(
                "absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full",
                stop <= index ? "bg-primary-foreground/80" : "bg-muted-foreground/60",
              )}
              style={{
                left: `calc(${STOP_SIZE / 2}px + (100% - ${STOP_SIZE}px) * ${stopRatio})`,
              }}
            />
          );
        })}
        <span
          aria-hidden="true"
          className="absolute top-1/2 size-5.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-sm transition-[left] duration-100"
          style={{ left: position }}
        />
      </div>
      <div className="flex items-center justify-between px-1 text-muted-foreground text-xs">
        <span>{choices[0]?.label}</span>
        <span className="text-foreground">{current?.label}</span>
        <span>{choices.at(-1)?.label}</span>
      </div>
    </div>
  );
}
