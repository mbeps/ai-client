"use client";

import { useMemo } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUserModels } from "@/hooks/use-user-models";
import { groupModelsByProvider } from "@/lib/providers/group-models-by-provider";
import { cn } from "@/lib/utils";

/**
 * Represents subagent model select props.
 *
 * @author Maruf Bepary
 */
interface SubagentModelSelectProps {
  value?: string;
  onValueChange: (value: string | undefined) => void;
  disabled?: boolean;
  className?: string;
}

const INHERIT_VALUE = "__inherit__";
const INHERIT_LABEL = "Inherit Main Model (Default)";

/**
 * Native Shadcn/Radix UI Select component for choosing worker subagent models.
 * Replaces Combobox inside Dialogs to avoid modal focus trap and overlay conflicts.
 *
 * @author Maruf Bepary
 */
export function SubagentModelSelect({
  value,
  onValueChange,
  disabled = false,
  className,
}: SubagentModelSelectProps) {
  const { models, isLoading } = useUserModels("chat");

  const selectedValue = useMemo(() => {
    if (!value || value === INHERIT_VALUE) {
      return INHERIT_VALUE;
    }
    const match = models.find((m) => m.id === value || m.modelId === value);
    return match ? match.modelId : INHERIT_VALUE;
  }, [models, value]);

  const groupedModels = useMemo(() => groupModelsByProvider(models), [models]);

  return (
    <Select
      value={selectedValue}
      onValueChange={(val) => {
        if (!val || val === INHERIT_VALUE) {
          onValueChange(undefined);
        } else {
          onValueChange(val);
        }
      }}
      disabled={disabled || isLoading}
    >
      <SelectTrigger
        aria-label="Select worker subagent model"
        className={cn("h-9 w-full text-xs", className)}
      >
        <SelectValue
          placeholder={isLoading ? "Loading models..." : INHERIT_LABEL}
        />
      </SelectTrigger>

      <SelectContent>
        <SelectItem
          value={INHERIT_VALUE}
          className="text-xs font-medium text-purple-600 dark:text-purple-400"
        >
          {INHERIT_LABEL}
        </SelectItem>

        {groupedModels.map((group) => (
          <SelectGroup key={group.provider}>
            <SelectLabel className="text-muted-foreground/70 text-[10px] font-semibold tracking-wider capitalize">
              {group.provider}
            </SelectLabel>
            {group.items.map((model) => (
              <SelectItem
                key={model.id}
                value={model.modelId}
                className="text-xs"
              >
                {model.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
