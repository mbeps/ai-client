"use client";

import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { SubagentModelSelect } from "@/components/chat/subagent-model-select";
import { SubagentPicker } from "@/components/shared/subagent-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { useAppStore } from "@/lib/store/use-app-store";
import type { SubagentConfigDialogProps } from "@/types/components/chat/subagent-config-dialog";

/** Shared no-op toggle handler passed to read-only picker rows. */
const NOOP_TOGGLE = () => {};

/**
 * Dedicated dialog for configuring worker subagents.
 *
 * Mirrors PickerDialog sizing, scrollable body, and footer action bar
 * (Manage Agents link and Dismiss) while exposing subagent toggle,
 * worker model selection, and collapsible SubagentPicker.
 *
 * @author Maruf Bepary
 */
export function SubagentConfigDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  subagentsEnabled,
  onToggleSubagents,
  subagentModelId,
  onSubagentModelChange,
  agents: agentsProp,
  selectedSubagentIds,
  onToggleSubagentId,
  onSelectSubagentIds,
  excludeAgentId,
}: SubagentConfigDialogProps) {
  const isMobile = useIsMobile();
  const storeAgents = useAppStore((s) => s.agents);
  const rawAgents = agentsProp ?? storeAgents ?? [];
  const agents = rawAgents.length > 0 ? rawAgents : BUILT_IN_AGENTS;

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 md:max-h-[680px] md:max-w-lg"
        onOpenAutoFocus={(event) => {
          if (isMobile) {
            event.preventDefault();
            (event.target as HTMLElement).focus();
          }
        }}
      >
        <ResponsiveDialogHeader className="flex-row items-center justify-between border-b px-4 py-3.5 pr-12">
          <ResponsiveDialogTitle className="flex items-center gap-2 text-base font-semibold">
            <span>Subagents</span>
            <Badge
              variant="outline"
              className="border-purple-500/30 bg-purple-500/10 px-1.5 py-0 text-[10px] font-semibold tracking-wider text-purple-700 uppercase dark:text-purple-300"
            >
              BETA
            </Badge>
          </ResponsiveDialogTitle>
          <Switch
            checked={subagentsEnabled}
            onCheckedChange={onToggleSubagents}
            aria-label="Toggle subagents"
            aria-describedby={
              subagentsEnabled ? undefined : "subagents-off-help"
            }
          />
        </ResponsiveDialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3 pb-4">
          {!subagentsEnabled && (
            <p
              id="subagents-off-help"
              className="text-muted-foreground bg-muted/40 rounded-md border px-3 py-2 text-xs"
            >
              Off disables these controls. Linked Agent or Project workers and a
              separately selected Delegate Task can still run. Block Delegate
              Task in tool permissions to prevent delegation.
            </p>
          )}
          <div className="shrink-0 space-y-2">
            <label className="text-foreground text-xs font-medium">
              Worker Subagent Model
            </label>
            <SubagentModelSelect
              value={subagentModelId}
              onValueChange={onSubagentModelChange}
              disabled={!subagentsEnabled}
            />
          </div>

          <Separator />

          <SubagentPicker
            agents={agents}
            selectedIds={selectedSubagentIds ?? []}
            onToggle={onToggleSubagentId ?? NOOP_TOGGLE}
            onSelectIds={onSelectSubagentIds}
            excludeAgentId={excludeAgentId}
            disabled={!subagentsEnabled}
            defaultExpanded={false}
            columns={1}
          />
        </div>

        <div className="bg-muted/20 flex shrink-0 items-center justify-between border-t px-4 py-3">
          <Button
            variant="outline"
            size="sm"
            asChild
            className="text-muted-foreground hover:text-foreground h-8 gap-1.5 text-xs"
          >
            <Link href={ROUTES.AGENTS.path} onClick={() => onOpenChange(false)}>
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Manage Agents</span>
            </Link>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="gap-2 px-6"
          >
            <X className="h-4 w-4" />
            Dismiss
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
