import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  KnowledgebasePicker,
  KnowledgebasePickerDialog,
} from "@/components/chat/knowledgebase-picker";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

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

const mockKnowledgebases: Knowledgebase[] = [
  {
    id: "kb1",
    userId: "u1",
    name: "Credentials",
    description: "About Maruf Bepary",
    documentCount: 2,
    indexStatus: "ready",
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "kb2",
    userId: "u1",
    name: "API Documentation",
    description: "REST and GraphQL specs",
    documentCount: 5,
    indexStatus: "ready",
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe("KnowledgebasePicker", () => {
  it("excludes unready bases from bulk selection and preserves hidden selections", () => {
    const onSelect = vi.fn();
    const knowledgebases: Knowledgebase[] = [
      ...mockKnowledgebases,
      {
        ...mockKnowledgebases[0],
        id: "indexing",
        name: "Pending",
        indexStatus: "indexing",
        description: undefined,
      },
      {
        ...mockKnowledgebases[0],
        id: "stale",
        name: "Outdated",
        indexStatus: "stale",
      },
    ];
    const { rerender } = render(
      <KnowledgebasePicker
        knowledgebases={knowledgebases}
        selectedIds={new Set(["outside"])}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByText("indexing")).toBeInTheDocument();
    expect(screen.getByText("stale")).toBeInTheDocument();
    const pending = screen.getByRole("button", { name: /pending/i });
    expect(pending).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(pending);
    fireEvent.keyDown(pending, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Select All" }));
    expect(onSelect).toHaveBeenCalledWith(new Set(["outside", "kb1", "kb2"]));

    rerender(
      <KnowledgebasePicker
        knowledgebases={knowledgebases}
        selectedIds={new Set(["outside", "kb1", "kb2"])}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(onSelect).toHaveBeenLastCalledWith(new Set(["outside"]));
    fireEvent.change(screen.getByPlaceholderText("Search knowledge bases..."), {
      target: { value: "GraphQL" },
    });
    expect(screen.getByText("1/1 selected knowledge base")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Search knowledge bases..."), {
      target: { value: "nonexistent" },
    });
    expect(screen.getByText("No knowledge bases found.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select All" })).toBeDisabled();
  });

  it("selects and deselects an item via its checkbox without toggling twice", () => {
    const onSelect = vi.fn();
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        selectedIds={new Set(["kb1"])}
        onSelect={onSelect}
      />,
    );
    const first = screen.getByRole("button", { name: /credentials/i });
    fireEvent.keyDown(first, { key: "Tab" });
    expect(onSelect).not.toHaveBeenCalled();
    const checkbox = within(first).getByRole("checkbox");
    fireEvent.keyDown(checkbox, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(new Set());
    fireEvent.click(screen.getByRole("button", { name: /api documentation/i }));
    expect(onSelect).toHaveBeenLastCalledWith(new Set(["kb1", "kb2"]));
  });

  it("honors single selection with a required choice", () => {
    const onSelect = vi.fn();
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        mode="single"
        allowEmpty={false}
        selectedIds={new Set(["kb1"])}
        onSelect={onSelect}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "None" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /credentials/i }));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /api documentation/i }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(new Set(["kb2"]));
  });

  it("selects only the first ready base in single mode and clears the active base", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        mode="single"
        selectedIds={new Set()}
        onSelect={onSelect}
        maxHeight=""
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select All" }));
    expect(onSelect).toHaveBeenLastCalledWith(new Set(["kb1"]));
    rerender(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        mode="single"
        selectedIds={new Set(["kb1"])}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select All" }));
    expect(onSelect).toHaveBeenNthCalledWith(2, new Set());
    fireEvent.click(screen.getByRole("button", { name: /credentials/i }));
    expect(onSelect).toHaveBeenNthCalledWith(3, new Set());
  });
  it("renders knowledgebases with name and description", () => {
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        selectedIds={new Set()}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText("Credentials")).toBeDefined();
    expect(screen.getByText("About Maruf Bepary")).toBeDefined();
    expect(screen.getByText("API Documentation")).toBeDefined();
    expect(screen.getByText("2 knowledge bases available")).toBeDefined();
  });

  it("filters knowledge bases by search keyword", () => {
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        selectedIds={new Set()}
        onSelect={vi.fn()}
      />,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search knowledge bases...",
    );
    fireEvent.change(searchInput, { target: { value: "API" } });

    expect(screen.queryByText("Credentials")).toBeNull();
    expect(screen.getByText("API Documentation")).toBeDefined();
    expect(screen.getByText("1 knowledge base available")).toBeDefined();
  });

  it("selects all ready knowledgebases with Select All button", () => {
    const handleSelect = vi.fn();
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        selectedIds={new Set()}
        onSelect={handleSelect}
      />,
    );

    const selectAllBtn = screen.getByText("Select All");
    fireEvent.click(selectAllBtn);

    expect(handleSelect).toHaveBeenCalledWith(new Set(["kb1", "kb2"]));
  });

  it("supports keyboard activation on knowledgebase items and single-mode empty button", () => {
    const handleSelect = vi.fn();
    render(
      <KnowledgebasePicker
        knowledgebases={mockKnowledgebases}
        mode="single"
        selectedIds={new Set(["kb1"])}
        onSelect={handleSelect}
        emptyLabel="No KB"
      />,
    );

    const kbItem = screen
      .getByText("API Documentation")
      .closest('[role="button"]') as HTMLElement;
    expect(kbItem).not.toBeNull();

    fireEvent.keyDown(kbItem, { key: "Enter" });
    expect(handleSelect).toHaveBeenCalledWith(new Set(["kb2"]));

    fireEvent.keyDown(kbItem, { key: " " });
    expect(handleSelect).toHaveBeenCalledTimes(2);

    const emptyBtn = screen.getByRole("button", { name: "No KB" });
    fireEvent.click(emptyBtn);
    expect(handleSelect).toHaveBeenCalledWith(new Set());
  });
});

describe("KnowledgebasePickerDialog", () => {
  it.each([true, false])(
    "supports selection-set callbacks and legacy toggles (set=%s)",
    (useSetCallback) => {
      const onSelectKbs = vi.fn();
      const onToggleKb = vi.fn();
      render(
        <KnowledgebasePickerDialog
          knowledgebases={mockKnowledgebases}
          selectedKbs={new Set(["kb1"])}
          onToggleKb={onToggleKb}
          onSelectKbs={useSetCallback ? onSelectKbs : undefined}
        />,
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Select Knowledge Bases" }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: /api documentation/i }),
      );
      fireEvent.click(screen.getByRole("button", { name: /credentials/i }));
      if (useSetCallback) {
        expect(onSelectKbs).toHaveBeenNthCalledWith(1, new Set(["kb1", "kb2"]));
        expect(onSelectKbs).toHaveBeenNthCalledWith(2, new Set());
        expect(onToggleKb).not.toHaveBeenCalled();
      } else {
        expect(onToggleKb.mock.calls).toEqual([["kb2"], ["kb1"]]);
      }
    },
  );
  it("renders empty state when there are no knowledge bases", () => {
    render(
      <KnowledgebasePickerDialog
        knowledgebases={[]}
        selectedKbs={new Set()}
        onToggleKb={vi.fn()}
        trigger={<button type="button">Open</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open"));
    expect(screen.getByText("No knowledge bases available.")).toBeDefined();
  });

  it("renders dialog with Manage Knowledge Bases link and count", () => {
    render(
      <KnowledgebasePickerDialog
        knowledgebases={mockKnowledgebases}
        selectedKbs={new Set(["kb1"])}
        onToggleKb={vi.fn()}
        trigger={<button type="button">Open</button>}
      />,
    );

    fireEvent.click(screen.getByText("Open"));
    expect(screen.getByText("Select Knowledge Bases")).toBeDefined();
    expect(screen.getByText("Manage Knowledge Bases")).toBeDefined();
    expect(
      screen.getByText((_content, element) => {
        return element?.textContent === "1/2 selected knowledge bases";
      }),
    ).toBeDefined();
  });
});
