import { describe, expect, it, vi } from "vitest";
import { extractDocumentContent } from "@/lib/utils/extraction-helpers";

vi.mock("unpdf", () => ({
  getDocumentProxy: vi.fn(),
  extractText: vi.fn(),
}));

import { extractText, getDocumentProxy } from "unpdf";

describe("extractDocumentContent", () => {
  it("extracts plain text from Uint8Array", async () => {
    const data = new TextEncoder().encode("Hello world text content");
    const result = await extractDocumentContent(data, "text/plain", 100);
    expect(result).toBe("Hello world text content");
  });

  it("extracts text from Buffer", async () => {
    const data = Buffer.from('{"name": "test"}');
    const result = await extractDocumentContent(data, "application/json", 100);
    expect(result).toBe('{"name": "test"}');
  });

  it("extracts text from File instance", async () => {
    const file = new File(["<xml>test</xml>"], "test.xml", {
      type: "application/xml",
    });
    const result = await extractDocumentContent(file, "application/xml", 100);
    expect(result).toBe("<xml>test</xml>");
  });

  it("respects character limit", async () => {
    const data = new TextEncoder().encode("1234567890");
    const result = await extractDocumentContent(data, "text/plain", 5);
    expect(result).toBe("12345");
  });

  it("extracts PDF content successfully", async () => {
    vi.mocked(extractText).mockResolvedValue({
      text: "Extracted PDF content",
      totalPages: 1,
    });

    const data = new Uint8Array([1, 2, 3]);
    const result = await extractDocumentContent(data, "application/pdf", 100);
    expect(result).toBe("Extracted PDF content");
    expect(extractText).toHaveBeenCalledWith(data, { mergePages: true });
  });

  it("throws formatted error when PDF extraction fails", async () => {
    vi.mocked(extractText).mockRejectedValue(new Error("Corrupt PDF file"));

    const data = new Uint8Array([1, 2, 3]);
    await expect(
      extractDocumentContent(data, "application/pdf", 100),
    ).rejects.toThrow("Failed to extract text from PDF");
  });

  it("throws when PDF extraction throws a non-Error object", async () => {
    vi.mocked(extractText).mockRejectedValue("string error");

    const data = new Uint8Array([1, 2, 3]);
    await expect(
      extractDocumentContent(data, "application/pdf", 100),
    ).rejects.toThrow("Failed to extract text from PDF");
  });

  it("falls back to text decoder for unknown non-text MIME type", async () => {
    const data = new TextEncoder().encode("Fallback text content");
    const result = await extractDocumentContent(data, "application/x-custom", 100);
    expect(result).toBe("Fallback text content");
  });

  it("throws when fallback decoding fails", async () => {
    const decodeSpy = vi
      .spyOn(TextDecoder.prototype, "decode")
      .mockImplementationOnce(() => {
        throw new Error("Decode failed");
      });

    const data = new Uint8Array([0xff]);
    await expect(
      extractDocumentContent(data, "application/octet-stream", 100),
    ).rejects.toThrow("Unsupported or unreadable MIME type: application/octet-stream");

    decodeSpy.mockRestore();
  });

  it("uses MAX_DOCUMENT_CHARS when limit is omitted or NaN", async () => {
    const data = new TextEncoder().encode("Hello default limit");
    const resultDefault = await extractDocumentContent(data, "text/plain");
    expect(resultDefault).toBe("Hello default limit");

    const resultNaN = await extractDocumentContent(data, "text/plain", Number.NaN);
    expect(resultNaN).toBe("Hello default limit");
  });

  it("strips NUL bytes from extracted text and decodes UTF-16 LE/BE BOMs", async () => {
    const textWithNul = new TextEncoder().encode("abc\u0000def");
    expect(await extractDocumentContent(textWithNul, "text/plain", 100)).toBe("abcdef");

    // UTF-16 LE BOM: 0xFF 0xFE + "Hi"
    const utf16Le = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
    expect(await extractDocumentContent(utf16Le, "text/plain", 100)).toBe("Hi");

    // UTF-16 BE BOM: 0xFE 0xFF + "Hi"
    const utf16Be = new Uint8Array([0xfe, 0xff, 0x00, 0x48, 0x00, 0x69]);
    expect(await extractDocumentContent(utf16Be, "text/plain", 100)).toBe("Hi");
  });

  it("rejects invalid UTF-8 bytes in unknown MIME fallback via fatal: true", async () => {
    const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
    await expect(
      extractDocumentContent(invalidUtf8, "application/octet-stream", 100),
    ).rejects.toThrow("Unsupported or unreadable MIME type: application/octet-stream");
  });

  it("passes buffer directly to unpdf extractText without getDocumentProxy", async () => {
    vi.mocked(getDocumentProxy).mockClear();
    vi.mocked(extractText).mockResolvedValueOnce({
      text: "Direct PDF\u0000 text",
      totalPages: 1,
    } as any);

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const result = await extractDocumentContent(pdfBytes, "application/pdf", 100);

    expect(getDocumentProxy).not.toHaveBeenCalled();
    expect(extractText).toHaveBeenCalledWith(pdfBytes, { mergePages: true });
    expect(result).toBe("Direct PDF text");
  });

  it("slices large non-PDF File inputs instead of reading full file into memory", async () => {
    const file = new File(["0123456789abcdefghijklmnopqrstuvwxyz"], "big.txt", {
      type: "text/plain",
    });
    const sliceSpy = vi.spyOn(file, "slice");

    const result = await extractDocumentContent(file, "text/plain", 5);
    expect(sliceSpy).toHaveBeenCalledWith(0, 5 * 4 + 4);
    expect(result).toBe("01234");
  });

  it("reads full File buffer for PDFs without slicing", async () => {
    vi.mocked(extractText).mockResolvedValueOnce({
      text: "Full PDF text",
      totalPages: 1,
    } as any);
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "doc.pdf", {
      type: "application/pdf",
    });
    const sliceSpy = vi.spyOn(file, "slice");

    const result = await extractDocumentContent(file, "application/pdf", 100);
    expect(sliceSpy).not.toHaveBeenCalled();
    expect(result).toBe("Full PDF text");
  });
});


