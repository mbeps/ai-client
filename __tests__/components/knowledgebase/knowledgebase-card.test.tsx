import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KnowledgebaseCard } from "@/components/knowledgebase/knowledgebase-card";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

vi.mock("@/components/knowledgebase/knowledgebase-options", () => ({
  KnowledgebaseOptions: () => <div data-testid="kb-options" />,
}));

const baseKb: Knowledgebase = {
  id: "kb-1",
  userId: "user-1",
  name: "Engineering Docs",
  description: "Internal guides",
  documentCount: 1,
  storageBytes: 1536,
  indexStatus: "ready",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

function renderCard(kb: Knowledgebase) {
  return render(
    <TooltipProvider>
      <KnowledgebaseCard knowledgebase={kb} />
    </TooltipProvider>,
  );
}

describe("KnowledgebaseCard", () => {
  it("renders singular doc count and formatted storage usage", () => {
    renderCard(baseKb);

    expect(screen.getByText("1 doc · 1.5 KB")).toBeInTheDocument();
  });

  it("renders plural doc count and 0 B when storageBytes is missing", () => {
    renderCard({
      ...baseKb,
      documentCount: 0,
      storageBytes: undefined,
    });

    expect(screen.getByText("0 docs · 0 B")).toBeInTheDocument();
  });
});

it.each(["stale", "indexing"] as const)("shows the %s indexing state", (indexStatus) => {
  renderCard({ ...baseKb, indexStatus });
  expect(screen.getByText(indexStatus === "stale" ? "Stale" : "Indexing")).toBeInTheDocument();
});
