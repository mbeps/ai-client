"use client";

import { Info } from "lucide-react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Represents a selectable model entry in a default model picker row.
 *
 * @author Maruf Bepary
 */
export type ModelItem = {
  id: string;
  label: string;
  providerName: string;
};

/**
 * Props for a single default model selector row.
 *
 * @author Maruf Bepary
 */
export type ModelSelectRowProps = {
  title: string;
  description: string;
  items: ModelItem[];
  value: ModelItem | null;
  placeholder: string;
  emptyText: string;
  disabled: boolean;
  onSelect: (item: ModelItem) => void;
};

/**
 * Reusable row containing a labelled combobox selector and tooltip description for a model default.
 *
 * @author Maruf Bepary
 */
export function ModelSelectRow({
  title,
  description,
  items,
  value,
  placeholder,
  emptyText,
  disabled,
  onSelect,
}: ModelSelectRowProps) {
  return (
    <div
      data-slot="default-model-row"
      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">{title}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`${title} description`}
              className="text-muted-foreground hover:text-foreground inline-flex items-center"
            >
              <Info className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">{description}</TooltipContent>
        </Tooltip>
      </div>
      <div className="w-full sm:w-72 sm:shrink-0">
        <Combobox
          items={items}
          value={value}
          onValueChange={(nextValue) => {
            if (nextValue) {
              onSelect(nextValue as ModelItem);
            }
          }}
          itemToStringValue={(item) => (item as ModelItem | null)?.label ?? ""}
          disabled={disabled}
        >
          <ComboboxInput
            placeholder={placeholder}
            showClear={false}
            className="w-full"
          />
          <ComboboxContent className="w-90 max-w-full">
            <ComboboxEmpty>{emptyText}</ComboboxEmpty>
            <ComboboxList>
              {(item) => {
                const model = item as ModelItem;
                return (
                  <ComboboxItem value={item} key={model.id}>
                    <div className="flex flex-col">
                      <span>{model.label}</span>
                      <span className="text-muted-foreground text-xs">
                        {model.providerName}
                      </span>
                    </div>
                  </ComboboxItem>
                );
              }}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>
    </div>
  );
}
