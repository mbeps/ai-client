import { eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import { getLogger } from "@/lib/logger";
import { normaliseScratchpadPath } from "@/lib/subagents/normalise-scratchpad-path";

const log = getLogger(["app", "subagents", "scratchpad"]);

/**
 * Maximum allowed UTF-8 byte size for a single scratchpad file (1 MB).
 */
export const MAX_SCRATCHPAD_CONTENT_BYTES = 1_000_000;

/**
 * Maximum number of scratchpad files allowed per assistant message.
 */
export const MAX_SCRATCHPAD_FILES_PER_MESSAGE = 50;

/**
 * Maximum total UTF-8 bytes allowed across all scratchpad files for one message (5 MB).
 */
export const MAX_SCRATCHPAD_TOTAL_BYTES_PER_MESSAGE = 5_000_000;

/**
 * Represents upsert scratchpad params.
 *
 * @author Maruf Bepary
 */
interface UpsertScratchpadParams {
  chatId: string;
  messageId: string;
  filePath: string;
  content: string;
  writtenByRole: string;
}

/**
 * Inserts or updates an intermediate file in the subagent scratchpad atomically. Automatically increments version if the file already exists for this message.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function upsertScratchpadFile(
  params: UpsertScratchpadParams,
): Promise<{ id: string; filePath: string; version: number }> {
  const contentBytes = Buffer.byteLength(params.content, "utf8");
  if (contentBytes > MAX_SCRATCHPAD_CONTENT_BYTES) {
    throw new Error("Scratchpad file content exceeds 1 MB limit");
  }
  const filePath = normaliseScratchpadPath(params.filePath);

  const existingFiles = await db
    .select({
      filePath: subagentScratchpad.filePath,
      sizeBytes: sql<number>`octet_length(${subagentScratchpad.content})`,
    })
    .from(subagentScratchpad)
    .where(eq(subagentScratchpad.messageId, params.messageId));

  const existingEntry = existingFiles.find((f) => f.filePath === filePath);
  if (
    !existingEntry &&
    existingFiles.length >= MAX_SCRATCHPAD_FILES_PER_MESSAGE
  ) {
    throw new Error(
      `Scratchpad file limit (${MAX_SCRATCHPAD_FILES_PER_MESSAGE} files per message) exceeded`,
    );
  }

  const currentTotalBytes = existingFiles.reduce(
    (sum, f) => sum + (Number(f.sizeBytes) || 0),
    0,
  );
  const replacedBytes = existingEntry
    ? Number(existingEntry.sizeBytes) || 0
    : 0;
  if (
    currentTotalBytes - replacedBytes + contentBytes >
    MAX_SCRATCHPAD_TOTAL_BYTES_PER_MESSAGE
  ) {
    throw new Error("Scratchpad total storage exceeds 5 MB per message limit");
  }

  const [row] = await db
    .insert(subagentScratchpad)
    .values({
      chatId: params.chatId,
      messageId: params.messageId,
      filePath,
      content: params.content,
      writtenByRole: params.writtenByRole,
      version: 1,
    })
    .onConflictDoUpdate({
      target: [subagentScratchpad.messageId, subagentScratchpad.filePath],
      set: {
        content: params.content,
        writtenByRole: params.writtenByRole,
        version: sql`${subagentScratchpad.version} + 1`,
        updatedAt: new Date(),
      },
    })
    .returning({
      id: subagentScratchpad.id,
      filePath: subagentScratchpad.filePath,
      version: subagentScratchpad.version,
    });

  log.debug(
    "Upserted scratchpad file (messageId: {msgId}, path: {path}, v: {v})",
    {
      msgId: params.messageId,
      path: filePath,
      v: row.version,
    },
  );

  return row;
}
