import { and, asc, eq, inArray } from "drizzle-orm";
import { ZodError } from "zod";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { listModelsFilterSchema } from "@/schemas/providers/provider-registry";

/** Lists models for a trusted actor, independent of HTTP and Server Actions. */
export async function listModelsForUser(userId: string, filters?: unknown) {
  let validatedFilters: ReturnType<typeof listModelsFilterSchema.parse>;
  try {
    validatedFilters = listModelsFilterSchema.parse(filters);
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: error.issues[0]?.message ?? "Invalid input",
      issues: formatZodErrorIssues(error),
    });
  }

  const conditions = [eq(aiModel.userId, userId)];

  if (validatedFilters?.isEnabled !== undefined) {
    conditions.push(eq(aiModel.isEnabled, validatedFilters.isEnabled));
    // If filtering for enabled models, also ensure provider is enabled
    if (validatedFilters.isEnabled === true) {
      conditions.push(eq(aiProvider.isEnabled, true));
    }
  }

  if (validatedFilters?.providerId) {
    conditions.push(eq(aiModel.providerId, validatedFilters.providerId));
  }

  if (validatedFilters?.type === "chat") {
    conditions.push(inArray(aiModel.modelType, ["chat", "both"]));
  } else if (validatedFilters?.type === "embedding") {
    conditions.push(inArray(aiModel.modelType, ["embedding", "both"]));
  }

  try {
    const rows = await db
      .select({
        id: aiModel.id,
        providerId: aiModel.providerId,
        userId: aiModel.userId,
        modelId: aiModel.modelId,
        label: aiModel.label,
        modelType: aiModel.modelType,
        contextWindow: aiModel.contextWindow,
        embeddingDimensions: aiModel.embeddingDimensions,
        capTools: aiModel.capTools,
        capVision: aiModel.capVision,
        capReasoning: aiModel.capReasoning,
        capStructuredOutput: aiModel.capStructuredOutput,
        reasoningEffortFormat: aiModel.reasoningEffortFormat,
        modelOptions: aiModel.modelOptions,
        isManuallyAdded: aiModel.isManuallyAdded,
        isEnabled: aiModel.isEnabled,
        createdAt: aiModel.createdAt,
        updatedAt: aiModel.updatedAt,
        providerName: aiProvider.name,
        providerIsEnabled: aiProvider.isEnabled,
      })
      .from(aiModel)
      .innerJoin(
        aiProvider,
        and(
          eq(aiModel.providerId, aiProvider.id),
          eq(aiProvider.userId, userId),
        ),
      )
      .where(and(...conditions))
      .orderBy(asc(aiProvider.name), asc(aiModel.label));

    return ok(rows);
  } catch {
    return fail(maskInternalError("list user models"));
  }
}
