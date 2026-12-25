"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { chatApprovalRegistry } from "@/lib/chat/chat-approval-registry";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { approvalDecisionSchema } from "@/schemas/chat/chat";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { ApprovalDecision } from "@/types/tool/approval";

const respondToToolApprovalSchema = z
  .object({
    assistantMessageId: idField,
    decisions: z.array(approvalDecisionSchema),
  })
  .strict();

/**
 * Submits user approval decisions for all pending tool calls on a paused
 * assistant message.
 *
 * Reads `pendingApprovals` authoritatively from PostgreSQL (never trusting
 * client-supplied tool names, arguments, or signatures), enforces completeness
 * and strict emission order, and either unblocks an in-flight subagent via
 * `chatApprovalRegistry` or dispatches `chat/approval.respond` to Inngest.
 *
 * @param rawInput - `{ assistantMessageId, decisions }` payload from the client.
 * @returns `ok({ success: true })` or a typed `CommonError` failure.
 */
export const respondToToolApproval = defineAction(
  async (
    rawInput: unknown,
  ): Promise<Result<{ success: true }, CommonError>> => {
    const session = await requireSession();
    const parsed = respondToToolApprovalSchema.safeParse(rawInput);

    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid tool approval payload",
      });
    }

    const { assistantMessageId, decisions } = parsed.data;

    const txOutcome = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          messageId: message.id,
          chatId: message.chatId,
          parentId: message.parentId,
          role: message.role,
          metadata: message.metadata,
        })
        .from(message)
        .where(eq(message.id, assistantMessageId))
        .limit(1)
        .for("update");

      if (row?.role !== "assistant") {
        return {
          kind: "fail" as const,
          error: {
            code: ERROR_CODE.NOT_FOUND,
            message: "Assistant message not found",
          },
        };
      }

      const accessResult = await requireAccess(
        session.user.id,
        "chat",
        row.chatId,
        "use",
      );
      if (!accessResult.ok) {
        return { kind: "fail" as const, error: accessResult.error };
      }

      const meta = parseMessageMetadata(row.metadata);
      if (meta.pendingApprovals.length === 0) {
        return { kind: "noop" as const };
      }

      // Only the user who initiated the turn may approve its tool calls.
      const parentUserMessageId = meta.parentUserMessageId ?? row.parentId;
      let initiatorUserId = accessResult.value.ownerId;
      if (parentUserMessageId) {
        const [parentMsg] = await tx
          .select({ authorUserId: message.authorUserId })
          .from(message)
          .where(eq(message.id, parentUserMessageId))
          .limit(1);
        initiatorUserId = parentMsg?.authorUserId ?? accessResult.value.ownerId;
      }
      if (initiatorUserId !== session.user.id) {
        return {
          kind: "fail" as const,
          error: {
            code: ERROR_CODE.FORBIDDEN,
            message:
              "Only the user who triggered this tool call can approve it",
          },
        };
      }

      const decisionMap = new Map<string, boolean>();
      for (const decision of decisions) {
        decisionMap.set(decision.approvalId, decision.approved);
      }

      const accepted: ApprovalDecision[] = [];
      for (const pending of meta.pendingApprovals) {
        const approved = decisionMap.get(pending.approvalId);
        if (approved === undefined) {
          return {
            kind: "fail" as const,
            error: {
              code: ERROR_CODE.INVALID_INPUT,
              message: "All pending tool calls must be answered together",
            },
          };
        }
        accepted.push({ approvalId: pending.approvalId, approved });
      }

      const clearPendingApprovalsInDb = async () => {
        const existingMetadata = JSON.parse(row.metadata as string) as Record<
          string,
          unknown
        >;
        await tx
          .update(message)
          .set({
            metadata: JSON.stringify({
              ...existingMetadata,
              pendingApprovals: [],
            }),
            updatedAt: new Date(),
          })
          .where(eq(message.id, assistantMessageId));
      };

      if (chatApprovalRegistry.canResolve(assistantMessageId, accepted)) {
        await clearPendingApprovalsInDb();
        return { kind: "resolve-local" as const, accepted };
      }

      if (
        meta.pendingApprovals.some((pending) => Boolean(pending.subagentId))
      ) {
        await clearPendingApprovalsInDb();
        return {
          kind: "fail" as const,
          error: {
            code: ERROR_CODE.CONFLICT,
            message:
              "Subagent tool approval session expired. Please resend your message.",
          },
        };
      }

      return {
        kind: "dispatch-inngest" as const,
        chatId: row.chatId,
        ownerId: accessResult.value.ownerId,
        meta,
        accepted,
      };
    });

    if (txOutcome.kind === "fail") {
      return fail(txOutcome.error);
    }
    if (txOutcome.kind === "noop") {
      return ok({ success: true });
    }
    if (txOutcome.kind === "resolve-local") {
      chatApprovalRegistry.resolve(assistantMessageId, txOutcome.accepted);
      return ok({ success: true });
    }

    await inngest.send({
      id: `chat-approval-${assistantMessageId}-${txOutcome.meta.approvalRound}`,
      name: "chat/approval.respond",
      data: {
        chatId: txOutcome.chatId,
        chatOwnerId: txOutcome.ownerId,
        userId: session.user.id,
        userName: session.user.name,
        userEmail: session.user.email,
        assistantMessageId,
        userMessageId: txOutcome.meta.parentUserMessageId ?? undefined,
        decisions: txOutcome.accepted,
      },
    });

    return ok({ success: true });
  },
);
