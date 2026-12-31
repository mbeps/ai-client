import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  betterAuth: vi.fn((config) => config),
  adapter: vi.fn(() => "adapter"),
  welcome: vi.fn(),
  verification: vi.fn(),
  reset: vi.fn(),
  deletion: vi.fn(),
  collect: vi.fn(),
  purge: vi.fn(),
  error: vi.fn(),
  env: {
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true,
    CLIENT_ID_GITHUB: "", CLIENT_SECRET_GITHUB: "",
    CLIENT_ID_DISCORD: "", CLIENT_SECRET_DISCORD: "",
    CLIENT_ID_GOOGLE: "", CLIENT_SECRET_GOOGLE: "",
  },
}));

vi.mock("@/config/env", () => ({ env: mocks.env }));
vi.mock("@/drizzle/db", () => ({ db: { name: "test-db" } }));
vi.mock("better-auth", () => ({ betterAuth: mocks.betterAuth }));
vi.mock("better-auth/adapters/drizzle", () => ({ drizzleAdapter: mocks.adapter }));
vi.mock("better-auth/api", () => ({ createAuthMiddleware: (fn: unknown) => fn }));
vi.mock("better-auth/next-js", () => ({ nextCookies: () => "cookies" }));
vi.mock("better-auth/plugins/two-factor", () => ({ twoFactor: () => "two-factor" }));
vi.mock("@better-auth/passkey", () => ({ passkey: () => "passkey" }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ error: mocks.error }) }));
vi.mock("@/lib/emails/welcome-email", () => ({ sendWelcomeEmail: mocks.welcome }));
vi.mock("@/lib/emails/email-verification", () => ({ sendEmailVerificationEmail: mocks.verification }));
vi.mock("@/lib/emails/password-reset-email", () => ({ sendPasswordResetEmail: mocks.reset }));
vi.mock("@/lib/emails/delete-account-verification", () => ({ sendDeleteAccountVerificationEmail: mocks.deletion }));
vi.mock("@/lib/user/collect-user-external-refs", () => ({ collectUserExternalRefs: mocks.collect }));
vi.mock("@/lib/user/purge-user-external-data", () => ({ purgeUserExternalData: mocks.purge }));

async function getConfig() {
  const { auth } = await import("@/lib/auth/auth");
  return auth;
}

describe("server auth configuration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    mocks.betterAuth.mockImplementation((config) => config);
    mocks.adapter.mockReturnValue("adapter");
    mocks.welcome.mockResolvedValue(undefined);
    Object.assign(mocks.env, {
      NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: true,
      CLIENT_ID_GITHUB: "", CLIENT_SECRET_GITHUB: "",
      CLIENT_ID_DISCORD: "", CLIENT_SECRET_DISCORD: "",
      CLIENT_ID_GOOGLE: "", CLIENT_SECRET_GOOGLE: "",
    });
  });

  it("configures authentication, session, database and plugins", async () => {
    const config = await getConfig();
    expect(config).toMatchObject({
      secret: "test-secret", baseURL: "http://localhost:3000",
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      emailVerification: { autoSignInAfterVerification: true, sendOnSignUp: true },
      user: { deleteUser: { enabled: true }, additionalFields: {} },
      session: { expiresIn: 604800, updateAge: 86400, cookieCache: { enabled: true, maxAge: 604800, strategy: "jwt" } },
      socialProviders: {}, database: "adapter", plugins: ["two-factor", "passkey", "cookies"],
    });
    expect(mocks.adapter).toHaveBeenCalledWith({ name: "test-db" }, { provider: "pg" });
  });

  it.each(["GITHUB", "DISCORD", "GOOGLE"] as const)("enables %s only with both credentials", async (provider) => {
    const id = `CLIENT_ID_${provider}` as const;
    const secret = `CLIENT_SECRET_${provider}` as const;
    mocks.env[id] = "id";
    expect((await getConfig()).socialProviders).toEqual({});
    vi.resetModules();
    mocks.env[id] = "";
    mocks.env[secret] = "secret";
    expect((await getConfig()).socialProviders).toEqual({});
    vi.resetModules();
    mocks.env[id] = "id";
    expect((await getConfig()).socialProviders).toEqual({
      [provider.toLowerCase()]: { clientId: "id", clientSecret: "secret" },
    });
  });

  it("delegates verification, reset and deletion emails", async () => {
    const config = await getConfig();
    const data = { user: { id: "user" }, url: "https://example.test" };
    await config.user.deleteUser.sendDeleteAccountVerification(data as never);
    await config.emailAndPassword.sendResetPassword(data as never);
    await config.emailVerification.sendVerificationEmail(data as never);
    expect(mocks.deletion).toHaveBeenCalledWith(data);
    expect(mocks.reset).toHaveBeenCalledWith(data);
    expect(mocks.verification).toHaveBeenCalledWith(data);
  });

  it("purges each user's snapshot once after deletion", async () => {
    const config = await getConfig();
    const first = { id: "first" } as never;
    const second = { id: "second" } as never;
    const firstSnapshot = { userId: "first" };
    const secondSnapshot = { userId: "second" };
    mocks.collect.mockResolvedValueOnce(firstSnapshot).mockResolvedValueOnce(secondSnapshot);
    await config.user.deleteUser.beforeDelete(first);
    await config.user.deleteUser.beforeDelete(second);
    await config.user.deleteUser.afterDelete(second);
    await config.user.deleteUser.afterDelete(first);
    await config.user.deleteUser.afterDelete(first);
    expect(mocks.collect.mock.calls).toEqual([["first"], ["second"]]);
    expect(mocks.purge.mock.calls).toEqual([[secondSnapshot], [firstSnapshot]]);
  });

  it("clears a previous snapshot when collection fails", async () => {
    const config = await getConfig();
    const user = { id: "user" } as never;
    const error = new Error("collection failed");
    mocks.collect.mockResolvedValueOnce({ userId: "user" }).mockRejectedValueOnce(error);
    await config.user.deleteUser.beforeDelete(user);
    await expect(config.user.deleteUser.beforeDelete(user)).rejects.toBe(error);
    await config.user.deleteUser.afterDelete(user);
    expect(mocks.purge).not.toHaveBeenCalled();
  });

  it("clears the snapshot even when purge fails", async () => {
    const config = await getConfig();
    const user = { id: "user" } as never;
    const error = new Error("purge failed");
    mocks.collect.mockResolvedValue({ userId: "user" });
    mocks.purge.mockRejectedValueOnce(error);
    await config.user.deleteUser.beforeDelete(user);
    await expect(config.user.deleteUser.afterDelete(user)).rejects.toBe(error);
    await config.user.deleteUser.afterDelete(user);
    expect(mocks.purge).toHaveBeenCalledOnce();
  });

  it("sends signup welcome mail in the background and logs failures", async () => {
    const config = await getConfig();
    const pending: Promise<unknown>[] = [];
    const user = { name: "Alice", email: "alice@example.test" };
    const context = { newSession: { user }, runInBackground: (promise: Promise<unknown>) => pending.push(promise) };
    await config.hooks.after({ path: "/sign-in", context, body: {} } as never);
    expect(mocks.welcome).not.toHaveBeenCalled();
    await config.hooks.after({ path: "/sign-up/email", context, body: {} } as never);
    expect(mocks.welcome).toHaveBeenCalledWith(user);
    const error = new Error("mail failed");
    mocks.welcome.mockRejectedValueOnce(error);
    const body = { name: "Bob", email: "bob@example.test" };
    await config.hooks.after({ path: "/sign-up/email", context: { ...context, newSession: null }, body } as never);
    await Promise.all(pending);
    expect(mocks.welcome).toHaveBeenLastCalledWith(body);
    expect(mocks.error).toHaveBeenCalledWith("Welcome email failed: {error}", { error });
  });
});
