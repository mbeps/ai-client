import { beforeEach, describe, expect, it, vi } from "vitest";
import ChatsPage from "@/app/(main)/chats/page";

const { owned, shared } = vi.hoisted(() => ({ owned: vi.fn(), shared: vi.fn() }));
vi.mock("@/actions/chats/list-chats", () => ({ listChats: owned }));
vi.mock("@/actions/chats/list-shared-chats", () => ({ listSharedChats: shared }));
vi.mock("@/app/(main)/chats/_components/chats-client", () => ({
  ChatsClient: () => null,
}));

describe("ChatsPage", () => {
  beforeEach(() => {
    owned.mockResolvedValue({ ok: true, value: [] });
    shared.mockResolvedValue({ ok: true, value: [] });
  });

  it("keeps owned rows when shared chats cannot load", async () => {
    owned.mockResolvedValueOnce({ ok: true, value: [{ id: "chat-1", title: "Available" }] });
    shared.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" } });
    const page = await ChatsPage();
    expect(page.props.initialChats).toMatchObject([{ id: "chat-1", title: "Available" }]);
    expect(page.props.initialSharedChats).toEqual([]);
    expect(page.props.unavailableSources).toEqual(["shared chats"]);
  });

  it("distinguishes an empty success from missing auth", async () => {
    const page = await ChatsPage();
    expect(page.props.unavailableSources).toEqual([]);
    owned.mockResolvedValueOnce({ ok: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
    await expect(ChatsPage()).rejects.toThrow("NEXT_REDIRECT");
  });
});
