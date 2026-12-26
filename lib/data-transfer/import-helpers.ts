import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import type { message } from "@/drizzle/schemas/chat-schema";
import { toEncryptedProviderValues } from "@/lib/providers/to-encrypted-provider-values";
import { DATA_TRANSFER_SECTIONS } from "@/schemas/data-transfer/data-transfer";
import type { DbTransaction } from "@/types/db/db-transaction";
import type {
  ConflictStrategy,
  DataExportPayload,
  DataTransferSection,
  ExportedChatMessage,
  SectionImportCounts,
} from "@/types/schemas/data-transfer/data-transfer";

/** Inferred database row type for `ai_provider`. */
type ProviderRow = typeof aiProvider.$inferSelect;
/** Single provider entry from an incoming data export payload. */
type IncomingProvider = NonNullable<DataExportPayload["providers"]>[number];

/** Initializes zeroed created/updated/skipped counters for every importable section. */
export function createEmptyImportCounts(): Record<
  DataTransferSection,
  SectionImportCounts
> {
  return Object.fromEntries(
    DATA_TRANSFER_SECTIONS.map((section) => [
      section,
      { created: 0, updated: 0, skipped: 0 },
    ]),
  ) as Record<DataTransferSection, SectionImportCounts>;
}

/** Initializes zeroed row counts for every exportable section. */
export function createEmptySectionCounts(): Record<
  DataTransferSection,
  number
> {
  return Object.fromEntries(
    DATA_TRANSFER_SECTIONS.map((section) => [section, 0]),
  ) as Record<DataTransferSection, number>;
}

/**
 * Resolves a unique display label or slug when duplicating an existing record.
 * When `maxLength` is provided, truncates `base` so the suffixed result stays within bounds.
 */
export function resolveConflictName(
  base: string,
  existingSet: Set<string>,
  style: "label" | "slug" = "label",
  maxLength?: number,
): string {
  const buildSuffix = (index: number) => {
    if (style === "slug") {
      return index === 1 ? "-imported" : `-imported-${index}`;
    }
    return index === 1 ? " (Imported)" : ` (Imported ${index})`;
  };

  let attempt = 1;
  while (true) {
    const suffix = buildSuffix(attempt);
    const trimmedBase =
      maxLength !== undefined && base.length + suffix.length > maxLength
        ? base.slice(0, Math.max(0, maxLength - suffix.length))
        : base;
    const candidate = `${trimmedBase}${suffix}`;
    if (!existingSet.has(candidate)) return candidate;
    attempt += 1;
  }
}

/**
 * Filters knowledge base IDs to those owned by the importing user, incrementing
 * `ctx.strippedKbRefs` for each removed foreign or missing reference.
 */
export function filterOwnedKbIds(
  ids: readonly string[] | undefined,
  ctx: { owned: { kbIds: Set<string> }; strippedKbRefs: number },
): string[] {
  if (!ids || ids.length === 0) return [];
  return ids.filter((id) => {
    if (ctx.owned.kbIds.has(id)) return true;
    ctx.strippedKbRefs += 1;
    return false;
  });
}

/**
 * Remaps an array of foreign IDs using the transaction's ID map.
 * Optionally preserves IDs already present in `validFallbackSet` and deduplicates.
 */
export function remapIds(
  ids: readonly string[] | undefined,
  idMap: Map<string, string>,
  validFallbackSet?: Set<string>,
): string[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawId of ids) {
    const mapped =
      idMap.get(rawId) ?? (validFallbackSet?.has(rawId) ? rawId : undefined);
    if (!mapped || seen.has(mapped)) continue;
    seen.add(mapped);
    result.push(mapped);
  }
  return result;
}

/**
 * Remaps `${serverId}:tool:${name}` MCP tool identifiers using the transaction's
 * server ID map, preserving `internal:tool:*` and `system:tool:*` entries and
 * stripping references to unowned/unmapped MCP servers.
 */
export function remapToolIds(
  toolIds: readonly string[] | undefined,
  mcpServerIdMap: Map<string, string>,
  ownedMcpServerIds: Set<string>,
): string[] {
  if (!toolIds || toolIds.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const id of toolIds) {
    const sep = id.indexOf(":tool:");
    let next = id;
    if (sep !== -1) {
      const prefix = id.slice(0, sep);
      const name = id.slice(sep + 6);
      if (prefix !== "internal" && prefix !== "system") {
        const mapped =
          mcpServerIdMap.get(prefix) ??
          (ownedMcpServerIds.has(prefix) ? prefix : undefined);
        if (!mapped) continue;
        next = `${mapped}:tool:${name}`;
      }
    }
    if (!seen.has(next)) {
      seen.add(next);
      result.push(next);
    }
  }
  return result;
}

/**
 * Assigns fresh message IDs for an imported chat while preserving branching `parentId`
 * links and resolving `currentLeafId` (falling back to the newest message or `null`).
 */
export function remapChatMessages(
  messages: readonly ExportedChatMessage[] | undefined,
  chatId: string,
  oldCurrentLeafId?: string | null,
): {
  rows: (typeof message.$inferInsert)[];
  currentLeafId: string | null;
} {
  if (!messages || messages.length === 0) {
    return { rows: [], currentLeafId: null };
  }

  const msgIdMap = new Map<string, string>();
  for (const msg of messages) {
    msgIdMap.set(msg.id, crypto.randomUUID());
  }

  const rows: (typeof message.$inferInsert)[] = messages.map((msg) => {
    const newId = msgIdMap.get(msg.id) as string;
    const mappedParent = msg.parentId
      ? (msgIdMap.get(msg.parentId) ?? null)
      : null;
    const createdAt = msg.createdAt ? new Date(msg.createdAt) : new Date();
    return {
      id: newId,
      chatId,
      role: msg.role,
      content: msg.content,
      parentId: mappedParent,
      metadata: msg.metadata ?? null,
      createdAt,
      updatedAt: createdAt,
    };
  });

  const mappedLeaf = oldCurrentLeafId
    ? (msgIdMap.get(oldCurrentLeafId) ?? null)
    : null;
  const currentLeafId = mappedLeaf ?? rows[rows.length - 1].id;

  return { rows, currentLeafId };
}

/** Collects incoming provider models not yet present in `existingModelKeys` into `target`. */
function collectNewModels(
  incoming: IncomingProvider,
  providerId: string,
  userId: string,
  existingModelKeys: Set<string>,
  target: (typeof aiModel.$inferInsert)[],
): void {
  for (const model of incoming.models) {
    const key = `${providerId}:${model.modelId}`;
    if (existingModelKeys.has(key)) continue;
    existingModelKeys.add(key);
    target.push({
      providerId,
      userId,
      modelId: model.modelId,
      label: model.label,
      modelType: model.modelType,
      contextWindow: model.contextWindow,
      embeddingDimensions: model.embeddingDimensions,
      capTools: model.capabilities.tools,
      capVision: model.capabilities.vision,
      capReasoning: model.capabilities.reasoning,
      capStructuredOutput: model.capabilities.structuredOutput,
      reasoningEffortFormat: model.reasoningEffortFormat ?? "none",
      modelOptions: model.modelOptions
        ? JSON.stringify(model.modelOptions)
        : null,
      isManuallyAdded: model.isManuallyAdded,
      isEnabled: model.isEnabled ?? true,
    });
  }
}

/** Inserts or updates a provider record according to the active conflict strategy and updates tracking maps. */
async function upsertProviderRecord(
  tx: DbTransaction,
  userId: string,
  incoming: IncomingProvider,
  existing: ProviderRow | undefined,
  strategy: ConflictStrategy,
  maps: {
    providerByName: Map<string, ProviderRow>;
    providerIdToName: Map<string, string>;
    usedNames: Set<string>;
    touchedProviderIds: Set<string>;
  },
  counts: SectionImportCounts,
): Promise<ProviderRow> {
  const encrypted = toEncryptedProviderValues({
    apiKey: incoming.apiKey ?? null,
    headers: incoming.headers,
  });

  if (existing && strategy === "overwrite") {
    const [updated] = await tx
      .update(aiProvider)
      .set({
        name: incoming.name,
        baseUrl: incoming.baseUrl,
        requiresKey: incoming.requiresKey,
        isEnabled: incoming.isEnabled ?? true,
        // Preserve existing secrets when omitted from export payload.
        apiKey: encrypted.apiKey ?? existing.apiKey,
        headers: encrypted.headers ?? existing.headers,
        updatedAt: new Date(),
      })
      .where(eq(aiProvider.id, existing.id))
      .returning();

    if (existing.name !== updated.name) {
      maps.providerByName.delete(existing.name);
      maps.usedNames.delete(existing.name);
    }
    maps.providerByName.set(updated.name, updated);
    maps.usedNames.add(updated.name);
    maps.providerIdToName.set(updated.id, updated.name);
    maps.touchedProviderIds.add(updated.id);
    counts.updated += 1;
    return updated;
  }

  const targetName = maps.usedNames.has(incoming.name)
    ? resolveConflictName(incoming.name, maps.usedNames, "label")
    : incoming.name;
  maps.usedNames.add(targetName);
  const [created] = await tx
    .insert(aiProvider)
    .values({
      userId,
      name: targetName,
      baseUrl: incoming.baseUrl,
      requiresKey: incoming.requiresKey,
      isEnabled: incoming.isEnabled ?? true,
      apiKey: encrypted.apiKey,
      headers: encrypted.headers,
    })
    .returning();
  maps.providerByName.set(targetName, created);
  maps.providerIdToName.set(created.id, targetName);
  maps.touchedProviderIds.add(created.id);
  counts.created += 1;
  return created;
}

/**
 * Imports providers and nested models according to the chosen conflict strategy.
 * Matches existing providers by `(userId, name)` first, then `(userId, baseUrl)`.
 * Preserves existing encrypted `apiKey` / `headers` when omitted on overwrite.
 *
 * @returns Map keyed by `${providerName}::${modelId}` to the resulting `ai_model.id`.
 */
export async function importProvidersAndModels(
  tx: DbTransaction,
  userId: string,
  providers: NonNullable<DataExportPayload["providers"]>,
  strategy: ConflictStrategy,
  counts: SectionImportCounts,
  warnings: string[],
): Promise<Map<string, string>> {
  const [existingProviders, existingModels] = await Promise.all([
    tx.select().from(aiProvider).where(eq(aiProvider.userId, userId)),
    tx
      .select({
        id: aiModel.id,
        providerId: aiModel.providerId,
        modelId: aiModel.modelId,
      })
      .from(aiModel)
      .where(eq(aiModel.userId, userId)),
  ]);

  const maps = {
    providerByName: new Map(existingProviders.map((p) => [p.name, p])),
    usedNames: new Set(existingProviders.map((p) => p.name)),
    providerIdToName: new Map(existingProviders.map((p) => [p.id, p.name])),
    touchedProviderIds: new Set<string>(),
  };

  const incomingNames = new Set(providers.map((p) => p.name));
  const existingModelKeys = new Set(
    existingModels.map((m) => `${m.providerId}:${m.modelId}`),
  );
  const modelsToInsert: (typeof aiModel.$inferInsert)[] = [];

  for (const incoming of providers) {
    const existing =
      maps.providerByName.get(incoming.name) ??
      existingProviders.find(
        (c) =>
          c.baseUrl === incoming.baseUrl &&
          !maps.touchedProviderIds.has(c.id) &&
          !incomingNames.has(c.name),
      );
    if (existing && strategy === "skip") {
      counts.skipped += 1;
      continue;
    }
    const targetProvider = await upsertProviderRecord(
      tx,
      userId,
      incoming,
      existing,
      strategy,
      maps,
      counts,
    );
    collectNewModels(
      incoming,
      targetProvider.id,
      userId,
      existingModelKeys,
      modelsToInsert,
    );
  }

  // Rebuild model lookup after provider renames so default*ModelRef uses final names.
  const modelKeyToId = new Map<string, string>();
  for (const m of existingModels) {
    const pName = maps.providerIdToName.get(m.providerId);
    if (pName) modelKeyToId.set(`${pName}::${m.modelId}`, m.id);
  }

  const MODEL_BATCH_SIZE = 500;
  for (let i = 0; i < modelsToInsert.length; i += MODEL_BATCH_SIZE) {
    const inserted = await tx
      .insert(aiModel)
      .values(modelsToInsert.slice(i, i + MODEL_BATCH_SIZE))
      .returning({
        id: aiModel.id,
        providerId: aiModel.providerId,
        modelId: aiModel.modelId,
      });
    for (const row of inserted) {
      const pName = maps.providerIdToName.get(row.providerId);
      if (pName) modelKeyToId.set(`${pName}::${row.modelId}`, row.id);
    }
  }

  if (
    providers.length > 0 &&
    modelsToInsert.length === 0 &&
    counts.created > 0
  ) {
    warnings.push("Some imported providers did not include any models.");
  }

  return modelKeyToId;
}
