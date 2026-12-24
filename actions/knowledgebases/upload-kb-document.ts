"use server";

import { count, eq } from "drizzle-orm";
import { env } from "@/config/env";
import { KB_CONFIG } from "@/config/knowledgebase";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { resolveMimeType } from "@/lib/attachments/resolve-mime-type";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { createInitialIngestSteps } from "@/lib/rag/ingest-steps";
import { requireOwnedKb } from "@/lib/rag/require-owned-kb";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  lockAndCheckUserStorage,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { uploadObject } from "@/lib/storage/upload-object";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "knowledgebases"]);

export type UploadKbDocumentError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.UNSUPPORTED_FILE_TYPE;
      readonly message: string;
    }
  | {
      readonly code: typeof ERROR_CODE.FILE_TOO_LARGE;
      readonly message: string;
    };

/**
 * Validates file (type, size), uploads to S3, creates pending document, marks KB stale.
 * Supports PDF, text, Markdown up to 50MB.
 *
 * @async
 * @param formData - {file: File, kbId: string}
 * @returns Result with created document record or typed error
 * @author Maruf Bepary
 */
export const uploadKbDocument = defineAction(
  async (
    formData: FormData,
  ): Promise<Result<KbDocumentRow, UploadKbDocumentError>> => {
    const session = await requireSession();

    const { allowed, retryAfterSeconds } = checkRateLimit(
      `upload:${session.user.id}`,
      env.RATE_LIMIT_UPLOAD_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many uploads. Retry in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }

    const rawFile = formData.get("file");
    const rawKbId = formData.get("kbId");

    if (!(rawFile instanceof File)) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "No file provided",
      });
    }
    const file = rawFile;
    if (typeof rawKbId !== "string" || !rawKbId) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "No kbId provided",
      });
    }
    const kbIdParsed = idField.safeParse(rawKbId);
    if (!kbIdParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid knowledge base ID",
      });
    }
    const kbId = kbIdParsed.data;

    const kbRes = await requireOwnedKb(kbId, session.user.id);
    if (!kbRes.ok) {
      return kbRes;
    }

    const [countRow] = await db
      .select({ docCount: count() })
      .from(kbDocument)
      .where(eq(kbDocument.kbId, kbId));
    if (countRow.docCount >= KB_CONFIG.MAX_DOCS_PER_KB) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Knowledge base cannot exceed ${KB_CONFIG.MAX_DOCS_PER_KB} documents.`,
      });
    }

    // Magic-byte-sniffed type is authoritative; rejects spoofed Content-Type.
    const mimeType = await resolveMimeType(file);
    if (!KB_CONFIG.ALLOWED_MIME_TYPES.has(mimeType)) {
      return fail({
        code: ERROR_CODE.UNSUPPORTED_FILE_TYPE,
        message:
          "Spreadsheets and Office files are not supported. Use PDF, plain text or Markdown.",
      });
    }

    if (file.size > KB_CONFIG.MAX_FILE_SIZE_BYTES) {
      return fail({
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: "File exceeds the 50 MB size limit.",
      });
    }

    const documentId = crypto.randomUUID();
    const safeName = sanitiseFilename(file.name);
    const s3Key = `kb/${kbId}/${documentId}/${safeName}`;

    const buffer = Buffer.from(await file.arrayBuffer());

    // DB-first inside a transaction with the per-user storage advisory lock so
    // concurrent uploads cannot exceed MAX_STORAGE_MB.
    const txResult = await db.transaction(async (tx) => {
      if (!(await lockAndCheckUserStorage(tx, session.user.id, file.size))) {
        return fail({
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
          message: STORAGE_LIMIT_MESSAGE,
        });
      }

      const [inserted] = await tx
        .insert(kbDocument)
        .values({
          id: documentId,
          kbId,
          userId: session.user.id,
          name: file.name,
          mimeType,
          size: file.size,
          s3Key,
          status: "pending",
          ingestSteps: createInitialIngestSteps({
            uploading: { status: "completed" },
          }),
        })
        .returning();

      return ok(inserted);
    });

    if (!txResult.ok) {
      return txResult;
    }
    const row = txResult.value;

    try {
      await uploadObject(s3Key, buffer, mimeType);
    } catch (err) {
      await db.delete(kbDocument).where(eq(kbDocument.id, documentId));
      throw err;
    }

    await db
      .update(knowledgebase)
      .set({
        indexStatus: "stale",
        updatedAt: new Date(),
      })
      .where(eq(knowledgebase.id, kbId));

    log.info(
      "Uploaded knowledge base document (documentId: {documentId}, kbId: {kbId})",
      {
        documentId,
        kbId,
      },
    );

    return ok(row);
  },
);
