"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Option item rendered by {@link SelectionModeCards}.
 */
export interface SelectionModeOption<T extends string> {
  value: T;
  title: string;
  description: string;
  icon: LucideIcon;
}

/**
 * Props for {@link SelectionModeCards}.
 */
export interface SelectionModeCardsProps<T extends string> {
  options: readonly SelectionModeOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

/**
 * Accessible 3-column radio-card selector built with native `<button>` elements.
 */
export function SelectionModeCards<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: SelectionModeCardsProps<T>) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {options.map((option) => {
        const Icon = option.icon;
        const isSelected = value === option.value;

        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={isSelected}
            onClick={() => onChange(option.value)}
            className={cn(
              "group bg-card hover:bg-accent/40 focus-visible:ring-ring relative flex cursor-pointer flex-col justify-between rounded-lg border p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60",
              isSelected
                ? "border-primary bg-primary/5 shadow-xs"
                : "border-border",
            )}
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                    isSelected
                      ? "border-primary/20 bg-primary/10 text-primary"
                      : "border-border bg-muted/50 text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span className="text-sm leading-tight font-medium">
                  {option.title}
                </span>
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed">
                {option.description}
              </p>
            </div>

            <div className="mt-3 flex items-center justify-end">
              <div
                className={cn(
                  "h-2 w-2 rounded-full",
                  isSelected ? "bg-primary" : "bg-transparent",
                )}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}
