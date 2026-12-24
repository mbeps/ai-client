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
    expect(screen.getByRole("link", { name: "/Reviewer" })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(screen.getByRole("link", { name: "/Reviewer" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getAllByText("/run")).toHaveLength(2);
  });

  it("preserves Markdown formatting and skips mention pills inside inline code", () => {
    const { container } = render(
      <UserMessageBody
        promptIds={[]}
        prompts={[]}
        selectedSkillIds={["sk-1"]}
        skills={[
          { id: "sk-1", name: "writing-code", displayName: "Writing Code" },
        ]}
        selectedKbIds={[]}
        knowledgebases={[]}
        isEditing={false}
        displayContent="Use /writing-code with **bold** and `/writing-code` inline code"
      />,
    );

    const skillLinks = screen.getAllByRole("link", { name: "/writing-code" });
    expect(skillLinks).toHaveLength(1);
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("code")?.textContent).toBe("/writing-code");
  });

  it("renders plain Markdown without inline mention overrides when no tokens resolve", () => {
    const { container } = render(
      <UserMessageBody
        promptIds={[]}
        prompts={[]}
        selectedSkillIds={[]}
        skills={[]}
        selectedKbIds={[]}
        knowledgebases={[]}
        isEditing={false}
        displayContent="Hello **world**"
      />,
    );

    expect(container.querySelector("strong")?.textContent).toBe("world");
  });

  it("renders inline attachment pills as non-link chips when attachments are provided", () => {
    const { container } = render(
      <UserMessageBody
        promptIds={[]}
        prompts={[]}
        selectedSkillIds={[]}
        skills={[]}
        selectedKbIds={[]}
        knowledgebases={[]}
        attachments={[{ id: "att-1", name: "report.pdf" }]}
        isEditing={false}
        displayContent="Summarize /report.pdf and skip `/report.pdf`"
      />,
    );

    const pills = screen.getAllByText("/report.pdf");
    // 1 styled pill + 1 inline code span
    expect(pills).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "/report.pdf" })).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe("/report.pdf");
    expect(pills[0].parentElement?.querySelector("svg")).toBeInTheDocument();
  });
});
