import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPageClient } from "@/components/chat/chat-page-client";
import type { Chat } from "@/types/chat/chat";

let lastChatUiProps: Record<string, unknown> | null = null;

vi.mock("@/components/chat/chat-ui", () => ({
  ChatUI: (props: Record<string, unknown>) => {
    lastChatUiProps = props;
    return <div data-testid="chat-ui" />;
  },
}));

const mockUpsertChat = vi.fn();
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: { upsertChat: typeof mockUpsertChat }) => unknown) =>
    selector({ upsertChat: mockUpsertChat }),
}));

function createMockChat(id: string): Chat {
  return {
    id,
    title: "Test Chat",
    createdAt: new Date(),
    updatedAt: new Date(),
    messages: {},
    currentLeafId: null,
  } as unknown as Chat;
}

describe("ChatPageClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lastChatUiProps = null;
  });

  it("upserts initialChat on mount and passes hasHydrated=true to ChatUI", () => {
    const chat = createMockChat("chat-1");
    render(<ChatPageClient initialChat={chat} />);

    expect(mockUpsertChat).toHaveBeenCalledWith(chat);
    expect(lastChatUiProps?.chatId).toBe("chat-1");
    expect(lastChatUiProps?.initialChat).toBe(chat);
    expect(lastChatUiProps?.hasHydrated).toBe(true);
    expect(lastChatUiProps?.initialMessage).toBeUndefined();
    expect(lastChatUiProps?.onInitialMessageSent).toBeUndefined();
  });

  it("re-hydrates and updates hasHydrated when initialChat.id changes", () => {
    const chat1 = createMockChat("chat-1");
    const chat2 = createMockChat("chat-2");
    const { rerender } = render(<ChatPageClient initialChat={chat1} />);

    expect(mockUpsertChat).toHaveBeenCalledWith(chat1);
    expect(lastChatUiProps?.hasHydrated).toBe(true);

    rerender(<ChatPageClient initialChat={chat2} />);

    expect(mockUpsertChat).toHaveBeenCalledWith(chat2);
    expect(lastChatUiProps?.chatId).toBe("chat-2");
    expect(lastChatUiProps?.hasHydrated).toBe(true);
  });
});
