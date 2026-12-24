import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KbStatsCards } from "@/components/knowledgebase/kb-stats-cards";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

const mockKb: KnowledgebaseRow = {
  id: "kb-1",
  userId: "user-1",
  name: "Documentation",
  description: "App documentation",
  embeddingModel: "text-embedding-3-small",
  dimensions: 1536,
  indexStatus: "stale",
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockDocs: KbDocumentRow[] = [];

describe("KbStatsCards", () => {
  it("renders stale index status with re-index button using aria-label and no title", () => {
    render(
      <TooltipProvider>
        <KbStatsCards kb={mockKb} documents={mockDocs} onReindex={vi.fn()} />
      </TooltipProvider>,
    );

    const reindexBtn = screen.getByRole("button", {
      name: "Re-index all documents",
    });
    expect(reindexBtn).toBeInTheDocument();
    expect(reindexBtn.getAttribute("title")).toBeNull();
    expect(screen.getByText("Storage")).toBeInTheDocument();
    expect(screen.getByText("0 B")).toBeInTheDocument();
  });

  it("sums document sizes and formats total storage usage", () => {
    const docs: KbDocumentRow[] = [
      {
        id: "doc-1",
        kbId: "kb-1",
        userId: "user-1",
        name: "a.pdf",
        mimeType: "application/pdf",
        size: 1024 * 1024,
        s3Key: "k1",
        status: "ready",
        statusMessage: null,
        chunkCount: 10,
        tokenCount: 500,
        truncated: false,
        documentType: "general",
        summary: "",
        keyEntities: [],
        tableOfContents: [],
        ingestSteps: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "doc-2",
        kbId: "kb-1",
        userId: "user-1",
        name: "b.md",
        mimeType: "text/markdown",
        size: 1536 * 1024,
        s3Key: "k2",
        status: "ready",
        statusMessage: null,
        chunkCount: 12,
        tokenCount: 600,
        truncated: false,
        documentType: "general",
        summary: "",
        keyEntities: [],
        tableOfContents: [],
        ingestSteps: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    render(
      <TooltipProvider>
        <KbStatsCards kb={mockKb} documents={docs} onReindex={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByText("2.5 MB")).toBeInTheDocument();
    expect(screen.getByText("Across 2 docs")).toBeInTheDocument();
  });

  it("renders singular doc label for a single document", () => {
    const docs: KbDocumentRow[] = [
      {
        id: "doc-1",
        kbId: "kb-1",
        userId: "user-1",
        name: "only.md",
        mimeType: "text/markdown",
        size: 1024,
        s3Key: "k1",
        status: "ready",
        statusMessage: null,
        chunkCount: 1,
        tokenCount: 100,
        truncated: false,
        documentType: "general",
        summary: "",
        keyEntities: [],
        tableOfContents: [],
        ingestSteps: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    render(
      <TooltipProvider>
        <KbStatsCards kb={mockKb} documents={docs} onReindex={vi.fn()} />
      </TooltipProvider>,
    );

    expect(screen.getByText("1.0 KB")).toBeInTheDocument();
    expect(screen.getByText("Across 1 doc")).toBeInTheDocument();
  });
});

