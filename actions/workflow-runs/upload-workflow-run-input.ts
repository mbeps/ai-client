"use server";

import { randomUUID } from "crypto";
import { inArray } from "drizzle-orm";
import {
  ALLOWED_SPREADSHEET_TYPES,
  MAX_SPREADSHEET_SIZE_BYTES,
} from "@/config/attachments";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { resolveMimeType } from "@/lib/attachments/resolve-mime-type";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  lockAndCheckUserStorage,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import { uploadObject } from "@/lib/storage/upload-object";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const MAX_WORKFLOW_INPUT_FILES = 20;

export type UploadWorkflowRunInputError =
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
 * Uploads input files for a manual workflow run using DB-first batch insert
 * and parallel S3 upload with compensating cleanup on storage failure.
 */
export const uploadWorkflowRunInput = defineAction(
  async (
    formData: FormData,
  ): Promise<
    Result<{ id: string; name: string }[], UploadWorkflowRunInputError>
  > => {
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

    const rawEntries = formData.getAll("files");
    if (rawEntries.length === 0) {
      return ok([]);
    }
    if (rawEntries.length > MAX_WORKFLOW_INPUT_FILES) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `At most ${MAX_WORKFLOW_INPUT_FILES} input files may be uploaded at once.`,
      });
    }

    const files = rawEntries.filter(
      (entry): entry is File => entry instanceof File,
    );
    if (files.length !== rawEntries.length) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "All uploaded entries must be valid files.",
      });
    }

    const prepared: Array<{
      id: string;
      name: string;
      mimeType: string;
      size: number;
      key: string;
      buffer: Buffer;
    }> = [];

    let cumulativeBytes = 0;
    for (const file of files) {
      const resolvedMimeType = await resolveMimeType(file);
      if (!ALLOWED_SPREADSHEET_TYPES.has(resolvedMimeType)) {
        return fail({
          code: ERROR_CODE.UNSUPPORTED_FILE_TYPE,
          message: `File type "${resolvedMimeType || "unknown"}" is not supported. Only spreadsheet files are allowed.`,
        });
      }
      if (file.size > MAX_SPREADSHEET_SIZE_BYTES) {
        return fail({
          code: ERROR_CODE.FILE_TOO_LARGE,
          message: `File "${file.name}" exceeds the maximum size of 50 MB.`,
        });
      }
      cumulativeBytes += file.size;
      if (cumulativeBytes > MAX_SPREADSHEET_SIZE_BYTES) {
        return fail({
          code: ERROR_CODE.FILE_TOO_LARGE,
          message:
            "Total uploaded input batch exceeds the maximum size of 50 MB.",
        });
      }

      const id = randomUUID();
      const safeName = sanitiseFilename(file.name);
      const key = `workflow-inputs/${session.user.id}/${id}-${safeName}`;
      const buffer = Buffer.from(await file.arrayBuffer());
      prepared.push({
        id,
        name: file.name,
        mimeType: resolvedMimeType,
        size: file.size,
        key,
        buffer,
      });
    }

    const txResult = await db.transaction(async (tx) => {
      if (
        !(await lockAndCheckUserStorage(tx, session.user.id, cumulativeBytes))
      ) {
        return fail({
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
          message: STORAGE_LIMIT_MESSAGE,
        });
      }

      const rows = await tx
        .insert(attachment)
        .values(
          prepared.map((item) => ({
            id: item.id,
            messageId: null,
            workflowRunId: null,
            userId: session.user.id,
            name: item.name,
            mimeType: item.mimeType,
            size: item.size,
            key: item.key,
          })),
        )
        .returning({ id: attachment.id, name: attachment.name });

      return ok(rows);
    });

    if (!txResult.ok) {
      return txResult;
    }
    const inserted = txResult.value;

    const uploadResults = await Promise.allSettled(
      prepared.map((item) =>
        uploadObject(item.key, item.buffer, item.mimeType),
      ),
    );
    const firstFailure = uploadResults.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (firstFailure) {
      await db.delete(attachment).where(
        inArray(
          attachment.id,
          inserted.map((r) => r.id),
        ),
      );
      await sweepOrphanedAttachmentKeys(prepared.map((item) => item.key));
      throw firstFailure.reason;
    }

    return ok(inserted.map((row) => ({ id: row.id, name: row.name })));
  },
);
