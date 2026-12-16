"use client";

import {
  AlertTriangle,
  Database,
  Loader2,
  RefreshCw,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { RagMode } from "@/config/env";
import type { UserModelOption } from "@/hooks/use-user-models";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

const GLOBAL_MODEL_SENTINEL = "__global__";

/**
 * Represents kb settings tab props.
 *
 * @author Maruf Bepary
 */
export interface KbSettingsTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  metadataModelId?: string | null;
  onMetadataModelChange?: (value: string | null) => void;
  chatModels?: UserModelOption[];
  globalKbModelLabel?: string;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  embeddingModelLabel: string;
  kb: KnowledgebaseRow;
  onReindex: () => Promise<void> | void;
  ragMode?: RagMode;
}

/**
 * Settings tab for a Knowledge Base: details editing and embedding configuration.
 *
 * @author Maruf Bepary
 */
export function KbSettingsTab({
  name,
  onNameChange,
  description,
  onDescriptionChange,
  metadataModelId = null,
  onMetadataModelChange,
  chatModels = [],
  globalKbModelLabel,
  onSave,
  isSaving = false,
  embeddingModelLabel,
  kb,
  onReindex,
  ragMode = "hybrid",
}: KbSettingsTabProps) {
  const hasMatchingModel =
    Boolean(metadataModelId) &&
    chatModels.some((model) => model.id === metadataModelId);
  const selectedModelValue = hasMatchingModel
    ? (metadataModelId as string)
    : GLOBAL_MODEL_SENTINEL;
  const globalOptionLabel = globalKbModelLabel
    ? `Use Global Default (${globalKbModelLabel})`
    : "Use Global Default";

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Knowledge Base Details</h3>
        <p className="text-muted-foreground text-sm">
          Manage the knowledge base name, description, and model settings.
        </p>
      </div>

      <div className="max-w-2xl space-y-4">
        <div className="space-y-2">
          <label htmlFor="kb-name" className="text-sm font-medium">
            Name
          </label>
          <Input
            id="kb-name"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Knowledge base name"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="kb-description" className="text-sm font-medium">
            Description
          </label>
          <Textarea
            id="kb-description"
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder="Describe what this knowledge base contains..."
            rows={4}
          />
        </div>
        {ragMode !== "vector" && (
          <div className="space-y-2">
            <label
              id="kb-metadata-model-label"
              htmlFor="kb-metadata-model"
              className="text-sm font-medium"
            >
              Metadata &amp; Relations Model
            </label>
            <Select
              value={selectedModelValue}
              onValueChange={(value) =>
                onMetadataModelChange?.(
                  value === GLOBAL_MODEL_SENTINEL ? null : value,
                )
              }
            >
              <SelectTrigger
                id="kb-metadata-model"
                aria-labelledby="kb-metadata-model-label"
                className="w-full"
              >
                <SelectValue placeholder={globalOptionLabel} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={GLOBAL_MODEL_SENTINEL}>
                  {globalOptionLabel}
                </SelectItem>
                {chatModels.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.label} ({model.providerName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Used to extract document metadata and relations when ingesting
              documents into this knowledge base.
            </p>
          </div>
        )}
        <Button
          onClick={onSave}
          disabled={isSaving || !name.trim()}
          className="w-full sm:w-auto"
        >
          {isSaving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Save Changes
        </Button>
      </div>

      <div className="border-t pt-6">
        <div className="mb-4 space-y-1">
          <h3 className="text-foreground text-lg font-semibold">
            Embedding Configuration
          </h3>
          <p className="text-muted-foreground text-sm">
            Current embedding model and index status.
          </p>
        </div>

        <div className="bg-muted/20 space-y-3 rounded-xl border p-4">
          <div className="space-y-1">
            <div className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
              Global Embedding Model
            </div>
            <div className="flex items-center gap-2 text-sm font-medium">
              <Database className="text-primary h-4 w-4" />
              {ragMode === "file_read"
                ? "Not required (File Read mode)"
                : embeddingModelLabel}
            </div>
          </div>

          {kb.indexStatus === "stale" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Re-index required
              </div>
              <p className="mt-1.5 leading-relaxed text-amber-600 dark:text-amber-400">
                Your embedding configuration has changed. Documents must be
                re-indexed to ensure search accuracy.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3 h-8 border-amber-200 hover:bg-amber-100 dark:border-amber-900/50 dark:hover:bg-amber-100/10"
                onClick={onReindex}
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                Re-index Now
              </Button>
            </div>
          )}

          {kb.indexStatus === "indexing" && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-blue-300">
              <div className="flex items-center gap-1.5 font-semibold">
                <Loader2 className="h-4 w-4 animate-spin" />
                Indexing in progress
              </div>
              <p className="mt-1.5 leading-relaxed text-blue-600 dark:text-blue-400">
                Updating your search index. This may take a few minutes
                depending on document size.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
