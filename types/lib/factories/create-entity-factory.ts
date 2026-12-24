import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";

/**
 * Configuration for creating a Server Action that inserts a new owned row.
 *
 * @template TSchema - Zod inference type for the input schema.
 */
export interface CreateEntityConfig<
  TSchema,
  TResult = Record<string, unknown>,
> {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /** Zod schema for validating the input payload. */
  schema: z.ZodType<TSchema>;
  /**
   * Optional transform function that maps validated data to the insert values object.
   * Receives validated data and the authenticated user's ID.
   * Omit to spread `validated` and inject `userId` automatically.
   */
  mapValues?: (validated: TSchema, userId: string) => Record<string, unknown>;
  /**
   * Optional async hook that runs **after** schema validation and **before** database insertion.
   * Receives the validated payload and the authenticated user's ID.
   * Useful for side-effect pre-checks (e.g. verifying a provider is configured).
   */
  beforeValidate?: (data: TSchema, userId: string) => Promise<void>;
  /** Optional label for audit-logging (e.g. "Project"). Suppressed when omitted. */
  auditName?: string;
  /** Optional function that returns extra context for the audit entry. */
  auditData?: (row: TResult) => Record<string, unknown>;
  /** Optional post-insert transform (e.g. redacting sensitive fields before returning). */
  transformResult?: (row: TResult) => TResult;
}
