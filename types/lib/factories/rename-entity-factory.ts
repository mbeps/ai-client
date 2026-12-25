import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * Configuration for creating a Server Action that renames an owned or shared row.
 */
export interface RenameEntityConfig {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /** Column name for the display-name field — defaults to `"name"`. */
  nameField?: string;
  /**
   * When `true` (default), the `id` parameter is validated as a UUID before
   * being used in the query. Set to `false` if your table uses a non-UUID
   * primary key.
   */
  validateId?: boolean;
  /** Optional schema for validating the `name` value. Falls back to a plain string when omitted. */
  nameSchema?: z.ZodType<string>;
  /** When set, authorizes via `requireAccess(..., kind, id, "update")` so editors can rename. */
  kind?: ResourceKind;
}
