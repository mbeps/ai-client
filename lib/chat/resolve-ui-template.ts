import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "ui-templates"]);

export interface ResolvedUiTemplate {
  id: string;
  name: string;
  description: string;
  spec: string;
  defaultState: Record<string, unknown>;
}

/**
 * Fetches an enabled UI template owned by `userId` matching `slug`.
 */
export async function findEnabledUiTemplate(
  userId: string,
  slug: string,
): Promise<ResolvedUiTemplate | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) {
    return null;
  }
  const [found] = await db
    .select({
      id: uiTemplate.id,
      name: uiTemplate.name,
      description: uiTemplate.description,
      spec: uiTemplate.spec,
      defaultState: uiTemplate.defaultState,
    })
    .from(uiTemplate)
    .where(
      and(
        eq(uiTemplate.userId, userId),
        eq(uiTemplate.name, cleanSlug),
        eq(uiTemplate.enabled, true),
      ),
    )
    .limit(1);

  return found ?? null;
}

/**
 * Updates `lastUsedAt` for the given template IDs scoped to `userId`.
 * Logs failures as warnings so recency tracking never breaks read/stream paths.
 */
export async function touchUiTemplatesLastUsed(
  userId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  try {
    await db
      .update(uiTemplate)
      .set({ lastUsedAt: new Date() })
      .where(and(eq(uiTemplate.userId, userId), inArray(uiTemplate.id, ids)));
  } catch (err) {
    log.warn("Failed to update UI template lastUsedAt: {error}", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
