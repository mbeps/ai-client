"use server";

import { desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { PromptRow } from "@/types/prompt/prompt-row";
import type { Result } from "@/types/result";

/**
 * Fetches all saved prompts owned by or shared with the authenticated user,
 * ordered by most recently updated first. Shared rows carry `access`.
 *
 * @returns Result wrapping array of accessible prompts sorted by updatedAt descending.
 * @see createPrompt to create a new reusable prompt.
 * @see deletePrompt to remove a prompt.
 * @author Maruf Bepary
 */
export const listPrompts = defineAction(
  async (): Promise<Result<PromptRow[], CommonError>> => {
    const session = await requireSession();

    const [ownRows, sharedRows] = await Promise.all([
      db
        .select()
        .from(prompt)
        .where(eq(prompt.userId, session.user.id))
        .orderBy(desc(prompt.updatedAt)),
      listSharedRows("prompt", session.user.id),
    ]);

    const combined: PromptRow[] = [
      ...ownRows,
      ...sharedRows.map(({ entity, access }) => ({
        ...(entity as unknown as PromptRow),
        access,
      })),
    ].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    return ok(combined);
  },
);
