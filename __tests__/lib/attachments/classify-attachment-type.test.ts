import { describe, expect, it } from "vitest";
import { classifyAttachmentType } from "@/lib/attachments/classify-attachment-type";

describe("classifyAttachmentType", () => {
  it("classifies .csv with text/plain as spreadsheet (extension precedence)", () => {
    expect(classifyAttachmentType("data.csv", "text/plain")).toBe(
      "spreadsheet",
    );
  });

  it("classifies .xlsx with application/octet-stream as spreadsheet", () => {
    expect(
      classifyAttachmentType("report.xlsx", "application/octet-stream"),
    ).toBe("spreadsheet");
  });

  it("classifies text/csv MIME type as spreadsheet even without extension", () => {
    expect(classifyAttachmentType("sheet", "text/csv")).toBe("spreadsheet");
  });

  it("classifies image MIME types as image", () => {
    expect(classifyAttachmentType("photo.png", "image/png")).toBe("image");
    expect(classifyAttachmentType("photo.webp", "image/webp")).toBe("image");
  });

  it("classifies non-spreadsheet, non-image files as document", () => {
    expect(classifyAttachmentType("doc.pdf", "application/pdf")).toBe(
      "document",
    );
    expect(classifyAttachmentType("notes.txt", "text/plain")).toBe("document");
  });
});
