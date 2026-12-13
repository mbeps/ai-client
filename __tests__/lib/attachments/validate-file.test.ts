import { validateFile } from "@/lib/attachments/validate-file";
import type { Attachment } from "@/types/attachment/attachment";

// ── Helpers ──────────────────────────────────────────────────────────────────

const MB = 1024 * 1024;

function getMagicHeader(name: string, type: string): number[] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png") || type === "image/png") {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  }
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || type === "image/jpeg") {
    return [0xff, 0xd8, 0xff, 0xe0];
  }
  if (lower.endsWith(".gif") || type === "image/gif") {
    return [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
  }
  if (lower.endsWith(".webp") || type === "image/webp") {
    return [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50];
  }
  if (lower.endsWith(".pdf") || type === "application/pdf") {
    return [0x25, 0x50, 0x44, 0x46, 0x2d];
  }
  if (lower.endsWith(".xlsx")) {
    return [0x50, 0x4b, 0x03, 0x04];
  }
  if (lower.endsWith(".xls")) {
    return [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  }
  return [];
}

function makeFile(name: string, type: string, sizeBytes: number = 1024): File {
  const bytes = new Uint8Array(sizeBytes);
  const header = getMagicHeader(name, type);
  if (header.length > 0 && sizeBytes >= header.length) {
    bytes.set(header, 0);
  }
  const blob = new Blob([bytes], { type });
  return new File([blob], name, { type });
}

function makeAttachment(
  type: "image" | "document" | "spreadsheet",
): Attachment {
  return {
    id: crypto.randomUUID(),
    type,
    name: "test.png",
    mimeType: "image/png",
    sizeBytes: 1024,
    dataUrl: "",
    s3Key: "test/key",
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("validateFile", () => {
  describe("total attachment quota (5 max)", () => {
    it("rejects when there are already 5 attachments", async () => {
      const attachments = Array.from({ length: 5 }, () =>
        makeAttachment("document"),
      );
      const file = makeFile("doc.pdf", "application/pdf");
      const result = await validateFile(file, attachments);
      expect(result.valid).toBe(false);
      if (!result.valid)
        expect(result.reason).toMatch(/Maximum 5 attachments per message/);
    });

    it("allows when there are 4 existing attachments", async () => {
      const attachments = Array.from({ length: 4 }, () =>
        makeAttachment("document"),
      );
      const file = makeFile("doc.pdf", "application/pdf", 1024);
      const result = await validateFile(file, attachments);
      expect(result.valid).toBe(true);
    });
  });

  describe("unsupported file types", () => {
    it("rejects .exe files", async () => {
      const file = makeFile("virus.exe", "application/octet-stream");
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toMatch(/not supported/);
    });

    it("rejects .zip files", async () => {
      const file = makeFile("archive.zip", "application/zip");
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
    });

    it("rejects audio files", async () => {
      const file = makeFile("song.mp3", "audio/mpeg");
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
    });

    it("rejects video files", async () => {
      const file = makeFile("video.mp4", "video/mp4");
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
    });

    it("includes 'unknown' in reason when MIME type is empty", async () => {
      const file = makeFile("mystery", "");
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toMatch(/unknown/);
    });
  });

  describe("image files", () => {
    it("accepts image/png and returns resolved mimeType", async () => {
      const file = makeFile("photo.png", "image/png");
      expect(await validateFile(file, [])).toEqual({
        valid: true,
        mimeType: "image/png",
      });
    });

    it("accepts image/jpeg", async () => {
      const file = makeFile("photo.jpg", "image/jpeg");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts image/gif", async () => {
      const file = makeFile("anim.gif", "image/gif");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts image/webp", async () => {
      const file = makeFile("img.webp", "image/webp");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("rejects image exceeding 2 MB", async () => {
      const file = makeFile("big.png", "image/png", 2 * MB + 1);
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toMatch(/2 MB limit/);
    });

    it("accepts image exactly at 2 MB", async () => {
      const file = makeFile("exact.png", "image/png", 2 * MB);
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("rejects a 4th image when 3 images already attached", async () => {
      const attachments = Array.from({ length: 3 }, () =>
        makeAttachment("image"),
      );
      const file = makeFile("extra.png", "image/png");
      const result = await validateFile(file, attachments);
      expect(result.valid).toBe(false);
      if (!result.valid)
        expect(result.reason).toMatch(/Maximum 3 images per message/);
    });

    it("accepts a 3rd image when only 2 images already attached", async () => {
      const attachments = Array.from({ length: 2 }, () =>
        makeAttachment("image"),
      );
      const file = makeFile("third.png", "image/png");
      expect((await validateFile(file, attachments)).valid).toBe(true);
    });
  });

  describe("document files", () => {
    it("accepts application/pdf", async () => {
      const file = makeFile("report.pdf", "application/pdf");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts text/plain", async () => {
      const file = makeFile("readme.txt", "text/plain");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts text/markdown by MIME type", async () => {
      const file = makeFile("notes.md", "text/markdown");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts .md extension with no MIME type via extension fallback", async () => {
      const file = makeFile("notes.md", "");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("rejects document exceeding 20 MB", async () => {
      const file = makeFile("large.pdf", "application/pdf", 20 * MB + 1);
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toMatch(/20 MB limit/);
    });

    it("accepts document exactly at 20 MB", async () => {
      const file = makeFile("exact.pdf", "application/pdf", 20 * MB);
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("includes filename in rejection reason for oversized document", async () => {
      const file = makeFile("my-report.pdf", "application/pdf", 25 * MB);
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toContain("my-report.pdf");
    });
  });

  describe("spreadsheet files", () => {
    it("accepts .xlsx by MIME type", async () => {
      const mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const file = makeFile("data.xlsx", mime);
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts .xls by MIME type", async () => {
      const file = makeFile("data.xls", "application/vnd.ms-excel");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts text/csv", async () => {
      const file = makeFile("export.csv", "text/csv");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts .xlsx extension with no MIME type via extension fallback", async () => {
      const file = makeFile("data.xlsx", "");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts .xls extension with no MIME type via extension fallback", async () => {
      const file = makeFile("data.xls", "");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("accepts .csv extension with no MIME type via extension fallback", async () => {
      const file = makeFile("data.csv", "");
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("rejects spreadsheet exceeding 50 MB", async () => {
      const mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const file = makeFile("huge.xlsx", mime, 50 * MB + 1);
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toMatch(/50 MB limit/);
    });

    it("accepts spreadsheet exactly at 50 MB", async () => {
      const mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const file = makeFile("exact.xlsx", mime, 50 * MB);
      expect((await validateFile(file, [])).valid).toBe(true);
    });

    it("includes filename in rejection reason for oversized spreadsheet", async () => {
      const mime =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const file = makeFile("my-data.xlsx", mime, 60 * MB);
      const result = await validateFile(file, []);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.reason).toContain("my-data.xlsx");
    });
  });

  describe("empty attachment list", () => {
    it("works correctly with an empty existing attachments array", async () => {
      const file = makeFile("test.png", "image/png");
      expect((await validateFile(file, [])).valid).toBe(true);
    });
  });

  describe("mixed attachment quota edge cases", () => {
    it("counts non-image attachments toward total but not image limit", async () => {
      // 2 images + 2 docs = 4 total; adding 1 more image should be fine (image count = 2)
      const attachments = [
        makeAttachment("image"),
        makeAttachment("image"),
        makeAttachment("document"),
        makeAttachment("document"),
      ];
      const file = makeFile("third.png", "image/png");
      expect((await validateFile(file, attachments)).valid).toBe(true);
    });

    it("rejects when total quota is hit even if image limit is not", async () => {
      // 1 image + 4 docs = 5 total; adding another image hits total limit
      const attachments = [
        makeAttachment("image"),
        makeAttachment("document"),
        makeAttachment("document"),
        makeAttachment("document"),
        makeAttachment("document"),
      ];
      const file = makeFile("extra.png", "image/png");
      const result = await validateFile(file, attachments);
      expect(result.valid).toBe(false);
      if (!result.valid)
        expect(result.reason).toMatch(/Maximum 5 attachments per message/);
    });
  });
});
