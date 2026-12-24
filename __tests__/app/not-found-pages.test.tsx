import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AgentChatNotFound from "@/app/(main)/agents/[id]/[chatId]/not-found";
import AgentNotFound from "@/app/(main)/agents/[id]/not-found";
import ChatNotFound from "@/app/(main)/chats/[id]/not-found";
import KnowledgebaseNotFound from "@/app/(main)/knowledgebases/[id]/not-found";
import MainNotFound from "@/app/(main)/not-found";
import ProjectChatNotFound from "@/app/(main)/projects/[id]/[chatId]/not-found";
import ProjectNotFound from "@/app/(main)/projects/[id]/not-found";
import RootNotFound from "@/app/not-found";
import ModelNotFound from "@/app/settings/models/[id]/not-found";
import ProviderNotFound from "@/app/settings/providers/[id]/not-found";
import PromptNotFound from "@/app/settings/prompts/[id]/not-found";
import SkillNotFound from "@/app/settings/skills/[id]/not-found";
import ConnectorNotFound from "@/app/settings/connectors/[id]/not-found";
import WorkflowRunNotFound from "@/app/(main)/workflow-builder/[id]/[runId]/not-found";
import WorkflowNotFound from "@/app/(main)/workflow-builder/[id]/not-found";
import { ROUTES } from "@/config/routes";

describe("Not Found Pages", () => {
  it("renders RootNotFound with link to home", () => {
    render(<RootNotFound />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /go home/i });
    expect(link).toHaveAttribute("href", ROUTES.HOME.path);
  });

  it("renders MainNotFound with link to home", () => {
    render(<MainNotFound />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /go home/i });
    expect(link).toHaveAttribute("href", ROUTES.HOME.path);
  });

  it("renders ChatNotFound with link to chats", () => {
    render(<ChatNotFound />);
    expect(screen.getByText("Chat not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to chats/i });
    expect(link).toHaveAttribute("href", ROUTES.CHATS.path);
  });

  it("renders ProjectNotFound with link to projects", () => {
    render(<ProjectNotFound />);
    expect(screen.getByText("Project not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to projects/i });
    expect(link).toHaveAttribute("href", ROUTES.PROJECTS.path);
  });

  it("renders ProjectChatNotFound with link to projects", () => {
    render(<ProjectChatNotFound />);
    expect(screen.getByText("Project chat not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to projects/i });
    expect(link).toHaveAttribute("href", ROUTES.PROJECTS.path);
  });

  it("renders AgentNotFound with link to agents", () => {
    render(<AgentNotFound />);
    expect(screen.getByText("Agent not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to agents/i });
    expect(link).toHaveAttribute("href", ROUTES.AGENTS.path);
  });

  it("renders AgentChatNotFound with link to agents", () => {
    render(<AgentChatNotFound />);
    expect(screen.getByText("Agent chat not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to agents/i });
    expect(link).toHaveAttribute("href", ROUTES.AGENTS.path);
  });

  it("renders KnowledgebaseNotFound with link to knowledge bases", () => {
    render(<KnowledgebaseNotFound />);
    expect(screen.getByText("Knowledge base not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to knowledge bases/i });
    expect(link).toHaveAttribute("href", ROUTES.KNOWLEDGEBASES.path);
  });

  it("renders ConnectorNotFound with link to connectors", () => {
    render(<ConnectorNotFound />);
    expect(screen.getByText("Connector not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to connectors/i });
    expect(link).toHaveAttribute("href", ROUTES.SETTINGS.CONNECTORS.path);
  });

  it("renders PromptNotFound with link to prompts", () => {
    render(<PromptNotFound />);
    expect(screen.getByText("Prompt not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to prompts/i });
    expect(link).toHaveAttribute("href", ROUTES.SETTINGS.PROMPTS.path);
  });

  it("renders SkillNotFound with link to skills", () => {
    render(<SkillNotFound />);
    expect(screen.getByText("Skill not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to skills/i });
    expect(link).toHaveAttribute("href", ROUTES.SETTINGS.SKILLS.path);
  });

  it.each([
    ["Model", ModelNotFound, "Back to models", ROUTES.SETTINGS.MODELS.path],
    ["Provider", ProviderNotFound, "Back to providers", ROUTES.SETTINGS.PROVIDERS.path],
  ] as const)("links the %s not-found page back to its list", (Resource, NotFound, LinkName, Destination) => {
    render(<NotFound />);
    expect(screen.getByText(`${Resource} not found`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: LinkName })).toHaveAttribute("href", Destination);
  });

  it("renders WorkflowNotFound with link to workflows", () => {
    render(<WorkflowNotFound />);
    expect(screen.getByText("Workflow not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to workflow builder/i });
    expect(link).toHaveAttribute("href", ROUTES.WORKFLOWS.AUTOMATIONS.path);
  });

  it("renders WorkflowRunNotFound with link to workflows", () => {
    render(<WorkflowRunNotFound />);
    expect(screen.getByText("Workflow run not found")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /back to workflow builder/i });
    expect(link).toHaveAttribute("href", ROUTES.WORKFLOWS.AUTOMATIONS.path);
  });
});
