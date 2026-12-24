"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { redactProviderRow } from "@/lib/providers/redact-provider-row";
import { toEncryptedProviderValues } from "@/lib/providers/to-encrypted-provider-values";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { updateProviderSchema } from "@/schemas/providers/provider-registry";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";
import type { Result } from "@/types/result";
import type { UpdateProviderInput } from "@/types/schemas/providers/provider-registry";

/**
 * Decides which encrypted credential columns to write. Omitted fields keep the
 * stored ciphertext; `requiresKey: false` wipes the key; `clearHeaders` wipes headers.
 */
function resolveCredentialUpdates(
  parsed: UpdateProviderInput,
  existing: AiProviderRow,
): { apiKey?: string | null; headers?: string | null } {
  const touchesSecrets = "apiKey" in parsed || "headers" in parsed;
  const encrypted = touchesSecrets
    ? toEncryptedProviderValues({
        apiKey: parsed.apiKey,
        headers: parsed.headers,
      })
    : null;

  const shouldClearApiKey = parsed.requiresKey === false && !parsed.apiKey;
  let apiKey: { apiKey?: string | null } = {};
  if (shouldClearApiKey) {
    apiKey = { apiKey: null };
  } else if (encrypted) {
    apiKey = { apiKey: encrypted.apiKey ?? existing.apiKey };
  }

  let headers: { headers?: string | null } = {};
  if (parsed.clearHeaders) {
    headers = { headers: null };
  } else if (encrypted) {
    headers = { headers: encrypted.headers ?? existing.headers };
  }

  return { ...apiKey, ...headers };
}

/**
 * Updates an existing AI provider configuration with partial field updates.
 * Re-encrypts sensitive fields (API key, headers) if provided.
 * If API key or headers are not included in update, existing encrypted values are preserved.
 * Enforces ownership check before modifying provider.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param providerId - UUID of the provider to update; must be owned by the authenticated user.
 * @param input - Partial provider update object.
 * @returns Result containing the updated provider record with encrypted credentials.
 * @author Maruf Bepary
 */
export const updateProvider = defineAction(
  async (
    providerId: string,
    input: UpdateProviderInput,
  ): Promise<Result<AiProviderRow, CommonError>> => {
    const session = await requireSession();
    const validatedProviderId = idField.parse(providerId);
    const parsed = updateProviderSchema.parse(input);

    if (parsed.baseUrl !== undefined && (await isBlockedUrl(parsed.baseUrl))) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "Provider URL is blocked by SSRF protection",
      });
    }

    const [existing] = await db
      .select()
      .from(aiProvider)
      .where(
        and(
          eq(aiProvider.id, validatedProviderId),
          eq(aiProvider.userId, session.user.id),
        ),
      );

    if (!existing) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const credentials = resolveCredentialUpdates(parsed, existing);

    const [updated] = await db
      .update(aiProvider)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.baseUrl !== undefined ? { baseUrl: parsed.baseUrl } : {}),
        ...(parsed.isEnabled !== undefined
          ? { isEnabled: parsed.isEnabled }
          : {}),
        ...(parsed.requiresKey !== undefined
          ? { requiresKey: parsed.requiresKey }
          : {}),
        ...credentials,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(aiProvider.id, validatedProviderId),
          eq(aiProvider.userId, session.user.id),
        ),
      )
      .returning();

    if (!updated) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(redactProviderRow(updated));
  },
);
