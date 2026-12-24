import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import { DownloadCard } from "@/components/chat/message/download-card";
import * as downloadUtil from "@/lib/utils/download-file";
import type { DownloadItem } from "@/types/download/download-item";

vi.mock("@/actions/attachments/get-attachment-url", () => ({
  getAttachmentUrl: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

describe("DownloadCard", () => {
  const mockItem: DownloadItem = {
    id: "dl-1",
    title: "Q3_Revenue_Model.xlsx",
    url: "https://storage.local/bucket/Q3_Revenue_Model.xlsx",
    type: "spreadsheet",
    extension: "xlsx",
    size: 20480,
    source: "Excel MCP",
  };

  it("renders item title, type label, formatted size, and Download label inside a single button", () => {
    render(
      <DownloadCard
        item={mockItem}
        createdAt={new Date("2026-10-07T10:00:00Z")}
      />,
    );

    expect(screen.getByText("Q3_Revenue_Model.xlsx")).toBeInTheDocument();
    expect(screen.getByText("Spreadsheet")).toBeInTheDocument();
    expect(screen.getByText("20.0 KB")).toBeInTheDocument();
    expect(screen.getByText("Download")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("triggers downloadFile when card is clicked", async () => {
    const downloadSpy = vi
      .spyOn(downloadUtil, "downloadFile")
      .mockResolvedValue();
    const user = userEvent.setup();

    render(<DownloadCard item={mockItem} />);

    const card = screen.getByRole("button", {
      name: /download q3_revenue_model\.xlsx/i,
    });
    await user.click(card);

    expect(downloadSpy).toHaveBeenCalledWith(
      "https://storage.local/bucket/Q3_Revenue_Model.xlsx",
      "Q3_Revenue_Model.xlsx",
    );
    downloadSpy.mockRestore();
  });

  it("resolves an attachment URL on demand before downloading", async () => {
    const download = vi.spyOn(downloadUtil, "downloadFile").mockResolvedValue();
    const url = "https://storage.local/signed/report.xlsx";
    vi.mocked(getAttachmentUrl).mockResolvedValueOnce({
      ok: true,
      value: { url },
    });

    try {
      render(<DownloadCard item={{ ...mockItem, url: "", attachmentId: "attachment" }} />);
      expect(getAttachmentUrl).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button"));
      expect(getAttachmentUrl).toHaveBeenCalledExactlyOnceWith("attachment");
      expect(download).toHaveBeenCalledExactlyOnceWith(url, mockItem.title);
    } finally {
      download.mockRestore();
    }
  });

  it("reports an attachment URL lookup failure without attempting a download", async () => {
    const download = vi.spyOn(downloadUtil, "downloadFile").mockResolvedValue();
    vi.mocked(getAttachmentUrl).mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Attachment not found" },
    });

    try {
      render(<DownloadCard item={{ ...mockItem, url: "", attachmentId: "missing" }} />);
      const card = screen.getByRole("button");
      await userEvent.click(card);
      expect(download).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith("Failed to download file. Please try again.");
      expect(card).toBeEnabled();
    } finally {
      download.mockRestore();
    }
  });

  it("supports keyboard Enter and Space activation natively on the button", async () => {
    const firstDownload = Promise.withResolvers<void>();
    const downloadSpy = vi
      .spyOn(downloadUtil, "downloadFile")
      .mockReturnValueOnce(firstDownload.promise)
      .mockResolvedValue();
    const user = userEvent.setup();

    render(<DownloadCard item={mockItem} />);

    const card = screen.getByRole("button", {
      name: /download q3_revenue_model\.xlsx/i,
    });
    card.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(card).toBeDisabled());
    expect(downloadSpy).toHaveBeenCalledTimes(1);

    firstDownload.resolve();
    await waitFor(() => expect(card).not.toBeDisabled());
    card.focus();
    await user.keyboard(" ");
    expect(downloadSpy).toHaveBeenCalledTimes(2);

    downloadSpy.mockRestore();
  });

  it.each([
    ["document", "Document"], ["archive", "Archive"], ["code", "Data / Code"],
    ["image", "Image"], ["audio", "Audio"], ["video", "Video"], ["file", "File"],
    ["legacy", "File"],
  ] as const)("labels %s downloads and falls back to the source without size", (type, label) => {
    render(<DownloadCard item={{ ...mockItem, type: type as DownloadItem["type"], size: undefined, createdAt: "invalid" }} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText("Excel MCP")).toBeInTheDocument();
  });

  it.each([[20, "20 B"], [2 * 1024 ** 2, "2.0 MB"]] as const)(
    "formats size %s without fabricating a source",
    (size, label) => {
      render(<DownloadCard item={{ ...mockItem, size, source: undefined, createdAt: "2026-12-16T15:00:00Z" }} />);
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(/16 Dec/)).toBeInTheDocument();
    },
  );

  it("omits a timestamp when formatting fails", () => {
    const date = new Date();
    const getTime = vi.spyOn(date, "getTime").mockImplementation(() => { throw new Error("Timestamp unavailable"); });
    try {
      render(<DownloadCard item={{ ...mockItem, size: -1, source: undefined }} createdAt={date} />);
      expect(screen.getByText("Spreadsheet").parentElement).toHaveTextContent(/^Spreadsheet$/);
    } finally {
      getTime.mockRestore();
    }
  });

  it("disables the card during a download and restores it after a failure", async () => {
    const pending = Promise.withResolvers<void>();
    const download = vi.spyOn(downloadUtil, "downloadFile").mockReturnValueOnce(pending.promise);
    try {
      const user = userEvent.setup();
      render(<DownloadCard item={mockItem} />);
      const card = screen.getByRole("button");
      await user.click(card);
      expect(card).toBeDisabled();
      expect(screen.getByText("Downloading...")).toBeInTheDocument();
      await user.click(card);
      expect(download).toHaveBeenCalledOnce();
      await act(async () => pending.reject(new Error("Disconnected")));
      expect(card).toBeEnabled();
      expect(toast.error).toHaveBeenCalledWith("Failed to download file. Please try again.");
    } finally {
      download.mockRestore();
    }
  });
});

