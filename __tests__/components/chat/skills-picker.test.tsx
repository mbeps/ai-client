import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  SkillsPicker,
  SkillsPickerDialog,
} from "@/components/chat/skills-picker";
import type { Skill } from "@/types/skill/skill";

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

const mockSkills: Skill[] = [
  {
    id: "s1",
    name: "ai-sdk-nextjs",
    displayName: "AI SDK Nextjs",
    description: "Use when building AI chat in Next.js",
    content: "Instructions",
    files: [],
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "s2",
    name: "design-patterns",
    displayName: "Design Patterns",
    description: "Software design patterns",
    content: "Instructions",
    files: [],
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe("SkillsPicker", () => {
  it("renders enabled skills with display name and slug", () => {
    render(
      <SkillsPicker
        skills={mockSkills}
        selectedIds={new Set()}
        onToggleSkill={vi.fn()}
      />,
    );

    expect(screen.getByText("AI SDK Nextjs")).toBeDefined();
    expect(screen.getByText("/ai-sdk-nextjs")).toBeDefined();
    expect(screen.getByText("Design Patterns")).toBeDefined();
    expect(screen.getByText("/design-patterns")).toBeDefined();
    expect(screen.getByText("2 skills available")).toBeDefined();
  });

  it("filters skills by search keyword", () => {
    render(
      <SkillsPicker
        skills={mockSkills}
        selectedIds={new Set()}
        onToggleSkill={vi.fn()}
      />,
    );

    const searchInput = screen.getByPlaceholderText("Search skills...");
    fireEvent.change(searchInput, { target: { value: "design" } });

    expect(screen.queryByText("AI SDK Nextjs")).toBeNull();
    expect(screen.getByText("Design Patterns")).toBeDefined();
    expect(screen.getByText("1 skill available")).toBeDefined();
  });

  it("toggles all skills with Select All button", () => {
    const handleSelectSkills = vi.fn();
    render(
      <SkillsPicker
        skills={mockSkills}
        selectedIds={new Set()}
        onToggleSkill={vi.fn()}
        onSelectSkills={handleSelectSkills}
      />,
    );

    const selectAllBtn = screen.getByText("Select All");
    fireEvent.click(selectAllBtn);

    expect(handleSelectSkills).toHaveBeenCalledWith(new Set(["s1", "s2"]));
  });

  it("disables search, select all, and item toggling when disabled is true", () => {
    const onToggleSkill = vi.fn();
    render(
      <SkillsPicker
        skills={mockSkills}
        selectedIds={new Set()}
        onToggleSkill={onToggleSkill}
        disabled={true}
      />,
    );

    expect(screen.getByPlaceholderText("Search skills...")).toBeDisabled();
    expect(screen.getByRole("button", { name: /select all/i })).toBeDisabled();
    fireEvent.click(screen.getByText("AI SDK Nextjs"));
    expect(onToggleSkill).not.toHaveBeenCalled();
  });

  it("supports keyboard activation via Enter and Space on skill items", () => {
    const onToggleSkill = vi.fn();
    render(
      <SkillsPicker
        skills={mockSkills}
        selectedIds={new Set()}
        onToggleSkill={onToggleSkill}
      />,
    );

    const item = screen
      .getByText("AI SDK Nextjs")
      .closest('[role="button"]') as HTMLElement;
    expect(item).not.toBeNull();

    fireEvent.keyDown(item, { key: "Enter" });
    expect(onToggleSkill).toHaveBeenCalledWith("s1");

    fireEvent.keyDown(item, { key: " " });
    expect(onToggleSkill).toHaveBeenCalledTimes(2);
  });

  it("preserves hidden selections and clears both IDs and legacy slugs", () => {
    const onToggleSkill = vi.fn();
    const onSelectSkills = vi.fn();
    render(<SkillsPicker
      skills={mockSkills}
      selectedIds={new Set(["s1", "design-patterns", "s2"])}
      onToggleSkill={onToggleSkill}
      onSelectSkills={onSelectSkills}
      maxHeight=""
    />);
    expect(screen.getByText("2/2 selected skills")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Search skills..."), { target: { value: "Software" } });
    expect(screen.getByText("1/1 selected skill")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(onSelectSkills).toHaveBeenCalledWith(new Set(["s1"]));
    expect(onToggleSkill).not.toHaveBeenCalled();
  });

  it.each([
    [new Set(["ai-sdk-nextjs"]), "Select All", ["s2"]],
    [new Set(["ai-sdk-nextjs", "s2"]), "Deselect All", ["s1", "s2"]],
  ] as const)("falls back to individual changes in toggle-only mode (%s)", (ids, label, changed) => {
    const onToggleSkill = vi.fn();
    render(<SkillsPicker skills={mockSkills} selectedIds={ids} onToggleSkill={onToggleSkill} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onToggleSkill.mock.calls.flat()).toEqual(changed);
  });

  it("only toggles once from the inner checkbox and distinguishes empty search results", () => {
    const onToggleSkill = vi.fn();
    render(<SkillsPicker
      skills={[{ ...mockSkills[0], displayName: "", description: "" }, { ...mockSkills[1], enabled: false }]}
      selectedIds={new Set()}
      onToggleSkill={onToggleSkill}
    />);
    const row = screen.getByRole("button", { name: /ai-sdk-nextjs/ });
    const checkbox = screen.getByRole("checkbox");
    fireEvent.keyDown(row, { key: "Tab" });
    fireEvent.keyDown(checkbox, { key: "Enter" });
    expect(onToggleSkill).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    expect(onToggleSkill).toHaveBeenCalledExactlyOnceWith("s1");
    fireEvent.change(screen.getByPlaceholderText("Search skills..."), { target: { value: "design" } });
    expect(screen.getByText("No skills found.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select All" })).toBeDisabled();
  });
});

describe("SkillsPickerDialog", () => {
  it("opens from its default trigger", () => {
    render(<SkillsPickerDialog skills={mockSkills} selectedSkills={new Set()} onToggleSkill={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Skills" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders empty state when there are no skills", () => {
    render(
      <SkillsPickerDialog
        skills={[]}
        selectedSkills={new Set()}
        onToggleSkill={vi.fn()}
        trigger={<button type="button">Open</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open"));
    expect(screen.getByText("No skills configured yet.")).toBeDefined();
  });

  it("renders skills dialog with Manage Skills link and selection count", () => {
    render(
      <SkillsPickerDialog
        skills={mockSkills}
        selectedSkills={new Set(["s1"])}
        onToggleSkill={vi.fn()}
        trigger={<button type="button">Open</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open"));
    expect(screen.getByText("Select Agent Skills")).toBeDefined();
    expect(screen.getByText("Manage Skills")).toBeDefined();
    expect(
      screen.getByText((_content, element) => {
        return element?.textContent === "1/2 selected skills";
      }),
    ).toBeDefined();
  });
});
