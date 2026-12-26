import { and, eq, not } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";
import { findInstalledPublicServerForUpdate } from "@/lib/mcp/find-installed-public-server";
import { mapInstalledMcpServerRow } from "@/lib/mcp/map-installed-mcp-server-row";
import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { McpServerRow } from "@/types/mcp/mcp-server-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "mcp"]);

/**
 * Toggles a boolean flag (`enabled` or `alwaysOn`) on an owned personal MCP
 * server or an installed public community server while locking the upstream
 * row to prevent races against unpublishing.
 *
 * @param userId - Authenticated user ID.
 * @param id - Raw MCP server UUID string to validate and toggle.
 * @param flag - Boolean column to flip (`"enabled"` or `"alwaysOn"`).
 * @returns Result containing the updated redacted MCP server row.
 */
export async function toggleMcpServerFlag(
  userId: string,
  id: string,
  flag: "enabled" | "alwaysOn",
): Promise<Result<McpServerRow, CommonError>> {
  const parsedId = z.uuid().safeParse(id);
  if (!parsedId.success) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid Server ID",
    });
  }
  const validId = parsedId.data;

  const personalSet =
    flag === "enabled"
      ? { enabled: not(mcpServer.enabled), updatedAt: new Date() }
      : { alwaysOn: not(mcpServer.alwaysOn), updatedAt: new Date() };

  const [toggledPersonal] = await db
    .update(mcpServer)
    .set(personalSet)
    .where(and(eq(mcpServer.id, validId), eq(mcpServer.userId, userId)))
    .returning();

  if (toggledPersonal) {
    log.info(
      "Toggled MCP server {flag} state (serverId: {serverId}, value: {value})",
      {
        flag,
        serverId: toggledPersonal.id,
        value: toggledPersonal[flag],
      },
    );
    return ok(redactMcpServerRow({ ...toggledPersonal, isInstalled: false }));
  }

  const installSet =
    flag === "enabled"
      ? {
          enabled: not(userMcpServerInstall.enabled),
          updatedAt: new Date(),
        }
      : {
          alwaysOn: not(userMcpServerInstall.alwaysOn),
          updatedAt: new Date(),
        };

  const installedResult = await db.transaction(async (tx) => {
    const target = await findInstalledPublicServerForUpdate(
      tx,
      userId,
      validId,
    );

    if (!target) {
      return null;
    }

    const [toggledInstall] = await tx
      .update(userMcpServerInstall)
      .set(installSet)
      .where(
        and(
          eq(userMcpServerInstall.id, target.installId),
          eq(userMcpServerInstall.userId, userId),
        ),
      )
      .returning();

    if (!toggledInstall) {
      return null;
    }

    return { source: target.source, install: toggledInstall };
  });

  if (!installedResult) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Not Found",
    });
  }

  log.info(
    "Toggled installed MCP server {flag} state (serverId: {serverId}, value: {value})",
    {
      flag,
      serverId: installedResult.source.id,
      value: installedResult.install[flag],
    },
  );

  return ok(
    mapInstalledMcpServerRow(installedResult.source, installedResult.install),
  );
}
