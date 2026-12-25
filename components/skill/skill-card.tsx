"use client";

import { Files } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { deleteSkill } from "@/actions/skills/delete-skill";
import { toggleSkillEnabled } from "@/actions/skills/toggle-skill";
import { EntityCardActions } from "@/components/shared/entity-card-actions";
import { formatEntityScopeLabel } from "@/components/shared/format-entity-scope-label";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Skill } from "@/types/skill/skill";

/**
 * Represents skill card props.
 *
 * @author Maruf Bepary
 */
interface SkillCardProps {
  skill: Skill;
}

/**
 * Card displaying Agent Skill summary, toggle switch, and delete action.
 * The top section uses Next.js Link for navigation; the bottom section houses metadata badges and actions.
 *
 * @author Maruf Bepary
 */
export function SkillCard({ skill }: SkillCardProps) {
  const loadSkills = useAppStore((state) => state.loadSkills);
  const projects = useAppStore((state) => state.projects);
  const agents = useAppStore((state) => state.agents);
  const [isToggling, setIsToggling] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const detailUrl = ROUTES.SETTINGS.SKILLS.detail(skill.id);
  const scopeLabel = formatEntityScopeLabel(skill, projects, agents);
  const isOwner = !skill.access || skill.access.role === "owner";

  const handleToggle = async (checked: boolean) => {
    setIsToggling(true);
    try {
      const res = await toggleSkillEnabled(skill.id, checked);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to update skill");
        return;
      }
      await loadSkills();
      toast.success(checked ? "Skill enabled" : "Skill disabled");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update skill",
      );
    } finally {
      setIsToggling(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await deleteSkill(skill.id);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete skill");
        return;
      }
      await loadSkills();
      toast.success("Skill deleted");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete skill",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Card className="hover:bg-muted/30 flex h-full min-h-[110px] flex-col justify-between p-4 transition-colors">
      <Link
        href={detailUrl}
        className="group block flex-1 space-y-1.5 focus-visible:outline-none"
      >
        <div className="flex items-center gap-1.5">
          <h3 className="text-foreground group-hover:text-primary truncate text-sm leading-tight font-semibold transition-colors">
            {skill.displayName || skill.name}
          </h3>
        </div>
        {skill.description && (
          <p className="text-muted-foreground line-clamp-2 text-xs leading-relaxed">
            {skill.description}
          </p>
        )}
      </Link>

      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge
            variant="secondary"
            className="bg-muted max-w-full py-0 font-mono text-[10px]"
            title={`/${skill.name}`}
          >
            <span className="truncate">/{skill.name}</span>
          </Badge>
          <Badge
            variant="outline"
            className="max-w-full py-0 text-[10px]"
            title={scopeLabel}
          >
            <span className="truncate">{scopeLabel}</span>
          </Badge>
          <SharedByBadge access={skill.access} />
          {skill.files && skill.files.length > 0 && (
            <Badge
              variant="outline"
              className="flex items-center gap-1 py-0 text-[10px]"
            >
              <Files className="h-3 w-3" />
              {skill.files.length} {skill.files.length === 1 ? "file" : "files"}
            </Badge>
          )}
        </div>

        <div
          role="group"
          className="flex shrink-0 items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {isOwner && (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center">
                  <Switch
                    checked={skill.enabled}
                    onCheckedChange={handleToggle}
                    disabled={isToggling}
                    aria-label="Toggle skill"
                  />
                </div>
              </TooltipTrigger>
              <TooltipContent>
                {skill.enabled ? "Disable skill" : "Enable skill"}
              </TooltipContent>
            </Tooltip>
          )}

          <EntityCardActions
            detailUrl={detailUrl}
            openLabel="Open skill"
            deleteLabel="Delete skill"
            confirmTitle="Delete Skill"
            confirmDescription={`Are you sure you want to delete "${
              skill.displayName || skill.name
            }"? This action cannot be undone.`}
            onConfirmDelete={handleDelete}
            isDeleting={isDeleting}
            hideDelete={!isOwner}
          />
        </div>
      </div>
    </Card>
  );
}
