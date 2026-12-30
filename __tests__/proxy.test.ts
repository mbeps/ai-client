import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

const mockIsUserStorageFull = vi.hoisted(() => vi.fn().mockResolvedValue(false));
const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: { role: "owner", ownerId: "user-1" } }),
);
const mockDbLimit = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/drizzle/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: mockDbLimit,
        })),
      })),
    })),
  },
}));
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));
vi.mock("@/lib/storage/storage-quota", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/storage-quota")>();
  return {
    ...actual,
    isUserStorageFull: mockIsUserStorageFull,
  };
});

import { auth } from "@/lib/auth/auth";

describe("Next.js proxy middleware", () => {
  const session = {
    user: { id: "user-1", email: "test@example.com" },
    session: { id: "session-1" },
  } as NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

  it("returns 400 for malformed percent-encoded paths (C6-01)", async () => {
    const req = new NextRequest("http://localhost:3000/agents/%E0%A4%A");
    const res = await proxy(req);
    expect(res.status).toBe(400);
    expect(auth.api.getSession).not.toHaveBeenCalled();
  });

  it("allows valid encoded built-in agent paths through proxy", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const req = new NextRequest(
      "http://localhost:3000/agents/builtin%3Aresearcher",
    );
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(mockRequireAccess).not.toHaveBeenCalled();
  });

  it("returns HTTP 404 before streaming for missing or invalid chat/agent detail routes (C1-03, C6-02)", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const badChat = await proxy(
      new NextRequest("http://localhost:3000/chats/not-a-uuid"),
    );
    expect(badChat.status).toBe(404);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    const missingChat = await proxy(
      new NextRequest(
        "http://localhost:3000/chats/00000000-0000-0000-0000-000000000000",
      ),
    );
    expect(missingChat.status).toBe(404);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    const missingAgent = await proxy(
      new NextRequest(
        "http://localhost:3000/agents/00000000-0000-0000-0000-000000000000",
      ),
    );
    expect(missingAgent.status).toBe(404);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const newAgent = await proxy(
      new NextRequest("http://localhost:3000/agents/new"),
    );
    expect(newAgent.status).toBe(200);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    const validChat = await proxy(
      new NextRequest(
        "http://localhost:3000/chats/11111111-1111-4111-8111-111111111111",
      ),
    );
    expect(validChat.status).toBe(200);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockRejectedValueOnce(new Error("DB down"));
    const transientErr = await proxy(
      new NextRequest(
        "http://localhost:3000/chats/11111111-1111-4111-8111-111111111111",
      ),
    );
    expect(transientErr.status).toBe(200);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockRejectedValueOnce("non-error");
    const transientStrErr = await proxy(
      new NextRequest(
        "http://localhost:3000/agents/11111111-1111-4111-8111-111111111111",
      ),
    );
    expect(transientStrErr.status).toBe(200);
  });

  it("returns HTTP 404 before streaming for missing or mismatched workflow and workflow-run routes (WF1-06, WF9-01, WF9-04)", async () => {
    const wfId = "11111111-1111-4111-8111-111111111111";
    const runId = "22222222-2222-4222-8222-222222222222";

    // Draft route stays 200 without access check
    mockRequireAccess.mockClear();
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const newWorkflow = await proxy(
      new NextRequest("http://localhost:3000/workflow-builder/new"),
    );
    expect(newWorkflow.status).toBe(200);
    expect(mockRequireAccess).not.toHaveBeenCalled();

    // Non-UUID workflow ID -> 404
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const badWorkflow = await proxy(
      new NextRequest("http://localhost:3000/workflow-builder/not-a-uuid"),
    );
    expect(badWorkflow.status).toBe(404);

    // Missing / inaccessible workflow -> 404
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    const missingWorkflow = await proxy(
      new NextRequest(`http://localhost:3000/workflow-builder/${wfId}`),
    );
    expect(missingWorkflow.status).toBe(404);

    // Valid accessible workflow -> 200
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    const validWorkflow = await proxy(
      new NextRequest(`http://localhost:3000/workflow-builder/${wfId}`),
    );
    expect(validWorkflow.status).toBe(200);

    // Non-UUID run ID -> 404
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const badRun = await proxy(
      new NextRequest(
        `http://localhost:3000/workflow-builder/${wfId}/not-a-uuid`,
      ),
    );
    expect(badRun.status).toBe(404);

    // Run route with inaccessible workflow -> 404
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
    const inaccessibleRunWf = await proxy(
      new NextRequest(
        `http://localhost:3000/workflow-builder/${wfId}/${runId}`,
      ),
    );
    expect(inaccessibleRunWf.status).toBe(404);

    // Missing or mismatched workflow/run pair -> 404
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockDbLimit.mockResolvedValueOnce([]);
    const mismatchedRun = await proxy(
      new NextRequest(
        `http://localhost:3000/workflow-builder/${wfId}/${runId}`,
      ),
    );
    expect(mismatchedRun.status).toBe(404);

    // Valid owned workflow/run pair -> 200
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockDbLimit.mockResolvedValueOnce([{ id: runId }]);
    const validRun = await proxy(
      new NextRequest(
        `http://localhost:3000/workflow-builder/${wfId}/${runId}`,
      ),
    );
    expect(validRun.status).toBe(200);
  });

  it("bypasses /api/inngest without requiring an authenticated session", async () => {
    const req = new NextRequest("http://localhost:3000/api/inngest");
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(auth.api.getSession).not.toHaveBeenCalled();
  });

  it("bypasses /auth paths without requiring a session", async () => {
    const req = new NextRequest("http://localhost:3000/auth/login");
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(auth.api.getSession).not.toHaveBeenCalled();
  });

  it("bypasses /api/auth paths without requiring a session", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/session");
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(auth.api.getSession).not.toHaveBeenCalled();
  });

  it("bypasses /api/mcp/oauth/client-metadata without requiring a session", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/mcp/oauth/client-metadata",
    );
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(auth.api.getSession).not.toHaveBeenCalled();
  });

  it("redirects unauthenticated requests on protected routes to /auth/login", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/auth/login");
  });

  it("returns a non-cacheable JSON 401 for an unauthenticated API request", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null);

    const response = await proxy(
      new NextRequest("http://localhost:3000/api/chats"),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "Unauthorized",
      code: "UNAUTHORIZED",
    });
  });

  it("allows authenticated requests through on protected routes", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);

    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("does not bypass boundary-adjacent paths like /auth-evil and returns masked 500 JSON for an outage on /api/* requests", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null);
    const evilRes = await proxy(
      new NextRequest("http://localhost:3000/auth-evil"),
    );
    expect(evilRes.status).toBe(307);

    vi.mocked(auth.api.getSession).mockRejectedValueOnce(new Error("JWT error"));
    const apiRes = await proxy(
      new NextRequest("http://localhost:3000/api/chats"),
    );
    expect(apiRes.status).toBe(500);
    expect(apiRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await apiRes.json()).toEqual({
      error: expect.stringContaining("Something went wrong"),
      code: "INTERNAL",
      ref: expect.any(String),
    });
  });

  it("bypasses /api/webhooks/workflows/* and handles non-Error throws from getSession", async () => {
    const webhookRes = await proxy(
      new NextRequest("http://localhost:3000/api/webhooks/workflows/wf-1"),
    );
    expect(webhookRes.status).toBe(200);

    vi.mocked(auth.api.getSession).mockRejectedValueOnce("non-error-string");
    const protectedRes = await proxy(
      new NextRequest("http://localhost:3000/chats"),
    );
    expect(protectedRes.status).toBe(500);
  });

  it("excludes _next/static, _next/image, favicon.ico, and favicon.svg in config.matcher", () => {
    expect(config.matcher).toEqual([
      "/((?!_next/static|_next/image|favicon\\.(?:ico|svg)).*)",
    ]);

    const matcherRegex = new RegExp(`^${config.matcher[0]}$`);
    expect(matcherRegex.test("/favicon.svg")).toBe(false);
    expect(matcherRegex.test("/favicon.ico")).toBe(false);
    expect(matcherRegex.test("/_next/static/chunk.js")).toBe(false);
    expect(matcherRegex.test("/_next/image")).toBe(false);
    expect(matcherRegex.test("/chats")).toBe(true);
    expect(matcherRegex.test("/api/chat")).toBe(true);
  });

  it("redirects GET page requests to /settings/storage when full and allows exempt routes", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    mockIsUserStorageFull.mockResolvedValueOnce(true);
    const redirected = await proxy(new NextRequest("http://localhost:3000/chats"));
    expect(redirected.status).toBe(307);
    expect(redirected.headers.get("location")).toBe(
      "http://localhost:3000/settings/storage",
    );
    expect(mockIsUserStorageFull).toHaveBeenCalledWith("user-1");

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const storageRes = await proxy(
      new NextRequest("http://localhost:3000/settings/storage"),
    );
    expect(storageRes.status).toBe(200);

    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
    const postRes = await proxy(
      new NextRequest("http://localhost:3000/chats", { method: "POST" }),
    );
    expect(postRes.status).toBe(200);
  });

  it.each([
    { kind: "an Error", error: new Error("DB down") },
    { kind: "a non-Error value", error: "DB down" },
  ])(
    "allows authenticated requests through when the quota check throws $kind",
    async ({ error }) => {
      vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);
      mockIsUserStorageFull.mockRejectedValueOnce(error);

      const response = await proxy(new NextRequest("http://localhost:3000/chats"));
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );
});

