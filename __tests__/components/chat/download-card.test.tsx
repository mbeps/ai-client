import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DownloadCard } from "@/components/chat/message/download-card";

const mockGetAttachmentUrl = vi.fn();
const mockDownloadFile = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/actions/attachments/get-attachment-url", () => ({
  getAttachmentUrl: (...args: unknown[]) => mockGetAttachmentUrl(...args),
}));

vi.mock("@/lib/utils/download-file", () => ({
  downloadFile: (...args: unknown[]) => mockDownloadFile(...args),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

describe("DownloadCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves presigned URL lazily for attachment-backed items without a url", async () => {
    mockGetAttachmentUrl.mockResolvedValueOnce({
      ok: true,
      value: { url: "https://s3.example.com/budget.xlsx" },
    });
    mockDownloadFile.mockResolvedValueOnce(undefined);

    render(
      <DownloadCard
        item={{
          id: "dl-1",
          title: "budget.xlsx",
          url: "",
          type: "spreadsheet",
          size: 4096,
          attachmentId: "att-1",
          origin: "agent",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Download budget.xlsx" }));

    await waitFor(() => {
      expect(mockGetAttachmentUrl).toHaveBeenCalledWith("att-1");
      expect(mockDownloadFile).toHaveBeenCalledWith(
        "https://s3.example.com/budget.xlsx",
        "budget.xlsx",
      );
    });
  });

  it("shows error toast when presigned URL lookup fails or no URL exists", async () => {
    mockGetAttachmentUrl.mockResolvedValueOnce({
      ok: false,
      error: { message: "Denied" },
    });

    const { rerender } = render(
      <DownloadCard
        item={{
          id: "dl-1",
          title: "budget.xlsx",
          url: "",
          type: "spreadsheet",
          attachmentId: "att-1",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Download budget.xlsx" }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Failed to download file. Please try again.",
      );
    });

    rerender(
      <DownloadCard
        item={{
          id: "dl-2",
          title: "missing.bin",
          url: "",
          type: "file",
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Download missing.bin" }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledTimes(2);
    });
  });

  it("renders Preview button for persisted spreadsheets and invokes onPreviewArtifact", () => {
    const onPreviewArtifact = vi.fn();
    const item = {
      id: "dl-1",
      title: "sales.xlsx",
      url: "",
      type: "spreadsheet" as const,
      attachmentId: "att-ss-1",
    };

    render(<DownloadCard item={item} onPreviewArtifact={onPreviewArtifact} />);

    fireEvent.click(screen.getByRole("button", { name: "Preview sales.xlsx" }));
    expect(onPreviewArtifact).toHaveBeenCalledWith(item);
  });
});
