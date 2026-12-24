import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
}));

vi.mock("@/components/project/project-options", () => ({
  ProjectOptions: () => <button type="button" aria-label="Project options">Project Options</button>,
}));

vi.mock("@/components/chat/chat-options", () => ({
  ChatOptions: () => <button type="button" aria-label="Chat options">Chat Options</button>,
}));

vi.mock("@/components/knowledgebase/knowledgebase-options", () => ({
  KnowledgebaseOptions: () => <button type="button" aria-label="KB options">KB Options</button>,
}));

vi.mock("@/actions/skills/delete-skill", () => ({
  deleteSkill: vi.fn().mockResolvedValue({ ok: true, value: { deletedCount: 1 } }),
}));

vi.mock("@/actions/skills/toggle-skill", () => ({
  toggleSkillEnabled: vi.fn().mockResolvedValue({ ok: true, value: {} }),
}));

import { ChatCard } from "@/components/chat/chat-card";
import { KnowledgebaseCard } from "@/components/knowledgebase/knowledgebase-card";
import { ServerCard } from "@/components/mcp/server-card";
import { ProjectCard } from "@/components/project/project-card";
import { PromptCard } from "@/components/prompt/prompt-card";
import { SkillCard } from "@/components/skill/skill-card";
import { ROUTES } from "@/config/routes";
import type { Chat } from "@/types/chat/chat";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Project } from "@/types/project/project";
import type { Prompt } from "@/types/prompt/prompt";
import type { Skill } from "@/types/skill/skill";

describe("Listing Cards Next.js Link Refactoring", () => {
  describe("ProjectCard", () => {
    const mockProject: Project = {
      id: "project-123",
      name: "Alpha Project",
      description: "A test project",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("renders Link with ROUTES.PROJECTS.detail", () => {
      render(<ProjectCard project={mockProject} />);

      const link = screen.getByRole("link", { name: /alpha project/i });
      expect(link).toHaveAttribute("href", ROUTES.PROJECTS.detail("project-123"));
      expect(screen.getByText("Alpha Project")).toBeInTheDocument();
      expect(screen.getByText("A test project")).toBeInTheDocument();
    });

    it("stops propagation on options menu click", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <ProjectCard project={mockProject} />
        </div>,
      );

      const optionsBtn = screen.getByRole("button", { name: /options/i });
      expect(optionsBtn.closest("a")).toBeNull();
      await user.click(optionsBtn);
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  describe("ChatCard", () => {
    const baseChat: Chat = {
      id: "chat-123",
      title: "Design Discussion",
      projectId: undefined,
      agentId: undefined,
      knowledgebaseId: null,
      messages: {},
      currentLeafId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("renders Link to standalone chat when neither project nor assistant is set", () => {
      render(<ChatCard chat={baseChat} />);

      const link = screen.getByRole("link", { name: /design discussion/i });
      expect(link).toHaveAttribute("href", ROUTES.CHATS.detail("chat-123"));
      expect(screen.getByText("Standalone Chat")).toBeInTheDocument();
    });

    it("renders formatted creation date when createdAt is provided", () => {
      render(
        <ChatCard
          chat={{
            ...baseChat,
            createdAt: new Date("2026-03-15T10:00:00Z"),
          }}
        />,
      );

      expect(screen.getByText("Mar 15, 2026")).toBeInTheDocument();
      expect(screen.getByText("•")).toBeInTheDocument();
    });

    it("omits date and separator when createdAt is undefined", () => {
      render(
        <ChatCard
          chat={{
            ...baseChat,
            createdAt: undefined,
          }}
        />,
      );

      expect(screen.getByText("Standalone Chat")).toBeInTheDocument();
      expect(screen.queryByText("•")).not.toBeInTheDocument();
    });

    it("renders Link to project chat when projectId is present", () => {
      render(
        <ChatCard
          chat={{ ...baseChat, id: "chat-456", projectId: "proj-789" }}
        />,
      );

      const link = screen.getByRole("link", { name: /design discussion/i });
      expect(link).toHaveAttribute("href", ROUTES.PROJECTS.chat("proj-789", "chat-456"));
      expect(screen.getByText("Project Chat")).toBeInTheDocument();
    });

    it("renders Link to assistant chat when agentId is present", () => {
      render(
        <ChatCard
          chat={{ ...baseChat, id: "chat-789", agentId: "asst-999" }}
        />,
      );

      const link = screen.getByRole("link", { name: /design discussion/i });
      expect(link).toHaveAttribute(
        "href",
        ROUTES.AGENTS.chat("asst-999", "chat-789"),
      );
      expect(screen.getByText("Agent Chat")).toBeInTheDocument();
    });

    it("stops propagation on options menu click and keydown", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <ChatCard chat={baseChat} />
        </div>,
      );

      const optionsBtn = screen.getByRole("button", { name: /options/i });
      expect(optionsBtn.closest("a")).toBeNull();
      await user.click(optionsBtn);
      expect(parentClick).not.toHaveBeenCalled();

      fireEvent.keyDown(optionsBtn, { key: "Enter" });
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  describe("PromptCard", () => {
    const mockPrompt: Prompt = {
      id: "prompt-123",
      title: "Refactor Code",
      shortcut: "refactor",
      content: "Please refactor the following code",
      userId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("renders top section inside Link with ROUTES.SETTINGS.PROMPTS.detail", () => {
      render(<PromptCard prompt={mockPrompt} />);

      const titleLink = screen.getByRole("link", { name: /refactor code/i });
      expect(titleLink).toHaveAttribute("href", ROUTES.SETTINGS.PROMPTS.detail("prompt-123"));
      expect(screen.getByText("Refactor Code")).toBeInTheDocument();
      expect(screen.getByText("Please refactor the following code")).toBeInTheDocument();
      expect(screen.getByText("Please refactor the following code").closest("a")).toBe(titleLink);
    });

    it("renders dedicated redirect button with ROUTES.SETTINGS.PROMPTS.detail", () => {
      render(<PromptCard prompt={mockPrompt} />);

      const redirectBtn = screen.getByRole("link", { name: /open prompt/i });
      expect(redirectBtn).toHaveAttribute(
        "href",
        ROUTES.SETTINGS.PROMPTS.detail("prompt-123"),
      );
    });

    it("keeps action buttons outside the top link and stops propagation", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <PromptCard prompt={mockPrompt} />
        </div>,
      );

      const deleteBtn = screen.getByRole("button", { name: /delete prompt/i });
      expect(deleteBtn.closest("a")).toBeNull();

      await user.click(deleteBtn);
      expect(parentClick).not.toHaveBeenCalled();

      fireEvent.keyDown(deleteBtn, { key: "Enter" });
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  describe("ServerCard", () => {
    const mockServer: McpServer = {
      id: "server-123",
      name: "GitHub Tools",
      url: "https://api.github.com",
      enabled: true,
      isInstalled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("renders top section inside Link with ROUTES.SETTINGS.CONNECTORS.detail", () => {
      render(<ServerCard server={mockServer} />);

      const titleLink = screen.getByRole("link", { name: /github tools/i });
      expect(titleLink).toHaveAttribute(
        "href",
        ROUTES.SETTINGS.CONNECTORS.detail("server-123"),
      );
      expect(screen.getByText("GitHub Tools")).toBeInTheDocument();
      expect(screen.getByText("https://api.github.com")).toBeInTheDocument();
      expect(screen.getByText("https://api.github.com").closest("a")).toBe(titleLink);
    });

    it("renders dedicated redirect button with ROUTES.SETTINGS.CONNECTORS.detail", () => {
      render(<ServerCard server={mockServer} />);

      const redirectBtn = screen.getByRole("link", { name: /open connector/i });
      expect(redirectBtn).toHaveAttribute(
        "href",
        ROUTES.SETTINGS.CONNECTORS.detail("server-123"),
      );
    });

    it("keeps action buttons outside the top link and stops propagation", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <ServerCard server={mockServer} />
        </div>,
      );

      const toggleBtn = screen.getByRole("button", { name: /disable connector/i });
      expect(toggleBtn.closest("a")).toBeNull();
      await user.click(toggleBtn);
      expect(parentClick).not.toHaveBeenCalled();

      const deleteBtn = screen.getByRole("button", { name: /uninstall tool|delete server/i });
      expect(deleteBtn.closest("a")).toBeNull();
      await user.click(deleteBtn);
      expect(parentClick).not.toHaveBeenCalled();

      fireEvent.keyDown(deleteBtn, { key: "Enter" });
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  describe("KnowledgebaseCard", () => {
    const mockKb: Knowledgebase = {
      id: "kb-123",
      name: "Product Documentation",
      description: "Company knowledge base",
      indexStatus: "ready",
      userId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it.each([["stale", "Stale"], ["indexing", "Indexing"]] as const)(
      "reports a %s index in the list",
      (indexStatus, label) => {
        render(<KnowledgebaseCard knowledgebase={{ ...mockKb, indexStatus }} />);
        expect(screen.getByText(label)).toBeInTheDocument();
      },
    );

    it("renders Link with ROUTES.KNOWLEDGEBASES.detail", () => {
      render(<KnowledgebaseCard knowledgebase={mockKb} />);

      const link = screen.getByRole("link", { name: /product documentation/i });
      expect(link).toHaveAttribute("href", ROUTES.KNOWLEDGEBASES.detail("kb-123"));
      expect(screen.getByText("Product Documentation")).toBeInTheDocument();
      expect(screen.getByText("Company knowledge base")).toBeInTheDocument();
    });

    it("stops propagation on options menu click and keydown", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <KnowledgebaseCard knowledgebase={mockKb} />
        </div>,
      );

      const optionsBtn = screen.getByRole("button", { name: /options/i });
      expect(optionsBtn.closest("a")).toBeNull();
      await user.click(optionsBtn);
      expect(parentClick).not.toHaveBeenCalled();

      fireEvent.keyDown(optionsBtn, { key: "Enter" });
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  describe("SkillCard", () => {
    const mockSkill: Skill = {
      id: "skill-123",
      name: "commit-helper",
      displayName: "Commit Helper",
      description: "Generates git commit messages",
      enabled: true,
      files: ["instructions.md"],
      userId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("renders top section inside Link with ROUTES.SETTINGS.SKILLS.detail", () => {
      render(<SkillCard skill={mockSkill} />);

      const titleLink = screen.getByRole("link", { name: /commit helper/i });
      expect(titleLink).toHaveAttribute("href", ROUTES.SETTINGS.SKILLS.detail("skill-123"));
      expect(screen.getByText("Commit Helper")).toBeInTheDocument();
      expect(screen.getByText("Generates git commit messages")).toBeInTheDocument();
      expect(screen.getByText("Generates git commit messages").closest("a")).toBe(titleLink);
    });

    it("renders dedicated redirect button with ROUTES.SETTINGS.SKILLS.detail", () => {
      render(<SkillCard skill={mockSkill} />);

      const redirectBtn = screen.getByRole("link", { name: /open skill/i });
      expect(redirectBtn).toHaveAttribute(
        "href",
        ROUTES.SETTINGS.SKILLS.detail("skill-123"),
      );
    });

    it("keeps action buttons outside the top link and stops propagation", async () => {
      const user = userEvent.setup();
      const parentClick = vi.fn();

      render(
        <div onClick={parentClick}>
          <SkillCard skill={mockSkill} />
        </div>,
      );

      const switchBtn = screen.getByRole("switch", { name: "Toggle skill" });
      expect(switchBtn.closest("a")).toBeNull();
      await user.click(switchBtn);
      expect(parentClick).not.toHaveBeenCalled();

      const deleteBtn = screen.getByRole("button", { name: /delete skill/i });
      expect(deleteBtn.closest("a")).toBeNull();
      await user.click(deleteBtn);
      expect(parentClick).not.toHaveBeenCalled();

      fireEvent.keyDown(switchBtn, { key: "Enter" });
      expect(parentClick).not.toHaveBeenCalled();
    });
  });
});
