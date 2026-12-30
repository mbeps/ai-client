import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMcpOAuthCallbackToast } from "@/components/mcp/use-mcp-oauth-callback-toast";
import { ROUTES } from "@/config/routes";

const mocks = vi.hoisted(() => {
  const replace = vi.fn();
  return { router: { replace }, success: vi.fn(), error: vi.fn() };
});
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const basePath = ROUTES.SETTINGS.CONNECTORS.path;
const testUrl = window.location.href;

beforeEach(() => vi.clearAllMocks());
afterEach(() => window.history.replaceState(null, "", testUrl));

describe("useMcpOAuthCallbackToast", () => {
  it.each(["", "?tab=tools"])("ignores unrelated navigation (%s)", (search) => {
    window.history.replaceState(null, "", basePath + search);
    renderHook(() => useMcpOAuthCallbackToast(basePath));
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("announces a successful connection once and preserves unrelated parameters", () => {
    window.history.replaceState(null, "", basePath + "?oauth=connected&tab=tools");
    const nextPath = basePath + "/installed";
    const { rerender } = renderHook(({ path }) => useMcpOAuthCallbackToast(path), {
      initialProps: { path: basePath as string },
    });
    rerender({ path: nextPath });
    expect(mocks.success).toHaveBeenCalledExactlyOnceWith("OAuth 2.1 connected successfully!");
    expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith(basePath + "?tab=tools", { scroll: false });
  });

  it.each([
    ["?error=denied", "denied"],
    ["?error=denied&error_description=Access+declined&ref=abc", "Access declined (Ref: abc)"],
  ])("reports a callback failure and clears its parameters (%s)", (search, detail) => {
    window.history.replaceState(null, "", basePath + search);
    renderHook(() => useMcpOAuthCallbackToast(basePath));
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith(`OAuth connection failed: ${detail}`);
    expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith(basePath, { scroll: false });
  });

  it("cleans an incomplete callback without claiming success or failure", () => {
    window.history.replaceState(null, "", basePath + "?ref=abc");
    renderHook(() => useMcpOAuthCallbackToast(basePath));
    expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith(basePath, { scroll: false });
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });
});
