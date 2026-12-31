import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UserMessageContextChips, type UserMessageContextChipsProps } from "@/components/chat/message/user-message-context-chips";
import { ROUTES } from "@/config/routes";

const empty: UserMessageContextChipsProps = {
  promptIds: [], prompts: [], selectedSkillIds: [], skills: [], selectedKbIds: [], knowledgebases: [],
};

describe("User message context chips", () => {
  it("does not render an empty chip list", () => {
    const { container } = render(<UserMessageContextChips {...empty} />);
    expect(container.firstChild).toBeNull();
  });

  it("links saved prompts and labels MCP prompts with the saved title or the decoded part of their ID", () => {
    render(<UserMessageContextChips
      {...empty}
      promptIds={["shortcut", "title", "deleted", "mcp:server:one", "mcp:server:two:more", "mcp:server:"]}
      prompts={[
        { id: "shortcut", title: "Long title", shortcut: "short" },
        { id: "title", title: "Title" },
        { id: "mcp:server:one", title: "Connector name" },
      ]}
    />);
    expect(screen.getByRole("link", { name: "/short" })).toHaveAttribute("href", ROUTES.SETTINGS.PROMPTS.detail("shortcut"));
    expect(screen.getByRole("link", { name: "/Title" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "/deleted" })).toBeInTheDocument();
    expect(screen.getByText("/Connector name")).toBeInTheDocument();
    expect(screen.getByText("/two:more")).toBeInTheDocument();
    expect(screen.getByText("/mcp:server:")).toBeInTheDocument();
  });

  it("accepts current skill IDs and old slugs and preserves labels for deleted skills", () => {
    render(<UserMessageContextChips
      {...empty}
      selectedSkillIds={["id", "old-slug", "removed"]}
      skills={[{ id: "id", name: "current", displayName: "Current name" }, { id: "other", name: "old-slug" }]}
    />);
    expect(screen.getByText("/Current name")).toBeInTheDocument();
    expect(screen.getByText("/old-slug")).toBeInTheDocument();
    expect(screen.getByText("/removed")).toBeInTheDocument();
  });

  it("links both known and missing knowledge bases using stable IDs", () => {
    render(<UserMessageContextChips
      {...empty}
      selectedKbIds={["docs", "deleted"]}
      knowledgebases={[{ id: "docs", name: "Documentation" } as UserMessageContextChipsProps["knowledgebases"][number]]}
    />);
    expect(screen.getByRole("link", { name: "Documentation" })).toHaveAttribute("href", ROUTES.KNOWLEDGEBASES.detail("docs"));
    expect(screen.getByRole("link", { name: "deleted" })).toHaveAttribute("href", ROUTES.KNOWLEDGEBASES.detail("deleted"));
  });
});
