"use client";

import { AlertTriangle, Database, Loader2 } from "lucide-react";
import Link from "next/link";
import { KnowledgebaseOptions } from "@/components/knowledgebase/knowledgebase-options";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

/**
 * Represents knowledgebase card props.
 *
 * @author Maruf Bepary
 */
interface KnowledgebaseCardProps {
  knowledgebase: Knowledgebase;
  onAfterMutation?: () => void;
}

/**
 * Card displaying knowledgebase name, description, document count, storage usage, and indexing status.
 * Clicking navigates to the knowledgebase detail page; options menu provides Rename and Delete actions.
 * Shows status badges for indexing state and stale index warnings.
 *
 * @param props.knowledgebase - Knowledgebase entity with name, description, and indexing status.
 * @param props.onAfterMutation - Optional callback invoked after rename/delete mutations.
 * @author Maruf Bepary
 */
export function KnowledgebaseCard({
  knowledgebase: kb,
  onAfterMutation,
}: KnowledgebaseCardProps) {
  return (
    <Card className="group hover:bg-muted/50 relative flex h-full min-h-[100px] cursor-pointer flex-col justify-between p-4 transition-colors">
      <div className="flex items-start justify-between gap-4">
        <Link
          href={ROUTES.KNOWLEDGEBASES.detail(kb.id)}
          className="focus-visible:after:ring-ring flex min-w-0 flex-1 items-start gap-3 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2"
        >
          <div className="bg-primary/10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
            <Database className="text-primary h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2">
              <h3 className="truncate leading-tight font-semibold">
                {kb.name}
              </h3>
              {kb.indexStatus === "stale" && (
                <Badge
                  variant="warning"
                  className="h-4 px-1 text-[8px] uppercase"
                >
                  <AlertTriangle className="mr-0.5 h-2 w-2" />
                  Stale
                </Badge>
              )}
              {kb.indexStatus === "indexing" && (
                <Badge
                  variant="outline"
                  className="h-4 border-blue-200 bg-blue-50 px-1 text-[8px] text-blue-500 uppercase dark:bg-blue-950/20"
                >
                  <Loader2 className="mr-0.5 h-2 w-2 animate-spin" />
                  Indexing
                </Badge>
              )}
              <SharedByBadge access={kb.access} />
            </div>
            {kb.description && (
              <p className="text-muted-foreground line-clamp-2 text-sm">
                {kb.description}
              </p>
            )}
            <p className="text-muted-foreground text-xs tabular-nums">
              {kb.documentCount} {kb.documentCount === 1 ? "doc" : "docs"}{" "}
              &middot; {formatStorageTotal(kb.storageBytes ?? 0)}
            </p>
          </div>
        </Link>
        <div
          className="relative z-10"
          role="group"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <KnowledgebaseOptions kb={kb} onAfterMutation={onAfterMutation} />
        </div>
      </div>
    </Card>
  );
}
