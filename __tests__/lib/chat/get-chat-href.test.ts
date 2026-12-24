import { describe, expect, it } from "vitest";
import { getChatHref } from "@/lib/chat/get-chat-href";

describe("getChatHref", () => {
  it("prefers project route when projectId is set", () => {
    expect(
      getChatHref({
        id: "chat-1",
        projectId: "proj-1",
        agentId: "agent-1",
      }),
    ).toBe("/projects/proj-1/chat-1");
  });

  it("uses agent route when projectId is absent and agentId is set", () => {
    expect(
      getChatHref({
        id: "chat-1",
        projectId: null,
        agentId: "agent-1",
      }),
    ).toBe("/agents/agent-1/chat-1");
  });

  it("uses standalone chat route when neither projectId nor agentId is set", () => {
    expect(getChatHref({ id: "chat-1" })).toBe("/chats/chat-1");
    expect(
      getChatHref({ id: "chat-1", projectId: null, agentId: null }),
    ).toBe("/chats/chat-1");
  });
});
