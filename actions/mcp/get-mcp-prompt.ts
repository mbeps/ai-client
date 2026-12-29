"use server";

import { z } from "zod";
import { MCP_SETTINGS } from "@/config/mcp";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { defineAction } from "@/lib/factories/define-action";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { withMcpServer } from "@/lib/mcp/with-mcp-server";
import { withTimeout } from "@/lib/mcp/with-timeout";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";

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
  ) => {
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

      const promptResult = await withMcpServer(config, (client) =>
        withTimeout(
          client.getPrompt({ name: promptName, arguments: args }),
          MCP_SETTINGS.MCP_TIMEOUT_MS,
          `getPrompt ${promptName}`,
        ),
      );
      return ok(promptResult);
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        return fail({
          code: ERROR_CODE.UPSTREAM_HTTP,
          message: "MCP prompt request timed out",
        });
      }
      if (
        error instanceof AppException &&
        (error.error.code === ERROR_CODE.INVALID_INPUT ||
          error.error.code === ERROR_CODE.FORBIDDEN)
      ) {
        return fail(error.error);
      }
      if (error instanceof ProviderKeyCorruptedError) {
        return fail({ code: error.code, message: error.message });
      }
      throw error;
    }
  },
);
