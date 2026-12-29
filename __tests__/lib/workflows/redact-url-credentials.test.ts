import { describe, expect, it } from "vitest";
import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { redactUrlCredentials } from "@/lib/workflows/redact-url-credentials";

describe("redactUrlCredentials", () => {
  it("returns empty, invalid, or credential-free URLs unchanged", () => {
    expect(redactUrlCredentials("")).toBe("");
    expect(redactUrlCredentials("not-a-valid-url")).toBe("not-a-valid-url");
    expect(
      redactUrlCredentials("https://api.example.com/v1/items?page=2&limit=10"),
    ).toBe("https://api.example.com/v1/items?page=2&limit=10");
  });

  it("redacts embedded username and password", () => {
    expect(
      redactUrlCredentials("https://admin:s3cr3t@api.example.com/hook"),
    ).toBe(
      `https://${REDACTED_HEADER_VALUE}:${REDACTED_HEADER_VALUE}@api.example.com/hook`,
    );
  });

  it("strips embedded username and password cleanly without leaving :@ when replacement is empty", () => {
    expect(
      redactUrlCredentials("https://admin:s3cr3t@api.example.com/hook", ""),
    ).toBe("https://api.example.com/hook");
    expect(
      redactUrlCredentials(
        "https://admin:s3cr3t@{{host}}/hook?api_key=secret&q=ok",
        "",
      ),
    ).toBe("https://{{host}}/hook?api_key=&q=ok");
  });

  it("redacts sensitive query parameter values while preserving other params", () => {
    const out = redactUrlCredentials(
      "https://api.example.com/search?q=cats&api_key=abc123&Token=xyz",
      "[REDACTED]",
    );
    expect(out).toBe(
      "https://api.example.com/search?q=cats&api_key=[REDACTED]&Token=[REDACTED]",
    );
  });

  it("preserves {{mustache}} placeholders without percent-encoding them", () => {
    const out = redactUrlCredentials(
      "https://{{host}}/items/{{trigger.id}}?api_key=secret&filter={{query}}",
      "[REDACTED]",
    );
    expect(out).toBe(
      "https://{{host}}/items/{{trigger.id}}?api_key=[REDACTED]&filter={{query}}",
    );
  });
});
