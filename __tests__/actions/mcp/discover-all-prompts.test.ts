// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const loadUserEnabledMcpServersMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/load-user-enabled-mcp-servers", () => ({
  loadUserEnabledMcpServers: loadUserEnabledMcpServersMock,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const discoverServerPromptsOnlyMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/discover-tools-and-resources", () => ({
  discoverServerPromptsOnly: discoverServerPromptsOnlyMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { discoverAllPrompts } from "@/actions/mcp/discover-all-prompts";

describe("discoverAllPrompts action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("successfully discovers prompts using loadUserEnabledMcpServers and discoverServerPromptsOnly", async () => {
    loadUserEnabledMcpServersMock.mockResolvedValueOnce([
      { id: "server-1", name: "Personal Server", headers: "personal-headers" },
      { id: "server-2", name: "Installed Public Server", headers: "subscriber-headers" },
    ]);

    discoverServerPromptsOnlyMock
      .mockResolvedValueOnce([{ name: "prompt-1", description: "Desc 1" }])
      .mockResolvedValueOnce([{ name: "prompt-2", description: "Desc 2" }]);

    const result = await discoverAllPrompts();

    expect(result).toEqual({
      ok: true,
      value: { failedCount: 0, prompts: [
        { name: "prompt-1", description: "Desc 1" },
        { name: "prompt-2", description: "Desc 2" },
      ] },
    });
    expect(loadUserEnabledMcpServersMock).toHaveBeenCalledWith("user-1");
    expect(discoverServerPromptsOnlyMock).toHaveBeenCalledTimes(2);
  });

  it("bounds concurrent prompt discovery to PROMPT_DISCOVERY_CONCURRENCY (5)", async () => {
    const servers = Array.from({ length: 8 }, (_, i) => ({
      id: `srv-${i}`,
      name: `Server ${i}`,
    }));
    loadUserEnabledMcpServersMock.mockResolvedValueOnce(servers);

    let active = 0;
    let maxActive = 0;
    discoverServerPromptsOnlyMock.mockImplementation(async (srv: { id: string }) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return [{ name: `p-${srv.id}`, description: "" }];
    });

    const result = await discoverAllPrompts();
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.prompts).toHaveLength(8);
    expect(maxActive).toBeLessThanOrEqual(5);
  });

  it("handles per-server discovery failure gracefully without failing all", async () => {
    loadUserEnabledMcpServersMock.mockResolvedValueOnce([
      { id: "server-1", name: "Server One", headers: null },
      { id: "server-2", name: "Server Two", headers: null },
    ]);

    discoverServerPromptsOnlyMock.mockRejectedValueOnce(new Error("Server timeout")).mockResolvedValueOnce([{ name: "retry" }]);

    const result = await discoverAllPrompts();
    expect(result).toEqual({ ok: true, value: { failedCount: 1, prompts: [{ name: "retry" }] } });
  });

  it("handles non-Error server rejection gracefully", async () => {
    loadUserEnabledMcpServersMock.mockResolvedValueOnce([
      { id: "server-1", name: "Server One", headers: null },
    ]);

    discoverServerPromptsOnlyMock.mockRejectedValueOnce("Non-error string rejection");

    const result = await discoverAllPrompts();
    expect(result).toEqual({ ok: false, error: { code: "UPSTREAM_HTTP", message: "MCP prompt discovery is unavailable" } });
  });

  it("returns empty array if no servers are enabled", async () => {
    loadUserEnabledMcpServersMock.mockResolvedValueOnce([]);

    const result = await discoverAllPrompts();
    expect(result).toEqual({ ok: true, value: { failedCount: 0, prompts: [] } });
  });
});
