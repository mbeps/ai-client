import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DownloadCard } from "@/components/chat/message/download-card";
import * as downloadUtil from "@/lib/utils/download-file";
import type { DownloadItem } from "@/types/download/download-item";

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
});

