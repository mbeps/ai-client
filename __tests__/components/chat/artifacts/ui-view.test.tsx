import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { mockQuickSaveUiTemplate, mockClearUiTemplateLiveCache } = vi.hoisted(
  () => ({
    mockQuickSaveUiTemplate: vi.fn(),
    mockClearUiTemplateLiveCache: vi.fn(),
  }),
);

vi.mock("@/lib/generative-ui/quick-save-ui-template", () => ({
  quickSaveUiTemplate: (...args: unknown[]) => mockQuickSaveUiTemplate(...args),
}));

vi.mock("@/components/chat/generative-ui/dynamic-ui-block", () => ({
  clearUiTemplateLiveCache: () => mockClearUiTemplateLiveCache(),
  DynamicUIBlock: ({
    rawSpec,
    className,
  }: {
    rawSpec: string;
    className?: string;
  }) => (
    <div data-testid="dynamic-ui-block" data-classname={className}>
      {rawSpec}
    </div>
  ),
}));

import { UiView } from "@/components/chat/artifacts/ui-view";

describe("UiView", () => {
  it("renders DynamicUIBlock with rawSpec when content is provided", () => {
    const spec = JSON.stringify({
      root: "card",
      elements: {
        card: { type: "Card", props: { title: "KPI" }, children: [] },
      },
    });

    render(<UiView content={spec} />);

    const block = screen.getByTestId("dynamic-ui-block");
    expect(block).toBeInTheDocument();
    expect(block).toHaveTextContent(spec);
  });

  it("renders empty-state fallback when content is empty or whitespace", () => {
    const { rerender } = render(<UiView content="" />);
    expect(
      screen.getByText("No interactive UI content to display."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("dynamic-ui-block")).toBeNull();

    rerender(<UiView content={"   \n  "} />);
    expect(
      screen.getByText("No interactive UI content to display."),
    ).toBeInTheDocument();
  });

  it("saves template and clears live cache when clicking Save as Template", async () => {
    const spec = JSON.stringify({
      root: "card",
      elements: {
        card: { type: "Card", props: { title: "KPI" }, children: [] },
      },
    });
    mockQuickSaveUiTemplate.mockResolvedValueOnce(true);

    render(<UiView content={spec} />);
    const btn = screen.getByRole("button", { name: "Save as Template" });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(mockQuickSaveUiTemplate).toHaveBeenCalledWith(spec);
      expect(mockClearUiTemplateLiveCache).toHaveBeenCalledTimes(1);
    });
  });

  it("does not clear cache when Save as Template returns false", async () => {
    mockQuickSaveUiTemplate.mockClear();
    mockClearUiTemplateLiveCache.mockClear();
    const spec = JSON.stringify({
      root: "card",
      elements: {
        card: { type: "Card", props: { title: "KPI" }, children: [] },
      },
    });
    mockQuickSaveUiTemplate.mockResolvedValueOnce(false);

    render(<UiView content={spec} />);
    fireEvent.click(screen.getByRole("button", { name: "Save as Template" }));

    await waitFor(() => {
      expect(mockQuickSaveUiTemplate).toHaveBeenCalledWith(spec);
    });
    expect(mockClearUiTemplateLiveCache).not.toHaveBeenCalled();
  });
});
