import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import { ScratchpadPanel } from "@/components/chat/scratchpad-panel";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const sampleFile: ScratchpadFile = {
  id: "f-1",
  filePath: "notes/findings.md",
  content: "# Research Findings\nDetails here.",
  writtenByRole: "researcher",
  version: 2,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ScratchpadPanel", () => {
  it("renders file path, role badge, version, and markdown content", () => {
    render(<ScratchpadPanel file={sampleFile} />);

    expect(screen.getByText("notes/findings.md")).toBeDefined();
    expect(screen.getByText("researcher")).toBeDefined();
    expect(screen.getByText("v2")).toBeDefined();
    expect(screen.getByText("Research Findings")).toBeDefined();
  });

  it("calls onRefresh when Refresh button is clicked", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    render(<ScratchpadPanel file={sampleFile} onRefresh={onRefresh} />);

    fireEvent.click(screen.getByRole("button", { name: /Refresh/i }));

    await waitFor(() => {
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it("truncates preview for content over 100,000 characters", () => {
    const hugeFile: ScratchpadFile = {
      ...sampleFile,
      content: "x".repeat(100_001),
    };
    render(<ScratchpadPanel file={hugeFile} />);

    expect(
      screen.getByText(/Preview truncated at 100,000 characters/),
    ).toBeDefined();
  });

  it("copies full file content to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<ScratchpadPanel file={sampleFile} />);

    fireEvent.click(screen.getByRole("button", { name: /Copy/i }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(sampleFile.content);
    });
  });
});
