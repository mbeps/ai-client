"use server";

import { getClientSubscriptionToken } from "inngest/react";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { chatChannel } from "@/lib/inngest/chat-channel";
import { inngest } from "@/lib/inngest/client";
import { requireAccess } from "@/lib/permissions/require-access";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

type ChatRealtimeToken = Awaited<ReturnType<typeof getClientSubscriptionToken>>;

/**
 * Server action to mint an authorized subscription token for the chat Inngest Realtime channel.
 * Allows any user with `read` access on the chat (including viewers) to subscribe to live streams.
 *
 * @param chatId - UUID of the chat channel to generate a realtime subscription token for
 * @returns Client subscription token string wrapped in Result
 * @author Maruf Bepary
 */
export const getChatRealtimeToken = defineAction(
  async (chatId: string): Promise<Result<ChatRealtimeToken, CommonError>> => {
    const session = await requireSession();

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      chatId,
      "read",
    );

    if (!accessResult.ok) {
      return accessResult;
    }

    const ch = chatChannel({ chatId });

    const token = await getClientSubscriptionToken(inngest, {
      channel: ch,
      topics: ["stream"],
    });

    return ok(token);
  },
);
