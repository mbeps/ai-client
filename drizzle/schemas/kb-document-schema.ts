import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";
import type {
  KbDocumentType,
  KbTocEntry,
} from "@/types/knowledgebase/kb-document-row";
import type { KbIngestStepsState } from "@/types/knowledgebase/kb-ingest-steps";

/**
 * Stores documents uploaded to a knowledge base, tracking ingestion status and chunk counts.
 * Many-to-one with knowledgebase and user (both CASCADE DELETE); s3Key is UNIQUE.
 * status lifecycle: pending → processing → ready | failed.
 *
 */
export const kbDocument = pgTable(
  "kb_document",
  {
    id: entityIdColumn(),
    kbId: text("kb_id")
      .notNull()
      .references(() => knowledgebase.id, { onDelete: "cascade" }),
    userId: userForeignKeyColumn(),
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    s3Key: text("s3_key").notNull(),
    // pending | processing | ready | failed
    status: text("status").notNull().default("pending"),
    statusMessage: text("status_message"),
    chunkCount: integer("chunk_count").notNull().default(0),
    tokenCount: integer("token_count").notNull().default(0),
    truncated: boolean("truncated").notNull().default(false),
    documentType: text("document_type")
      .$type<KbDocumentType>()
      .notNull()
      .default("general"),
    summary: text("summary").notNull().default(""),
    keyEntities: jsonb("key_entities").$type<string[]>().notNull().default([]),
    tableOfContents: jsonb("table_of_contents")
      .$type<KbTocEntry[]>()
      .notNull()
      .default([]),
    ingestSteps: jsonb("ingest_steps")
      .$type<KbIngestStepsState | null>()
      .default(null),
    ...timestampColumns(),
  },
  (table) => [
    index("kb_document_user_id_idx").on(table.userId),
    index("kb_document_kb_id_status_idx").on(table.kbId, table.status),
    uniqueIndex("kb_document_s3_key_idx").on(table.s3Key),
    check(
      "kb_document_status_check",
      sql`${table.status} in ('pending', 'processing', 'ready', 'failed')`,
    ),
    check("kb_document_size_check", sql`${table.size} >= 0`),
    check("kb_document_chunk_count_check", sql`${table.chunkCount} >= 0`),
    check("kb_document_token_count_check", sql`${table.tokenCount} >= 0`),
  ],
);
