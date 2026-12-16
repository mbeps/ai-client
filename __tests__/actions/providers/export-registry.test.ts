// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "limit",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m] = vi.fn();
  }
  c.where = vi.fn();
  c.orderBy = vi.fn();
  c.$dynamic = vi.fn();
  c.returning = vi.fn();
  c.transaction = vi.fn();
  for (const m of [
    "select",
    "from",
    "limit",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m].mockReturnValue(c);
  }
  c.where.mockReturnValue(c);
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const decodeProviderRecord = vi.hoisted(() => vi.fn());

vi.mock("@/lib/providers/decode-provider-record", () => ({
  decodeProviderRecord,
}));

import { exportProviderRegistry } from "@/actions/providers/export-registry";

const PROVIDER_ROW = {
  id: "provider-1",
  userId: "user-1",
  name: "Ollama",
  baseUrl: "http://localhost:11434/v1",
  apiKey: "encrypted-key-blob",
  headers: "encrypted-headers-blob",
  requiresKey: true,
  isEnabled: true,
  createdAt: new Date("2024-01-01"),
  updatedAt: new Date("2024-01-01"),
};

const MODEL_ROW = {
  id: "model-1",
  userId: "user-1",
  providerId: "provider-1",
  modelId: "llama3",
  label: "Llama 3",
  modelType: "chat",
  contextWindow: 8192,
  embeddingDimensions: null,
  capTools: true,
  capVision: false,
  capReasoning: false,
  capStructuredOutput: true,
  isManuallyAdded: false,
  isEnabled: true,
  createdAt: new Date("2024-01-01"),
  updatedAt: new Date("2024-01-01"),
};

beforeEach(() => {
  vi.clearAllMocks();
  chainable.select.mockReturnValue(chainable);
  chainable.from.mockReturnValue(chainable);
  chainable.where.mockReturnValue(chainable);
});

describe("exportProviderRegistry", () => {
  it("does not include decrypted headers in exported providers", async () => {
    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW])
      .mockResolvedValueOnce([MODEL_ROW]);
    decodeProviderRecord.mockReturnValue({
      apiKey: "sk-plaintext-secret",
      headers: { Authorization: "Bearer sk-plaintext-secret" },
    });

    const res = await exportProviderRegistry();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result.providers).toHaveLength(1);
    const exported = result.providers[0];
    expect(exported.apiKey).toBeNull();
    // Decrypted plaintext headers must never appear anywhere in the export
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("sk-plaintext-secret");
    expect(exported.models).toHaveLength(1);
    expect(exported.models[0].modelId).toBe("llama3");
  });

  it("filters providers when providerIds input is provided", async () => {
    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW])
      .mockResolvedValueOnce([MODEL_ROW]);

    const res = await exportProviderRegistry({
      providerIds: ["11111111-1111-4111-8111-111111111111"],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result.providers).toHaveLength(1);
    expect(result.version).toBe("1");
  });

  it("handles empty providers and models correctly", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await exportProviderRegistry();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result.providers).toHaveLength(0);
  });

  it("maps modelTypes correctly with fallback to chat for unknown or null type", async () => {
    const modelsWithVariousTypes = [
      { ...MODEL_ROW, id: "m-1", modelType: "embedding" },
      { ...MODEL_ROW, id: "m-2", modelType: "both" },
      { ...MODEL_ROW, id: "m-3", modelType: "unknown" },
      { ...MODEL_ROW, id: "m-4", modelType: null },
    ];

    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW])
      .mockResolvedValueOnce(modelsWithVariousTypes);

    const res = await exportProviderRegistry({ providerIds: [] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const result = res.value;

    expect(result.providers[0].models).toHaveLength(4);
    expect(result.providers[0].models[0].modelType).toBe("embedding");
    expect(result.providers[0].models[1].modelType).toBe("both");
    expect(result.providers[0].models[2].modelType).toBe("chat");
    expect(result.providers[0].models[3].modelType).toBe("chat");
  });

  it("handles modelOptions with valid JSON and catches malformed JSON", async () => {
    const modelsWithOpts = [
      {
        ...MODEL_ROW,
        id: "m-opts-1",
        reasoningEffortFormat: "anthropic",
        modelOptions: JSON.stringify({ temperature: 0.7 }),
      },
      {
        ...MODEL_ROW,
        id: "m-opts-2",
        reasoningEffortFormat: null,
        modelOptions: "invalid-json{",
      },
      {
        ...MODEL_ROW,
        id: "m-opts-3",
        reasoningEffortFormat: "openai",
        modelOptions: null,
      },
    ];

    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW])
      .mockResolvedValueOnce(modelsWithOpts);

    const res = await exportProviderRegistry();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const exportedModels = res.value.providers[0].models;
    expect(exportedModels[0].reasoningEffortFormat).toBe("anthropic");
    expect(exportedModels[0].modelOptions).toEqual({ temperature: 0.7 });

    expect(exportedModels[1].reasoningEffortFormat).toBe("none");
    expect(exportedModels[1].modelOptions).toBeNull();

    expect(exportedModels[2].reasoningEffortFormat).toBe("openai");
    expect(exportedModels[2].modelOptions).toBeNull();
  });

  it("returns null for non-plain-object JSON modelOptions (arrays and primitives) and groups multiple providers", async () => {
    const secondProvider = {
      ...PROVIDER_ROW,
      id: "provider-2",
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
    };
    const models = [
      {
        ...MODEL_ROW,
        id: "m-arr",
        providerId: "provider-1",
        modelOptions: "[1, 2, 3]",
      },
      {
        ...MODEL_ROW,
        id: "m-prim",
        providerId: "provider-2",
        modelOptions: '"hello"',
      },
    ];

    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW, secondProvider])
      .mockResolvedValueOnce(models);

    const res = await exportProviderRegistry();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.providers).toHaveLength(2);
    expect(res.value.providers[0].models[0].modelOptions).toBeNull();
    expect(res.value.providers[1].models[0].modelOptions).toBeNull();
  });

  it("exports providers that have zero models", async () => {
    chainable.where
      .mockResolvedValueOnce([PROVIDER_ROW])
      .mockResolvedValueOnce([]);

    const res = await exportProviderRegistry();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.providers).toHaveLength(1);
    expect(res.value.providers[0].models).toEqual([]);
  });
});
