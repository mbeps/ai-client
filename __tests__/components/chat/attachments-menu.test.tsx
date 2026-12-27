import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AttachmentsMenu } from "@/components/chat/attachments-menu";

// Mock env
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

describe("AttachmentsMenu", () => {
  it("renders upload file button", () => {
    const fileInputRef = { current: null };
    render(
      <AttachmentsMenu
        fileInputRef={fileInputRef}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        selectedKbs={new Set()}
        onToggleKb={vi.fn()}
      />,
    );

    expect(screen.getByText("Upload File")).toBeDefined();
  });

  it("renders count badges when items are selected", () => {
    const fileInputRef = { current: null };
    render(
      <AttachmentsMenu
        fileInputRef={fileInputRef}
        selectedTools={
          new Set([
            "internal:tool:manage_artifact",
            "internal:tool:manage_memory",
            "internal:tool:interactive_ui",
            "stale-server:tool:missing",
          ])
        }
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        selectedKbs={new Set(["kb-1"])}
        onToggleKb={vi.fn()}
        selectedSkills={new Set(["skill-1", "skill-2"])}
        onToggleSkill={vi.fn()}
        selectedPromptIds={new Set(["p-1", "p-2", "p-3"])}
        onTogglePrompt={vi.fn()}
        onOpenSubagents={vi.fn()}
      />,
    );

    expect(screen.getByText("Add Knowledgebase")).toBeDefined();
    expect(screen.queryByText(/Add Knowledgebase \(/)).toBeNull();
    expect(screen.getByText("Select Tools")).toBeDefined();
    expect(screen.queryByText(/Select Tools \(/)).toBeNull();

    // Verify badges rendered with exact counts (stale MCP selection excluded)
    expect(screen.getByText("1")).toBeDefined();
    expect(screen.getByText("2")).toBeDefined();
    expect(screen.getAllByText("3")).toHaveLength(2);
    expect(screen.queryByText("4")).toBeNull();
    expect(screen.getByText("BETA")).toBeDefined();
  });

  it("omits the tools badge before discovery when an enabled MCP server has selected tools (C1-02)", () => {
    const fileInputRef = { current: null };
    render(
      <AttachmentsMenu
        fileInputRef={fileInputRef}
        servers={[
          {
            id: "srv-1",
            userId: "u1",
            name: "Enabled MCP",
            url: "https://example.com/mcp",
            isPublic: false,
            enabled: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]}
        selectedTools={
          new Set(["internal:tool:manage_artifact", "srv-1:tool:*"])
        }
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        selectedKbs={new Set()}
        onToggleKb={vi.fn()}
      />,
    );

    expect(screen.queryByText("1")).toBeNull();
    expect(screen.queryByText("2")).toBeNull();
  });

  it("excludes excludedInternalToolIds from the badge count", () => {
    render(
      <AttachmentsMenu
        fileInputRef={{ current: null }}
        selectedTools={
          new Set(["internal:tool:manage_artifact", "internal:tool:manage_memory"])
        }
        excludedInternalToolIds={["internal:tool:manage_memory"]}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        selectedKbs={new Set()}
        onToggleKb={vi.fn()}
      />,
    );

    expect(screen.getByText("1")).toBeDefined();
  });

  it("does not render count badges when selections are empty", () => {
    const fileInputRef = { current: null };
    render(
      <AttachmentsMenu
        fileInputRef={fileInputRef}
        selectedTools={new Set()}
        onToggleTool={vi.fn()}
        onBulkSelect={vi.fn()}
        selectedKbs={new Set()}
        onToggleKb={vi.fn()}
        selectedSkills={new Set()}
        onToggleSkill={vi.fn()}
        selectedPromptIds={new Set()}
        onTogglePrompt={vi.fn()}
      />,
    );

    expect(screen.queryByText("0")).toBeNull();
  });
});
