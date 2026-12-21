import { describe, expect, it, vi } from "vitest";
import { collectChatFiles } from "@/lib/chat/collect-chat-files";
import * as extractDownloads from "@/lib/chat/extract-message-downloads";
import type { Message } from "@/types/message/message";

function makeMessage(overrides: Partial<Message> & { id: string }): Message {
  return {
    role: "user",
    content: "",
    parentId: null,
    childrenIds: [],
    metadata: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

describe("collectChatFiles", () => {
  it("returns an empty summary when chat has no messages or files", () => {
    expect(collectChatFiles([])).toEqual({
      groups: [],
      totalCount: 0,
      attachmentCount: 0,
      assetCount: 0,
      totalBytes: 0,
      attachmentBytes: 0,
      assetBytes: 0,
      unknownSizeCount: 0,
    });
  });

  it("groups attachments by type, deduplicates by id, and sorts newest first", () => {
    const olderImg = {
      id: "att-1",
      type: "image" as const,
      name: "old.png",
      mimeType: "image/png",
      sizeBytes: 1000,
      dataUrl: "data:image/png;base64,aaa",
      key: "k1",
    };
    const newerImg = {
      id: "att-2",
      type: "image" as const,
      name: "new.png",
      mimeType: "image/png",
      sizeBytes: 2500,
      dataUrl: "",
      key: "k2",
    };
    const doc = {
      id: "att-3",
      type: "document" as const,
      name: "notes.pdf",
      mimeType: "application/pdf",
      sizeBytes: 5000,
      dataUrl: "",
      url: "https://example.com/notes.pdf",
    };

    const summary = collectChatFiles([
      makeMessage({
        id: "m1",
        createdAt: new Date("2026-12-01T09:00:00Z"),
        attachments: [olderImg, doc],
      }),
      makeMessage({
        id: "m2",
        createdAt: new Date("2026-12-01T11:00:00Z"),
        attachments: [newerImg, olderImg],
      }),
    ]);

    expect(summary.totalCount).toBe(3);
    expect(summary.attachmentCount).toBe(3);
    expect(summary.assetCount).toBe(0);
    expect(summary.totalBytes).toBe(8500);
    expect(summary.attachmentBytes).toBe(8500);
    expect(summary.unknownSizeCount).toBe(0);
    expect(summary.groups.map((g) => g.type)).toEqual(["image", "document"]);
    expect(summary.groups[0].items.map((i) => i.name)).toEqual([
      "new.png",
      "old.png",
    ]);
    expect(summary.groups[0].totalBytes).toBe(3500);
    expect(summary.groups[0].items[0].hasKey).toBe(true);
    expect(summary.groups[0].items[0].url).toBeUndefined();
    expect(summary.groups[1].items[0].url).toBe(
      "https://example.com/notes.pdf",
    );
  });

  it("collects downloadable assets, deduplicates across messages, and tracks unknown sizes", () => {
    const assetMeta = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "export_report",
          result: {
            download_url: "https://cdn.example.com/report.xlsx?sig=1",
            filename: "report.xlsx",
            size_bytes: 4096,
          },
        },
        {
          toolCallId: "tc-2",
          toolName: "generate_file",
          result: {
            download_url: "https://cdn.example.com/summary.pdf",
            filename: "summary.pdf",
          },
        },
      ],
    });
    const duplicateMeta = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-3",
          toolName: "export_report",
          result: {
            download_url: "https://cdn.example.com/report.xlsx?sig=2",
            filename: "report.xlsx",
            size_bytes: 4096,
          },
        },
      ],
    });

    const summary = collectChatFiles([
      makeMessage({ id: "m1", role: "assistant", metadata: assetMeta }),
      makeMessage({ id: "m2", role: "assistant", metadata: duplicateMeta }),
    ]);

    expect(summary.totalCount).toBe(2);
    expect(summary.assetCount).toBe(2);
    expect(summary.assetBytes).toBe(4096);
    expect(summary.totalBytes).toBe(4096);
    expect(summary.unknownSizeCount).toBe(1);
    expect(summary.groups.map((g) => g.type)).toEqual([
      "document",
      "spreadsheet",
    ]);
    expect(summary.groups[0].unknownSizeCount).toBe(1);
    expect(summary.groups[1].totalBytes).toBe(4096);
  });

  it("deduplicates data URL assets and handles non-standard URLs", () => {
    const dataUrl = `data:text/plain;base64,${"A".repeat(40)}`;
    const meta = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "make_file",
          result: {
            file_content: "A".repeat(40),
            filename: "a.txt",
          },
        },
      ],
    });
    const msg = makeMessage({
      id: "m1",
      role: "assistant",
      metadata: meta,
      content: "",
    });
    const summary = collectChatFiles([msg, { ...msg, id: "m2" }]);
    expect(summary.assetCount).toBe(1);
    expect(dataUrl.startsWith("data:")).toBe(true);
  });

  it("handles relative asset URLs, invalid/string timestamps, and non-positive sizes", () => {
    const spy = vi
      .spyOn(extractDownloads, "extractMessageDownloads")
      .mockReturnValueOnce([
        {
          id: "rel-1",
          title: "out.bin",
          type: "file",
          url: "/api/files/out.bin?token=1",
          source: "make_file",
          size: 0,
        },
        {
          id: "rel-2",
          title: "out2.bin",
          type: "file",
          url: "/api/files/out2.bin?token=2",
          source: "make_file",
          size: 5,
        },
      ]);

    try {
      const summary = collectChatFiles([
        makeMessage({
          id: "m-str",
          role: "assistant",
          createdAt: "not-a-date" as unknown as Date,
        }),
        makeMessage({
          id: "m-empty",
          role: "user",
          createdAt: undefined as unknown as Date,
          attachments: [
            {
              id: "att-zero",
              type: "document",
              name: "empty.txt",
              mimeType: "text/plain",
              sizeBytes: 0,
              dataUrl: "",
            },
          ],
        }),
        makeMessage({
          id: "m-ok",
          role: "user",
          createdAt: "2026-12-02T00:00:00Z" as unknown as Date,
          attachments: [
            {
              id: "att-ok",
              type: "document",
              name: "ok.txt",
              mimeType: "text/plain",
              sizeBytes: 10,
              dataUrl: "",
            },
          ],
        }),
      ]);

      expect(summary.totalCount).toBe(4);
      expect(summary.unknownSizeCount).toBe(2);
      expect(summary.totalBytes).toBe(15);
    } finally {
      spy.mockRestore();
    }
  });
});
