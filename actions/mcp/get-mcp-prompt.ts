"use server";

import { z } from "zod";
import { MCP_SETTINGS } from "@/config/mcp";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { withMcpServer } from "@/lib/mcp/with-mcp-server";
import { withTimeout } from "@/lib/mcp/with-timeout";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp"]);

const getMcpPromptInputSchema = z.object({
  serverId: z.uuid(),
  promptName: z.string().min(1).max(200),
  args: z
    .record(z.string().max(100), z.string().max(10_000))
    .refine((r) => Object.keys(r).length <= 50, "Too many prompt arguments")
    .optional(),
});

/**
 * Retrieves a specific prompt from an MCP server.
 * Ensures strict tenant isolation: non-owners can only access public servers
 * they have installed, and execute with subscriber headers rather than publisher headers.
 *
 * @param serverId - The unique ID of the MCP server
 * @param promptName - The name of the prompt to retrieve
 * @param args - Optional arguments for the prompt
 * @returns Result with prompt result including messages
 * @author Maruf Bepary
 */
export const getMcpPrompt = defineAction(
  async (
    serverId: string,
    promptName: string,
    args?: Record<string, string>,
  ): Promise<Result<unknown, CommonError>> => {
    const session = await requireSession();

    const parsed = getMcpPromptInputSchema.safeParse({
      serverId,
      promptName,
      args,
    });
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }

    const resolved = await resolveEffectiveMcpServerRow(
      parsed.data.serverId,
      session.user.id,
    );
    if (!resolved.ok) {
      return fail({
        code:
          resolved.reason === "disabled"
            ? ERROR_CODE.FORBIDDEN
            : ERROR_CODE.NOT_FOUND,
        message:
          resolved.reason === "disabled"
            ? "MCP server is disabled"
            : "Not Found",
      });
    }

    const effectiveRow = resolved.row;

    // 2. Connect and fetch prompt
    try {
      const config = mcpServerRowToConfig(effectiveRow, session.user.id);

      const promptResult = await withMcpServer(config, async (client) => {
        try {
          const result = await withTimeout(
            client.getPrompt({
              name: promptName,
              arguments: args,
            }),
            MCP_SETTINGS.MCP_TIMEOUT_MS,
            `getPrompt ${promptName}`,
          );

          return result;
        } catch (error) {
          log.error(
            "Failed to get prompt '{promptName}' from server '{serverName}': {error}",
            {
              promptName,
              serverName: effectiveRow.name,
              error: error instanceof Error ? error.message : String(error),
              userId: session.user.id,
            },
          );
          throw error;
        }
      });

      return ok(promptResult);
    } catch (error) {
      if (error instanceof AppException) {
        return fail(error.error);
      }
      if (error instanceof ProviderKeyCorruptedError) {
        return fail({ code: error.code, message: error.message });
      }
      log.error("Error in getMcpPrompt: {error}", {
        error: error instanceof Error ? error.message : String(error),
        userId: session?.user?.id,
      });
      throw error;
    }
  },
);
