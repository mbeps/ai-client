"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { getKnowledgebase } from "@/actions/knowledgebases/get-knowledgebase";
import { ingestKbDocument } from "@/actions/knowledgebases/ingest-kb-document";
import { listDocuments } from "@/actions/knowledgebases/list-documents";
import { reindexKnowledgebase } from "@/actions/knowledgebases/reindex-knowledgebase";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { uploadKbDocument } from "@/actions/knowledgebases/upload-kb-document";
import { listModels } from "@/actions/models/list-models";
import { getUserSettings } from "@/actions/user-settings/get-user-settings";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { useRagConfig } from "@/hooks/use-rag-config";
import { useUserModels } from "@/hooks/use-user-models";
import { logger } from "@/lib/logger";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

type KbModelLabels = {
  embeddingModelLabel: string;
  globalKbModelLabel?: string;
};

async function resolveKbModelLabels(): Promise<KbModelLabels> {
  const [settingsRes, embeddingModelsRes, chatModelsRes] = await Promise.all([
    getUserSettings(),
    listModels({ type: "embedding", isEnabled: true }),
    listModels({ type: "chat", isEnabled: true }),
  ]);

  const settings = settingsRes.ok ? settingsRes.value : null;
  const embeddingModels = embeddingModelsRes.ok ? embeddingModelsRes.value : [];
  const chatModels = chatModelsRes.ok ? chatModelsRes.value : [];

  const activeEmbedding =
    embeddingModels.find((m) => m.id === settings?.defaultEmbeddingModelId) ||
    embeddingModels[0];

  const kbDefaultId =
    settings?.defaultKbModelId ?? settings?.defaultChatModelId ?? null;
  const activeKbModel =
    chatModels.find((m) => m.id === kbDefaultId) || chatModels[0];

  return {
    embeddingModelLabel: activeEmbedding?.label ?? "Not configured",
    globalKbModelLabel: activeKbModel?.label,
  };
}

function useKnowledgebaseDetail(kbId: string) {
  const [kb, setKb] = useState<KnowledgebaseRow | null>(null);
  const [embeddingModelLabel, setEmbeddingModelLabel] =
    useState<string>("Not configured");
  const [globalKbModelLabel, setGlobalKbModelLabel] = useState<
    string | undefined
  >(undefined);
  const [isLoading, setIsLoading] = useState(true);

  const fetchKb = useCallback(async () => {
    try {
      const [res, labels] = await Promise.all([
        getKnowledgebase(kbId),
        resolveKbModelLabels(),
      ]);
      if (res.ok) {
        setKb(res.value);
      }
      setEmbeddingModelLabel(labels.embeddingModelLabel);
      setGlobalKbModelLabel(labels.globalKbModelLabel);
    } catch (error) {
      logger.error("Failed to fetch knowledgebase", error);
    } finally {
      setIsLoading(false);
    }
  }, [kbId]);

  const handleReindex = useCallback(async () => {
    if (kb?.indexStatus === "indexing") return;

    try {
      const res = await reindexKnowledgebase(kbId);
      if (res.ok) {
        toast.success("Indexing started");
        fetchKb();
      } else {
        toast.error(res.error.message || "Failed to start re-indexing");
      }
    } catch (error) {
      toast.error("Failed to start re-indexing");
      logger.error("Knowledgebase error", error);
    }
  }, [kbId, kb?.indexStatus, fetchKb]);

  useEffect(() => {
    fetchKb();
  }, [fetchKb]);

  useEffect(() => {
    if (kb?.indexStatus !== "indexing") return;

    const interval = setInterval(() => {
      fetchKb();
    }, 3000);

    return () => clearInterval(interval);
  }, [kb?.indexStatus, fetchKb]);

  return {
    kb,
    embeddingModelLabel,
    globalKbModelLabel,
    isLoading,
    fetchKb,
    handleReindex,
  };
}

function useKnowledgebaseDocuments(
  kbId: string,
  indexStatus?: string,
  onSettled?: () => void,
) {
  const [documents, setDocuments] = useState<KbDocumentRow[]>([]);
  const [showUpload, setShowUpload] = useState(false);
  const [pendingUploads, setPendingUploads] = useState<
    { tempId: string; name: string }[]
  >([]);

  const fetchDocuments = useCallback(() => {
    listDocuments(kbId)
      .then((res) => {
        if (res.ok) {
          setDocuments(res.value);
        }
      })
      .catch(() => {});
  }, [kbId]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const hasInFlightDocs =
    documents.some(
      (d) => d.status === "pending" || d.status === "processing",
    ) || pendingUploads.length > 0;

  useEffect(() => {
    if (indexStatus !== "indexing" && !hasInFlightDocs) return;

    const interval = setInterval(() => {
      fetchDocuments();
    }, 1000);

    return () => clearInterval(interval);
  }, [indexStatus, hasInFlightDocs, fetchDocuments]);

  const prevInFlightRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    if (prevInFlightRef.current && !hasInFlightDocs) {
      onSettledRef.current?.();
    }
    prevInFlightRef.current = hasInFlightDocs;
  }, [hasInFlightDocs]);

  const handleDeleted = useCallback((id: string) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const handleUploadFile = useCallback(
    async (file: File) => {
      const tempId = crypto.randomUUID();
      setPendingUploads((prev) => [...prev, { tempId, name: file.name }]);

      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("kbId", kbId);

        const uploadRes = await uploadKbDocument(formData);
        if (!uploadRes.ok) {
          toast.error(uploadRes.error.message || "Upload failed");
          return;
        }

        const doc = uploadRes.value;
        setPendingUploads((prev) =>
          prev.filter((item) => item.tempId !== tempId),
        );

        const ingestRes = await ingestKbDocument(doc.id);
        if (!ingestRes.ok) {
          const errMsg = ingestRes.error.message || "Ingestion failed";
          setDocuments((prev) => [
            {
              ...doc,
              status: "failed",
              statusMessage: errMsg,
            },
            ...prev,
          ]);
          return;
        }

        toast.success(`"${file.name}" uploaded and queued for processing`);
        setDocuments((prev) => [doc, ...prev]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Upload failed";
        toast.error(msg);
      } finally {
        setPendingUploads((prev) =>
          prev.filter((item) => item.tempId !== tempId),
        );
      }
    },
    [kbId],
  );

  const pendingRows: KbDocumentRow[] = pendingUploads.map((upload) => ({
    id: upload.tempId,
    kbId,
    userId: "",
    name: upload.name,
    mimeType: "",
    size: 0,
    s3Key: "",
    status: "pending",
    statusMessage: null,
    chunkCount: 0,
    tokenCount: 0,
    truncated: false,
    documentType: "general",
    summary: "",
    keyEntities: [],
    tableOfContents: [],
    ingestSteps: {
      uploading: { status: "loading" },
      extracting: { status: "pending" },
      embedding: { status: "pending" },
      metadata: { status: "pending" },
      relations: { status: "pending" },
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  }));

  return {
    documents,
    displayDocuments: [...pendingRows, ...documents],
    hasInFlightDocs,
    showUpload,
    setShowUpload,
    handleDeleted,
    handleUploadFile,
  };
}

export function useKnowledgebaseSettings(
  kb: KnowledgebaseRow | null,
  onSaved: () => void,
) {
  const [name, setNameState] = useState("");
  const [description, setDescriptionState] = useState("");
  const [metadataModelId, setMetadataModelIdState] = useState<string | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const isDirtyRef = useRef(false);
  const syncedKbIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!kb) return;
    if (syncedKbIdRef.current !== kb.id) {
      syncedKbIdRef.current = kb.id;
      isDirtyRef.current = false;
    }
    if (isDirtyRef.current) return;
    setNameState(kb.name);
    setDescriptionState(kb.description ?? "");
    setMetadataModelIdState(kb.metadataModelId ?? null);
  }, [kb]);

  const setName = useCallback((val: string) => {
    isDirtyRef.current = true;
    setNameState(val);
  }, []);

  const setDescription = useCallback((val: string) => {
    isDirtyRef.current = true;
    setDescriptionState(val);
  }, []);

  const setMetadataModelId = useCallback((val: string | null) => {
    isDirtyRef.current = true;
    setMetadataModelIdState(val);
  }, []);

  const handleSaveSettings = async () => {
    if (!kb) return;
    setIsSaving(true);
    try {
      const res = await updateKnowledgebase(kb.id, {
        name,
        description,
        metadataModelId,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save settings");
        return;
      }
      isDirtyRef.current = false;
      toast.success("Settings saved");
      onSaved();
    } catch {
      toast.error("Failed to save settings");
    } finally {
      setIsSaving(false);
    }
  };

  return {
    name,
    setName,
    description,
    setDescription,
    metadataModelId,
    setMetadataModelId,
    isSaving,
    handleSaveSettings,
  };
}

/**
 * Orchestrates detail, document polling, settings dirty-form protection, and deletion
 * for the Knowledgebase detail page.
 */
export function useKnowledgebasePageState(kbId: string) {
  const detail = useKnowledgebaseDetail(kbId);
  const docs = useKnowledgebaseDocuments(
    kbId,
    detail.kb?.indexStatus,
    detail.fetchKb,
  );
  const settings = useKnowledgebaseSettings(detail.kb, detail.fetchKb);
  const deletion = useEntityOptions({
    id: kbId,
    type: "Knowledgebase",
    onDelete: (id) => deleteKnowledgebase(id),
    redirectPath: ROUTES.KNOWLEDGEBASES.path,
    useRouterRefresh: true,
  });

  const { ragMode, requiresEmbedding } = useRagConfig();
  const { models, isLoading: isModelsLoading } = useUserModels("embedding");
  const { models: chatModels } = useUserModels("chat");
  const hasNoModels =
    requiresEmbedding && !isModelsLoading && models.length === 0;

  const hasAutoTriggeredReindexRef = useRef(false);

  useEffect(() => {
    if (
      detail.kb?.indexStatus === "stale" &&
      !hasAutoTriggeredReindexRef.current &&
      !docs.hasInFlightDocs
    ) {
      hasAutoTriggeredReindexRef.current = true;
      detail.handleReindex();
    }
  }, [detail.kb?.indexStatus, detail.handleReindex, docs.hasInFlightDocs]);

  return {
    ...detail,
    docs,
    settings,
    deletion,
    chatModels,
    ragMode,
    isUploadDisabled: requiresEmbedding && (isModelsLoading || hasNoModels),
    hasNoModels,
  };
}
