import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { TriggerConfig } from "@/components/workflows/canvas/config-sections/trigger-config";
import { ROUTES } from "@/config/routes";
import type { WebhookTriggerNodeData } from "@/types/workflows/workflow";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const webhook: WebhookTriggerNodeData = {
  kind: "webhook_trigger",
  variableName: "trigger",
};

describe("TriggerConfig", () => {
  it("toggles file upload for manual runs", async () => {
    const user = userEvent.setup();
    const onRequiresFileUploadChange = vi.fn();
    render(
      <TriggerConfig
        data={{ kind: "manual_trigger", variableName: "trigger" }}
        workflowId="wf-1"
        onChange={vi.fn()}
        onRequiresFileUploadChange={onRequiresFileUploadChange}
      />,
    );
    await user.click(
      screen.getByRole("switch", { name: "Require File Upload on Run" }),
    );
    expect(onRequiresFileUploadChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("shows draft webhook defaults and emits edits to the header and sample payload", () => {
    const onChange = vi.fn();
    render(<TriggerConfig data={webhook} workflowId="" onChange={onChange} />);

    expect(
      screen.getByText(`POST ${ROUTES.API.WEBHOOKS.workflow("new")}`),
    ).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Saved after first workflow save"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "" })).toBeDisabled();
    const header = screen.getByLabelText("Secret Header Name");
    expect(header).toHaveValue("x-webhook-secret");
    fireEvent.change(header, { target: { value: "x-workflow-secret" } });
    expect(onChange).toHaveBeenCalledWith({
      secretHeaderName: "x-workflow-secret",
    });
    const sample = screen.getByLabelText("Sample JSON Payload");
    expect(sample).toHaveValue("");
    fireEvent.change(sample, { target: { value: '{"id":"sample"}' } });
    expect(onChange).toHaveBeenCalledWith({ samplePayload: '{"id":"sample"}' });
  });

  it("copies the stored test secret and disables regeneration while it runs", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const testSecret = "fixture-signing-secret";
    const { promise, resolve } = Promise.withResolvers<void>();
    const regenerate = vi.fn(() => promise);
    try {
      render(
        <TriggerConfig
          data={{
            ...webhook,
            secretHeaderName: "x-custom",
            samplePayload: "{}",
          }}
          workflowId="wf-1"
          webhookSecret={testSecret}
          onRegenerateWebhookSecret={regenerate}
          onChange={vi.fn()}
        />,
      );
      expect(screen.getByLabelText("Secret Header Name")).toHaveValue(
        "x-custom",
      );
      expect(screen.getByLabelText("Sample JSON Payload")).toHaveValue("{}");
      const copy = screen.getByRole("button", { name: "" });
      await user.click(copy);
      await user.click(copy);
      expect(writeText).toHaveBeenCalledTimes(2);
      expect(writeText).toHaveBeenLastCalledWith(testSecret);

      const button = screen.getByRole("button", { name: "Regenerate Secret" });
      await user.click(button);
      expect(button).toBeDisabled();
      expect(regenerate).toHaveBeenCalledOnce();
      resolve();
      await waitFor(() => expect(button).toBeEnabled());
    } finally {
      writeText.mockRestore();
    }
  });

  it("resets the copy feedback after the timeout and reports a clipboard failure", async () => {
    userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Clipboard unavailable"));
    vi.useFakeTimers();
    try {
      render(
        <TriggerConfig
          data={webhook}
          workflowId="wf-1"
          webhookSecret="fixture"
          onChange={vi.fn()}
        />,
      );
      const button = screen.getByRole("button", { name: "" });
      const initialIcon = button.firstElementChild;
      await act(async () => fireEvent.click(button));
      expect(button.firstElementChild).not.toBe(initialIcon);
      await act(async () => vi.advanceTimersByTimeAsync(1500));
      expect(button.firstElementChild).toHaveClass("lucide-copy");
      await act(async () => fireEvent.click(button));
      expect(toast.error).toHaveBeenCalledWith("Failed to copy webhook secret");
    } finally {
      vi.useRealTimers();
      writeText.mockRestore();
    }
  });
});
