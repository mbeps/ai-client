import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatFilesPanel } from "@/components/chat/chat-files-panel";
import type { ChatFilesSummary } from "@/types/lib/chat/collect-chat-files";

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
  userGroups: [],
  agentGroups: [],
  totalCount: 0,
  userCount: 0,
  agentCount: 0,
  totalBytes: 0,
  userBytes: 0,
  agentBytes: 0,
  unknownSizeCount: 0,
};

const POPULATED_SUMMARY: ChatFilesSummary = {
  totalCount: 3,
  userCount: 2,
  agentCount: 1,
  totalBytes: 3072,
  userBytes: 3072,
  agentBytes: 0,
  unknownSizeCount: 1,
  userGroups: [
    {
      type: "image",
      label: "Images",
      totalBytes: 1024,
      unknownSizeCount: 0,
      items: [
        {
          id: "att-1",
          kind: "attachment",
          origin: "user",
          name: "photo.png",
          category: "image",
          sizeBytes: 1024,
          attachmentId: "a1",
          hasKey: true,
          source: "Upload",
          messageId: "m1",
        },
      ],
    },
    {
      type: "document",
      label: "Documents",
      totalBytes: 2048,
      unknownSizeCount: 0,
      items: [
        {
          id: "att-2",
          kind: "attachment",
          origin: "user",
          name: "spec.pdf",
          category: "document",
          sizeBytes: 2048,
          url: "https://example.com/spec.pdf",
          source: "Upload",
          messageId: "m1",
        },
      ],
    },
  ],
  agentGroups: [
    {
      type: "document",
      label: "Documents",
      totalBytes: 0,
      unknownSizeCount: 1,
      items: [
        {
          id: "asset-1",
          kind: "asset",
          origin: "agent",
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

  it("renders User files and Agent files sections, storage breakdown, and no remove buttons", () => {
    render(<ChatFilesPanel summary={POPULATED_SUMMARY} />);
    expect(screen.getByText("User files")).toBeInTheDocument();
    expect(screen.getByText("Agent files")).toBeInTheDocument();
    expect(
      screen.getByText("2 user (3.0 KB) · 1 agent · 1 unknown size"),
    ).toBeInTheDocument();
    expect(screen.getByText("Images")).toBeInTheDocument();
    expect(screen.getAllByText("Documents")).toHaveLength(2);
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

  it("opens delete confirmation dialog warning about agent access and calls onDelete on confirm", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<ChatFilesPanel summary={POPULATED_SUMMARY} onDelete={onDelete} />);

    fireEvent.click(screen.getByRole("button", { name: "Delete photo.png" }));

    expect(screen.getByText('Delete "photo.png"?')).toBeInTheDocument();
    expect(
      screen.getByText(/Agents in this chat will no longer be able to access it/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith(
        expect.objectContaining({ id: "att-1", name: "photo.png" }),
      );
    });
  });

  it("shows asset-specific warning description and supports cancelling deletion", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<ChatFilesPanel summary={POPULATED_SUMMARY} onDelete={onDelete} />);

    fireEvent.click(screen.getByRole("button", { name: "Delete report.pdf" }));

    expect(screen.getByText('Delete "report.pdf"?')).toBeInTheDocument();
    expect(
      screen.getByText(/remove this asset reference from the chat/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Agents in this chat will no longer be able to access it/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDelete).not.toHaveBeenCalled();
  });
});
