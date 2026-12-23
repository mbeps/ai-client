import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadJson,
  downloadTextFile,
  sanitizeExportFilename,
} from "@/lib/data-transfer/download-json";

describe("lib/data-transfer/download-json", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => "blob:test-url");
    globalThis.URL.revokeObjectURL = vi.fn();
  });

  it("sanitizes filenames with special chars, collapses hyphens, and supports custom extensions", () => {
    expect(sanitizeExportFilename("chat", "My Chat!! #1 / Test")).toBe(
      "chat-my-chat-1-test.json",
    );
    expect(sanitizeExportFilename("chat", "My Chat!!", "md")).toBe(
      "chat-my-chat.md",
    );
    expect(sanitizeExportFilename("AI Client", undefined)).toBe(
      "ai-client.json",
    );
    expect(sanitizeExportFilename("!!!", "///")).toBe("export.json");
    expect(sanitizeExportFilename("!!!", "valid")).toBe("export-valid.json");
  });

  it("caps the label segment at 48 characters", () => {
    const longLabel = "a".repeat(80);
    const filename = sanitizeExportFilename("project", longLabel);
    expect(filename).toBe(`project-${"a".repeat(48)}.json`);
  });

  it("creates a JSON blob, clicks a download anchor, and revokes the URL", () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    downloadJson("backup.json", { hello: "world" });

    expect(globalThis.URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(globalThis.URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-url");
  });

  it("creates a text blob with the provided mime type and revokes the URL", async () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    downloadTextFile("chat.md", "# Hello", "text/markdown;charset=utf-8");

    expect(globalThis.URL.createObjectURL).toHaveBeenCalledTimes(1);
    const blob = vi.mocked(globalThis.URL.createObjectURL).mock
      .calls[0][0] as Blob;
    expect(blob.type).toBe("text/markdown;charset=utf-8");
    expect(await blob.text()).toBe("# Hello");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(globalThis.URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-url");
  });
});
