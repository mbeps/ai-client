import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkflowRunDialog } from "@/components/workflows/editor/workflow-run-dialog";

describe("WorkflowRunDialog", () => {
  function baseProps(overrides: Partial<Parameters<typeof WorkflowRunDialog>[0]> = {}) {
    return {
      open: true,
      onOpenChange: vi.fn(),
      requiresFileUpload: false,
      runFiles: [],
      onRunFilesChange: vi.fn(),
      initialInputJson: "",
      onInitialInputJsonChange: vi.fn(),
      dryRun: false,
      onDryRunChange: vi.fn(),
      onStartRun: vi.fn(),
      isStartingRun: false,
      ...overrides,
    };
  }

  it("renders optional file picker when requiresFileUpload is false and required label when true (WF3-01)", () => {
    const onRunFilesChange = vi.fn();
    const { rerender } = render(
      <WorkflowRunDialog {...baseProps({ onRunFilesChange })} />,
    );

    expect(screen.getByText("Input Files (optional)")).toBeInTheDocument();
    const fileInput = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    expect(fileInput).toBeInTheDocument();

    const csvFile = new File(["a,b\n1,2"], "data.csv", { type: "text/csv" });
    fireEvent.change(fileInput, { target: { files: [csvFile] } });
    expect(onRunFilesChange).toHaveBeenCalledWith([csvFile]);

    fireEvent.change(fileInput, { target: { files: null } });
    expect(onRunFilesChange).toHaveBeenCalledWith([]);

    rerender(
      <WorkflowRunDialog
        {...baseProps({ requiresFileUpload: true, runFiles: [csvFile] })}
      />,
    );
    expect(screen.getByText("Input Files (required)")).toBeInTheDocument();
    expect(screen.getByText("1 file selected")).toBeInTheDocument();

    const secondFile = new File(["c,d\n3,4"], "more.csv", { type: "text/csv" });
    rerender(
      <WorkflowRunDialog
        {...baseProps({
          requiresFileUpload: true,
          runFiles: [csvFile, secondFile],
        })}
      />,
    );
    expect(screen.getByText("2 files selected")).toBeInTheDocument();
  });

  it("constrains dialog height and textarea sizing so large JSON keeps footer visible (WF8-03)", () => {
    render(<WorkflowRunDialog {...baseProps()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("flex", "max-h-[85vh]", "flex-col", "overflow-hidden");

    const textarea = screen.getByLabelText("Trigger JSON Payload (optional)");
    expect(textarea).toHaveClass(
      "field-sizing-fixed",
      "max-h-60",
      "min-w-0",
      "resize-y",
      "overflow-auto",
      "break-all",
    );

    const scrollBody = textarea.closest("div.overflow-y-auto");
    expect(scrollBody).toHaveClass("min-h-0", "min-w-0", "flex-1", "space-y-4");
  });

  it("wires JSON input, dry-run switch, cancel, start run, and disabled/loading states", () => {
    const onOpenChange = vi.fn();
    const onInitialInputJsonChange = vi.fn();
    const onDryRunChange = vi.fn();
    const onStartRun = vi.fn();

    const { rerender } = render(
      <WorkflowRunDialog
        {...baseProps({
          onOpenChange,
          onInitialInputJsonChange,
          onDryRunChange,
          onStartRun,
          disabled: true,
        })}
      />,
    );

    fireEvent.change(screen.getByLabelText("Trigger JSON Payload (optional)"), {
      target: { value: '{"ok":true}' },
    });
    expect(onInitialInputJsonChange).toHaveBeenCalledWith('{"ok":true}');

    fireEvent.click(screen.getByRole("switch"));
    expect(onDryRunChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: "Start Run" }));
    expect(onStartRun).toHaveBeenCalledTimes(1);

    rerender(
      <WorkflowRunDialog
        {...baseProps({
          isStartingRun: true,
          onOpenChange,
          onInitialInputJsonChange,
          onDryRunChange,
          onStartRun,
        })}
      />,
    );
    expect(screen.getByRole("button", { name: "Start Run" })).toBeDisabled();
  });
});
