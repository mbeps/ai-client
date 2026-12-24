import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MentionCommands } from "@/components/chat/mention-commands";
import type { MentionItem } from "@/types/hooks/chat/use-mention-commands";

describe("MentionCommands", () => {
  const onSelect = vi.fn();
  const onClose = vi.fn();

  it("renders skills section heading with icon and without item icons", () => {
    const items: MentionItem[] = [
      {
        id: "skill-1",
        name: "test-skill",
        displayName: "Test Skill",
        description: "A test skill",
        isSkill: true,
      } as any,
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getByText("Test Skill")).toBeInTheDocument();
    expect(screen.getByText("/test-skill")).toBeInTheDocument();

    const groupHeading = container.querySelector("[cmdk-group-heading]");
    expect(groupHeading).toBeInTheDocument();
    expect(groupHeading?.querySelector("svg")).toBeInTheDocument();

    const commandItem = container.querySelector("[cmdk-item]");
    expect(commandItem?.querySelector("svg")).toBeNull();
  });

  it("renders prompts section heading with icon and without item icons", () => {
    const items: MentionItem[] = [
      {
        id: "prompt-1",
        title: "Test Prompt",
        shortcut: "test",
        content: "Prompt content",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Prompts")).toBeInTheDocument();
    expect(screen.getByText("Test Prompt")).toBeInTheDocument();

    const groupHeading = container.querySelector("[cmdk-group-heading]");
    expect(groupHeading?.querySelector("svg")).toBeInTheDocument();

    const commandItem = container.querySelector("[cmdk-item]");
    expect(commandItem?.querySelector("svg")).toBeNull();
  });

  it("renders assistants section heading with icon and without item icons", () => {
    const items: MentionItem[] = [
      {
        id: "asst-1",
        name: "Test Assistant",
        description: "Helpful assistant",
        instructions: "Do stuff",
        tools: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Assistants")).toBeInTheDocument();
    expect(screen.getByText("Test Assistant")).toBeInTheDocument();

    const groupHeading = container.querySelector("[cmdk-group-heading]");
    expect(groupHeading?.querySelector("svg")).toBeInTheDocument();

    const commandItem = container.querySelector("[cmdk-item]");
    expect(commandItem?.querySelector("svg")).toBeNull();
  });

  it("renders knowledgebases section heading with icon and without item icons", () => {
    const items: MentionItem[] = [
      {
        id: "kb-1",
        name: "Test KB",
        description: "Test knowledgebase",
        documentCount: 5,
        indexStatus: "ready",
      },
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Knowledgebases")).toBeInTheDocument();
    expect(screen.getByText("Test KB")).toBeInTheDocument();

    const groupHeading = container.querySelector("[cmdk-group-heading]");
    expect(groupHeading?.querySelector("svg")).toBeInTheDocument();

    const commandItem = container.querySelector("[cmdk-item]");
    expect(commandItem?.querySelector("svg")).toBeNull();
  });

  it("renders all four groups when trigger is /", () => {
    const items: MentionItem[] = [
      {
        id: "skill-1",
        name: "test-skill",
        displayName: "Test Skill",
        description: "A test skill",
        isSkill: true,
      } as any,
      {
        id: "prompt-1",
        title: "Test Prompt",
        shortcut: "test",
        content: "Prompt content",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "asst-1",
        name: "Test Assistant",
        description: "Helpful assistant",
        instructions: "Do stuff",
        tools: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        id: "kb-1",
        name: "Test KB",
        description: "Test knowledgebase",
        documentCount: 5,
        indexStatus: "ready",
      },
    ];

    render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getByText("Prompts")).toBeInTheDocument();
    expect(screen.getByText("Assistants")).toBeInTheDocument();
    expect(screen.getByText("Knowledgebases")).toBeInTheDocument();
    expect(screen.getByText("Test Skill")).toBeInTheDocument();
    expect(screen.getByText("Test Prompt")).toBeInTheDocument();
    expect(screen.getByText("Test Assistant")).toBeInTheDocument();
    expect(screen.getByText("Test KB")).toBeInTheDocument();
  });

  it.each([
    [undefined, "No items found."],
    ["skill" as const, "No skills found."],
    ["prompt" as const, "No prompts found."],
    ["agent" as const, "No assistants found."],
    ["knowledgebase" as const, "No knowledgebases found."],
    ["attachment" as const, "No attachments found."],
  ])("renders empty state for typeFilter=%s when no items match", (typeFilter, expectedText) => {
    render(
      <MentionCommands
        items={[]}
        trigger="/"
        typeFilter={typeFilter}
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText(expectedText)).toBeInTheDocument();
  });

  it("uses item.id as CommandItem value for action items so cmdk selection matches", () => {
    const items: MentionItem[] = [
      {
        id: "action:compact",
        name: "compact",
        title: "Compact Conversation",
        description: "Summarize older turns",
        isAction: true,
      },
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Actions")).toBeInTheDocument();
    expect(screen.getByText("Compact Conversation")).toBeInTheDocument();
    const commandItem = container.querySelector("[cmdk-item]");
    expect(commandItem).toHaveAttribute("data-value", "action:compact");
    expect(commandItem).toHaveAttribute("aria-selected", "true");
  });

  it("renders attachments section heading with current and past badges", () => {
    const items: MentionItem[] = [
      {
        id: "att-1",
        type: "document",
        name: "report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        dataUrl: "",
        isAttachment: true,
        isMcp: false,
        source: "current",
      },
      {
        id: "att-2",
        type: "image",
        name: "diagram.png",
        mimeType: "image/png",
        sizeBytes: 2048,
        dataUrl: "",
        isAttachment: true,
        isMcp: false,
        source: "past",
      },
    ];

    const { container } = render(
      <MentionCommands
        items={items}
        trigger="/"
        selectedIndex={0}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("Attachments")).toBeInTheDocument();
    expect(screen.getByText("report.pdf")).toBeInTheDocument();
    expect(screen.getByText("diagram.png")).toBeInTheDocument();
    expect(screen.getByText("current")).toBeInTheDocument();
    expect(screen.getByText("past")).toBeInTheDocument();

    const groupHeading = container.querySelector("[cmdk-group-heading]");
    expect(groupHeading?.querySelector("svg")).toBeInTheDocument();
  });
});
