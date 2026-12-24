"use server";

import { count, eq } from "drizzle-orm";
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
import { createProviderSchema } from "@/schemas/providers/provider-registry";
import type { CommonError } from "@/types/error/common-error";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";
import type { Result } from "@/types/result";
import type { CreateProviderInput } from "@/types/schemas/providers/provider-registry";

const MAX_PROVIDERS_PER_USER = 100;

/**
 * Creates a new AI provider configuration for the authenticated user.
 * Encrypts sensitive fields (API key and custom headers) before storing in database.
 * Supports OpenAI-compatible providers with customisable base URLs and authentication headers.
 * Runs on server only — invoked from client via Server Action.
 *
 * @param input - Provider configuration object validated against createProviderSchema.
 * @returns Result containing the newly created provider record with encrypted credentials.
 * @author Maruf Bepary
 */
export const createProvider = defineAction(
  async (
    input: CreateProviderInput,
  ): Promise<Result<AiProviderRow, CommonError>> => {
    const session = await requireSession();
    const parsed = createProviderSchema.parse(input);

    if (await isBlockedUrl(parsed.baseUrl)) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "Provider URL is blocked by SSRF protection",
      });
    }

    const [{ total }] = await db
      .select({ total: count() })
      .from(aiProvider)
      .where(eq(aiProvider.userId, session.user.id));

    if (total >= MAX_PROVIDERS_PER_USER) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Maximum of ${MAX_PROVIDERS_PER_USER} providers per user reached`,
      });
    }

    const encrypted = toEncryptedProviderValues({
      apiKey: parsed.apiKey,
      headers: parsed.headers,
    });

    const [created] = await db
      .insert(aiProvider)
      .values({
        userId: session.user.id,
        name: parsed.name,
        baseUrl: parsed.baseUrl,
        apiKey: encrypted.apiKey,
        headers: encrypted.headers,
        isEnabled: parsed.isEnabled ?? true,
        requiresKey: parsed.requiresKey ?? true,
      })
      .returning();

    return ok(redactProviderRow(created));
  },
);
