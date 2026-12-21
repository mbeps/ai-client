import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatFilesPanel } from "@/components/chat/chat-files-panel";
import type { ChatFilesSummary } from "@/lib/chat/collect-chat-files";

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

const EMPTY_SUMMARY: ChatFilesSummary = {
  groups: [],
  totalCount: 0,
  attachmentCount: 0,
  assetCount: 0,
  totalBytes: 0,
  attachmentBytes: 0,
  assetBytes: 0,
  unknownSizeCount: 0,
};

const POPULATED_SUMMARY: ChatFilesSummary = {
  totalCount: 3,
  attachmentCount: 2,
  assetCount: 1,
  totalBytes: 3072,
  attachmentBytes: 3072,
  assetBytes: 0,
  unknownSizeCount: 1,
  groups: [
    {
      type: "image",
      label: "Images",
      totalBytes: 1024,
      unknownSizeCount: 0,
      items: [
        {
          id: "att-1",
          kind: "attachment",
          name: "photo.png",
          category: "image",
          sizeBytes: 1024,
          attachmentId: "a1",
          hasKey: true,
          source: "Attachment",
          messageId: "m1",
        },
      ],
    },
    {
      type: "document",
      label: "Documents",
      totalBytes: 2048,
      unknownSizeCount: 1,
      items: [
        {
          id: "att-2",
          kind: "attachment",
          name: "spec.pdf",
          category: "document",
          sizeBytes: 2048,
          url: "https://example.com/spec.pdf",
          source: "Attachment",
          messageId: "m1",
        },
        {
          id: "asset-1",
          kind: "asset",
          name: "report.pdf",
          category: "document",
          url: "https://cdn.example.com/report.pdf",
          source: "export_tool",
          messageId: "m2",
        },
      ],
    },
  ],
};

describe("ChatFilesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders empty state and 0 B total storage", () => {
    render(<ChatFilesPanel summary={EMPTY_SUMMARY} />);
    expect(screen.getByText("0 B")).toBeInTheDocument();
    expect(
      screen.getByText("No attachments or assets in this chat yet."),
    ).toBeInTheDocument();
  });

  it("renders grouped items, storage breakdown, and no remove buttons", () => {
    render(<ChatFilesPanel summary={POPULATED_SUMMARY} />);
    expect(screen.getByText("3.0 KB")).toBeInTheDocument();
    expect(
      screen.getByText("2 attachments (3.0 KB) · 1 asset · 1 unknown size"),
    ).toBeInTheDocument();
    expect(screen.getByText("Images")).toBeInTheDocument();
    expect(screen.getByText("Documents")).toBeInTheDocument();
    expect(screen.getByText("photo.png")).toBeInTheDocument();
    expect(screen.getByText("spec.pdf")).toBeInTheDocument();
    expect(screen.getByText("report.pdf")).toBeInTheDocument();
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete|remove/i })).toBeNull();
  });

  it("resolves presigned URL lazily and downloads S3 attachment", async () => {
    mockGetAttachmentUrl.mockResolvedValue({
      ok: true,
      value: { url: "https://s3.example.com/photo.png" },
    });
    mockDownloadFile.mockResolvedValue(undefined);

    render(<ChatFilesPanel summary={POPULATED_SUMMARY} />);
    fireEvent.click(screen.getByRole("button", { name: "Download photo.png" }));

    await waitFor(() => {
      expect(mockGetAttachmentUrl).toHaveBeenCalledWith("a1");
      expect(mockDownloadFile).toHaveBeenCalledWith(
        "https://s3.example.com/photo.png",
        "photo.png",
      );
    });
  });

  it("shows error toast when presigned URL resolution fails", async () => {
    mockGetAttachmentUrl.mockResolvedValue({
      ok: false,
      error: { message: "Denied" },
    });

    render(<ChatFilesPanel summary={POPULATED_SUMMARY} />);
    fireEvent.click(screen.getByRole("button", { name: "Download photo.png" }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Failed to download file. Please try again.",
      );
    });
  });

  it("shows error toast when downloadFile throws", async () => {
    mockDownloadFile.mockRejectedValue(new Error("Network error"));

    render(<ChatFilesPanel summary={POPULATED_SUMMARY} />);
    fireEvent.click(screen.getByRole("button", { name: "Download spec.pdf" }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Failed to download file. Please try again.",
      );
    });
  });
});
