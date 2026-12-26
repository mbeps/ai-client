"use server";

import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { MAX_RECENT_UI_SPECS_SCAN } from "@/config/ui-templates";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { scanTopLevelFences } from "@/lib/generative-ui/markdown-ui-utils";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";
import {
  hashUiSpecFence,
  parseTemplateRef,
} from "@/lib/generative-ui/template-utils";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  createUiTemplateSchema,
  updateUiTemplateSchema,
} from "@/schemas/ui-template/ui-template-schema";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type {
  CreateUiTemplateInput,
  UpdateUiTemplateInput,
} from "@/types/schemas/ui-template/ui-template-schema";
import type {
  RecentUiSpecItem,
  UiTemplateItem,
} from "@/types/ui-template/ui-template";

/**
 * Converts a `uiTemplate` database row into a serializable `UiTemplateItem`.
 */
function serializeUiTemplate(
  row: typeof uiTemplate.$inferSelect,
): UiTemplateItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    spec: row.spec,
    defaultState: row.defaultState ?? {},
    enabled: row.enabled,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Validates a raw UI template spec string, rejecting `$use` references and returning
 * the normalized JSON representation on success.
 */
function validateTemplateSpecInput(
  rawSpec: string,
): { ok: true; normalizedSpec: string } | { ok: false; message: string } {
  if (parseTemplateRef(rawSpec) !== null) {
    return {
      ok: false,
      message: "Templates Cannot Reference Another Template ($use)",
    };
  }
  const parsed = parseGenerativeUISpec(rawSpec);
  if (!parsed.ok) {
    return { ok: false, message: parsed.error };
  }
  return {
    ok: true,
    normalizedSpec: JSON.stringify(parsed.spec),
  };
}

/**
 * Lists all saved UI templates owned by the authenticated user, sorted by
 * slug ascending to prevent row jitter when toggling enabled status.
 */
export const listUiTemplates = defineAction(
  async (): Promise<Result<UiTemplateItem[], CommonError>> => {
    const session = await requireSession();
    const rows = await db
      .select()
      .from(uiTemplate)
      .where(eq(uiTemplate.userId, session.user.id))
      .orderBy(asc(uiTemplate.name));
    return ok(rows.map(serializeUiTemplate));
  },
);

/**
 * Fetches a single saved UI template owned by the authenticated user by ID.
 */
export const getUiTemplateById = defineAction(
  async (id: string): Promise<Result<UiTemplateItem | null, CommonError>> => {
    const session = await requireSession();
    const cleanId = id.trim();
    if (!cleanId) {
      return ok(null);
    }
    const [row] = await db
      .select()
      .from(uiTemplate)
      .where(
        and(eq(uiTemplate.id, cleanId), eq(uiTemplate.userId, session.user.id)),
      )
      .limit(1);
    return ok(row ? serializeUiTemplate(row) : null);
  },
);

/**
 * Fetches an enabled UI template by slug for the authenticated user.
 * Used as a live hydration fallback during streaming before message persistence.
 */
export const getUiTemplateByName = defineAction(
  async (name: string): Promise<Result<UiTemplateItem | null, CommonError>> => {
    const session = await requireSession();
    const cleanSlug = name.trim().toLowerCase();
    if (!cleanSlug) {
      return ok(null);
    }
    const [row] = await db
      .select()
      .from(uiTemplate)
      .where(
        and(
          eq(uiTemplate.userId, session.user.id),
          eq(uiTemplate.name, cleanSlug),
          eq(uiTemplate.enabled, true),
        ),
      )
      .limit(1);
    return ok(row ? serializeUiTemplate(row) : null);
  },
);

/**
 * Creates a new saved UI template after validating the spec and rejecting
 * recursive `$use` template references.
 */
export const createUiTemplate = defineAction(
  async (
    input: CreateUiTemplateInput,
  ): Promise<Result<UiTemplateItem, CommonError>> => {
    const session = await requireSession();
    const validated = createUiTemplateSchema.safeParse(input);
    if (!validated.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: validated.error.issues[0].message,
      });
    }

    const specCheck = validateTemplateSpecInput(validated.data.spec);
    if (!specCheck.ok) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: specCheck.message,
      });
    }

    const [created] = await db
      .insert(uiTemplate)
      .values({
        id: crypto.randomUUID(),
        userId: session.user.id,
        name: validated.data.name,
        description: validated.data.description,
        spec: specCheck.normalizedSpec,
        defaultState: validated.data.defaultState,
        enabled: validated.data.enabled,
      })
      .returning();
    return ok(serializeUiTemplate(created));
  },
);

/**
 * Updates an owned saved UI template while preserving `lastUsedAt` and
 * re-validating the spec whenever it is modified.
 */
export const updateUiTemplate = defineAction(
  async (
    id: string,
    input: UpdateUiTemplateInput,
  ): Promise<Result<UiTemplateItem, CommonError>> => {
    const session = await requireSession();
    const validated = updateUiTemplateSchema.safeParse(input);
    if (!validated.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: validated.error.issues[0].message,
      });
    }

    const updateValues: Partial<typeof uiTemplate.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (validated.data.name !== undefined) {
      updateValues.name = validated.data.name;
    }
    if (validated.data.description !== undefined) {
      updateValues.description = validated.data.description;
    }
    if (validated.data.defaultState !== undefined) {
      updateValues.defaultState = validated.data.defaultState;
    }
    if (validated.data.enabled !== undefined) {
      updateValues.enabled = validated.data.enabled;
    }
    if (validated.data.spec !== undefined) {
      const specCheck = validateTemplateSpecInput(validated.data.spec);
      if (!specCheck.ok) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: specCheck.message,
        });
      }
      updateValues.spec = specCheck.normalizedSpec;
    }

    const [updated] = await db
      .update(uiTemplate)
      .set(updateValues)
      .where(and(eq(uiTemplate.id, id), eq(uiTemplate.userId, session.user.id)))
      .returning();

    if (!updated) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(serializeUiTemplate(updated));
  },
);

/**
 * Deletes an owned saved UI template. Historical chat messages continue
 * rendering via immutable `message.metadata.uiSnapshots` copies.
 */
export const deleteUiTemplate = defineAction(
  async (id: string): Promise<Result<{ id: string }, CommonError>> => {
    const session = await requireSession();
    const [deleted] = await db
      .delete(uiTemplate)
      .where(and(eq(uiTemplate.id, id), eq(uiTemplate.userId, session.user.id)))
      .returning({ id: uiTemplate.id });

    if (!deleted) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok({ id: deleted.id });
  },
);

/**
 * Discovers recent inline UI specs directly from assistant messages without
 * maintaining a separate history table.
 *
 * ponytail: scans the latest `MAX_RECENT_UI_SPECS_SCAN` matching assistant rows
 * using `ILIKE`. If users accumulate tens of thousands of spec messages and
 * this scan becomes slow, upgrade to a partial expression index or history table.
 */
export const listRecentUiSpecs = defineAction(
  async (): Promise<Result<RecentUiSpecItem[], CommonError>> => {
    const session = await requireSession();
    const rows = await db
      .select({
        chatId: message.chatId,
        content: message.content,
        createdAt: message.createdAt,
      })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, session.user.id),
          eq(message.role, "assistant"),
          or(
            ilike(message.content, "%```spec%"),
            ilike(message.content, "%```ui%"),
          ),
        ),
      )
      .orderBy(desc(message.createdAt))
      .limit(MAX_RECENT_UI_SPECS_SCAN);

    const seenHashes = new Set<string>();
    const results: RecentUiSpecItem[] = [];

    for (const row of rows) {
      const lines = row.content.split("\n");
      const spans = scanTopLevelFences(lines);

      for (const span of spans) {
        if (
          span.endLine === null ||
          (span.lang !== "spec" && span.lang !== "ui")
        ) {
          continue;
        }
        const rawBody = lines
          .slice(span.startLine + 1, span.endLine)
          .join("\n");
        if (parseTemplateRef(rawBody) !== null) {
          continue;
        }
        const parsed = parseGenerativeUISpec(rawBody);
        if (!parsed.ok) {
          continue;
        }
        const hash = hashUiSpecFence(rawBody);
        if (seenHashes.has(hash)) {
          continue;
        }
        seenHashes.add(hash);
        results.push({
          hash,
          previewSpec: JSON.stringify(parsed.spec),
          chatId: row.chatId,
          createdAt: row.createdAt.toISOString(),
        });
      }
    }

    return ok(results);
  },
);
