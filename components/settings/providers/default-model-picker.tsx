"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { setDefaultChatModel } from "@/actions/models/set-default-chat-model";
import { setDefaultEmbeddingModel } from "@/actions/models/set-default-embedding-model";
import { setDefaultKbModel } from "@/actions/models/set-default-kb-model";
import { setDefaultOcrModel } from "@/actions/models/set-default-ocr-model";
import { ModelSelectRow } from "@/components/settings/providers/model-select-row";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { ModelItem } from "@/types/components/settings/providers/model-select-row";
import type { CommonError } from "@/types/error/common-error";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { Result } from "@/types/result";
import type { UserSettingsRow } from "@/types/user/user-settings-row";

const DEFAULT_KB_SENTINEL = "__default_chat__";
const DEFAULT_OCR_UNSET_SENTINEL = "__ocr_unset__";

/**
 * Represents default model picker props.
 *
 * @author Maruf Bepary
 */
type DefaultModelPickerProps = {
  settings: UserSettingsRow | null;
  chatModels: UserModelOption[];
  embeddingModels: UserModelOption[];
  ocrEnabled?: boolean;
  onRefresh: () => Promise<void>;
};

/**
 * Maps a user model option to a combobox item.
 *
 * @param model - Target model
 * @returns Combobox item representation
 * @author Maruf Bepary
 */
function toItem(model: UserModelOption): ModelItem {
  return {
    id: model.id,
    label: model.label,
    providerName: model.providerName,
  };
}

/**
 * Dropdown selectors for default chat, embedding, and knowledge base models.
 * Allows users to set which models to use by default across the application.
 * Triggers cache invalidation on selection change.
 *
 * @param props.settings - Current user settings containing default model IDs.
 * @param props.chatModels - Available chat models to select from.
 * @param props.embeddingModels - Available embedding models to select from.
 * @param props.onRefresh - Callback to refresh settings after model selection.
 * @author Maruf Bepary
 */
export function DefaultModelPicker({
  settings,
  chatModels,
  embeddingModels,
  ocrEnabled = false,
  onRefresh,
}: DefaultModelPickerProps) {
  const [isSaving, setIsSaving] = useState(false);

  const chatItems = useMemo(() => chatModels.map(toItem), [chatModels]);
  const embeddingItems = useMemo(
    () => embeddingModels.map(toItem),
    [embeddingModels],
  );
  const kbItems = useMemo<ModelItem[]>(
    () => [
      {
        id: DEFAULT_KB_SENTINEL,
        label: "Use Default Chat Model",
        providerName: "Inherits Default Chat Model",
      },
      ...chatItems,
    ],
    [chatItems],
  );
  const ocrItems = useMemo<ModelItem[]>(
    () => [
      {
        id: DEFAULT_OCR_UNSET_SENTINEL,
        label: "Not configured (OCR disabled)",
        providerName: "Set a PDF-capable model to enable scanned PDF OCR",
      },
      ...chatItems,
    ],
    [chatItems],
  );

  const selectedChat =
    chatItems.find((item) => item.id === settings?.defaultChatModelId) ??
    chatItems[0] ??
    null;
  const selectedEmbedding =
    embeddingItems.find(
      (item) => item.id === settings?.defaultEmbeddingModelId,
    ) ??
    embeddingItems[0] ??
    null;
  const selectedKb =
    kbItems.find((item) => item.id === settings?.defaultKbModelId) ??
    kbItems[0];
  const selectedOcr =
    ocrItems.find((item) => item.id === settings?.defaultOcrModelId) ??
    ocrItems[0];

  const applyDefaultUpdate = async (
    action: () => Promise<Result<void, CommonError>>,
    fallbackError: string,
    successMessage: string,
  ): Promise<void> => {
    setIsSaving(true);
    try {
      const res = await action();
      if (!res.ok) {
        toast.error(res.error.message || fallbackError);
        return;
      }
      invalidateProviderRegistryCache(undefined, { silent: true });
      await onRefresh();
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : fallbackError);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="divide-y rounded-lg border">
      <ModelSelectRow
        title="Default Chat Model"
        description="Used when chat requests do not specify a configured model."
        items={chatItems}
        value={selectedChat}
        placeholder={selectedChat?.label ?? "No chat models"}
        emptyText="No chat models available."
        disabled={isSaving || chatItems.length === 0}
        onSelect={(item) =>
          void applyDefaultUpdate(
            () => setDefaultChatModel(item.id),
            "Failed to set chat model",
            "Default chat model updated",
          )
        }
      />

      <ModelSelectRow
        title="Default Embedding Model"
        description="Used by RAG ingestion and retrieval for all knowledge bases."
        items={embeddingItems}
        value={selectedEmbedding}
        placeholder={selectedEmbedding?.label ?? "No embedding models"}
        emptyText="No embedding models available."
        disabled={isSaving || embeddingItems.length === 0}
        onSelect={(item) =>
          void applyDefaultUpdate(
            () => setDefaultEmbeddingModel(item.id),
            "Failed to set embedding model",
            "Default embedding model updated",
          )
        }
      />

      <ModelSelectRow
        title="Default Knowledge Base Model"
        description="Used to extract document metadata and relations when ingesting documents."
        items={kbItems}
        value={selectedKb}
        placeholder={selectedKb.label}
        emptyText="No chat models available."
        disabled={isSaving || chatItems.length === 0}
        onSelect={(item) =>
          void applyDefaultUpdate(
            () =>
              setDefaultKbModel(
                item.id === DEFAULT_KB_SENTINEL ? null : item.id,
              ),
            "Failed to set knowledge base model",
            "Default knowledge base model updated",
          )
        }
      />

      {ocrEnabled && (
        <ModelSelectRow
          title="Default OCR Model"
          description="Used to extract text from scanned/image-only PDFs during knowledge base ingestion. Never falls back to KB or chat models."
          items={ocrItems}
          value={selectedOcr}
          placeholder={selectedOcr.label}
          emptyText="No chat models available."
          disabled={isSaving || chatItems.length === 0}
          onSelect={(item) =>
            void applyDefaultUpdate(
              () =>
                setDefaultOcrModel(
                  item.id === DEFAULT_OCR_UNSET_SENTINEL ? null : item.id,
                ),
              "Failed to set OCR model",
              "Default OCR model updated",
            )
          }
        />
      )}
    </div>
  );
}
