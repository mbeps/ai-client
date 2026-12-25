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

  it("allows authenticated requests through on protected routes", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(session);

    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("does not bypass boundary-adjacent paths like /auth-evil and returns 401 JSON for unauthenticated /api/* requests", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValueOnce(null);
    const evilRes = await proxy(
      new NextRequest("http://localhost:3000/auth-evil"),
    );
    expect(evilRes.status).toBe(307);

    vi.mocked(auth.api.getSession).mockRejectedValueOnce(new Error("JWT error"));
    const apiRes = await proxy(
      new NextRequest("http://localhost:3000/api/chats"),
    );
    expect(apiRes.status).toBe(401);
    expect(await apiRes.json()).toEqual({
      error: "Unauthorized",
      code: "UNAUTHORIZED",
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
    expect(protectedRes.status).toBe(307);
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

