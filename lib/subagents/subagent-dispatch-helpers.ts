import type { ToolSet } from "ai";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { sanitiseToolName } from "@/lib/mcp/sanitise-tool-names";
import type { Agent } from "@/types/agent/agent";
import type { ToolIdentityMaps } from "@/types/lib/subagents/subagent-dispatch-helpers";
import type { MessageUsage } from "@/types/message/metadata";

const INTERNAL_TOOL_ID_TO_RUNTIME_NAME: Record<string, string> = {
  [INTERNAL_TOOL_IDS.SEARCH_KNOWLEDGE_BASE]: "search_knowledge_base",
  [INTERNAL_TOOL_IDS.MANAGE_MEMORY]: "save_memory",
};

/**
 * Resolves the target subagent from `allowedSubagents` by checking `agentIdentifier`
 * first and falling back to `roleAlias` if `agentIdentifier` is absent or unmatched.
 */
export function resolveTargetAgent(
  allowedSubagents: readonly Agent[],
  agentIdentifier?: string,
  roleAlias?: string,
): Agent | undefined {
  const candidates = [agentIdentifier?.trim(), roleAlias?.trim()].filter(
    (v): v is string => Boolean(v),
  );

  for (const query of candidates) {
    const lower = query.toLowerCase();
    const builtInId = lower.startsWith("builtin:") ? lower : `builtin:${lower}`;

    const idMatch = allowedSubagents.find(
      (candidate) => candidate.id === query || candidate.id === builtInId,
    );
    if (idMatch) {
      return idMatch;
    }

    const nameMatch = allowedSubagents.find(
      (candidate) => candidate.name.toLowerCase() === lower,
    );
    if (nameMatch) {
      return nameMatch;
    }
  }

  return undefined;
}

/**
 * Checks whether a runtime tool name matches a raw or sanitised name, including collision suffixes.
 *
 * @param runtimeName - Registered tool name at runtime
 * @param rawName - Original configured tool name
 * @param sanitisedName - Sanitised form of the configured tool name
 * @returns `true` if the runtime name corresponds to the configured tool
 */
function matchesSanitisedName(
  runtimeName: string,
  rawName: string,
  sanitisedName: string,
): boolean {
  if (runtimeName === rawName || runtimeName === sanitisedName) {
    return true;
  }
  const suffixMatch = runtimeName.match(/^(.+)(_\d+)$/);
  if (!suffixMatch) return false;
  const [, prefix, suffix] = suffixMatch;
  const maxPrefixLen = Math.max(1, 64 - suffix.length);
  return prefix === sanitisedName.slice(0, maxPrefixLen);
}

/**
 * Filters a pool of runtime tools down to those explicitly configured on an isolated subagent.
 */
export function filterToolsForAgent(
  availableTools: ToolSet,
  configuredTools: readonly string[],
  knowledgebaseIds?: readonly string[],
  toolIdentity?: ToolIdentityMaps,
): ToolSet {
  const hasServerIdentityMaps = Boolean(
    toolIdentity?.toolServerIdMap || toolIdentity?.toolSourceMap,
  );
  const serverEntries: Array<{
    server: string;
    rawName: string;
    sanitisedName: string;
  }> = [];
  const allowedUnscopedNames = new Set<string>();

  for (const entry of configuredTools) {
    const internalRuntime = INTERNAL_TOOL_ID_TO_RUNTIME_NAME[entry];
    if (internalRuntime) {
      allowedUnscopedNames.add(internalRuntime);
      allowedUnscopedNames.add(sanitiseToolName(internalRuntime));
      continue;
    }
    const sepIdx = entry.indexOf(":tool:");
    if (sepIdx !== -1) {
      const server = entry.slice(0, sepIdx);
      const rawName = entry.slice(sepIdx + 6);
      if (rawName) {
        serverEntries.push({
          server,
          rawName,
          sanitisedName: sanitiseToolName(rawName),
        });
      }
      continue;
    }
    if (entry) {
      allowedUnscopedNames.add(entry);
      allowedUnscopedNames.add(sanitiseToolName(entry));
    }
  }
  if (knowledgebaseIds && knowledgebaseIds.length > 0) {
    allowedUnscopedNames.add("search_knowledge_base");
  }

  const filtered: ToolSet = {};
  for (const [name, toolInstance] of Object.entries(availableTools)) {
    if (allowedUnscopedNames.has(name)) {
      filtered[name] = toolInstance;
      continue;
    }
    const matchedServerEntry = serverEntries.some(
      ({ server, rawName, sanitisedName }) => {
        const mappedRawName = toolIdentity?.toolRawNameMap?.[name];
        const nameMatches =
          mappedRawName !== undefined
            ? mappedRawName === rawName
            : matchesSanitisedName(name, rawName, sanitisedName);
        if (!nameMatches) {
          return false;
        }
        if (!hasServerIdentityMaps) {
          return true;
        }
        const actualServerId = toolIdentity?.toolServerIdMap?.[name];
        const actualServerName = toolIdentity?.toolSourceMap?.[name];
        return actualServerId === server || actualServerName === server;
      },
    );
    if (matchedServerEntry) {
      filtered[name] = toolInstance;
    }
  }
  return filtered;
}

/**
 * Creates a standardized assistant message chunk reporting a blocked subagent run.
 *
 * @param runId - Unique subagent run identifier
 * @param message - Human-readable block reason
 * @returns Assistant UI message chunk prefixed with `STATUS: BLOCKED`
 */
export function createBlockedChunk(runId: string, message: string) {
  return {
    id: runId,
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: `STATUS: BLOCKED - ${message}` }],
  };
}

const readNum = (obj: Record<string, unknown>, ...keys: string[]) =>
  keys.map((k) => obj[k]).find((v): v is number => typeof v === "number");

/**
 * Normalizes token usage fields from various AI SDK shapes into a `MessageUsage` object.
 *
 * @param raw - Raw usage object from model output
 * @returns Normalized usage counts, or `undefined` when no numeric counts are present
 */
export function normalizeUsage(raw: unknown): MessageUsage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const promptTokens = readNum(obj, "promptTokens", "inputTokens");
  const completionTokens = readNum(obj, "completionTokens", "outputTokens");
  const totalTokens =
    readNum(obj, "totalTokens") ??
    (promptTokens !== undefined && completionTokens !== undefined
      ? promptTokens + completionTokens
      : undefined);
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined
  ) {
    return undefined;
  }
  return { promptTokens, completionTokens, totalTokens };
}

/**
 * Sums two optional `MessageUsage` records into a combined usage total.
 *
 * @param a - First usage record
 * @param b - Second usage record
 * @returns Combined usage, or whichever record is defined
 */
export function mergeUsage(
  a?: MessageUsage,
  b?: MessageUsage,
): MessageUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    promptTokens: (a.promptTokens ?? 0) + (b.promptTokens ?? 0),
    completionTokens: (a.completionTokens ?? 0) + (b.completionTokens ?? 0),
    totalTokens: (a.totalTokens ?? 0) + (b.totalTokens ?? 0),
  };
}

/**
 * Checks whether a message chunk contains at least one non-empty text part.
 *
 * @param chunk - Unknown message chunk to inspect
 * @returns `true` if any part has `type: "text"` and non-whitespace text
 */
export function hasNonEmptyTextPart(chunk: unknown): boolean {
  if (!chunk || typeof chunk !== "object") return false;
  const parts = (chunk as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return false;
  return parts.some(
    (p): p is { type: string; text: string } =>
      Boolean(p) &&
      typeof p === "object" &&
      (p as { type?: unknown }).type === "text" &&
      typeof (p as { text?: unknown }).text === "string" &&
      (p as { text: string }).text.trim() !== "",
  );
}

/**
 * Creates a model resolver callback for subagent dispatch tools, resolving a user-owned
 * model ID and optional reasoning effort into an AI SDK `LanguageModel` instance.
 *
 * @param userId - Authenticated user ID owning the provider credentials
 * @returns Async resolver returning the configured LanguageModel or undefined on failure
 * @author Maruf Bepary
 */
export function createSubagentModelResolver(userId: string) {
  return async (modelId: string, reasoningEffort?: string | null) => {
    const targetResolved = await resolveProvider(
      userId,
      modelId,
      (reasoningEffort as Parameters<typeof resolveProvider>[2]) ?? undefined,
    ).catch(() => null);
    return targetResolved
      ? targetResolved.sdkProvider.chat(targetResolved.modelId)
      : undefined;
  };
}
