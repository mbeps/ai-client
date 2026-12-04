import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPresignedUrl = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/get-presigned-url", () => ({
  getPresignedUrl: mockGetPresignedUrl,
}));

import { registerFileUrlTool } from "@/lib/chat/register-file-url-tool";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("registerFileUrlTool", () => {
  it("registers a get_file_url tool", () => {
    const tools = registerFileUrlTool([
      { name: "data.xlsx", key: "u/data.xlsx" },
    ]);

    expect(tools.get_file_url).toBeDefined();
  });

  it("advertises a non-empty inputSchema with fileName", () => {
    const tools = registerFileUrlTool([]);
    const tool = tools.get_file_url as any;

    expect(tool.inputSchema).toBeDefined();
    expect("fileName" in (tool.inputSchema.shape ?? {})).toBe(true);
  });

  it("returns a presigned url for a known file name", async () => {
    mockGetPresignedUrl.mockResolvedValue("https://example.com/signed");
    const tools = registerFileUrlTool([
      { name: "data.xlsx", key: "u/data.xlsx" },
    ]);

    const result = await (tools.get_file_url as any).execute({
      fileName: "data.xlsx",
    });

    expect(mockGetPresignedUrl).toHaveBeenCalledWith("u/data.xlsx");
    expect(result).toEqual({ url: "https://example.com/signed" });
  });

  it("resolves file name case-insensitively", async () => {
    mockGetPresignedUrl.mockResolvedValue("https://example.com/signed");
    const tools = registerFileUrlTool([
      { name: "Data.xlsx", key: "u/data.xlsx" },
    ]);

    const result = await (tools.get_file_url as any).execute({
      fileName: "data.xlsx",
    });

    expect(result).toEqual({ url: "https://example.com/signed" });
  });

  it("strips surrounding quotes from fileName before matching", async () => {
    mockGetPresignedUrl.mockResolvedValue("https://example.com/signed");
    const tools = registerFileUrlTool([
      { name: "data.xlsx", key: "u/data.xlsx" },
    ]);

    const result = await (tools.get_file_url as any).execute({
      fileName: '"data.xlsx"',
    });

    expect(result).toEqual({ url: "https://example.com/signed" });
  });

  it("returns an error for an unknown file name", async () => {
    const tools = registerFileUrlTool([]);

    const result = await (tools.get_file_url as any).execute({
      fileName: "nope.csv",
    });

    expect(result).toEqual({ error: "File not found" });
    expect(mockGetPresignedUrl).not.toHaveBeenCalled();
  });

  it("resolves the most recent attachment via findLast when duplicate names exist", async () => {
    mockGetPresignedUrl.mockResolvedValue("https://example.com/latest");
    const tools = registerFileUrlTool([
      { name: "report.csv", key: "u/old-report.csv" },
      { name: "report.csv", key: "u/new-report.csv" },
    ]);

    const result = await (tools.get_file_url as any).execute({
      fileName: "report.csv",
    });

    expect(mockGetPresignedUrl).toHaveBeenCalledWith("u/new-report.csv");
    expect(result).toEqual({ url: "https://example.com/latest" });
  });
});
