import type { db } from "@/drizzle/db";

/** Transaction methods required by reference cleanup operations. */
export type UpdateTx = Pick<typeof db, "update" | "select">;
