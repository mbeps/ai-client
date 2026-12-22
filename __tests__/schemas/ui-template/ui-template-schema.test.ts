import { describe, expect, it } from "vitest";
import {
  createUiTemplateSchema,
  scrubDefaultStateValues,
  uiTemplateRefSchema,
  updateUiTemplateSchema,
} from "@/schemas/ui-template/ui-template-schema";

describe("uiTemplateRefSchema", () => {
  it("accepts compact $use reference with optional state", () => {
    expect(uiTemplateRefSchema.parse({ $use: "email-draft" })).toEqual({
      $use: "email-draft",
    });
    expect(
      uiTemplateRefSchema.parse({
        $use: "email-draft",
        state: { to: "a@example.com", subject: "Hi" },
      }),
    ).toEqual({
      $use: "email-draft",
      state: { to: "a@example.com", subject: "Hi" },
    });
  });

  it("rejects uppercase slugs, extra keys, and non-object state", () => {
    expect(uiTemplateRefSchema.safeParse({ $use: "EmailDraft" }).success).toBe(
      false,
    );
    expect(
      uiTemplateRefSchema.safeParse({ $use: "email-draft", root: "card" })
        .success,
    ).toBe(false);
    expect(
      uiTemplateRefSchema.safeParse({ $use: "email-draft", state: "bad" })
        .success,
    ).toBe(false);
  });
});

describe("createUiTemplateSchema & updateUiTemplateSchema", () => {
  it("applies defaults on create and validates slug format", () => {
    const parsed = createUiTemplateSchema.parse({
      name: "email-draft",
      description: "Compose an email",
      spec: '{"root":"card","elements":{"card":{"type":"Card","props":{}}}}',
    });
    expect(parsed.defaultState).toEqual({});
    expect(parsed.enabled).toBe(true);
    expect(
      createUiTemplateSchema.safeParse({
        name: "bad slug!",
        description: "Compose",
        spec: "{}",
      }).success,
    ).toBe(false);
  });

  it("does not inject defaults on partial updates", () => {
    const parsed = updateUiTemplateSchema.parse({ description: "Updated" });
    expect(parsed).toEqual({ description: "Updated" });
    expect("defaultState" in parsed).toBe(false);
    expect("enabled" in parsed).toBe(false);
  });
});

describe("scrubDefaultStateValues", () => {
  it("clears scalars, arrays, nested objects, and strips prototype keys", () => {
    const raw = JSON.parse(
      '{"to":"bepary71@gmail.com","urgent":true,"retries":3,"tags":["a"],"meta":{"note":"secret"},"empty":null,"__proto__":{"polluted":true}}',
    ) as Record<string, unknown>;
    const scrubbed = scrubDefaultStateValues(raw);
    expect(scrubbed).toEqual({
      to: "",
      urgent: false,
      retries: 0,
      tags: [],
      meta: { note: "" },
      empty: null,
    });
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
