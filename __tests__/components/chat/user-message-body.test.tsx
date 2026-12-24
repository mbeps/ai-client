import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UserMessageBody } from "@/components/chat/message/user-message-body";

describe("UserMessageBody inline mentions", () => {
  it("renders inline clickable pills for repeated mentions and keeps context chips deduplicated", () => {
    render(
      <UserMessageBody
        promptIds={["p-1", "mcp:srv:run"]}
        prompts={[{ id: "p-1", title: "Summarize", shortcut: "sum" }]}
        selectedSkillIds={["sk-1"]}
        skills={[
          { id: "sk-1", name: "writing-code", displayName: "Writing Code" },
        ]}
        selectedKbIds={["kb-1"]}
        knowledgebases={[
          {
            id: "kb-1",
            userId: "u1",
            name: "Docs",
            documentCount: 1,
            indexStatus: "ready",
            createdAt: new Date(),
            updatedAt: new Date(),
          } as any,
        ]}
        assistant={{ id: "a-1", name: "Reviewer" }}
        isEditing={false}
        displayContent="/writing-code use /writing-code with /sum /run /Docs /Reviewer"
      />,
    );

    // 2 inline + 1 context chip above for /writing-code
    const skillLinks = screen.getAllByRole("link", { name: "/writing-code" });
    expect(skillLinks).toHaveLength(2);
    expect(skillLinks[0]).toHaveAttribute("href", "/settings/skills/sk-1");
    expect(
      screen.getByRole("link", { name: "/Writing Code" }),
    ).toHaveAttribute("href", "/settings/skills/sk-1");

    // Prompt, KB, assistant inline links
    expect(screen.getAllByRole("link", { name: "/sum" })).toHaveLength(2);
    expect(screen.getByRole("link", { name: "/Docs" })).toHaveAttribute(
      "href",
      "/knowledgebases/kb-1",
    );
    expect(screen.getByRole("link", { name: "/Reviewer" })).toHaveAttribute(
      "href",
      "/agents/a-1",
    );
    expect(screen.getAllByText("/run")).toHaveLength(2);
  });
});
