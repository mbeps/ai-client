import type { db } from "@/drizzle/db";
import type { DbTransaction } from "@/types/db/db-transaction";

export type DbExecutor = typeof db | DbTransaction;
