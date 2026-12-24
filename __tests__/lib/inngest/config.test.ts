import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  NODE_ENV: "development" as string | undefined,
  INNGEST_DEV: undefined as string | undefined,
  INNGEST_SIGNING_KEY: "local" as string | undefined,
  INNGEST_EVENT_KEY: "local" as string | undefined,
  INNGEST_BASE_URL: undefined as string | undefined,
}));

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

import { HTTP_TIMEOUT_MS } from "@/lib/inngest/config/http-timeout-ms";
import { isDevMode } from "@/lib/inngest/config/is-dev-mode";
import { resolveInngestApiBaseUrl } from "@/lib/inngest/config/resolve-inngest-api-base-url";
import { resolveInngestEventKey } from "@/lib/inngest/config/resolve-inngest-event-key";
import { resolveInngestHeaders } from "@/lib/inngest/config/resolve-inngest-headers";
import { resolveInngestSigningKey } from "@/lib/inngest/config/resolve-inngest-signing-key";

describe("lib/inngest/config", () => {
  it("has zero @/lib/logger imports", () => {
    const directory = resolve(process.cwd(), "lib/inngest/config");
    for (const file of readdirSync(directory)) {
      const source = readFileSync(resolve(directory, file), "utf-8");
      expect(source).not.toContain("@/lib/logger");
      expect(source).not.toContain("getLogger");
    }
  });

  it("handles local/dev env settings", () => {
    mockEnv.NODE_ENV = "development";
    mockEnv.INNGEST_DEV = undefined;
    mockEnv.INNGEST_SIGNING_KEY = "local";
    mockEnv.INNGEST_EVENT_KEY = "local";
    mockEnv.INNGEST_BASE_URL = undefined;

    expect(HTTP_TIMEOUT_MS).toBe(3000);
    expect(isDevMode()).toBe(true);
    expect(resolveInngestSigningKey()).toBeUndefined();
    expect(resolveInngestEventKey()).toBeUndefined();
    expect(resolveInngestApiBaseUrl()).toBe("http://127.0.0.1:8288");
    expect(resolveInngestHeaders()).toEqual({
      "Content-Type": "application/json",
    });
  });

  it("handles production env settings and trims /api/inngest suffix", () => {
    mockEnv.NODE_ENV = "production";
    mockEnv.INNGEST_DEV = undefined;
    mockEnv.INNGEST_SIGNING_KEY = "signkey-prod-123";
    mockEnv.INNGEST_EVENT_KEY = "evtkey-prod-456";
    mockEnv.INNGEST_BASE_URL = "https://custom.inngest.com/api/inngest///";

    expect(isDevMode()).toBe(false);
    expect(resolveInngestSigningKey()).toBe("signkey-prod-123");
    expect(resolveInngestEventKey()).toBe("evtkey-prod-456");
    expect(resolveInngestApiBaseUrl()).toBe("https://custom.inngest.com");
    expect(resolveInngestHeaders()).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer signkey-prod-123",
    });
  });

  it("defaults to https://api.inngest.com in production without INNGEST_BASE_URL", () => {
    mockEnv.NODE_ENV = "production";
    mockEnv.INNGEST_DEV = "1";
    mockEnv.INNGEST_SIGNING_KEY = "signkey-prod-123";
    mockEnv.INNGEST_EVENT_KEY = undefined;
    mockEnv.INNGEST_BASE_URL = undefined;
    expect(isDevMode()).toBe(true);

    mockEnv.INNGEST_DEV = undefined;
    expect(resolveInngestApiBaseUrl()).toBe("https://api.inngest.com");
  });
});
