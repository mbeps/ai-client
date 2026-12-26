import "./load-env";
import { and, asc, eq, gt, isNotNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { extractBinaryFilePayload } from "@/lib/attachments/file-payload-extractor";
import {
  buildPersistedFileRef,
  persistToolFile,
} from "@/lib/attachments/persist-tool-file";
import { getLogger } from "@/lib/logger";

import type {
  MigrateInlineToolFilesOptions,
  MigrateInlineToolFilesSummary,
} from "@/types/scripts/migrate-inline-tool-files-to-s3";

const log = getLogger(["app", "scripts", "migrate-inline-tool-files"]);


function parseCliArgs(argv: readonly string[]): MigrateInlineToolFilesOptions {
  const apply = argv.includes("--apply");
  const batchArg = argv.find((a) => a.startsWith("--batch-size="));
  const parsedBatch = batchArg ? Number.parseInt(batchArg.split("=")[1], 10) : 50;
  const batchSize =
    Number.isFinite(parsedBatch) && parsedBatch > 0 ? parsedBatch : 50;
  return { apply, batchSize };
}

function isAlreadyPersistedRef(result: unknown): boolean {
  return Boolean(
    result &&
      typeof result === "object" &&
      (result as Record<string, unknown>).s3Persisted === true,
  );
}

function findMatchingArgs(
  toolCalls: unknown[],
  toolCallId: unknown,
): unknown {
  const match = toolCalls.find(
    (tc) =>
      tc &&
      typeof tc === "object" &&
      (tc as Record<string, unknown>).toolCallId === toolCallId,
  );
  return match && typeof match === "object"
    ? (match as Record<string, unknown>).args
    : undefined;
}

async function migrateMessageRow(
  row: { id: string; userId: string; metadata: string },
  apply: boolean,
  summary: MigrateInlineToolFilesSummary,
): Promise<void> {
  let meta: Record<string, unknown>;
  try {
    const parsed = JSON.parse(row.metadata);
    if (!parsed || typeof parsed !== "object") return;
    meta = parsed as Record<string, unknown>;
  } catch {
    summary.skippedErrors += 1;
    return;
  }

  if (!Array.isArray(meta.toolResults)) return;
  const toolCalls = Array.isArray(meta.toolCalls) ? meta.toolCalls : [];
  let changed = false;

  for (const rawEntry of meta.toolResults) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const entry = rawEntry as Record<string, unknown>;
    if (isAlreadyPersistedRef(entry.result)) continue;

    const matchingArgs = findMatchingArgs(toolCalls, entry.toolCallId);
    const extracted = extractBinaryFilePayload(entry.result, matchingArgs);
    if (!extracted || extracted.kind === "oversized") continue;

    const fileBuffer = Buffer.from(extracted.base64, extracted.encoding);
    const toolName =
      typeof entry.toolName === "string" && entry.toolName
        ? entry.toolName
        : "tool";
    const filename = extracted.filename || `${toolName}-output.bin`;

    if (!apply) {
      summary.migratedFiles += 1;
      summary.bytesMoved += fileBuffer.length;
      changed = true;
      continue;
    }

    const persisted = await persistToolFile({
      userId: row.userId,
      owner: { kind: "chat", messageId: row.id },
      fileBuffer,
      filename,
      mimeType: extracted.mimeType,
      s3Prefix: "agent-outputs",
    });

    if (!persisted.ok) {
      summary.skippedErrors += 1;
      continue;
    }

    entry.result = buildPersistedFileRef({
      attachmentId: persisted.attachmentRow.id,
      filename: persisted.attachmentRow.name,
      mimeType: persisted.attachmentRow.mimeType,
      size: persisted.attachmentRow.size,
      key: persisted.key,
    });
    summary.migratedFiles += 1;
    summary.bytesMoved += fileBuffer.length;
    changed = true;
  }

  if (!changed) return;
  summary.migratedMessages += 1;

  if (apply) {
    await db
      .update(message)
      .set({ metadata: JSON.stringify(meta) })
      .where(eq(message.id, row.id));
  }
}

/**
 * Scans assistant messages containing inline base64 tool outputs, persists
 * each binary payload to S3 as an `attachment` row, and rewrites the tool
 * result to a slim `PersistedToolFileRef`.
 */
export async function migrateInlineToolFiles(
  options: MigrateInlineToolFilesOptions,
): Promise<MigrateInlineToolFilesSummary> {
  const batchSize = options.batchSize ?? 50;
  const summary: MigrateInlineToolFilesSummary = {
    scannedMessages: 0,
    migratedMessages: 0,
    migratedFiles: 0,
    bytesMoved: 0,
    skippedErrors: 0,
  };

  let cursorId = "";
  while (true) {
    const baseCondition = and(
      eq(message.role, "assistant"),
      isNotNull(message.metadata),
    );
    const whereClause = cursorId
      ? and(baseCondition, gt(message.id, cursorId))
      : baseCondition;

    const batch = await db
      .select({
        id: message.id,
        metadata: message.metadata,
        userId: chat.userId,
      })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(whereClause)
      .orderBy(asc(message.id))
      .limit(batchSize);

    if (batch.length === 0) break;

    for (const row of batch) {
      cursorId = row.id;
      summary.scannedMessages += 1;
      if (!row.metadata) continue;
      await migrateMessageRow(
        { id: row.id, userId: row.userId, metadata: row.metadata },
        options.apply,
        summary,
      );
    }

    if (batch.length < batchSize) break;
  }

  return summary;
}

if (
  typeof process !== "undefined" &&
  process.argv[1]?.includes("migrate-inline-tool-files-to-s3")
) {
  const options = parseCliArgs(process.argv.slice(2));
  void migrateInlineToolFiles(options).then((summary) => {
    log.info(
      "Inline tool file migration finished (apply={apply})",
      { apply: options.apply, ...summary },
    );
    console.log(
      JSON.stringify({ mode: options.apply ? "apply" : "dry-run", ...summary }, null, 2),
    );
  });
}
