import { describe, expect, it } from "vitest";
import { translateRequestSchema } from "@/schemas/workflows/workflows";

describe("translateRequestSchema", () => {
  it("validates valid translation request", () => {
    const result = translateRequestSchema.safeParse({
      sourceLanguage: "English",
      targetLanguage: "Spanish",
      text: "Hello",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing target language or text", () => {
    const result = translateRequestSchema.safeParse({
      sourceLanguage: "English",
      targetLanguage: "",
      text: "",
    });
    expect(result.success).toBe(false);
  });

  it("requires image data even when text is supplied", () => {
    const base = { sourceLanguage: "English", targetLanguage: "Spanish", text: "hello", attachment: { name: "image", type: "image", mimeType: "image/png" } };
    expect(translateRequestSchema.safeParse(base).success).toBe(false);
    expect(translateRequestSchema.safeParse({ ...base, attachment: { ...base.attachment, dataUrl: "  " } }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ ...base, attachment: { ...base.attachment, dataUrl: "data:image/png;base64,AA==" } }).success).toBe(true);
  });

  it("accepts documents with extracted text and rejects empty content", () => {
    const base = { sourceLanguage: "English", targetLanguage: "Spanish", attachment: { name: "file", type: "document", mimeType: "text/plain" } };
    expect(translateRequestSchema.safeParse(base).success).toBe(false);
    expect(translateRequestSchema.safeParse({ ...base, attachment: { ...base.attachment, extractedText: "  " } }).success).toBe(false);
    expect(translateRequestSchema.safeParse({ ...base, attachment: { ...base.attachment, extractedText: "Hello" } }).success).toBe(true);
  });
});
