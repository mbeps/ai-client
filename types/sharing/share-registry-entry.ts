import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { chatShare } from "@/drizzle/schemas/share-schema";

/** Wires one resource kind to its table and its grant table. */
export interface ShareRegistryEntry {
  table: PgTable & { id: AnyPgColumn; userId: AnyPgColumn };
  shareTable: typeof chatShare;
}
