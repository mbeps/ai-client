"use server";

import { z } from "zod";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { defineAction } from "@/lib/factories/define-action";
import { discoverToolsAndResources } from "@/lib/mcp/discover-tools-and-resources";
import { mcpServerRowToConfig } from "@/lib/mcp/mcp-server-row-to-config";
import { resolveEffectiveMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { DiscoveredResource } from "@/types/mcp/discovered-resource";
import type { DiscoveredTool } from "@/types/mcp/discovered-tool";
import type { Result } from "@/types/result";

/**
 * Discovers available tools, resources, and prompts exposed by an MCP server.
 * Fetches the server configuration from the database and connects to it to retrieve tool metadata.
 *
 * @param serverId - UUID of the MCP server to discover tools for; must be owned by the authenticated user OR be public.
 * @returns Result with arrays of discovered tools, resources, and prompts.
 */
export const discoverMcpServerTools = defineAction(
  async (
    serverId: string,
  ): Promise<
    Result<
      {
        tools: DiscoveredTool[];
        resources: DiscoveredResource[];
        prompts: DiscoveredPrompt[];
      },
      CommonError
    >
  > => {
    const session = await requireSession();

    const parsedId = z.uuid().safeParse(serverId);
    if (!parsedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid MCP server ID",
      });
    }

    const resolved = await resolveEffectiveMcpServerRow(
      parsedId.data,
      session.user.id,
    );
    if (!resolved.ok) {
      if (resolved.reason === "disabled") {
        return ok({ tools: [], resources: [], prompts: [] });
      }
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    try {
      const discovered = await discoverToolsAndResources(
        mcpServerRowToConfig(resolved.row, session.user.id),
      );
      return ok(discovered);
    } catch (error) {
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
