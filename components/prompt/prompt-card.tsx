"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { deletePrompt } from "@/actions/prompts/delete-prompt";
import { EntityCardActions } from "@/components/shared/entity-card-actions";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Prompt } from "@/types/prompt/prompt";

/**
 * Props for the PromptCard component.
 *
 */
interface PromptCardProps {
  /** The prompt entity containing id, title, shortcut, and content for display. */
  prompt: Prompt;
}

/**
 * Card displaying prompt title, content preview, and footer with shortcut badge and action buttons.
 * The top section uses Next.js Link for navigation; the bottom section houses metadata badges and actions.
 *
 * @param props.prompt - Prompt entity with title, shortcut, and content metadata.
 */
export function PromptCard({ prompt }: PromptCardProps) {
  const loadPrompts = useAppStore((state) => state.loadPrompts);
  const projects = useAppStore((state) => state.projects);
  const agents = useAppStore((state) => state.agents);
  const [isDeleting, setIsDeleting] = useState(false);

  const detailUrl = ROUTES.SETTINGS.PROMPTS.detail(prompt.id);

  const projectCount = prompt.projectIds?.length ?? 0;
  const resolvedAgentIds = prompt.agentIds?.length
    ? prompt.agentIds
    : (prompt.assistantIds ?? []);
  const agentCount = resolvedAgentIds.length;

  let scopeLabel = "Global";
  if (projectCount > 0 && agentCount > 0) {
    scopeLabel = `${projectCount} Proj, ${agentCount} Agent`;
  } else if (projectCount === 1) {
    scopeLabel = `Project: ${projects.find((p) => p.id === prompt.projectIds[0])?.name || "Project"}`;
  } else if (projectCount > 1) {
    scopeLabel = `${projectCount} Projects`;
  } else if (agentCount === 1) {
    scopeLabel = `Agent: ${agents.find((a) => a.id === resolvedAgentIds[0])?.name || "Agent"}`;
  } else if (agentCount > 1) {
    scopeLabel = `${agentCount} Agents`;
  }

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await deletePrompt(prompt.id);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete prompt");
        return;
      }
      await loadPrompts();
      toast.success("Prompt deleted");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete prompt",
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
          <h3 className="text-foreground group-hover:text-primary truncate text-sm leading-none font-semibold transition-colors">
            {prompt.title}
          </h3>
        </div>
        {prompt.content && (
          <p className="text-muted-foreground line-clamp-2 text-xs leading-relaxed">
            {prompt.content}
          </p>
        )}
      </Link>

      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge
            variant="secondary"
            className="bg-muted py-0 font-mono text-[10px]"
          >
            {prompt.shortcut.startsWith("/")
              ? prompt.shortcut
              : `/${prompt.shortcut}`}
          </Badge>
          <Badge variant="outline" className="py-0 text-[10px]">
            {scopeLabel}
          </Badge>
        </div>

        <div
          className="flex shrink-0 items-center gap-1"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <EntityCardActions
            detailUrl={detailUrl}
            openLabel="Open prompt"
            deleteLabel="Delete prompt"
            confirmTitle="Delete Prompt"
            confirmDescription={`Are you sure you want to delete "${prompt.title}"? This action cannot be undone.`}
            onConfirmDelete={handleDelete}
            isDeleting={isDeleting}
          />
        </div>
      </div>
    </Card>
  );
}
