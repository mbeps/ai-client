import { describe, expect, it } from "vitest";
import { buildProviderRequestHeaders } from "@/lib/providers/build-provider-request-headers";

describe("buildProviderRequestHeaders", () => {
  it("adds Bearer Authorization when apiKey is present and no authorization header exists", () => {
    const result = buildProviderRequestHeaders({
      apiKey: "sk-test",
      headers: { "X-Custom": "val" },
    });
    expect(result).toEqual({
      Authorization: "Bearer sk-test",
      "X-Custom": "val",
    });
  });

  it("does not duplicate Authorization when headers already contain authorization (case-insensitive)", () => {
    expect(
      buildProviderRequestHeaders({
        apiKey: "sk-test",
        headers: { authorization: "Bearer custom" },
      }),
    ).toEqual({
      authorization: "Bearer custom",
    });

    expect(
      buildProviderRequestHeaders({
        apiKey: "sk-test",
        headers: { AUTHORIZATION: "Token abc" },
      }),
    ).toEqual({
      AUTHORIZATION: "Token abc",
    });
  });

  it("omits Authorization when apiKey is null or empty", () => {
    expect(
      buildProviderRequestHeaders({
        apiKey: null,
        headers: { "X-Custom": "val" },
      }),
    ).toEqual({ "X-Custom": "val" });

    expect(
      buildProviderRequestHeaders({
        apiKey: "",
        headers: {},
      }),
    ).toEqual({});
  });
});
