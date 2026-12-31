import { describe, expect, it, vi } from "vitest";

const { auth, get, post, toNextJsHandler } = vi.hoisted(() => {
  const auth = {};
  const get = vi.fn();
  const post = vi.fn();
  return { auth, get, post, toNextJsHandler: vi.fn(() => ({ GET: get, POST: post })) };
});

vi.mock("@/lib/auth/auth", () => ({ auth }));
vi.mock("better-auth/next-js", () => ({ toNextJsHandler }));

describe("authentication route", () => {
  it("exports both handlers bound to the configured auth instance", async () => {
    vi.resetModules();
    const { GET, POST } = await import("@/app/api/auth/[...all]/route");
    expect(toNextJsHandler).toHaveBeenCalledWith(auth);
    expect(GET).toBe(get);
    expect(POST).toBe(post);
  });
});
