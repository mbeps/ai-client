import { beforeEach, describe, expect, it, vi } from "vitest";

const buildTransportMock = vi.hoisted(() => vi.fn());
const createMCPClientMock = vi.hoisted(() => vi.fn());
const withTimeoutMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/mcp/build-transport", () => ({
  buildTransport: buildTransportMock,
}));

vi.mock("@ai-sdk/mcp", () => ({
  createMCPClient: createMCPClientMock,
}));

vi.mock("@/lib/mcp/with-timeout", () => ({
  withTimeout: withTimeoutMock,
}));

import {
  closeMcpClientSafely,
  createConnectedClient,
} from "@/lib/mcp/create-connected-client";
import type { McpServerConfig } from "@/types/mcp/mcp-server-config";

describe("createConnectedClient", () => {
  const server: McpServerConfig = {
    id: "srv-1",
    name: "Weather Server",
    url: "https://weather.example.com",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("builds transport and creates client with default label", async () => {
    const mockTransport = { type: "sse" };
    const mockClientPromise = Promise.resolve({ close: vi.fn() });
    const mockClient = { close: vi.fn() };

    buildTransportMock.mockResolvedValueOnce({ ok: true, value: mockTransport });
    createMCPClientMock.mockReturnValueOnce(mockClientPromise);
    withTimeoutMock.mockResolvedValueOnce(mockClient);

    const result = await createConnectedClient(server);

    expect(buildTransportMock).toHaveBeenCalledWith(server);
    expect(createMCPClientMock).toHaveBeenCalledWith({
      transport: mockTransport,
      initializationOptions: { timeout: expect.any(Number) },
      onUncaughtError: expect.any(Function),
    });
    expect(withTimeoutMock).toHaveBeenCalledWith(
      mockClientPromise,
      expect.any(Number),
      "connect to Weather Server",
    );
    expect(result).toBe(mockClient);
  });

  it("handles uncaught errors through onUncaughtError callback", async () => {
    const mockTransport = { type: "sse" };
    buildTransportMock.mockResolvedValueOnce({ ok: true, value: mockTransport });
    createMCPClientMock.mockReturnValueOnce(Promise.resolve({}));
    withTimeoutMock.mockResolvedValueOnce({});

    await createConnectedClient(server);

    const clientCall = createMCPClientMock.mock.calls[0][0];
    expect(clientCall.onUncaughtError).toBeTypeOf("function");

    // Invoke with Error instance and non-Error instance
    clientCall.onUncaughtError(new Error("Stream terminated abruptly"));
    clientCall.onUncaughtError("Raw string failure");
  });

  it("uses custom label when provided", async () => {
    const mockTransport = { type: "sse" };
    const mockClientPromise = Promise.resolve({});

    buildTransportMock.mockResolvedValueOnce({ ok: true, value: mockTransport });
    createMCPClientMock.mockReturnValueOnce(mockClientPromise);
    withTimeoutMock.mockResolvedValueOnce({});

    await createConnectedClient(server, "custom-connect-label");

    expect(withTimeoutMock).toHaveBeenCalledWith(
      mockClientPromise,
      expect.any(Number),
      "custom-connect-label",
    );
  });

  it("throws AppException when buildTransport returns ok: false", async () => {
    buildTransportMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "SSRF blocked" },
    });

    await expect(createConnectedClient(server)).rejects.toThrow("SSRF blocked");
  });

  it("closes late-resolving client when withTimeout rejects", async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined);
    let resolveClient!: (c: any) => void;
    const lateClientPromise = new Promise((resolve) => {
      resolveClient = resolve;
    });

    buildTransportMock.mockResolvedValueOnce({ ok: true, value: { type: "sse" } });
    createMCPClientMock.mockReturnValueOnce(lateClientPromise);
    withTimeoutMock.mockRejectedValueOnce(new Error("Timed out"));

    await expect(createConnectedClient(server)).rejects.toThrow("Timed out");
    resolveClient({ close: closeMock });
    await Promise.resolve();
    await Promise.resolve();
    expect(closeMock).toHaveBeenCalledOnce();
  });

  describe("closeMcpClientSafely", () => {
    it("closes client via withTimeout with MCP_CLOSE_TIMEOUT_MS", async () => {
      const closeMock = vi.fn().mockResolvedValue(undefined);
      withTimeoutMock.mockResolvedValueOnce(undefined);

      await closeMcpClientSafely({ close: closeMock });

      expect(closeMock).toHaveBeenCalledOnce();
      expect(withTimeoutMock).toHaveBeenCalledWith(
        expect.any(Promise),
        3_000,
        "close MCP client",
      );
    });

    it("swallows close timeout or rejection and handles null client", async () => {
      withTimeoutMock.mockRejectedValueOnce(new Error("close timeout"));
      await expect(
        closeMcpClientSafely({ close: vi.fn().mockResolvedValue(undefined) }),
      ).resolves.toBeUndefined();

      await expect(closeMcpClientSafely(null)).resolves.toBeUndefined();
      await expect(closeMcpClientSafely({})).resolves.toBeUndefined();
    });
  });
});

