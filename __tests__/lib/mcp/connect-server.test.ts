import { describe, expect, it, vi } from "vitest";
import { connectServer } from "@/lib/mcp/connect-server";

const createConnectedClientMock = vi.hoisted(() => vi.fn());
const closeMcpClientSafelyMock = vi.hoisted(() =>
  vi.fn(async (client?: { close?: () => Promise<void> | void } | null) => {
    await Promise.resolve(client?.close?.()).catch(() => {});
  }),
);
vi.mock("@/lib/mcp/create-connected-client", () => ({
  createConnectedClient: createConnectedClientMock,
  closeMcpClientSafely: closeMcpClientSafelyMock,
}));

const withTimeoutMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/with-timeout", () => ({
  withTimeout: withTimeoutMock,
}));

describe("connectServer", () => {
  it("connects successfully using bounded listTools + toolsFromDefinitions and returns connection", async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined);
    const tools = { toolA: { description: "A" } };
    const clientMock = {
      listTools: vi
        .fn()
        .mockResolvedValueOnce({
          tools: [{ name: "toolA", description: "A", inputSchema: {} }],
          nextCursor: "c1",
        })
        .mockResolvedValueOnce({
          tools: [],
        }),
      toolsFromDefinitions: vi.fn().mockReturnValue(tools),
      close: closeMock,
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    const serverConfig = { id: "srv-1", name: "Test Server", url: "http://localhost" };
    const connection = await connectServer(serverConfig as any);

    expect(clientMock.listTools).toHaveBeenCalledTimes(2);
    expect(clientMock.toolsFromDefinitions).toHaveBeenCalledWith({
      tools: [{ name: "toolA", description: "A", inputSchema: {} }],
    });
    expect(connection).toMatchObject({
      serverId: "srv-1",
      serverName: "Test Server",
      tools,
    });

    await connection.close();
    expect(closeMcpClientSafelyMock).toHaveBeenCalledWith(clientMock);
  });

  it("caps listTools pagination at MAX_MCP_ITEMS_PER_SERVER and breaks on repeated cursor", async () => {
    const pageTools = Array.from({ length: 300 }, (_, i) => ({
      name: `t_${i}`,
      inputSchema: {},
    }));
    const clientMock = {
      listTools: vi
        .fn()
        .mockResolvedValueOnce({ tools: pageTools, nextCursor: "cur-1" })
        .mockResolvedValueOnce({ tools: pageTools, nextCursor: "cur-1" }),
      toolsFromDefinitions: vi.fn().mockReturnValue({}),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    await connectServer({ id: "srv-1", name: "Test Server", url: "http://localhost" } as any);

    const passed = clientMock.toolsFromDefinitions.mock.calls[0][0].tools;
    expect(passed).toHaveLength(500);
  });

  it("caps listTools pagination at MAX_DISCOVERY_PAGES (20)", async () => {
    const listTools = vi.fn().mockImplementation(async ({ params }: any) => {
      const page = params?.cursor ? Number(params.cursor) : 1;
      return {
        tools: [{ name: `t_${page}`, inputSchema: {} }],
        nextCursor: String(page + 1),
      };
    });
    const clientMock = {
      listTools,
      toolsFromDefinitions: vi.fn().mockReturnValue({}),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    await connectServer({ id: "srv-1", name: "Test Server", url: "http://localhost" } as any);

    expect(listTools).toHaveBeenCalledTimes(20);
    expect(clientMock.toolsFromDefinitions.mock.calls[0][0].tools).toHaveLength(20);
  });

  it("breaks on repeated cursor in listTools", async () => {
    const clientMock = {
      listTools: vi.fn().mockResolvedValue({
        tools: [{ name: "t1", inputSchema: {} }],
        nextCursor: "repeat-cur",
      }),
      toolsFromDefinitions: vi.fn().mockReturnValue({}),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    await connectServer({ id: "srv-1", name: "Test Server", url: "http://localhost" } as any);

    expect(clientMock.listTools).toHaveBeenCalledTimes(2);
  });

  it("closes client and rethrows when tool discovery times out or fails (even if close rejects)", async () => {
    const closeMock = vi.fn().mockRejectedValue(new Error("Close error"));
    const clientMock = {
      listTools: vi.fn(),
      toolsFromDefinitions: vi.fn(),
      close: closeMock,
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockRejectedValue(new Error("Timeout"));

    const serverConfig = { id: "srv-1", name: "Test Server", url: "http://localhost" };

    await expect(connectServer(serverConfig as any)).rejects.toThrow("Timeout");
    expect(closeMcpClientSafelyMock).toHaveBeenCalledWith(clientMock);
  });

  it("wraps tool execute function with timeout and supports parent abortSignal", async () => {
    const rawExecuteMock = vi.fn().mockResolvedValue({ content: [{ type: "text", text: "ok" }] });
    const rawTools = {
      calculator: {
        description: "Calculate math",
        execute: rawExecuteMock,
      },
      passiveTool: {
        description: "Static tool without execute",
      },
    };

    const clientMock = {
      listTools: vi.fn().mockResolvedValue({ tools: [] }),
      toolsFromDefinitions: vi.fn().mockReturnValue(rawTools),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    const serverConfig = { id: "srv-1", name: "Test Server", url: "http://localhost" };
    const connection = await connectServer(serverConfig as any);

    expect(connection.tools.passiveTool).toEqual(rawTools.passiveTool);
    expect(connection.tools.calculator.execute).toBeTypeOf("function");

    // Execute without abortSignal
    const result1 = await connection.tools.calculator.execute({ expr: "1+1" });
    expect(result1).toEqual({ content: [{ type: "text", text: "ok" }] });
    expect(rawExecuteMock).toHaveBeenCalledWith(
      { expr: "1+1" },
      expect.objectContaining({ abortSignal: expect.any(AbortSignal) }),
    );

    // Execute with parent abortSignal
    const controller = new AbortController();
    await connection.tools.calculator.execute({ expr: "2+2" }, { abortSignal: controller.signal });
    expect(rawExecuteMock).toHaveBeenCalledWith(
      { expr: "2+2" },
      expect.objectContaining({ abortSignal: expect.any(AbortSignal) }),
    );
  });

  it("returns async iterable directly when tool execute returns an async iterable", async () => {
    async function* generateStream() {
      yield { content: [{ type: "text", text: "chunk" }] };
    }
    const streamingExecuteMock = vi.fn().mockReturnValue(generateStream());
    const rawTools = {
      streamer: {
        description: "Streaming tool",
        execute: streamingExecuteMock,
      },
    };

    const clientMock = {
      listTools: vi.fn().mockResolvedValue({ tools: [] }),
      toolsFromDefinitions: vi.fn().mockReturnValue(rawTools),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    const serverConfig = { id: "srv-1", name: "Test Server", url: "http://localhost" };
    const connection = await connectServer(serverConfig as any);

    const streamResult = await connection.tools.streamer.execute({});
    expect(streamResult[Symbol.asyncIterator]).toBeTypeOf("function");
  });

  it("cleans propertyNames from tool schemas upon connection", async () => {
    const rawTools = {
      hfTool: {
        description: "Hugging Face tool with propertyNames",
        inputSchema: {
          jsonSchema: {
            type: "object",
            propertyNames: { pattern: "^[a-zA-Z0-9_-]+$" },
            properties: {
              tags: {
                type: "object",
                propertyNames: { pattern: "^tag_" },
                additionalProperties: { type: "string" },
              },
            },
          },
        },
        execute: vi.fn().mockResolvedValue({ content: [] }),
      },
      passiveHfTool: {
        description: "Passive tool with propertyNames",
        parameters: {
          propertyNames: { type: "string" },
          properties: { val: { type: "number" } },
        },
      },
    };

    const clientMock = {
      listTools: vi.fn().mockResolvedValue({ tools: [] }),
      toolsFromDefinitions: vi.fn().mockReturnValue(rawTools),
      close: vi.fn().mockResolvedValue(undefined),
    };
    createConnectedClientMock.mockResolvedValue(clientMock);
    withTimeoutMock.mockImplementation((promise: any) => promise);

    const serverConfig = {
      id: "srv-hf",
      name: "Hugging Face",
      url: "https://hf.co/mcp",
    };
    const connection = await connectServer(serverConfig as any);

    expect(
      connection.tools.hfTool.inputSchema.jsonSchema,
    ).not.toHaveProperty("propertyNames");
    expect(
      connection.tools.hfTool.inputSchema.jsonSchema.properties.tags,
    ).not.toHaveProperty("propertyNames");
    expect(
      connection.tools.passiveHfTool.parameters,
    ).not.toHaveProperty("propertyNames");
  });
});
