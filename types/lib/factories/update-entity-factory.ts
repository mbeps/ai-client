import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";

/**
 * Represents update entity config.
 *
 * @author Maruf Bepary
 */
export interface UpdateEntityConfig<TSchema, _TResult> {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /** Zod schema for validating the input payload (id is handled internally). */
  schema: z.ZodType<TSchema>;
  /**
   * Optional transform function to map validated data to DB values.
   * If omitted, a generic partial mapping is used which excludes undefined.
   */
  mapValues?: (validated: TSchema) => Record<string, unknown>;
}
