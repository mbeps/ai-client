"use server";

import { desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { project } from "@/drizzle/schemas/project-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { ProjectRow } from "@/types/project/project-row";
import type { Result } from "@/types/result";

/**
 * Fetches all projects owned by or shared with the authenticated user,
 * ordered by most recently updated first. Shared rows carry `access`.
 *
 * @returns Result wrapping array of accessible projects sorted by updatedAt descending.
 * @see createProject to create a new project.
 * @see getProject to fetch a single project with all details.
 * @author Maruf Bepary
 */
export const listProjects = defineAction(
  async (): Promise<Result<ProjectRow[], CommonError>> => {
    const session = await requireSession();
    const [ownRows, sharedRows] = await Promise.all([
      db
        .select()
        .from(project)
        .where(eq(project.userId, session.user.id))
        .orderBy(desc(project.updatedAt)),
      listSharedRows("project", session.user.id),
    ]);
    const combined: ProjectRow[] = [
      ...ownRows,
      ...sharedRows.map(({ entity, access }) => ({
        ...(entity as unknown as ProjectRow),
        access,
      })),
    ].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    return ok(combined);
  },
);
