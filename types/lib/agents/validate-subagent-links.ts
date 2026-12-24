import type { db } from "@/drizzle/db";

/** Transaction-capable Drizzle executor for subagent link operations. */
export type SubagentLinkTx = Pick<
  typeof db,
  "select" | "insert" | "update" | "delete" | "execute"
>;
