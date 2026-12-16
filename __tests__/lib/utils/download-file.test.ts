import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadFile,
  extractFilenameFromUrl,
} from "@/lib/utils/download-file";

describe("download-file utility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("extractFilenameFromUrl", () => {
    it("extracts clean filename from standard URL pathname", () => {
      expect(
        extractFilenameFromUrl("https://example.com/reports/financials.xlsx"),
      ).toBe("financials.xlsx");
    });

    it("strips query parameters and hashes", () => {
      expect(
        extractFilenameFromUrl(
          "https://example.com/files/chart.png?auth=token&exp=123#section",
        ),
      ).toBe("chart.png");
    });

    it("decodes URL encoded segments", () => {
      expect(
        extractFilenameFromUrl("https://example.com/docs/Annual%20Report.pdf"),
      ).toBe("Annual Report.pdf");
    });

    it("returns fallback if last pathname segment is empty", () => {
      expect(extractFilenameFromUrl("https://example.com/", "default.txt")).toBe(
        "default.txt",
      );
      expect(extractFilenameFromUrl("https://example.com")).toBe("download");
    });

    it("falls back to regex matching if new URL throws", () => {
      // In WHATWG URL, malformed brackets in hostname throw TypeError
      const malformedUrl = "http://[invalid-ipv6/exports/data.csv?token=123";
      expect(extractFilenameFromUrl(malformedUrl)).toBe("data.csv");
    });

    it("returns fallback if URL parsing throws and regex finds no match", () => {
      vi.spyOn(globalThis, "URL").mockImplementationOnce(() => {
        throw new Error("Invalid URL");
      });
      expect(extractFilenameFromUrl("noslashes", "my-fallback")).toBe(
        "my-fallback",
      );
    });
  });

  describe("downloadFile", () => {
    it("returns early if window is undefined (SSR)", async () => {
      vi.stubGlobal("window", undefined);
      await expect(
        downloadFile("https://example.com/test.csv"),
      ).resolves.toBeUndefined();
    });

    it("returns early if url is empty", async () => {
      await expect(downloadFile("")).resolves.toBeUndefined();
    });

    it("triggers direct anchor download for blob URLs", async () => {
      const appendSpy = vi.spyOn(document.body, "appendChild");
      const removeSpy = vi.spyOn(document.body, "removeChild");

      await downloadFile("blob:http://localhost/12345", "test.txt");

      expect(appendSpy).toHaveBeenCalled();
      expect(removeSpy).toHaveBeenCalled();
      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.href).toBe("blob:http://localhost/12345");
      expect(anchor.download).toBe("test.txt");
    });

    it("triggers direct anchor download for data URLs", async () => {
      const appendSpy = vi.spyOn(document.body, "appendChild");
      const removeSpy = vi.spyOn(document.body, "removeChild");

      await downloadFile("data:text/plain;base64,SGVsbG8=", "hello.txt");

      expect(appendSpy).toHaveBeenCalled();
      expect(removeSpy).toHaveBeenCalled();
      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.href).toBe("data:text/plain;base64,SGVsbG8=");
      expect(anchor.download).toBe("hello.txt");
    });

    it("fetches resource as blob and triggers anchor download on success", async () => {
      vi.useFakeTimers();
      try {
        const mockBlob = new Blob(["sample content"], { type: "text/csv" });
        const mockFetch = vi.fn().mockResolvedValue({
          ok: true,
          blob: vi.fn().mockResolvedValue(mockBlob),
        });
        vi.stubGlobal("fetch", mockFetch);

        const createObjectUrlSpy = vi
          .spyOn(window.URL, "createObjectURL")
          .mockReturnValue("blob:download-blob-123");
        const revokeObjectUrlSpy = vi
          .spyOn(window.URL, "revokeObjectURL")
          .mockImplementation(() => {});
        const appendSpy = vi.spyOn(document.body, "appendChild");

        await downloadFile("https://example.com/data.csv", "custom.csv");

        expect(mockFetch).toHaveBeenCalledWith("https://example.com/data.csv", {
          method: "GET",
          mode: "cors",
          credentials: "omit",
        });
        expect(createObjectUrlSpy).toHaveBeenCalledWith(mockBlob);
        expect(revokeObjectUrlSpy).not.toHaveBeenCalled();
        vi.runAllTimers();
        expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:download-blob-123");
        const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
        expect(anchor.href).toBe("blob:download-blob-123");
        expect(anchor.download).toBe("custom.csv");
      } finally {
        vi.useRealTimers();
      }
    });

    it("infers filename from URL when filename parameter is omitted", async () => {
      const mockBlob = new Blob(["sample content"], { type: "text/csv" });
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(mockBlob),
      });
      vi.stubGlobal("fetch", mockFetch);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await downloadFile("https://example.com/assets/auto_named.json");

      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.download).toBe("auto_named.json");
    });

    it("falls back to anchor tag opening in new tab when fetch returns non-ok response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        statusText: "Forbidden",
      });
      vi.stubGlobal("fetch", mockFetch);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await downloadFile("https://s3.amazonaws.com/cors-blocked.pdf", "cors.pdf");

      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.target).toBe("_blank");
      expect(anchor.rel).toBe("noopener noreferrer");
      expect(anchor.href).toBe("https://s3.amazonaws.com/cors-blocked.pdf");
      expect(anchor.download).toBe("cors.pdf");
    });

    it("falls back to anchor tag opening in new tab when fetch throws (e.g. CORS error)", async () => {
      const mockFetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      vi.stubGlobal("fetch", mockFetch);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await downloadFile("https://s3.amazonaws.com/cors-blocked.pdf", "cors.pdf");

      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.target).toBe("_blank");
      expect(anchor.rel).toBe("noopener noreferrer");
      expect(anchor.href).toBe("https://s3.amazonaws.com/cors-blocked.pdf");
      expect(anchor.download).toBe("cors.pdf");
    });

    it("passes credentials: 'omit' to fetch to prevent sending ambient localhost cookies", async () => {
      const mockBlob = new Blob(["sample content"], { type: "text/csv" });
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        blob: vi.fn().mockResolvedValue(mockBlob),
      });
      vi.stubGlobal("fetch", mockFetch);

      await downloadFile(
        "http://localhost:9000/ai-client-uploads/test.xlsx",
        "test.xlsx",
      );

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:9000/ai-client-uploads/test.xlsx",
        expect.objectContaining({
          method: "GET",
          mode: "cors",
          credentials: "omit",
        }),
      );
    });

    it("rejects and does not fallback to anchor opening in new tab when fetch returns non-ok for storage/localhost URL", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        statusText: "MetadataTooLarge",
      });
      vi.stubGlobal("fetch", mockFetch);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await expect(
        downloadFile(
          "http://localhost:9000/ai-client-uploads/report.xlsx",
          "report.xlsx",
        ),
      ).rejects.toThrow();

      expect(appendSpy).not.toHaveBeenCalled();
    });

    it("rejects and does not fallback to anchor opening in new tab when fetch throws for presigned S3/MinIO URL with X-Amz-Signature", async () => {
      const mockFetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      vi.stubGlobal("fetch", mockFetch);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await expect(
        downloadFile(
          "http://localhost:9000/ai-client-uploads/report.xlsx?X-Amz-Signature=fake-sig",
          "report.xlsx",
        ),
      ).rejects.toThrow();

      expect(appendSpy).not.toHaveBeenCalled();
    });

    it("guards decodeURIComponent against malformed percent-encoding in extractFilenameFromUrl", async () => {
      const { extractFilenameFromUrl } = await import("@/lib/utils/download-file");
      expect(extractFilenameFromUrl("https://example.com/files/bad%ZZname.txt")).toBe(
        "bad%ZZname.txt",
      );
    });

    it("defers revokeObjectURL after triggering blob download", async () => {
      vi.useFakeTimers();
      try {
        const blob = new Blob(["hi"], { type: "text/plain" });
        vi.stubGlobal(
          "fetch",
          vi.fn().mockResolvedValue({ ok: true, blob: async () => blob }),
        );
        const revokeSpy = vi.fn();
        vi.spyOn(window.URL, "createObjectURL").mockReturnValue("blob:http://localhost/1");
        vi.spyOn(window.URL, "revokeObjectURL").mockImplementation(revokeSpy);

        await downloadFile("https://example.com/hi.txt", "hi.txt");
        expect(revokeSpy).not.toHaveBeenCalled();
        vi.runAllTimers();
        expect(revokeSpy).toHaveBeenCalledWith("blob:http://localhost/1");
      } finally {
        vi.useRealTimers();
      }
    });

    it("rejects javascript: and other disallowed schemes without fetching or clicking anchor", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      const appendSpy = vi.spyOn(document.body, "appendChild");

      await downloadFile("javascript:alert(1)", "evil.txt");
      await downloadFile("  javascript:alert(1)", "evil.txt");

      expect(fetchMock).not.toHaveBeenCalled();
      expect(appendSpy).not.toHaveBeenCalled();
    });

    it("treats [::1], /attachments/, /workflow-outputs/, and /workflow-inputs/ as storage/local on fetch failure", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      );
      const appendSpy = vi.spyOn(document.body, "appendChild");

      for (const url of [
        "http://[::1]:9000/bucket/file.pdf",
        "https://cdn.example.com/attachments/doc.pdf",
        "https://cdn.example.com/workflow-outputs/out.xlsx",
        "https://cdn.example.com/workflow-inputs/in.csv",
      ]) {
        await expect(downloadFile(url, "file.pdf")).rejects.toThrow();
      }
      expect(appendSpy).not.toHaveBeenCalled();
    });
  });
});

