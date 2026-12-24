import { describe, expect, it } from "vitest";
import {
  createEmptyImportCounts,
  createEmptySectionCounts,
  importProvidersAndModels,
  remapChatMessages,
  remapIds,
  resolveConflictName,
} from "@/lib/data-transfer/import-helpers";
import { DATA_TRANSFER_SECTIONS } from "@/schemas/data-transfer/data-transfer";

describe("lib/data-transfer/import-helpers", () => {
  it("initializes zeroed import and section counts for all sections", () => {
    const counts = createEmptyImportCounts();
    const sectionCounts = createEmptySectionCounts();
    for (const section of DATA_TRANSFER_SECTIONS) {
      expect(counts[section]).toEqual({ created: 0, updated: 0, skipped: 0 });
      expect(sectionCounts[section]).toBe(0);
    }
  });

  it("resolves label and slug conflict names uniquely and honors maxLength", () => {
    const labels = new Set(["Alpha", "Alpha (Imported)"]);
    expect(resolveConflictName("Alpha", labels, "label")).toBe(
      "Alpha (Imported 2)",
    );

    const slugs = new Set(["my-skill", "my-skill-imported"]);
    expect(resolveConflictName("my-skill", slugs, "slug")).toBe(
      "my-skill-imported-2",
    );

    const longSlug = "a".repeat(64);
    const bounded = resolveConflictName(longSlug, new Set([longSlug]), "slug", 64);
    expect(bounded.length).toBeLessThanOrEqual(64);
    expect(bounded.endsWith("-imported")).toBe(true);
  });

  it("remaps IDs with deduplication and optional fallback set", () => {
    const map = new Map([
      ["old-1", "new-1"],
      ["old-2", "new-1"],
    ]);
    const fallback = new Set(["owned-1"]);

    expect(
      remapIds(["old-1", "old-2", "owned-1", "foreign"], map, fallback),
    ).toEqual(["new-1", "owned-1"]);
    expect(remapIds(undefined, map)).toEqual([]);
  });

  it("remaps branching chat messages and falls back dangling parent/leaf IDs", () => {
    const now = new Date().toISOString();
    const { rows, currentLeafId } = remapChatMessages(
      [
        { id: "m1", role: "user", content: "hi", createdAt: now },
        { id: "m2", role: "assistant", content: "hello", parentId: "m1" },
        { id: "m3", role: "user", content: "orphan", parentId: "missing" },
      ],
      "chat-new",
      "m2",
    );

    expect(rows).toHaveLength(3);
    expect(rows[0].parentId).toBeNull();
    expect(rows[1].parentId).toBe(rows[0].id);
    expect(rows[2].parentId).toBeNull();
    expect(currentLeafId).toBe(rows[1].id);
    expect(rows.every((r) => r.chatId === "chat-new")).toBe(true);
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);

    const fallbackLeaf = remapChatMessages(
      [{ id: "m1", role: "user", content: "only" }],
      "chat-2",
      "missing-leaf",
    );
    expect(fallbackLeaf.currentLeafId).toBe(fallbackLeaf.rows[0].id);

    expect(remapChatMessages([], "chat-new", "x")).toEqual({
      rows: [],
      currentLeafId: null,
    });
  });

  it("imports providers with skip, duplicate, overwrite rename, and model batch insertion", async () => {
    const existingProviders = [
      {
        id: "p-existing",
        name: "Existing",
        baseUrl: "https://existing.example.com/v1",
        apiKey: "enc-old",
        headers: null,
        requiresKey: true,
        isEnabled: true,
      },
    ];
    const existingModels = [
      { id: "m-existing", providerId: "p-existing", modelId: "gpt-4" },
    ];
    const selectQueue: unknown[][] = [existingProviders, existingModels];
    const makeTx = () => ({
      select: () => {
        const rows = selectQueue.shift() ?? [];
        const c = {
          from: () => c,
          where: () => c,
          then: (resolve: (v: unknown) => unknown) => resolve(rows),
        };
        return c;
      },
      insert: () => ({
        values: (vals: unknown) => {
          const arr = Array.isArray(vals) ? vals : [vals];
          const ret = arr.map((item, i) => ({
            id: `ins-${i}`,
            ...(item as object),
          }));
          return { returning: () => Promise.resolve(ret) };
        },
      }),
      update: () => ({
        set: (vals: unknown) => ({
          where: () => ({
            returning: () =>
              Promise.resolve([{ id: "p-existing", ...(vals as object) }]),
          }),
        }),
      }),
    });

    const skipCounts = { created: 0, updated: 0, skipped: 0 };
    const skipWarnings: string[] = [];
    const map1 = await importProvidersAndModels(
      makeTx() as never,
      "user-1",
      [
        {
          name: "Existing",
          baseUrl: "https://existing.example.com/v1",
          requiresKey: true,
          models: [],
        },
        {
          name: "BrandNew",
          baseUrl: "https://new.example.com/v1",
          requiresKey: false,
          models: [],
        },
      ],
      "skip",
      skipCounts,
      skipWarnings,
    );
    expect(skipCounts).toEqual({ created: 1, updated: 0, skipped: 1 });
    expect(skipWarnings).toHaveLength(1);
    expect(map1.get("Existing::gpt-4")).toBe("m-existing");

    // Duplicate strategy inserts renamed provider + new model + skips dup model
    selectQueue.push(existingProviders, existingModels);
    const dupCounts = { created: 0, updated: 0, skipped: 0 };
    const dupWarnings: string[] = [];
    const map2 = await importProvidersAndModels(
      makeTx() as never,
      "user-1",
      [
        {
          name: "Existing",
          baseUrl: "https://existing.example.com/v1",
          requiresKey: false,
          models: [
            {
              modelId: "new-model",
              label: "New Model",
              modelType: "chat",
              contextWindow: 8192,
              embeddingDimensions: null,
              capabilities: {
                tools: true,
                vision: false,
                reasoning: false,
                structuredOutput: false,
              },
              modelOptions: { temp: 0.5 },
              isManuallyAdded: true,
            },
            {
              modelId: "new-model",
              label: "Duplicate",
              modelType: "chat",
              contextWindow: 8192,
              embeddingDimensions: null,
              capabilities: {
                tools: true,
                vision: false,
                reasoning: false,
                structuredOutput: false,
              },
              isManuallyAdded: true,
            },
          ],
        },
      ],
      "duplicate",
      dupCounts,
      dupWarnings,
    );
    expect(dupCounts.created).toBe(1);
    expect(map2.get("Existing (Imported)::new-model")).toBeDefined();

    // F2 regression: overwrite matching by baseUrl renames provider and updates modelKeyToId
    selectQueue.push(existingProviders, existingModels);
    const owCounts = { created: 0, updated: 0, skipped: 0 };
    const owWarnings: string[] = [];
    const map3 = await importProvidersAndModels(
      makeTx() as never,
      "user-1",
      [
        {
          name: "RenamedProvider",
          baseUrl: "https://existing.example.com/v1",
          requiresKey: true,
          models: [
            {
              modelId: "gpt-4.1",
              label: "GPT-4.1",
              modelType: "chat",
              contextWindow: 128000,
              embeddingDimensions: null,
              capabilities: {
                tools: true,
                vision: true,
                reasoning: false,
                structuredOutput: true,
              },
              isManuallyAdded: true,
            },
          ],
        },
      ],
      "overwrite",
      owCounts,
      owWarnings,
    );
    expect(owCounts.updated).toBe(1);
    expect(map3.get("RenamedProvider::gpt-4")).toBe("m-existing");
    expect(map3.get("RenamedProvider::gpt-4.1")).toBe("ins-0");
    expect(map3.get("Existing::gpt-4")).toBeUndefined();
    expect(map3.get("Existing::gpt-4.1")).toBeUndefined();

    // Handles orphan model rows whose providerId is missing from providerIdToName
    selectQueue.push(existingProviders, [
      { id: "m-orphan", providerId: "p-missing", modelId: "ghost" },
    ]);
    const orphanTx = {
      ...makeTx(),
      insert: () => ({
        values: (vals: unknown) => {
          const arr = Array.isArray(vals) ? vals : [vals];
          return {
            returning: () =>
              Promise.resolve(
                arr.map((item, i) => ({
                  id: `ins-orphan-${i}`,
                  ...(item as object),
                  providerId: "p-missing",
                })),
              ),
          };
        },
      }),
    };
    const orphanCounts = { created: 0, updated: 0, skipped: 0 };
    const map4 = await importProvidersAndModels(
      orphanTx as never,
      "user-1",
      [
        {
          name: "Ghost",
          baseUrl: "https://ghost.example.com/v1",
          requiresKey: false,
          models: [
            {
              modelId: "g1",
              label: "G1",
              modelType: "chat",
              contextWindow: 4096,
              embeddingDimensions: null,
              capabilities: {
                tools: false,
                vision: false,
                reasoning: false,
                structuredOutput: false,
              },
              isManuallyAdded: true,
            },
          ],
        },
      ],
      "duplicate",
      orphanCounts,
      [],
    );
    expect(map4.size).toBe(0);
  });
});
