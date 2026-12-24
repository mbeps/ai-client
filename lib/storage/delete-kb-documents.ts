import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { syncKnowledgebaseIndexStatus } from "@/lib/rag/ingest";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
import { deleteObjects } from "@/lib/storage/delete-object";

const log = getLogger(["app", "storage", "kb-cleanup"]);

export interface DeletedKbDocumentRef {
  id: string;
  kbId: string;
  s3Key: string;
  mimeType: string;
  status: string;
}

/**
 * Performs best-effort downstream cleanup after `kb_document` rows have already
 * been deleted from PostgreSQL: syncs parent KB index status, cancels active
 * ingestion runs, removes S3 objects (+ PDF OCR sidecars), and removes Qdrant vectors.
 *
 * Call this strictly AFTER the DB delete so a storage/vector outage never leaves
 * dangling database rows pointing at deleted files.
 */
export async function cleanupDeletedKbDocuments(
  docs: ReadonlyArray<DeletedKbDocumentRef>,
): Promise<void> {
  if (docs.length === 0) return;

  const kbIdsToSync = new Set<string>();
  const s3Keys: string[] = [];

  for (const doc of docs) {
    if (doc.status === "pending" || doc.status === "processing") {
      kbIdsToSync.add(doc.kbId);
    }
    s3Keys.push(doc.s3Key);
    if (doc.mimeType === "application/pdf") {
      s3Keys.push(getExtractedSidecarKey(doc.s3Key));
    }
  }

  for (const kbId of kbIdsToSync) {
    await syncKnowledgebaseIndexStatus(kbId).catch((err) => {
      log.warn("Failed to sync KB index status (kbId: {kbId}): {error}", {
        kbId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  await Promise.all(
    docs.map((doc) =>
      inngest
        .send({
          name: "knowledgebase/document.cancel",
          data: { documentId: doc.id },
        })
        .catch((err) => {
          log.warn(
            "Failed to emit document cancel event (documentId: {documentId})",
            {
              documentId: doc.id,
              error: err instanceof Error ? err.message : String(err),
            },
          );
        }),
    ),
  );

  await deleteObjects(s3Keys, 10);

  await Promise.all(
    docs.map((doc) =>
      deletePointsByDocumentId(doc.id).catch((err) => {
        log.warn(
          "Failed to delete Qdrant points for deleted document (documentId: {documentId})",
          {
            documentId: doc.id,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      }),
    ),
  );
}
