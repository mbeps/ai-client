"use client";

import { Ban, Globe, Plus, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { PromptPicker } from "@/components/chat/prompt-picker";
import { PromptCard } from "@/components/prompt/prompt-card";
import {
  SelectionModeCards,
  type SelectionModeOption,
} from "@/components/shared/selection-mode-cards";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useAppStore } from "@/lib/store/use-app-store";

type PromptMode = "all" | "none" | "specific";

/** Entity kinds that own prompt shortcuts and a global-prompt access mode. */
type PromptOwnerKind = "agent" | "project";

interface PromptOwnerCopy {
  /** Query-string key carrying the owner id into the new-prompt form. */
  newPromptParam: "agentId" | "projectId";
  modeDescription: string;
  modeOptions: SelectionModeOption<PromptMode>[];
  shortcutsTitle: string;
  shortcutsDescription: string;
  emptyText: string;
  /** Optional heading shown above the picker when mode is "specific". */
  pickerHeading?: { title: string; description: string };
}

const PROMPT_OWNER_COPY: Record<PromptOwnerKind, PromptOwnerCopy> = {
  agent: {
    newPromptParam: "agentId",
    modeDescription:
      "Control which global slash-command shortcuts are accessible in chats with this agent.",
    modeOptions: [
      {
        value: "all",
        title: "All Global Prompts (Default)",
        description:
          "All global prompt shortcuts are accessible inside chats with this agent.",
        icon: Globe,
      },
      {
        value: "none",
        title: "Agent Prompts Only",
        description:
          "Exclude all global prompts. Only shortcuts created specifically for this agent are accessible.",
        icon: Ban,
      },
      {
        value: "specific",
        title: "Specific Global Prompts",
        description:
          "Allow only explicitly selected global prompts in addition to this agent's shortcuts.",
        icon: SlidersHorizontal,
      },
    ],
    shortcutsTitle: "Agent Shortcuts",
    shortcutsDescription: "Prompts created exclusively for this agent.",
    emptyText: "No agent-specific shortcuts yet.",
  },
  project: {
    newPromptParam: "projectId",
    modeDescription:
      "Control which global slash-command shortcuts are accessible in chats under this project.",
    modeOptions: [
      {
        value: "all",
        title: "All Global Prompts (Default)",
        description:
          "All global prompt shortcuts are accessible inside this project's chats.",
        icon: Globe,
      },
      {
        value: "none",
        title: "Project Prompts Only",
        description:
          "Exclude all global prompts. Only shortcuts created specifically for this project are accessible.",
        icon: Ban,
      },
      {
        value: "specific",
        title: "Specific Global Prompts",
        description:
          "Allow only explicitly selected global prompts in addition to this project's shortcuts.",
        icon: SlidersHorizontal,
      },
    ],
    shortcutsTitle: "Project Shortcuts",
    shortcutsDescription: "Prompts created exclusively for this project.",
    emptyText:
      "No project-specific shortcuts yet. Create one to define a shortcut accessible only in this project.",
    pickerHeading: {
      title: "Select Allowed Global Prompts",
      description:
        "Only the checked global prompts will be available in this project.",
    },
  },
};

export interface PromptShortcutsSectionProps {
  kind: PromptOwnerKind;
  /** Owner id; omitted while creating, which hides the owner's shortcut list. */
  ownerId?: string;
  promptMode?: PromptMode;
  onPromptModeChange?: (mode: PromptMode) => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  /** Read-only view: locks the mode cards and hides the owner's shortcut list. */
  disabled?: boolean;
}

/**
 * Global-prompt access controls plus the owner's own prompt shortcuts, shared
 * by the agent and project prompt tabs.
 */
export function PromptShortcutsSection({
  kind,
  ownerId,
  promptMode = "all",
  onPromptModeChange,
  selectedPromptIds = new Set(),
  onTogglePromptId,
  onSelectPromptIds,
  disabled = false,
}: PromptShortcutsSectionProps) {
  const copy = PROMPT_OWNER_COPY[kind];
  const prompts = useAppStore((state) => state.prompts);

  const globalPrompts = useMemo(
    () =>
      prompts.filter(
        (p) => !p.projectIds?.length && !(p.agentIds ?? []).length,
      ),
    [prompts],
  );

  const ownerShortcuts = useMemo(() => {
    if (!ownerId) return [];
    const idsKey = kind === "agent" ? "agentIds" : "projectIds";
    return prompts.filter((p) => p[idsKey]?.includes(ownerId));
  }, [prompts, kind, ownerId]);

  const picker = (
    <div className="bg-card flex max-h-[400px] flex-col overflow-hidden rounded-md border p-4">
      <PromptPicker
        prompts={globalPrompts}
        selectedPromptIds={selectedPromptIds}
        onTogglePrompt={(item) => onTogglePromptId?.(item.id)}
        onSelectAll={(items) =>
          onSelectPromptIds?.(new Set(items.map((i) => i.id)))
        }
        onClearAll={() => onSelectPromptIds?.(new Set())}
        maxHeight="320px"
      />
    </div>
  );

  return (
    <>
      {onPromptModeChange && (
        <div className="space-y-4 border-t pt-6">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">Global Prompt Shortcuts</h3>
            <p className="text-muted-foreground text-sm">
              {copy.modeDescription}
            </p>
          </div>

          <SelectionModeCards
            options={copy.modeOptions}
            value={promptMode}
            onChange={onPromptModeChange}
            disabled={disabled}
          />

          {promptMode === "specific" &&
            (copy.pickerHeading ? (
              <div className="space-y-3 pt-2">
                <div className="space-y-0.5">
                  <h4 className="text-sm font-medium">
                    {copy.pickerHeading.title}
                  </h4>
                  <p className="text-muted-foreground text-xs">
                    {copy.pickerHeading.description}
                  </p>
                </div>
                {picker}
              </div>
            ) : (
              picker
            ))}
        </div>
      )}

      {ownerId && !disabled && (
        <div className="space-y-4 border-t pt-6">
          <div className="flex items-center justify-between max-md:flex-col max-md:items-start max-md:gap-4">
            <div className="space-y-0.5">
              <h3 className="text-lg font-semibold">{copy.shortcutsTitle}</h3>
              <p className="text-muted-foreground text-sm">
                {copy.shortcutsDescription}
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link
                href={`${ROUTES.SETTINGS.PROMPTS.new}?${copy.newPromptParam}=${ownerId}`}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                New Shortcut
              </Link>
            </Button>
          </div>

          {ownerShortcuts.length === 0 ? (
            <div className="bg-muted/20 rounded-lg border border-dashed p-6 text-center">
              <p className="text-muted-foreground text-xs">{copy.emptyText}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ownerShortcuts.map((p) => (
                <PromptCard key={p.id} prompt={p} />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
