import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { DbTransaction } from "@/types/db/db-transaction";

export interface DeleteEntityConfig {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /**
   * When provided, the related records on `unbind.table` will have
   * `unbind.field` set to `null` **before** the row is deleted, all inside a
   * single database transaction.
   */
  unbind?: {
    /** The related table to unbind from (e.g. `chat`). */
    table: PgTable;
    /** The foreign-key column on the related table to clear (e.g. `chat.projectId`). */
    field: string | PgColumn;
  };
  /**
   * Optional transactional hook invoked inside the delete transaction
   * with the verified deleted/owned entity IDs (for array unbinds).
   */
  onDeleteTx?: (
    tx: DbTransaction,
    userId: string,
    ids: string[],
  ) => Promise<void>;
  /**
   * Optional hook to run after the deletion is successful.
   * Receives the user ID and the IDs of the deleted entities.
   */
  onDelete?: (userId: string, ids: string[]) => Promise<void>;
}
