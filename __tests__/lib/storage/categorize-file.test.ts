import { describe, expect, it } from "vitest";
import { categorizeStorageFile } from "@/lib/storage/categorize-file";

describe("categorizeStorageFile", () => {
  it("categorizes PDFs, images, spreadsheets, documents, and unknown files", () => {
    expect(categorizeStorageFile("application/pdf", "report.pdf")).toBe("pdf");
    expect(categorizeStorageFile("image/png", "photo.png")).toBe("image");
    expect(categorizeStorageFile("image/svg+xml", "icon.svg")).toBe("image");
    expect(categorizeStorageFile("text/csv", "data.csv")).toBe("spreadsheet");
    expect(
      categorizeStorageFile(
        "application/octet-stream",
        "quarterly-numbers.xlsx",
      ),
    ).toBe("spreadsheet");
    expect(categorizeStorageFile("text/markdown", "notes.md")).toBe("document");
    expect(
      categorizeStorageFile("text/plain; charset=utf-8", "readme.txt"),
    ).toBe("document");
    expect(
      categorizeStorageFile("application/octet-stream", "notes.md"),
    ).toBe("document");
    expect(categorizeStorageFile("application/octet-stream")).toBe("other");
    expect(
      categorizeStorageFile("application/octet-stream", "no-extension"),
    ).toBe("other");
    expect(categorizeStorageFile("application/zip", "archive.zip")).toBe(
      "other",
    );
  });
});
