import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectKnowledgebaseTab } from "@/components/project/project-knowledgebase-tab";
import { ROUTES } from "@/config/routes";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

describe("ProjectKnowledgebaseTab", () => {
  const existingKbs: Knowledgebase[] = [
    {
      id: "kb-1",
      userId: "u1",
      name: "Existing KB",
      description: "Existing docs",
      documentCount: 1,
      indexStatus: "ready",
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  it("renders New Knowledgebase link pointing to dedicated creation page", () => {
    render(
      <ProjectKnowledgebaseTab
        knowledgebases={existingKbs}
        selectedKbId={null}
        onSelectKbId={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    const newKbLink = screen.getByRole("link", { name: /new knowledgebase/i });
    expect(newKbLink).toHaveAttribute("href", ROUTES.KNOWLEDGEBASES.new);
  });

  it("can clear a configured knowledge base while the save control is busy", () => {
    const select = vi.fn();
    render(<ProjectKnowledgebaseTab knowledgebases={existingKbs} selectedKbId="kb-1" isSaving onSelectKbId={select} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Do not use a knowledge base/i }));
    expect(select).toHaveBeenCalledExactlyOnceWith(null);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });
});
