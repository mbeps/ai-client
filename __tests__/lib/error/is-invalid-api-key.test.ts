import { describe, expect, it } from "vitest";
import { isInvalidApiKey } from "@/lib/error/is-invalid-api-key";

describe("isInvalidApiKey", () => {
  it("recognizes unauthorized status in nested responses", () => {
    expect(isInvalidApiKey({ response: { status: 401 } })).toBe(true);
    expect(isInvalidApiKey({ lastError: { statusCode: 401 } })).toBe(true);
  });

  it("matches provider messages and rejects unrelated errors", () => {
    expect(isInvalidApiKey(new Error("invalid api key"))).toBe(true);
    expect(isInvalidApiKey(new Error("network unavailable"))).toBe(false);
  });
});
