"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { toEncryptedProviderValues } from "@/lib/providers/to-encrypted-provider-values";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  type ImportProviderRegistryInput,
  importProviderRegistryInputSchema,
} from "@/schemas/providers/provider-registry";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "provider"]);

/**
 * Result summary from importing a provider registry.
 *
 * Tracks the counts of created, updated, and skipped entities during a registry import.
 * All counts are non-negative integers.
 *
 * @author Maruf Bepary
 */
export type ImportRegistryResult = {
  providersCreated: number;
  providersUpdated: number;
  modelsCreated: number;
  modelsSkipped: number;
};

export type ImportRegistryError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.MODEL_DUPLICATE_IMPORT;
      readonly message: string;
      readonly duplicateCount?: number;
      readonly duplicateModelIds?: readonly string[];
    };

type IncomingModel =
  ImportProviderRegistryInput["providers"][number]["models"][number];

/** Maps an imported model definition onto an `ai_model` insert row. */
function toModelInsertRow(
  userId: string,
  providerId: string,
  model: IncomingModel,
): typeof aiModel.$inferInsert {
  return {
    providerId,
    userId,
    modelId: model.modelId,
    label: model.label,
    modelType: model.modelType,
    contextWindow: model.contextWindow,
    embeddingDimensions: model.embeddingDimensions,
    capTools: model.capabilities.tools,
    capVision: model.capabilities.vision,
    capReasoning: model.capabilities.reasoning,
    capStructuredOutput: model.capabilities.structuredOutput,
    reasoningEffortFormat: model.reasoningEffortFormat ?? "none",
    modelOptions: model.modelOptions
      ? JSON.stringify(model.modelOptions)
      : null,
    isManuallyAdded: model.isManuallyAdded,
    isEnabled: model.isEnabled ?? true,
  };
}

/**
 * Imports a provider registry export payload, creating or updating providers and nested models.
 *
 * @param input - Validated registry export structure containing providers and models
 * @returns Result containing summary counts of created/updated providers and models
 * @author Maruf Bepary
 */
export const importProviderRegistry = defineAction(
  async (
    input: ImportProviderRegistryInput,
  ): Promise<Result<ImportRegistryResult, ImportRegistryError>> => {
    const session = await requireSession();
    const parsed = importProviderRegistryInputSchema.parse(input);

    const blockedChecks = await Promise.all(
      parsed.providers.map(async (p) => ({
        baseUrl: p.baseUrl,
        blocked: await isBlockedUrl(p.baseUrl),
      })),
    );
    const blockedProvider = blockedChecks.find((check) => check.blocked);
    if (blockedProvider) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: `Provider URL "${blockedProvider.baseUrl}" is blocked by SSRF protection`,
      });
    }

    let providersCreated = 0;
    let providersUpdated = 0;
    let modelsCreated = 0;
    let modelsSkipped = 0;
    const duplicateModelIds: string[] = [];

    try {
      await db.transaction(async (tx) => {
        const [existingProviders, existingModels] = await Promise.all([
          tx
            .select()
            .from(aiProvider)
            .where(eq(aiProvider.userId, session.user.id)),
          tx
            .select({
              providerId: aiModel.providerId,
              modelId: aiModel.modelId,
            })
            .from(aiModel)
            .where(eq(aiModel.userId, session.user.id)),
        ]);

        const providerByName = new Map(
          existingProviders.map((p) => [p.name, p]),
        );
        const existingModelKeys = new Set(
          existingModels.map((m) => `${m.providerId}:${m.modelId}`),
        );
        const touchedProviderIds = new Set<string>();
        const incomingNames = new Set(parsed.providers.map((p) => p.name));
        const modelsToInsert: (typeof aiModel.$inferInsert)[] = [];

        for (const incomingProvider of parsed.providers) {
          const existingProvider =
            providerByName.get(incomingProvider.name) ??
            existingProviders.find(
              (c) =>
                c.baseUrl === incomingProvider.baseUrl &&
                !touchedProviderIds.has(c.id) &&
                !incomingNames.has(c.name),
            );

          const encrypted = toEncryptedProviderValues({
            apiKey: incomingProvider.apiKey ?? null,
            headers: incomingProvider.headers,
          });

          const provider = existingProvider
            ? (
                await tx
                  .update(aiProvider)
                  .set({
                    name: incomingProvider.name,
                    baseUrl: incomingProvider.baseUrl,
                    requiresKey: incomingProvider.requiresKey,
                    isEnabled: incomingProvider.isEnabled ?? true,
                    apiKey: encrypted.apiKey ?? existingProvider.apiKey,
                    headers: encrypted.headers ?? existingProvider.headers,
                    updatedAt: new Date(),
                  })
                  .where(eq(aiProvider.id, existingProvider.id))
                  .returning()
              )[0]
            : (
                await tx
                  .insert(aiProvider)
                  .values({
                    userId: session.user.id,
                    name: incomingProvider.name,
                    baseUrl: incomingProvider.baseUrl,
                    requiresKey: incomingProvider.requiresKey,
                    isEnabled: incomingProvider.isEnabled ?? true,
                    apiKey: encrypted.apiKey,
                    headers: encrypted.headers,
                  })
                  .returning()
              )[0];

          if (provider?.id) {
            touchedProviderIds.add(provider.id);
          }

          if (existingProvider) {
            providersUpdated += 1;
          } else {
            providersCreated += 1;
          }

          for (const incomingModel of incomingProvider.models) {
            const modelKey = `${provider.id}:${incomingModel.modelId}`;
            if (existingModelKeys.has(modelKey)) {
              modelsSkipped += 1;
              duplicateModelIds.push(incomingModel.modelId);
              continue;
            }

            existingModelKeys.add(modelKey);
            modelsToInsert.push(
              toModelInsertRow(session.user.id, provider.id, incomingModel),
            );

            modelsCreated += 1;
          }
        }

        if (duplicateModelIds.length > 0) {
          throw new AppException({
            code: ERROR_CODE.MODEL_DUPLICATE_IMPORT,
            message: `Import aborted: ${duplicateModelIds.length} duplicate model(s) already exist. No changes were saved.`,
            duplicateCount: duplicateModelIds.length,
            duplicateModelIds,
          });
        }

        const MODEL_INSERT_BATCH_SIZE = 500;
        for (
          let i = 0;
          i < modelsToInsert.length;
          i += MODEL_INSERT_BATCH_SIZE
        ) {
          await tx
            .insert(aiModel)
            .values(modelsToInsert.slice(i, i + MODEL_INSERT_BATCH_SIZE));
        }
      });
    } catch (err) {
      if (err instanceof AppException) {
        return fail(err.error as ImportRegistryError);
      }
      throw err;
    }

    log.info(
      "Provider registry imported (providers: {providersCreated}, models: {modelsCreated})",
      {
        providersCreated,
        providersUpdated,
        modelsCreated,
        modelsSkipped,
        userId: session.user.id,
      },
    );

    return ok({
      providersCreated,
      providersUpdated,
      modelsCreated,
      modelsSkipped,
    });
  },
);
