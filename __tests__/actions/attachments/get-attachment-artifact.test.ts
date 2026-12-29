vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "where"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const downloadObjectMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: downloadObjectMock,
}));

import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as xlsx from "xlsx";
import { AppException } from "@/lib/error/app-exception";
import { getAttachmentArtifact } from "@/actions/attachments/get-attachment-artifact";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("getAttachmentArtifact action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    downloadObjectMock.mockReset();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
  });

  it("successfully retrieves and parses spreadsheet attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/file.xlsx",
        name: "file.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    ]);

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.aoa_to_sheet([
      ["Col1", "Col2"],
      ["A", "B"],
    ]);
    xlsx.utils.book_append_sheet(wb, ws, "Sheet1");
    const buf = xlsx.write(wb, { type: "buffer", bookType: "xlsx" });

    downloadObjectMock.mockResolvedValueOnce(buf);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.id).toBe(VALID_UUID);
    expect(result.type).toBe("spreadsheet");
    expect(result.title).toBe("file.xlsx");
    const parsed = JSON.parse(result.content);
    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0].name).toBe("Sheet1");
  });

  it.each(["xlsx", "xlsm", "xls", "ods"])(
    "previews fixed multi-sheet %s workbooks with blanks, dates and cached values",
    async (extension) => {
      const name = `inventory.${extension}`;
      chainable.where.mockResolvedValueOnce([
        { id: VALID_UUID, userId: "user-1", key: name, name, mimeType: "application/octet-stream" },
      ]);
      // These fixtures were written with SheetJS 0.18.5, not the current parser.
      downloadObjectMock.mockResolvedValueOnce(
        readFileSync(`__tests__/fixtures/workbooks/${name}`),
      );

      const result = await getAttachmentArtifact(VALID_UUID);

      expect(downloadObjectMock).toHaveBeenCalledWith(name, { maxBytes: 10 * 1024 * 1024 });
      expect(result).toEqual({ ok: true, value: {
        id: VALID_UUID,
        type: "spreadsheet",
        title: name,
        content: JSON.stringify({ sheets: [
          { name: "Inventory", data: [["Name", "Blank", "Date", "Cached total"], ["Alpha", null, 45809, 3]] },
          { name: "Summary", data: [["Name", "Value"], ["Beta", false]] },
        ] }),
      } });
    },
  );

  it("preserves CSV buffer values when recognized by MIME type", async () => {
    const name = "inventory";
    chainable.where.mockResolvedValueOnce([
      { id: VALID_UUID, userId: "user-1", key: name, name, mimeType: "text/csv; charset=utf-8" },
    ]);
    downloadObjectMock.mockResolvedValueOnce(Buffer.from("Time,Error,Formula,Count\n5 PM,#N/A,=1+2,30"));

    const result = await getAttachmentArtifact(VALID_UUID);

    expect(result).toEqual({ ok: true, value: expect.objectContaining({
      type: "spreadsheet",
      content: JSON.stringify({ sheets: [
        { name: "Sheet1", data: [["Time", "Error", "Formula", "Count"], ["5 PM", "#N/A", null, 30]] },
      ] }),
    }) });
  });

  it("successfully retrieves markdown document attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/report.md",
        name: "report.md",
        mimeType: "text/markdown",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("# Quarterly Report\nSummary here."));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.id).toBe(VALID_UUID);
    expect(result.type).toBe("markdown");
    expect(result.title).toBe("report.md");
    expect(result.content).toBe("# Quarterly Report\nSummary here.");
  });

  it("successfully retrieves HTML attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/widget.html",
        name: "widget.html",
        mimeType: "text/html",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("<div class='chart'>Content</div>"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.id).toBe(VALID_UUID);
    expect(result.type).toBe("html");
    expect(result.title).toBe("widget.html");
    expect(result.content).toBe("<div class='chart'>Content</div>");
  });

  it("successfully retrieves Mermaid diagram attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/diag.mmd",
        name: "diag.mmd",
        mimeType: "text/plain",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("graph TD\nA-->B"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.id).toBe(VALID_UUID);
    expect(result.type).toBe("mermaid");
    expect(result.title).toBe("diag.mmd");
    expect(result.content).toBe("graph TD\nA-->B");
  });

  it("wraps code or JSON in markdown code fence", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/data.json",
        name: "data.json",
        mimeType: "application/json",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from('{"key":"value"}'));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toContain("```json\n{\"key\":\"value\"}\n```");
  });

  it("embeds image attachments as base64 data URLs in markdown", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/photo.png",
        name: "photo.png",
        mimeType: "image/png",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("png-bytes"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toBe("![photo.png](data:image/png;base64,cG5nLWJ5dGVz)");
  });

  it("returns informative notice for non-previewable binary files without calling downloadObject", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/document.pdf",
        name: "document.pdf",
        mimeType: "application/pdf",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(downloadObjectMock).not.toHaveBeenCalled();
    expect(result.type).toBe("markdown");
    expect(result.content).toContain("Binary preview is not supported for this file type (PDF)");
  });

  it("resolves svg image mime when extension is svg but mime is not image/*", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/icon.svg",
        name: "icon.svg",
        mimeType: "text/plain",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toContain(
      "Binary preview is not supported for this file type (SVG)",
    );
  });

  it("derives image mime from extension when mime is not image/*", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/photo.webp",
        name: "photo.webp",
        mimeType: "application/octet-stream",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("webp-bytes"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toBe(
      "![photo.webp](data:image/webp;base64,d2VicC1ieXRlcw==)",
    );
  });

  it("returns binary notice for audio files", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/voice.mp3",
        name: "voice.mp3",
        mimeType: "audio/mpeg",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toContain("Binary preview is not supported");
  });

  it("returns binary notice for archive mime with extensionless name", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/archive",
        name: "archive",
        mimeType: "application/zip",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toContain("Binary preview is not supported");
    expect(result.content).toContain("(binary)");
  });

  it("wraps json mime text files in code fence", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/config",
        name: "config",
        mimeType: "application/json",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from('{"a":1}'));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toContain('```\n{"a":1}\n```');
  });

  it("treats null mimeType as empty string and returns raw text", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/notes.txt",
        name: "notes.txt",
        mimeType: null,
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("plain notes"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    const result = (res as any).value;

    expect(result.type).toBe("markdown");
    expect(result.content).toBe("plain notes");
  });

  it("returns NOT_FOUND if attachment not found or owned by different user", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "NOT_FOUND",
        message: "Not Found",
      }),
    });
  });

  it.each([
    ["FILE_TOO_LARGE", "FILE_TOO_LARGE"],
    ["FORBIDDEN", "INTERNAL"],
  ] as const)("does not expose private storage errors: %s", async (code, expected) => {
    chainable.where.mockResolvedValueOnce([{
      id: VALID_UUID,
      userId: "user-1",
      name: "preview.txt",
      mimeType: "text/plain",
      key: "private-storage-key",
    }]);
    downloadObjectMock.mockRejectedValueOnce(new AppException({
      code,
      message: "private-storage-key",
    }));
    const result = await getAttachmentArtifact(VALID_UUID);
    expect(result).toMatchObject({ ok: false, error: { code: expected } });
    expect(JSON.stringify(result)).not.toContain("private-storage-key");
  });

  it("handles unexpected errors rethrown as INTERNAL via defineAction", async () => {
    chainable.where.mockRejectedValueOnce(new Error("Unexpected DB crash"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INTERNAL",
      }),
    });
  });

  it("blocks SVG with image/svg+xml MIME as binary instead of inline image data URL", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/vector.svg",
        name: "vector.svg",
        mimeType: "image/svg+xml",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.type).toBe("markdown");
      expect(res.value.content).toContain(
        "Binary preview is not supported for this file type (SVG)",
      );
      expect(res.value.content).not.toContain("data:image/svg+xml");
    }
  });

  it("blocks image/svg+xml MIME even when filename has .png extension", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/spoofed.png",
        name: "spoofed.png",
        mimeType: "image/svg+xml",
      },
    ]);

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.content).toContain("Binary preview is not supported");
      expect(res.value.content).not.toContain("data:image/");
    }
  });

  it("uses dynamic code fencing when JSON content contains triple backticks", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/fenced.json",
        name: "fenced.json",
        mimeType: "application/json",
      },
    ]);

    const payload = '{"snippet":"```js\\nalert(1)\\n```"}';
    downloadObjectMock.mockResolvedValueOnce(Buffer.from(payload));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.content).toBe(`\`\`\`\`json\n${payload}\n\`\`\`\``);
    }
  });

  it("rejects ZIP-bomb spreadsheet with excessive Central Directory entries before xlsx.read", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/bomb.xlsx",
        name: "bomb.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    ]);

    // Minimal buffer with ZIP local header magic + EOCD declaring 500 entries (> MAX_ZIP_ENTRIES 200)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(500, 10);
    downloadObjectMock.mockResolvedValueOnce(Buffer.concat([localHeader, eocd]));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
      expect(res.error.message).toContain("too many entries");
    }
  });

  it("returns INVALID_ARTIFACT_FORMAT when xlsx.read throws on malformed spreadsheet", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/corrupt.xls",
        name: "corrupt.xls",
        mimeType: "application/vnd.ms-excel",
      },
    ]);

    // Truncated OLE2/CFB header causes xlsx.read to throw genuinely
    downloadObjectMock.mockResolvedValueOnce(
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0xff, 0xff]),
    );

    const res = await getAttachmentArtifact(VALID_UUID);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_ARTIFACT_FORMAT");
    }
  });

  it("caps text preview content at 200,000 characters", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/huge.txt",
        name: "huge.txt",
        mimeType: "text/plain",
      },
    ]);

    downloadObjectMock.mockResolvedValueOnce(Buffer.from("a".repeat(250_000)));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.content.length).toBe(200_000);
    }
  });

  it("maps .jpg extension with application/octet-stream to image/jpeg data URL", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/photo.jpg",
        name: "photo.jpg",
        mimeType: "application/octet-stream",
      },
    ]);
    downloadObjectMock.mockResolvedValueOnce(Buffer.from("jpg-bytes"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.content).toBe(
        "![photo.jpg](data:image/jpeg;base64,anBnLWJ5dGVz)",
      );
    }
  });

  it("returns NOT_FOUND when S3 object is missing (NoSuchKey)", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/missing.txt",
        name: "missing.txt",
        mimeType: "text/plain",
      },
    ]);
    downloadObjectMock.mockRejectedValueOnce({ name: "NoSuchKey" });

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "NOT_FOUND",
        message: "Attachment file not found",
      }),
    });
  });

  it("handles non-array rows returned by sheet_to_json gracefully", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/sparse.csv",
        name: "sparse.csv",
        mimeType: "text/csv",
      },
    ]);
    downloadObjectMock.mockResolvedValueOnce(Buffer.from("a,b\n1,2"));
    const spy = vi
      .spyOn(xlsx.utils, "sheet_to_json")
      .mockReturnValueOnce([null as unknown as unknown[], ["a", "b"]]);

    const res = await getAttachmentArtifact(VALID_UUID);
    spy.mockRestore();

    expect(res.ok).toBe(true);
    if (res.ok) {
      const parsed = JSON.parse(res.value.content);
      expect(parsed.sheets[0].data).toEqual([[], ["a", "b"]]);
    }
  });

  it("returns type 'ui' with raw JSON content for .ui.json attachments", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "workflow-outputs/user-1/step-1-output.ui.json",
        name: "step-1-output.ui.json",
        mimeType: "application/json",
      },
    ]);
    const specJson = '{"root":"card","elements":{"card":{"type":"Card","props":{}}}}';
    downloadObjectMock.mockResolvedValueOnce(Buffer.from(specJson, "utf-8"));

    const res = await getAttachmentArtifact(VALID_UUID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({
        id: VALID_UUID,
        type: "ui",
        title: "step-1-output.ui.json",
        content: specJson,
      });
    }
  });
});

