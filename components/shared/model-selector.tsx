"use client";

import { Check, ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ModelDetailsHoverCard } from "@/components/shared/model-details-hover-card";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxFilterInput,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { useUserModels } from "@/hooks/use-user-models";
import { groupModelsByProvider } from "@/lib/providers/group-models-by-provider";
import { cn } from "@/lib/utils";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { ModelGroup } from "@/types/lib/providers/group-models-by-provider";

/**
 * Props for the ModelSelector component.
 */
interface ModelSelectorProps {
  /** Optional DOM id forwarded to the combobox trigger for label association. */
  id?: string;
  /** The value (ID) of the currently selected model. */
  value: string;
  /** Callback invoked when the selection changes. */
  onValueChange: (value: string) => void;
  /** Optional additional CSS classes for the trigger. */
  className?: string;
  /** Whether the selector is disabled. */
  disabled?: boolean;
  /** Filter model list by runtime type (chat by default). */
  type?: "chat" | "embedding" | "both";
  /** Allow clearing the selection back to empty string (for optional overrides). */
  allowClear?: boolean;
  /** Placeholder shown when no model is selected and allowClear is true. */
  placeholder?: string;
  /** Optional footer content rendered at the bottom of the model picker popover. */
  footer?: React.ReactNode;
}

/**
 * Resolves the display label for the combobox trigger across loading, empty,
 * unavailable-override, and selected states.
 */
function resolveTriggerLabel(
  selected: unknown,
  options: {
    isLoading: boolean;
    isEmpty: boolean;
    hasUnavailableOverride: boolean;
    value: string;
    placeholder?: string;
  },
): string {
  if (selected) return (selected as UserModelOption).label;
  if (options.isLoading) return "Loading models...";
  if (options.isEmpty) return "No models configured";
  if (options.hasUnavailableOverride) return `Unavailable (${options.value})`;
  return options.placeholder ?? "Select model...";
}

/**
 * A standalone, shared component for selecting AI models.
 * Decouples model selection logic from ChatInput and provides a consistent UI across the app.
 *
 * The trigger displays the selected model and is not editable. Opening it shows a
 * popup with a filter input at the top and the models grouped by provider.
 * Hovering a model reveals its context window, capabilities, and reasoning support.
 *
 * @param props - Selection state and behavior callbacks.
 * @returns A read-only combobox trigger with a searchable, provider-grouped popup.
 */
export function ModelSelector({
  id,
  value,
  onValueChange,
  className,
  disabled,
  type = "chat",
  allowClear = false,
  placeholder,
  footer,
}: ModelSelectorProps) {
  const { models, isLoading } = useUserModels(type);
  const isMobile = useIsMobile();
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    if (!isMobile) setDrawerOpen(false);
  }, [isMobile]);
  const isEmpty = !isLoading && models.length === 0;
  const [portalContainer, setPortalContainer] = useState<
    HTMLElement | undefined
  >(undefined);

  // Portal inside the nearest dialog/sheet so Radix modal focus-trap doesn't block pointer/input events.
  // Use `undefined` (not `null`) outside dialogs so Base UI's FloatingPortal falls back to document.body.
  const triggerRef = useCallback((el: HTMLElement | null) => {
    const dialog =
      (el?.closest('[role="dialog"]') as HTMLElement | null) ?? undefined;
    setPortalContainer((prev) => (prev === dialog ? prev : dialog));
  }, []);

  const selectedModel = useMemo(() => {
    const match = models.find((m) => m.id === value || m.modelId === value);
    if (match) return match;
    return allowClear ? null : (models[0] ?? null);
  }, [models, value, allowClear]);

  const hasUnavailableOverride = allowClear && Boolean(value) && !selectedModel;
  const canShowClear =
    allowClear && !disabled && (Boolean(selectedModel) || Boolean(value));

  const groupedModels = useMemo(() => groupModelsByProvider(models), [models]);

  return (
    <div
      className={cn(
        "relative flex items-center max-md:min-w-0",
        className?.includes("w-full") && "w-full",
      )}
    >
      {isMobile ? (
        <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DrawerTrigger asChild>
            <button
              id={id}
              type="button"
              aria-label="Select model"
              disabled={disabled || isLoading || isEmpty}
              className={cn(
                "border-border/60 hover:bg-muted/70 flex h-7 w-[200px] min-w-0 items-center justify-between gap-2 rounded-full border px-2 text-left text-xs disabled:cursor-not-allowed",
                allowClear && (selectedModel || value) && "pr-7",
                className,
              )}
            >
              <span className="truncate">
                {resolveTriggerLabel(selectedModel, {
                  isLoading,
                  isEmpty,
                  hasUnavailableOverride,
                  value,
                  placeholder,
                })}
              </span>
              <ChevronDown className="size-4 shrink-0 opacity-50" />
            </button>
          </DrawerTrigger>
          <DrawerContent
            aria-describedby={undefined}
            className="pb-[env(safe-area-inset-bottom)]"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.target as HTMLElement).focus();
            }}
          >
            <DrawerTitle className="sr-only">Select model</DrawerTitle>
            <Command className="min-h-0 bg-transparent">
              <CommandInput
                placeholder="Search models..."
                aria-label="Search models"
              />
              <CommandList className="max-h-[60dvh] overscroll-contain">
                <CommandEmpty>No models found.</CommandEmpty>
                {groupedModels.map((group) => (
                  <CommandGroup key={group.provider} heading={group.provider}>
                    {group.items.map((model) => (
                      <CommandItem
                        key={model.id}
                        value={`${model.label} ${model.id}`}
                        onSelect={() => {
                          onValueChange(model.modelId);
                          setDrawerOpen(false);
                        }}
                        className="min-h-11"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {model.label}
                        </span>
                        {selectedModel?.id === model.id && (
                          <Check aria-label="Selected" />
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
            {footer && <div className="shrink-0 border-t p-2.5">{footer}</div>}
          </DrawerContent>
        </Drawer>
      ) : (
        <Combobox
          items={groupedModels}
          value={selectedModel}
          onValueChange={(val) =>
            onValueChange(val ? (val as UserModelOption).modelId : "")
          }
          itemToStringValue={(m) => (m as UserModelOption).label}
          disabled={disabled || isLoading || isEmpty}
        >
          <ComboboxTrigger
            id={id}
            ref={triggerRef}
            aria-label="Select model"
            className={cn(
              "border-border/60 hover:bg-muted/70 hover:text-foreground focus-visible:ring-ring flex h-7 w-[200px] cursor-default items-center justify-between gap-2 rounded-full border px-2 text-left text-xs transition-colors focus-visible:ring-1 disabled:cursor-not-allowed max-md:min-w-0",
              allowClear && (selectedModel || value) && "pr-7",
              className,
            )}
          >
            <span
              className={cn(
                "truncate",
                (isLoading ||
                  isEmpty ||
                  (!selectedModel && allowClear && !hasUnavailableOverride)) &&
                  "text-muted-foreground",
              )}
            >
              <ComboboxValue>
                {(selected) =>
                  resolveTriggerLabel(selected, {
                    isLoading,
                    isEmpty,
                    hasUnavailableOverride,
                    value,
                    placeholder,
                  })
                }
              </ComboboxValue>
            </span>
          </ComboboxTrigger>

          <ComboboxContent
            className="flex max-h-[min(24rem,var(--available-height))] w-64 flex-col p-0 [&>[data-slot=combobox-filter]]:shrink-0"
            side="top"
            align="start"
            portalContainer={portalContainer}
          >
            <ComboboxFilterInput
              placeholder="Search models..."
              aria-label="Search models"
            />
            <ComboboxEmpty className="py-3">No models found.</ComboboxEmpty>
            <ComboboxList className="max-h-none min-h-0 flex-1">
              {(group: ModelGroup<UserModelOption>) => (
                <ComboboxGroup key={group.provider} items={group.items}>
                  <ComboboxLabel className="text-muted-foreground/70 text-[10px] font-semibold tracking-wider capitalize">
                    {group.provider}
                  </ComboboxLabel>
                  <ComboboxCollection>
                    {(model: UserModelOption) => (
                      <ComboboxItem
                        key={model.id}
                        value={model}
                        className="p-0! text-xs"
                      >
                        <ModelDetailsHoverCard model={model}>
                          <div className="flex w-full cursor-default items-center gap-2 px-2 py-1.5">
                            <span className="truncate">{model.label}</span>
                          </div>
                        </ModelDetailsHoverCard>
                      </ComboboxItem>
                    )}
                  </ComboboxCollection>
                </ComboboxGroup>
              )}
            </ComboboxList>
            {footer && <div className="shrink-0 border-t p-2.5">{footer}</div>}
          </ComboboxContent>
        </Combobox>
      )}
      {canShowClear && (
        <button
          type="button"
          aria-label="Clear model override"
          onClick={(e) => {
            e.stopPropagation();
            onValueChange("");
          }}
          className="text-muted-foreground hover:text-foreground absolute right-7 rounded-sm p-0.5 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
