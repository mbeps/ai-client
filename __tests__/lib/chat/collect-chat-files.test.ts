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
      userGroups: [],
      agentGroups: [],
      totalCount: 0,
      userCount: 0,
      agentCount: 0,
      totalBytes: 0,
      userBytes: 0,
      agentBytes: 0,
      unknownSizeCount: 0,
    });
  });

  it("groups user attachments by type, deduplicates by id, and sorts newest first", () => {
    const olderImg = {
      id: "att-1",
      type: "image" as const,
      name: "old.png",
      mimeType: "image/png",
      sizeBytes: 1000,
      dataUrl: "data:image/png;base64,aaa",
      key: "attachments/u1/k1",
    };
    const newerImg = {
      id: "att-2",
      type: "image" as const,
      name: "new.png",
      mimeType: "image/png",
      sizeBytes: 2500,
      dataUrl: "",
      key: "attachments/u1/k2",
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
    expect(summary.userCount).toBe(3);
    expect(summary.agentCount).toBe(0);
    expect(summary.totalBytes).toBe(8500);
    expect(summary.userBytes).toBe(8500);
    expect(summary.unknownSizeCount).toBe(0);
    expect(summary.userGroups.map((g) => g.type)).toEqual(["image", "document"]);
    expect(summary.userGroups[0].items.map((i) => i.name)).toEqual([
      "new.png",
      "old.png",
    ]);
    expect(summary.userGroups[0].totalBytes).toBe(3500);
    expect(summary.userGroups[0].items[0].hasKey).toBe(true);
    expect(summary.userGroups[0].items[0].source).toBe("Upload");
    expect(summary.userGroups[0].items[0].origin).toBe("user");
    expect(summary.userGroups[1].items[0].url).toBe(
      "https://example.com/notes.pdf",
    );
  });

  it("classifies assistant attachments as agent files, preserves MCP source label, and deduplicates persisted refs", () => {
    const meta = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "download_file",
          serverName: "excel-mcp",
          result: {
            s3Persisted: true,
            attachmentId: "att-agent-1",
            filename: "budget.xlsx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            size: 4096,
            key: "agent-outputs/u1/att-agent-1-budget.xlsx",
          },
        },
        {
          toolCallId: "tc-2",
          toolName: "download_file",
          result: {
            s3Persisted: true,
            attachmentId: "att-stream-only",
            filename: "summary.xlsx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            size: 2048,
            key: "agent-outputs/u1/att-stream-only-summary.xlsx",
          },
        },
      ],
    });

    const summary = collectChatFiles([
      makeMessage({
        id: "m-asst",
        role: "assistant",
        metadata: meta,
        attachments: [
          {
            id: "att-agent-1",
            type: "spreadsheet",
            name: "budget.xlsx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sizeBytes: 4096,
            dataUrl: "",
            key: "agent-outputs/u1/att-agent-1-budget.xlsx",
          },
          {
            id: "att-agent-2",
            type: "document",
            name: "generated.pdf",
            mimeType: "application/pdf",
            sizeBytes: 1024,
            dataUrl: "",
            key: "agent-outputs/u1/att-agent-2-generated.pdf",
          },
        ],
      }),
    ]);

    expect(summary.userCount).toBe(0);
    expect(summary.agentCount).toBe(3);
    expect(summary.agentBytes).toBe(7168);
    expect(summary.agentGroups.map((g) => g.type)).toEqual([
      "document",
      "spreadsheet",
    ]);
    expect(summary.agentGroups[0].items[0].source).toBe("Assistant");
    expect(summary.agentGroups[1].items.map((i) => i.name)).toContain(
      "budget.xlsx",
    );
    expect(
      summary.agentGroups[1].items.find((i) => i.name === "budget.xlsx")?.source,
    ).toBe("excel-mcp");
    expect(summary.agentGroups[1].items).toHaveLength(2);
  });

  it("collects downloadable URL assets, deduplicates across messages, and tracks unknown sizes", () => {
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
    expect(summary.agentCount).toBe(2);
    expect(summary.agentBytes).toBe(4096);
    expect(summary.totalBytes).toBe(4096);
    expect(summary.unknownSizeCount).toBe(1);
    expect(summary.agentGroups.map((g) => g.type)).toEqual([
      "document",
      "spreadsheet",
    ]);
  });

  it("deduplicates duplicate persisted attachmentId refs across messages", () => {
    const meta = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "download_file",
          result: {
            s3Persisted: true,
            attachmentId: "att-shared",
            filename: "a.xlsx",
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            size: 100,
            key: "agent-outputs/u1/att-shared-a.xlsx",
          },
        },
      ],
    });
    const msg = makeMessage({
      id: "m1",
      role: "assistant",
      metadata: meta,
    });
    const summary = collectChatFiles([msg, { ...msg, id: "m2" }]);
    expect(summary.agentCount).toBe(1);
    expect(summary.agentBytes).toBe(100);
  });

  it("handles relative asset URLs, invalid/string timestamps, missing source, and non-positive sizes", () => {
    const spy = vi
      .spyOn(extractDownloads, "extractMessageDownloads")
      .mockReturnValueOnce([
        {
          id: "rel-1",
          title: "out.bin",
          type: "file",
          url: "/api/files/out.bin?token=1",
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
      expect(summary.agentGroups[0].items.some((i) => i.source === "Assistant")).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});
