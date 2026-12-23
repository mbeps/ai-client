import { describe, expect, it } from "vitest";
import {
  createModelSchema,
  createProviderSchema,
  modelOptionsSchema,
  providerModelTypeSchema,
  reasoningEffortFormatSchema,
  reasoningEffortSchema,
  registryProviderSchema,
  updateModelSchema,
  updateProviderSchema,
} from "@/schemas/providers/provider-registry";

const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";

describe("schemas/providers/provider-registry", () => {
  it("validates providerModelTypeSchema", () => {
    expect(providerModelTypeSchema.safeParse("chat").success).toBe(true);
    expect(providerModelTypeSchema.safeParse("embedding").success).toBe(true);
    expect(providerModelTypeSchema.safeParse("both").success).toBe(true);
    expect(providerModelTypeSchema.safeParse("other").success).toBe(false);
  });

  it("validates reasoningEffortFormatSchema", () => {
    expect(reasoningEffortFormatSchema.safeParse("none").success).toBe(true);
    expect(reasoningEffortFormatSchema.safeParse("openai").success).toBe(true);
    expect(reasoningEffortFormatSchema.safeParse("openrouter").success).toBe(true);
    expect(reasoningEffortFormatSchema.safeParse("anthropic").success).toBe(true);
    expect(reasoningEffortFormatSchema.safeParse("invalid").success).toBe(false);
  });

  it("validates reasoningEffortSchema", () => {
    expect(reasoningEffortSchema.safeParse("off").success).toBe(true);
    expect(reasoningEffortSchema.safeParse("low").success).toBe(true);
    expect(reasoningEffortSchema.safeParse("medium").success).toBe(true);
    expect(reasoningEffortSchema.safeParse("high").success).toBe(true);
    expect(reasoningEffortSchema.safeParse("extreme").success).toBe(false);
  });

  it("validates modelOptionsSchema", () => {
    expect(
      modelOptionsSchema.safeParse({ enable_thinking: true, budget: 1024 }).success,
    ).toBe(true);
    expect(modelOptionsSchema.safeParse("not-an-object").success).toBe(false);
  });

  it("validates createProviderSchema", () => {
    const valid = {
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-test",
      headers: { "X-Custom": "value" },
      isEnabled: true,
      requiresKey: true,
    };
    expect(createProviderSchema.safeParse(valid).success).toBe(true);

    // Invalid baseUrl
    expect(
      createProviderSchema.safeParse({ ...valid, baseUrl: "not-a-url" }).success,
    ).toBe(false);
  });

  it("validates updateProviderSchema with refinement", () => {
    // Empty object must fail refinement
    const emptyResult = updateProviderSchema.safeParse({});
    expect(emptyResult.success).toBe(false);
    if (!emptyResult.success) {
      expect(emptyResult.error.issues[0].message).toBe(
        "At least one field must be provided",
      );
    }

    // Partial update with at least one field must succeed
    const validResult = updateProviderSchema.safeParse({ name: "Updated Name" });
    expect(validResult.success).toBe(true);
  });

  it("validates createModelSchema", () => {
    const validModel = {
      providerId: VALID_UUID,
      modelId: "gpt-4o",
      label: "GPT-4o",
      modelType: "chat",
      contextWindow: 128000,
      capTools: true,
      capVision: true,
      capReasoning: true,
      reasoningEffortFormat: "openrouter",
      modelOptions: { enable_thinking: true },
    };
    expect(createModelSchema.safeParse(validModel).success).toBe(true);

    // Invalid providerId
    expect(
      createModelSchema.safeParse({ ...validModel, providerId: "not-uuid" })
        .success,
    ).toBe(false);
  });

  it("validates updateModelSchema with refinement", () => {
    const emptyResult = updateModelSchema.safeParse({});
    expect(emptyResult.success).toBe(false);
    if (!emptyResult.success) {
      expect(emptyResult.error.issues[0].message).toBe(
        "At least one field must be provided",
      );
    }

    // Non-empty update must succeed and not inject contextWindow default
    const validResult = updateModelSchema.safeParse({ label: "New Label" });
    expect(validResult.success).toBe(true);
    if (validResult.success) {
      expect(validResult.data.contextWindow).toBeUndefined();
    }

    // providerId and modelId are omitted from updateModelSchema
    expect(
      updateModelSchema.safeParse({ providerId: VALID_UUID }).success,
    ).toBe(false);
    expect(
      updateModelSchema.safeParse({ modelId: "gpt-4o" }).success,
    ).toBe(false);
  });

  it("enforces caps and control-char rejections on headers, modelOptions, and apiKey", () => {
    // modelOptions <= 16_384 chars
    expect(
      modelOptionsSchema.safeParse({ big: "a".repeat(16_400) }).success,
    ).toBe(false);

    // providerHeadersSchema: max 50 headers and no control chars
    const tooManyHeaders: Record<string, string> = {};
    for (let i = 0; i < 51; i++) {
      tooManyHeaders[`X-H-${i}`] = "v";
    }
    expect(
      createProviderSchema.safeParse({
        name: "P",
        baseUrl: "https://api.example.com/v1",
        headers: tooManyHeaders,
      }).success,
    ).toBe(false);
    expect(
      createProviderSchema.safeParse({
        name: "P",
        baseUrl: "https://api.example.com/v1",
        headers: { "X-Bad\x00": "v" },
      }).success,
    ).toBe(false);
    expect(
      createProviderSchema.safeParse({
        name: "P",
        baseUrl: "https://api.example.com/v1",
        headers: { "X-Ok": "bad\x7fval" },
      }).success,
    ).toBe(false);

    expect(
      registryProviderSchema.safeParse({
        name: "Dup",
        baseUrl: "https://a.example.com/v1",
        requiresKey: true,
        apiKey: "x".repeat(4097),
        models: [],
      }).success,
    ).toBe(false);
  });

  it("defaults createModelSchema contextWindow to 128000", () => {
    const parsed = createModelSchema.parse({
      providerId: VALID_UUID,
      modelId: "gpt-4o",
      label: "GPT-4o",
      modelType: "chat",
    });
    expect(parsed.contextWindow).toBe(128000);
  });

  it("validates registryProviderSchema", () => {
    const validProvider = {
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      requiresKey: true,
      apiKey: null,
      models: [
        {
          modelId: "gpt-4",
          label: "GPT-4",
          modelType: "chat",
          contextWindow: 8192,
          embeddingDimensions: null,
          capabilities: {
            tools: true,
            vision: false,
            reasoning: false,
            structuredOutput: true,
          },
          isManuallyAdded: false,
        },
      ],
    };
    expect(registryProviderSchema.safeParse(validProvider).success).toBe(true);
  });
});
