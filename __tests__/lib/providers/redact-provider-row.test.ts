import { describe, expect, it } from "vitest";
import { redactProviderRow } from "@/lib/providers/redact-provider-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

describe("redactProviderRow", () => {
  it("redacts stored credentials while retaining other fields", () => {
    const row = { id: "provider", apiKey: "encrypted-key", headers: "encrypted-headers" } as AiProviderRow;
    expect(redactProviderRow(row)).toEqual({ id: "provider", apiKey: "[REDACTED]", headers: "[REDACTED]" });
    expect(row.apiKey).toBe("encrypted-key");
  });

  it("returns null for absent credentials", () => {
    const row = { id: "provider", apiKey: null, headers: null } as AiProviderRow;
    expect(redactProviderRow(row)).toEqual(row);
  });
});
