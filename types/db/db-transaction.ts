import type { db } from "@/drizzle/db";

/** Transaction client passed by the application database to transaction callbacks. */
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
