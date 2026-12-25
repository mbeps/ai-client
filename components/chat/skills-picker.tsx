"use client";

import { BrainCircuit, CheckSquare, Search, Square } from "lucide-react";
import { useMemo, useState } from "react";
import { PickerDialog } from "@/components/chat/picker-dialog";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import type { Skill } from "@/types/skill/skill";

/**
 * Represents skills picker props.
 *
 * @author Maruf Bepary
 */
interface SkillsPickerProps {
  skills: Skill[];
  selectedIds: Set<string>;
  onToggleSkill: (id: string) => void;
  onSelectSkills?: (skills: Set<string>) => void;
  className?: string;
  maxHeight?: string;
  disabled?: boolean;
}

/**
 * Picker list for selecting Agent Skills.
 *
 * @author Maruf Bepary
 */
export function SkillsPicker({
  skills,
  selectedIds,
  onToggleSkill,
  onSelectSkills,
  className,
  maxHeight = "350px",
  disabled = false,
}: SkillsPickerProps) {
  const [search, setSearch] = useState("");

  const enabledSkills = useMemo(
    () => skills.filter((s) => s.enabled),
    [skills],
  );

  const filteredSkills = useMemo(
    () =>
      enabledSkills.filter(
        (s) =>
          s.name.toLowerCase().includes(search.toLowerCase()) ||
          s.displayName.toLowerCase().includes(search.toLowerCase()) ||
          s.description.toLowerCase().includes(search.toLowerCase()),
      ),
    [enabledSkills, search],
  );

  const isAllSelected =
    filteredSkills.length > 0 &&
    filteredSkills.every(
      (s) => selectedIds.has(s.id) || selectedIds.has(s.name),
    );

  const handleToggleAll = () => {
    if (onSelectSkills) {
      if (isAllSelected) {
        const next = new Set(selectedIds);
        filteredSkills.forEach((s) => {
          next.delete(s.id);
          next.delete(s.name);
        });
        onSelectSkills(next);
      } else {
        const next = new Set(selectedIds);
        filteredSkills.forEach((s) => {
          next.add(s.id);
        });
        onSelectSkills(next);
      }
    } else {
      if (isAllSelected) {
        filteredSkills.forEach((s) => {
          if (selectedIds.has(s.id) || selectedIds.has(s.name)) {
            onToggleSkill(s.id);
          }
        });
      } else {
        filteredSkills.forEach((s) => {
          if (!selectedIds.has(s.id) && !selectedIds.has(s.name)) {
            onToggleSkill(s.id);
          }
        });
      }
    }
  };

  const selectedCount = useMemo(() => {
    return filteredSkills.filter(
      (s) => selectedIds.has(s.id) || selectedIds.has(s.name),
    ).length;
  }, [filteredSkills, selectedIds]);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-3", className)}>
      <div className="relative shrink-0">
        <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
        <Input
          placeholder="Search skills..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={disabled}
          className="pl-9"
        />
      </div>

      <div className="text-muted-foreground flex shrink-0 items-center justify-between px-0.5 text-xs">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs font-medium"
          onClick={handleToggleAll}
          disabled={disabled || filteredSkills.length === 0}
        >
          {isAllSelected ? (
            <Square className="h-3.5 w-3.5" />
          ) : (
            <CheckSquare className="h-3.5 w-3.5" />
          )}
          <span>{isAllSelected ? "Deselect All" : "Select All"}</span>
        </Button>
        <span>
          {selectedCount > 0
            ? `${selectedCount}/${filteredSkills.length} selected ${filteredSkills.length === 1 ? "skill" : "skills"}`
            : `${filteredSkills.length} ${filteredSkills.length === 1 ? "skill" : "skills"} available`}
        </span>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1"
        style={maxHeight ? { maxHeight } : undefined}
      >
        <div className="space-y-2">
          {filteredSkills.length === 0 ? (
            <div className="text-muted-foreground py-8 text-center text-sm">
              No skills found.
            </div>
          ) : (
            filteredSkills.map((s) => {
              const isSelected =
                selectedIds.has(s.id) || selectedIds.has(s.name);

              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={disabled ? -1 : 0}
                  aria-disabled={disabled || undefined}
                  className={cn(
                    "group bg-card flex items-start gap-3 rounded-lg border p-3 transition-colors",
                    disabled
                      ? "cursor-not-allowed opacity-60"
                      : "hover:bg-accent/50 cursor-pointer",
                    isSelected && "border-primary bg-primary/5",
                  )}
                  onClick={() => {
                    if (!disabled) onToggleSkill(s.id);
                  }}
                  onKeyDown={(e) => {
                    if (disabled || (e.key !== "Enter" && e.key !== " ")) {
                      return;
                    }
                    if (
                      e.target !== e.currentTarget &&
                      (e.target as HTMLElement).closest(
                        "button, [role='checkbox']",
                      )
                    ) {
                      return;
                    }
                    e.preventDefault();
                    onToggleSkill(s.id);
                  }}
                >
                  <div className="pt-0.5">
                    <Checkbox
                      checked={isSelected}
                      disabled={disabled}
                      onCheckedChange={() => {
                        if (!disabled) onToggleSkill(s.id);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm leading-none font-medium">
                        {s.displayName || s.name}
                      </span>
                      <Badge
                        variant="secondary"
                        className="bg-muted text-muted-foreground h-4 shrink-0 px-1 py-0 text-[10px]"
                      >
                        /{s.name}
                      </Badge>
                    </div>
                    {s.access && <SharedByBadge access={s.access} />}
                    {s.description && (
                      <p className="text-muted-foreground line-clamp-2 text-xs">
                        {s.description}
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Represents skills picker dialog props.
 *
 * @author Maruf Bepary
 */
interface SkillsPickerDialogProps {
  skills: Skill[];
  selectedSkills: Set<string>;
  onToggleSkill: (id: string) => void;
  onSelectSkills?: (skills: Set<string>) => void;
  trigger?: React.ReactNode;
}

/**
 * Dialog wrapper for SkillsPicker.
 *
 * @author Maruf Bepary
 */
export function SkillsPickerDialog({
  skills,
  selectedSkills,
  onToggleSkill,
  onSelectSkills,
  trigger,
}: SkillsPickerDialogProps) {
  return (
    <PickerDialog
      title="Select Agent Skills"
      description="Choose agent skills to enable in chat"
      trigger={
        trigger || (
          <Button>
            <BrainCircuit className="mr-2 h-4 w-4" />
            Select Skills
          </Button>
        )
      }
      isEmpty={skills.length === 0}
      emptyIcon={BrainCircuit}
      emptyTitle="No skills configured yet."
      emptyAction={{
        label: "Create or upload a skill in Settings",
        href: ROUTES.SETTINGS.SKILLS.path,
      }}
      manageAction={{
        label: "Manage Skills",
        href: ROUTES.SETTINGS.SKILLS.path,
      }}
    >
      <SkillsPicker
        skills={skills}
        selectedIds={selectedSkills}
        onToggleSkill={onToggleSkill}
        onSelectSkills={onSelectSkills}
        className="flex min-h-0 flex-1 flex-col p-4"
      />
    </PickerDialog>
  );
}
