import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@/config/routes";

describe("authClient lib", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("exports valid authClient instance", async () => {
    const { authClient } = await import("@/lib/auth/auth-client");
    expect(authClient).toBeDefined();
    expect(authClient.signIn).toBeDefined();
    expect(authClient.signUp).toBeDefined();
    expect(authClient.useSession).toBeDefined();
  });

  it("configures its plugins and redirects two-factor challenges", async () => {
    const client = { name: "auth client" };
    const createAuthClient = vi.fn(() => client);
    const inferAdditionalFields = vi.fn(() => ({ id: "infer" }));
    const passkeyClient = vi.fn(() => ({ id: "passkey" }));
    const twoFactorClient = vi.fn((options: { onTwoFactorRedirect: () => void }) => ({
      id: "two-factor",
      ...options,
    }));

    vi.doMock("better-auth/react", () => ({ createAuthClient }));
    vi.doMock("@better-auth/passkey/client", () => ({ passkeyClient }));
    vi.doMock("better-auth/client/plugins", () => ({ inferAdditionalFields, twoFactorClient }));

    const originalLocation = Object.getOwnPropertyDescriptor(window, "location")!;
    Object.defineProperty(window, "location", { configurable: true, value: { href: "" } });

    try {
      const { authClient } = await import("@/lib/auth/auth-client");
      expect(authClient).toBe(client);
      expect(inferAdditionalFields).toHaveBeenCalledOnce();
      expect(passkeyClient).toHaveBeenCalledOnce();
      expect(twoFactorClient).toHaveBeenCalledOnce();
      expect(createAuthClient).toHaveBeenCalledWith({
        plugins: [
          { id: "infer" },
          { id: "passkey" },
          { id: "two-factor", onTwoFactorRedirect: expect.any(Function) },
        ],
      });

      twoFactorClient.mock.calls[0][0].onTwoFactorRedirect();
      expect(window.location.href).toBe(ROUTES.AUTH.TWO_FACTOR.path);
    } finally {
      Object.defineProperty(window, "location", originalLocation);
      vi.doUnmock("better-auth/react");
      vi.doUnmock("@better-auth/passkey/client");
      vi.doUnmock("better-auth/client/plugins");
    }
  });
});
