import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  discoverServerPromptsOnly,
  discoverToolsAndResources,
} from "@/lib/mcp/discover-tools-and-resources";

const withMcpServerMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/with-mcp-server", () => ({
  withMcpServer: withMcpServerMock,
}));

const withTimeoutMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/with-timeout", () => ({
  withTimeout: withTimeoutMock,
}));

describe("discoverToolsAndResources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withTimeoutMock.mockImplementation((promise: any) => promise);
  });

  it("propagates a transient failure during prompt-only discovery", async () => {
    const failure = new Error("Connection lost");
    withMcpServerMock.mockImplementation(async (_config, callback) =>
      callback({ listPrompts: vi.fn().mockRejectedValue(failure) }),
    );

    await expect(
      discoverServerPromptsOnly({ id: "s1", name: "Server" } as any),
    ).rejects.toBe(failure);
  });

  it("discovers tools, resources, resource templates, and prompts successfully", async () => {
    const client = {
      listTools: vi
        .fn()
        .mockResolvedValueOnce({
          tools: [
            { name: "t1", description: "Tool 1", inputSchema: {} },
            { name: "t2", inputSchema: {} },
          ],
          nextCursor: "cursor-1",
        })
        .mockResolvedValueOnce({
          tools: [{ name: "t3", description: "Tool 3", inputSchema: {} }],
          nextCursor: undefined,
        }),
      listResources: vi
        .fn()
        .mockResolvedValueOnce({
          resources: [
            { uri: "res://1", name: "Res 1" },
            {
              uri: "res://2",
              name: "Res 2",
              description: "Desc 2",
              mimeType: "text/plain",
            },
          ],
          nextCursor: "res-cursor-1",
        })
        .mockResolvedValueOnce({
          resources: undefined,
          nextCursor: undefined,
        }),
      listResourceTemplates: vi.fn().mockResolvedValueOnce({
        resourceTemplates: [
          { uriTemplate: "res://{id}", name: "Template 1" },
          {
            uriTemplate: "res://{id2}",
            name: "Template 2",
            description: "Tmpl 2",
            mimeType: "application/json",
          },
        ],
      }),
      listPrompts: vi
        .fn()
        .mockResolvedValueOnce({
          prompts: [
            {
              name: "p1",
              description: "Prompt 1",
              arguments: [
                { name: "arg1", description: "Arg 1", required: true },
                { name: "arg2" },
              ],
            },
            { name: "p2" },
          ],
          nextCursor: "prompt-cursor-1",
        })
        .mockResolvedValueOnce({
          prompts: undefined,
          nextCursor: undefined,
        }),
    };
    withMcpServerMock.mockImplementation(async (_config, cb) => cb(client as any));

    const result = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);

    expect(result.tools).toHaveLength(3);
    expect(result.tools[1].description).toBe("");
    expect(result.resources).toHaveLength(4);
    expect(result.resources[0].description).toBe("");
    expect(result.resources[2].description).toBe("Resource Template");
    expect(result.prompts).toHaveLength(2);
    expect(result.prompts[0].arguments?.[1].description).toBe("");
    expect(result.prompts[0].arguments?.[1].required).toBe(false);
    expect(result.prompts[1].description).toBe("");
    expect(result.prompts[1].arguments).toBeUndefined();
  });

  it("handles server not supporting capabilities gracefully with Method not found / Server does not support", async () => {
    const client = {
      listTools: vi.fn().mockRejectedValue(new Error("Server does not support tools")),
      listResources: vi.fn().mockRejectedValue(new Error("Method not found")),
      listResourceTemplates: vi.fn().mockRejectedValue(new Error("Server does not support resources")),
      listPrompts: vi.fn().mockRejectedValue(new Error("Server does not support prompts")),
    };
    withMcpServerMock.mockImplementation(async (_config, cb) => cb(client as any));

    const result = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);
    expect(result).toEqual({ tools: [], resources: [], prompts: [] });
  });

  it("handles generic unexpected errors for all discovery steps", async () => {
    const client = {
      listTools: vi.fn().mockRejectedValue("Network timeout string"),
      listResources: vi.fn().mockRejectedValue("Socket hangup string"),
      listResourceTemplates: vi.fn().mockRejectedValue("String error in resource templates"),
      listPrompts: vi.fn().mockRejectedValue("Prompt crash string"),
    };
    withMcpServerMock.mockImplementation(async (_config, cb) => cb(client as any));

    const result = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);
    expect(result).toEqual({ tools: [], resources: [], prompts: [] });
  });

  it("handles resourceTemplates result without resourceTemplates field", async () => {
    const client = {
      listTools: vi.fn().mockResolvedValue({ tools: [] }),
      listResources: vi.fn().mockResolvedValue({ resources: [] }),
      listResourceTemplates: vi.fn().mockResolvedValue({}),
      listPrompts: vi.fn().mockResolvedValue({ prompts: [] }),
    };
    withMcpServerMock.mockImplementation(async (_config, cb) => cb(client as any));

    const result = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);
    expect(result).toEqual({ tools: [], resources: [], prompts: [] });
  });

  it("discovers tools, resources, and prompts concurrently via Promise.all", async () => {
    let toolsFinished = false;
    let promptsStartedConcurrently = false;

    const client = {
      listTools: vi.fn().mockImplementation(() => {
        return new Promise((resolve) => {
          setTimeout(() => {
            toolsFinished = true;
            resolve({ tools: [] });
          }, 30);
        });
      }),
      listResources: vi.fn().mockResolvedValue({ resources: [] }),
      listResourceTemplates: vi.fn().mockResolvedValue({ resourceTemplates: [] }),
      listPrompts: vi.fn().mockImplementation(() => {
        if (!toolsFinished) {
          promptsStartedConcurrently = true;
        }
        return Promise.resolve({ prompts: [] });
      }),
    };
    withMcpServerMock.mockImplementation(async (_config, cb) => cb(client as any));

    await discoverToolsAndResources({ id: "s1", name: "Server" } as any);

    expect(promptsStartedConcurrently).toBe(true);
  });

  it("caps pagination at 20 pages and breaks on repeated cursors", async () => {
    const listTools = vi.fn().mockImplementation(async ({ params }: any) => {
      const page = params?.cursor ? Number(params.cursor) : 1;
      return {
        tools: [{ name: `tool_${page}`, description: "", inputSchema: {} }],
        nextCursor: String(page + 1),
      };
    });
    const listResources = vi.fn().mockResolvedValue({
      resources: [{ uri: "res://1", name: "R1" }],
      nextCursor: "repeat-cur",
    });
    const listResourceTemplates = vi.fn().mockResolvedValue({ resourceTemplates: [] });
    const listPrompts = vi.fn().mockResolvedValue({
      prompts: [{ name: "p1" }],
      nextCursor: "repeat-p",
    });

    withMcpServerMock.mockImplementationOnce(async (_srv, cb) =>
      cb({ listTools, listResources, listResourceTemplates, listPrompts } as any),
    );

    const res = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);
    expect(listTools).toHaveBeenCalledTimes(20);
    expect(res.tools).toHaveLength(20);
    expect(listResources).toHaveBeenCalledTimes(2);
    expect(listPrompts).toHaveBeenCalledTimes(2);
  });

  it("caps discovered items at MAX_MCP_ITEMS_PER_SERVER (500)", async () => {
    const manyTools = Array.from({ length: 300 }, (_, i) => ({
      name: `tool_${i}`,
      inputSchema: {},
    }));
    const listTools = vi
      .fn()
      .mockResolvedValueOnce({ tools: manyTools, nextCursor: "c1" })
      .mockResolvedValueOnce({ tools: manyTools, nextCursor: "c2" });
    const listResources = vi.fn().mockResolvedValue({ resources: [] });
    const listResourceTemplates = vi.fn().mockResolvedValue({ resourceTemplates: [] });
    const listPrompts = vi.fn().mockResolvedValue({ prompts: [] });

    withMcpServerMock.mockImplementationOnce(async (_srv, cb) =>
      cb({ listTools, listResources, listResourceTemplates, listPrompts } as any),
    );

    const res = await discoverToolsAndResources({ id: "s1", name: "Server" } as any);
    expect(listTools).toHaveBeenCalledTimes(2);
    expect(res.tools).toHaveLength(500);
  });

  it("discoverServerPromptsOnly lists only prompts without listing tools or resources", async () => {
    const client = {
      listTools: vi.fn(),
      listResources: vi.fn(),
      listResourceTemplates: vi.fn(),
      listPrompts: vi.fn().mockResolvedValue({
        prompts: [{ name: "only-prompt", description: "Desc" }],
      }),
    };
    withMcpServerMock.mockImplementationOnce(async (_srv, cb) => cb(client as any));

    const prompts = await discoverServerPromptsOnly({ id: "s1", name: "Server" } as any);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].name).toBe("only-prompt");
    expect(client.listTools).not.toHaveBeenCalled();
    expect(client.listResources).not.toHaveBeenCalled();
    expect(client.listResourceTemplates).not.toHaveBeenCalled();
  });
});
