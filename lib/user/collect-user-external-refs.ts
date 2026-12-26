import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  workflow,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import type { UserExternalRefsSnapshot } from "@/types/lib/user/user-external-refs";

const ACTIVE_WORKFLOW_RUN_STATUSES = [
  "pending",
  "running",
  "awaiting_review",
  "awaiting_tool_approval",
] as const;

const ACTIVE_TRANSLATION_STATUSES = ["pending", "translating"] as const;
const ACTIVE_DOCUMENT_STATUSES = ["pending", "processing"] as const;

/**
 * Snapshots all S3 attachment keys, Qdrant knowledge base IDs, KB document/sidecar
 * keys, and active Inngest cancellation targets that will be orphaned when `userId`
 * is deleted and PostgreSQL cascades owned rows (including collaborator artifacts
 * attached to the deleted user's owned chats and workflows).
 */
export async function collectUserExternalRefs(
  userId: string,
): Promise<UserExternalRefsSnapshot> {
  const [
    directAttachments,
    ownedChatAttachments,
    ownedWorkflowAttachments,
    ownedChats,
    ownedWorkflows,
    ownedKbs,
    activeTranslations,
  ] = await Promise.all([
    db
      .selectDistinct({ key: attachment.key })
      .from(attachment)
      .where(eq(attachment.userId, userId)),
    db
      .selectDistinct({ key: attachment.key })
      .from(attachment)
      .innerJoin(message, eq(attachment.messageId, message.id))
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(eq(chat.userId, userId)),
    db
      .selectDistinct({ key: attachment.key })
      .from(attachment)
      .innerJoin(workflowRun, eq(attachment.workflowRunId, workflowRun.id))
      .innerJoin(workflow, eq(workflowRun.workflowId, workflow.id))
      .where(eq(workflow.userId, userId)),
    db.select({ id: chat.id }).from(chat).where(eq(chat.userId, userId)),
    db
      .select({ id: workflow.id })
      .from(workflow)
      .where(eq(workflow.userId, userId)),
    db
      .select({
        id: knowledgebase.id,
        indexStatus: knowledgebase.indexStatus,
      })
      .from(knowledgebase)
      .where(eq(knowledgebase.userId, userId)),
    db
      .select({ id: workflowTranslation.id })
      .from(workflowTranslation)
      .where(
        and(
          eq(workflowTranslation.userId, userId),
          inArray(workflowTranslation.status, ACTIVE_TRANSLATION_STATUSES),
        ),
      ),
  ]);

  const ownedWorkflowIds = ownedWorkflows.map((w) => w.id);
  const kbIds = ownedKbs.map((k) => k.id);

  const [activeWorkflowRuns, ownedWorkflowChatAttachments, kbDocs] =
    await Promise.all([
      db
        .select({ id: workflowRun.id })
        .from(workflowRun)
        .where(
          and(
            inArray(workflowRun.status, ACTIVE_WORKFLOW_RUN_STATUSES),
            ownedWorkflowIds.length > 0
              ? or(
                  eq(workflowRun.userId, userId),
                  inArray(workflowRun.workflowId, ownedWorkflowIds),
                )
              : eq(workflowRun.userId, userId),
          ),
        ),
      ownedWorkflowIds.length > 0
        ? db
            .selectDistinct({ key: attachment.key })
            .from(attachment)
            .innerJoin(message, eq(attachment.messageId, message.id))
            .innerJoin(chat, eq(message.chatId, chat.id))
            .where(inArray(chat.workflowId, ownedWorkflowIds))
        : Promise.resolve([]),
      kbIds.length > 0
        ? db
            .select({
              id: kbDocument.id,
              kbId: kbDocument.kbId,
              s3Key: kbDocument.s3Key,
              mimeType: kbDocument.mimeType,
              status: kbDocument.status,
            })
            .from(kbDocument)
            .where(inArray(kbDocument.kbId, kbIds))
        : Promise.resolve([]),
    ]);

  const attachmentKeys = [
    ...new Set([
      ...directAttachments.map((a) => a.key),
      ...ownedChatAttachments.map((a) => a.key),
      ...ownedWorkflowAttachments.map((a) => a.key),
      ...ownedWorkflowChatAttachments.map((a) => a.key),
    ]),
  ];

  const kbS3Keys = kbDocs.flatMap((doc) =>
    doc.mimeType === "application/pdf"
      ? [doc.s3Key, getExtractedSidecarKey(doc.s3Key)]
      : [doc.s3Key],
  );

  const activeReindexKbIds = ownedKbs
    .filter((k) => k.indexStatus === "indexing")
    .map((k) => k.id);

  const activeDocumentIngestTargets = kbDocs
    .filter((doc) =>
      (ACTIVE_DOCUMENT_STATUSES as readonly string[]).includes(doc.status),
    )
    .map((doc) => ({ documentId: doc.id, kbId: doc.kbId }));

  // ponytail: checks local in-memory abort registry (single-instance deployment);
  // multi-instance deployments should query Inngest REST runs or shared Redis state.
  const activeChatIds = ownedChats
    .map((c) => c.id)
    .filter((chatId) => chatAbortRegistry.has(chatId));

  return {
    userId,
    attachmentKeys,
    kbIds,
    kbS3Keys,
    activeChatIds,
    activeWorkflowRunIds: activeWorkflowRuns.map((r) => r.id),
    activeTranslationIds: activeTranslations.map((t) => t.id),
    activeReindexKbIds,
    activeDocumentIngestTargets,
  };
}
