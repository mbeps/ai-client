import type { db } from "@/drizzle/db";
import type { DbTransaction } from "@/types/db/db-transaction";

/** Drizzle database client or active transaction executor. */
export type DbExecutor = typeof db | DbTransaction;
