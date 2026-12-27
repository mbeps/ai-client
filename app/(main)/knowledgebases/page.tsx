"use client";

import { Database, Plus } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { KnowledgebaseCard } from "@/components/knowledgebase/knowledgebase-card";
import { NoModelsAlertBanner } from "@/components/shared/no-models-alert-banner";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import { useRagConfig } from "@/hooks/use-rag-config";
import { useUserModels } from "@/hooks/use-user-models";
import type { ResourceScope } from "@/types/sharing/resource-scope";

const SCOPE_OPTIONS = ["all", "mine", "shared"] as const;

/**
 * Knowledgebases page: Manage RAG document collections.
 *
 * Route: /knowledgebases. Displays searchable grid of knowledge bases (document collections).
 * Each KB shows document count and embedding model used. Links to the dedicated creation page.
 *
 * @author Maruf Bepary
 */
export default function KnowledgebasesPage() {
  const { requiresEmbedding } = useRagConfig();
  const { models, isLoading: isModelsLoading } = useUserModels("embedding");
  const hasNoModels =
    requiresEmbedding && !isModelsLoading && models.length === 0;

  const { knowledgebases, isLoading, refresh } = useKnowledgebases();
  const [scope, setScope] = useQueryState(
    "scope",
    parseAsStringLiteral(SCOPE_OPTIONS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  return (
    <ResourceListPage
      banner={
        hasNoModels ? (
          <NoModelsAlertBanner message="No embedding models configured. Please set up a provider with embedding support to create knowledgebases." />
        ) : undefined
      }
      icon={<Database className="text-primary h-8 w-8" />}
      title="Knowledge Bases"
      description="Manage your documents and global context."
      items={knowledgebases}
      isLoading={isLoading}
      extraFilters={
        <ScopeFilterTabs
          value={scope}
          onValueChange={(next: ResourceScope) => void setScope(next)}
        />
      }
      customFilterFn={(k) =>
        scope === "mine"
          ? !k.access
          : scope === "shared"
            ? Boolean(k.access)
            : true
      }
      renderCard={(kb) => (
        <KnowledgebaseCard
          knowledgebase={{
            ...kb,
            description: kb.description ?? undefined,
          }}
          onAfterMutation={refresh}
        />
      )}
      emptyStateMessage={
        scope === "shared" && !knowledgebases.some((k) => Boolean(k.access))
          ? "No knowledge bases have been shared with you yet."
          : "No knowledge bases yet. Create one to attach documents to projects or assistants."
      }
      searchPlaceholder="Search knowledgebases..."
      action={
        <Button asChild className="w-full md:w-auto">
          <Link href={ROUTES.KNOWLEDGEBASES.new}>
            <Plus className="mr-2 h-4 w-4" />
            New Knowledgebase
          </Link>
        </Button>
      }
      filterFn={(k, q) =>
        k.name.toLowerCase().includes(q.toLowerCase()) ||
        (k.description?.toLowerCase().includes(q.toLowerCase()) ?? false)
      }
    />
  );
}
