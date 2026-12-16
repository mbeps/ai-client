import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  betterAuth: vi.fn((config) => config),
  welcome: vi.fn(),
  verification: vi.fn(),
  reset: vi.fn(),
  deletion: vi.fn(),
  error: vi.fn(),
  env: {
    BETTER_AUTH_SECRET: "test-secret", BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true,
    CLIENT_ID_GITHUB: "", CLIENT_SECRET_GITHUB: "",
    CLIENT_ID_DISCORD: "", CLIENT_SECRET_DISCORD: "",
    CLIENT_ID_GOOGLE: "", CLIENT_SECRET_GOOGLE: "",
  },
}));
vi.mock("@/config/env", () => ({ env: mocks.env }));
vi.mock("@/drizzle/db", () => ({ db: {} }));
vi.mock("better-auth", () => ({ betterAuth: mocks.betterAuth }));
vi.mock("better-auth/adapters/drizzle", () => ({ drizzleAdapter: vi.fn(() => "adapter") }));
vi.mock("better-auth/api", () => ({ createAuthMiddleware: (fn: unknown) => fn }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => "cookies" }));
vi.mock("better-auth/plugins/two-factor", () => ({ twoFactor: () => "two-factor" }));
vi.mock("@better-auth/passkey", () => ({ passkey: () => "passkey" }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ error: mocks.error }) }));
vi.mock("@/lib/emails/welcome-email", () => ({ sendWelcomeEmail: mocks.welcome }));
vi.mock("@/lib/emails/email-verification", () => ({ sendEmailVerificationEmail: mocks.verification }));
vi.mock("@/lib/emails/password-reset-email", () => ({ sendPasswordResetEmail: mocks.reset }));
vi.mock("@/lib/emails/delete-account-verification", () => ({ sendDeleteAccountVerificationEmail: mocks.deletion }));

describe("server auth configuration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.welcome.mockResolvedValue(undefined);
    Object.assign(mocks.env, {
      CLIENT_ID_GITHUB: "", CLIENT_SECRET_GITHUB: "", CLIENT_ID_DISCORD: "",
      CLIENT_SECRET_DISCORD: "", CLIENT_ID_GOOGLE: "", CLIENT_SECRET_GOOGLE: "",
    });
  });

  it("registers only OAuth providers with complete credentials", async () => {
    Object.assign(mocks.env, {
      CLIENT_ID_GITHUB: "gh", CLIENT_SECRET_GITHUB: "gh-secret",
      CLIENT_ID_DISCORD: "discord", CLIENT_SECRET_DISCORD: "discord-secret",
      CLIENT_ID_GOOGLE: "google", CLIENT_SECRET_GOOGLE: "google-secret",
    });
    await import("@/lib/auth/auth");
    const config = mocks.betterAuth.mock.calls[0][0] as any;
    expect(Object.keys(config.socialProviders)).toEqual(["github", "discord", "google"]);
    expect(config.plugins).toEqual(["two-factor", "passkey", "cookies"]);
  });

  it("delegates verification, reset, and deletion emails", async () => {
    await import("@/lib/auth/auth");
    const config = mocks.betterAuth.mock.calls[0][0] as any;
    const data = { user: { id: "user" }, url: "https://example.test" };
    await config.user.deleteUser.sendDeleteAccountVerification(data);
    await config.emailAndPassword.sendResetPassword(data);
    await config.emailVerification.sendVerificationEmail(data);
    expect(mocks.deletion).toHaveBeenCalledWith(data);
    expect(mocks.reset).toHaveBeenCalledWith(data);
    expect(mocks.verification).toHaveBeenCalledWith(data);
    expect(config.socialProviders).toEqual({});
  });

  it("sends welcome mail in the background and logs failures", async () => {
    await import("@/lib/auth/auth");
    const config = mocks.betterAuth.mock.calls[0][0] as any;
    const pending: Promise<unknown>[] = [];
    const context = { newSession: { user: { name: "Alice", email: "a@example.test" } }, runInBackground: (p: Promise<unknown>) => pending.push(p) };
    await config.hooks.after({ path: "/sign-in", context, body: {} });
    expect(mocks.welcome).not.toHaveBeenCalled();
    await config.hooks.after({ path: "/sign-up/email", context, body: {} });
    expect(mocks.welcome).toHaveBeenCalledWith(context.newSession.user);
    mocks.welcome.mockRejectedValueOnce(new Error("mail failed"));
    await config.hooks.after({ path: "/sign-up/email", context: { ...context, newSession: null }, body: { name: "Bob", email: "b@example.test" } });
    await Promise.all(pending);
    expect(mocks.welcome).toHaveBeenLastCalledWith({ name: "Bob", email: "b@example.test" });
    expect(mocks.error).toHaveBeenCalledOnce();
  });
});
