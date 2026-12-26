"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { getKnowledgebase } from "@/actions/knowledgebases/get-knowledgebase";
import { ingestKbDocument } from "@/actions/knowledgebases/ingest-kb-document";
import { listDocuments } from "@/actions/knowledgebases/list-documents";
import { reindexKnowledgebase } from "@/actions/knowledgebases/reindex-knowledgebase";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { uploadKbDocument } from "@/actions/knowledgebases/upload-kb-document";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { useRagConfig } from "@/hooks/use-rag-config";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { useUserModels } from "@/hooks/use-user-models";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

const log = getLogger(["app", "knowledgebase"]);

/**
 * Inserts a new knowledgebase document at the front of the list or replaces it in place.
 */
function upsertDocument(
  prev: KbDocumentRow[],
  doc: KbDocumentRow,
): KbDocumentRow[] {
  const index = prev.findIndex((item) => item.id === doc.id);
  if (index === -1) {
    return [doc, ...prev];
  }
  const next = [...prev];
  next[index] = doc;
  return next;
}

/**
 * Loads knowledgebase metadata and exposes refresh and reindex handlers.
 */
function useKnowledgebaseDetail(kbId: string) {
  const [kb, setKb] = useState<KnowledgebaseRow | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const activeKbIdRef = useRef(kbId);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeKbIdRef.current = kbId;
    setIsLoading(true);
    setKb(null);
  }, [kbId]);

  const fetchKb = useCallback(async () => {
    const requestKbId = kbId;
    try {
      const res = await getKnowledgebase(requestKbId);
      if (!isMountedRef.current || activeKbIdRef.current !== requestKbId) {
        return;
      }
      if (res.ok) {
        setKb(res.value);
      }
    } catch (error) {
      if (!isMountedRef.current || activeKbIdRef.current !== requestKbId) {
        return;
      }
      log.error("Failed to fetch knowledgebase", { error });
    } finally {
      if (isMountedRef.current && activeKbIdRef.current === requestKbId) {
        setIsLoading(false);
      }
    }
  }, [kbId]);

  const handleReindex = useCallback(async () => {
    if (kb?.indexStatus === "indexing") return;

    try {
      const res = await reindexKnowledgebase(kbId);
      if (res.ok) {
        toast.success("Indexing started");
        void fetchKb();
      } else {
        toast.error(res.error.message || "Failed to start re-indexing");
      }
    } catch (error) {
      toast.error("Failed to start re-indexing");
      log.error("Knowledgebase error", { error });
    }
  }, [kbId, kb?.indexStatus, fetchKb]);

  useEffect(() => {
    void fetchKb();
  }, [fetchKb]);

  useEffect(() => {
    if (kb?.indexStatus !== "indexing") return;

    let cancelled = false;
    let inFlight = false;
    const interval = setInterval(() => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void fetchKb().finally(() => {
        inFlight = false;
      });
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [kb?.indexStatus, fetchKb]);

  return {
    kb,
    isLoading,
    fetchKb,
    handleReindex,
  };
}

/**
 * Manages document listing, uploads, and polling for a knowledgebase.
 */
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
  const activeKbIdRef = useRef(kbId);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeKbIdRef.current = kbId;
    setDocuments([]);
    setPendingUploads([]);
  }, [kbId]);

  const fetchDocuments = useCallback(async () => {
    const requestKbId = kbId;
    try {
      const res = await listDocuments(requestKbId);
      if (!isMountedRef.current || activeKbIdRef.current !== requestKbId) {
        return;
      }
      if (res.ok) {
        setDocuments(res.value);
      }
    } catch {
      // Polling errors are retried on the next tick
    }
  }, [kbId]);

  useEffect(() => {
    void fetchDocuments();
  }, [fetchDocuments]);

  const hasInFlightDocs =
    documents.some(
      (d) => d.status === "pending" || d.status === "processing",
    ) || pendingUploads.length > 0;

  useEffect(() => {
    if (indexStatus !== "indexing" && !hasInFlightDocs) return;

    let cancelled = false;
    let inFlight = false;
    const interval = setInterval(() => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void fetchDocuments().finally(() => {
        inFlight = false;
      });
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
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
      const requestKbId = kbId;
      const tempId = crypto.randomUUID();
      setPendingUploads((prev) => [...prev, { tempId, name: file.name }]);

      const isCurrent = () =>
        isMountedRef.current && activeKbIdRef.current === requestKbId;

      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("kbId", requestKbId);

        const uploadRes = await uploadKbDocument(formData);
        if (!isCurrent()) return;
        if (!uploadRes.ok) {
          toast.error(uploadRes.error.message || "Upload failed");
          return;
        }

        const doc = uploadRes.value;
        setPendingUploads((prev) =>
          prev.filter((item) => item.tempId !== tempId),
        );
        // Upsert immediately so a concurrent 1s poll cannot create a duplicate row
        setDocuments((prev) => upsertDocument(prev, doc));

        const ingestRes = await ingestKbDocument(doc.id);
        if (!isCurrent()) return;
        if (!ingestRes.ok) {
          const errMsg = ingestRes.error.message || "Ingestion failed";
          setDocuments((prev) =>
            upsertDocument(prev, {
              ...doc,
              status: "failed",
              statusMessage: errMsg,
            }),
          );
          return;
        }

        toast.success(`"${file.name}" uploaded and queued for processing`);
      } catch (err) {
        if (!isCurrent()) return;
        const msg = err instanceof Error ? err.message : "Upload failed";
        toast.error(msg);
      } finally {
        if (isCurrent()) {
          setPendingUploads((prev) =>
            prev.filter((item) => item.tempId !== tempId),
          );
        }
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

/**
 * Manages editable settings state and persistence for a knowledgebase.
 */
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
    const isOwner = (kb.access?.role ?? "owner") === "owner";
    setIsSaving(true);
    try {
      const res = await updateKnowledgebase(kb.id, {
        name,
        description,
        ...(isOwner ? { metadataModelId } : {}),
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
    onDelete: async (id) => {
      const res = await deleteKnowledgebase(id);
      if (res.ok) {
        void useAppStore.getState().loadKnowledgebases();
      }
      return res;
    },
    redirectPath: ROUTES.KNOWLEDGEBASES.path,
    useRouterRefresh: true,
  });

  const { ragMode, requiresEmbedding } = useRagConfig();
  const { models, isLoading: isModelsLoading } = useUserModels("embedding");
  const { models: chatModels } = useUserModels("chat");
  useResourceHydration(["userSettings"]);
  const userSettings = useAppStore((s) => s.userSettings);

  const { embeddingModelLabel, globalKbModelLabel } = useMemo(() => {
    const activeEmbedding =
      models.find((m) => m.id === userSettings?.defaultEmbeddingModelId) ||
      models[0];

    const kbDefaultId =
      userSettings?.defaultKbModelId ??
      userSettings?.defaultChatModelId ??
      null;
    const activeKbModel =
      chatModels.find((m) => m.id === kbDefaultId) || chatModels[0];

    return {
      embeddingModelLabel: activeEmbedding?.label ?? "Not configured",
      globalKbModelLabel: activeKbModel?.label,
    };
  }, [models, chatModels, userSettings]);

  const hasNoModels =
    requiresEmbedding && !isModelsLoading && models.length === 0;

  const autoReindexedKbIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      detail.kb?.id === kbId &&
      detail.kb.indexStatus === "stale" &&
      autoReindexedKbIdRef.current !== kbId &&
      !docs.hasInFlightDocs
    ) {
      autoReindexedKbIdRef.current = kbId;
      void detail.handleReindex();
    }
  }, [
    kbId,
    detail.kb?.id,
    detail.kb?.indexStatus,
    detail.handleReindex,
    docs.hasInFlightDocs,
  ]);

  return {
    ...detail,
    embeddingModelLabel,
    globalKbModelLabel,
    docs,
    settings,
    deletion,
    chatModels,
    ragMode,
    isUploadDisabled: requiresEmbedding && (isModelsLoading || hasNoModels),
    hasNoModels,
  };
}
