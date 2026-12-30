import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { mcpServer } from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import {
  workflow,
  workflowEdge,
  workflowNode,
} from "@/drizzle/schemas/workflow-schema";
import { parseJsonRecord } from "@/lib/chat/parse-json-record";
import { redactUrlCredentials } from "@/lib/workflows/redact-url-credentials";
import type {
  DataExportPayload,
  PortableModelRef,
} from "@/types/schemas/data-transfer/data-transfer";
import type {
  ProviderModelType,
  ReasoningEffortFormat,
} from "@/types/schemas/providers/provider-registry";
import type {
  WorkflowApprovalConfig,
  WorkflowCanvasConfig,
  WorkflowNodeData,
} from "@/types/workflows/workflow";

const PROVIDER_MODEL_TYPES = ["chat", "embedding", "both"] as const;
const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "x-api-key",
  "cookie",
  "proxy-authorization",
]);

/** Normalizes a stored model type string to a valid {@link ProviderModelType}, defaulting to `"chat"`. */
function toProviderModelType(
  value: string | null | undefined,
): ProviderModelType {
  return PROVIDER_MODEL_TYPES.find((type) => type === value) ?? "chat";
}

/** Looks up a portable model reference for a database model row ID. */
function toPortableModelRef(
  modelRowId: string | null,
  modelMap: Map<string, PortableModelRef>,
): PortableModelRef | null {
  if (!modelRowId) return null;
  return modelMap.get(modelRowId) ?? null;
}

/** Groups rows into a `Map` keyed by the result of `keyFn`. */
function groupBy<T>(rows: T[], keyFn: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFn(row);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return map;
}

/** Returns `true` if an HTTP header name is likely to contain credentials or secrets. */
function isSensitiveHeaderName(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  return (
    SENSITIVE_HEADER_KEYS.has(normalized) ||
    normalized.includes("token") ||
    normalized.includes("secret") ||
    normalized.includes("key")
  );
}

/** Replaces sensitive static header values and embedded URL credentials on `http_request` workflow nodes with empty strings. */
function stripSensitiveNodeHeaders(data: WorkflowNodeData): WorkflowNodeData {
  if (data.kind !== "http_request") return data;
  return {
    ...data,
    url: redactUrlCredentials(data.url, ""),
    headers: data.headers.map((header) =>
      isSensitiveHeaderName(header.key) ? { ...header, value: "" } : header,
    ),
  };
}

/** Resolves database `ai_model.id` or `ai_model.modelId` values to portable `{ providerName, modelId }` references. */
async function buildModelRefMap(
  userId: string,
  rawModelIds: (string | null | undefined)[],
): Promise<Map<string, PortableModelRef>> {
  const uniqueIds = Array.from(
    new Set(rawModelIds.filter((id): id is string => Boolean(id))),
  );
  const modelRefMap = new Map<string, PortableModelRef>();
  if (uniqueIds.length === 0) return modelRefMap;

  const rows = await db
    .select({
      id: aiModel.id,
      modelId: aiModel.modelId,
      providerName: aiProvider.name,
    })
    .from(aiModel)
    .innerJoin(aiProvider, eq(aiModel.providerId, aiProvider.id))
    .where(
      and(
        eq(aiModel.userId, userId),
        or(inArray(aiModel.id, uniqueIds), inArray(aiModel.modelId, uniqueIds)),
      ),
    );
  for (const row of rows) {
    const ref: PortableModelRef = {
      providerName: row.providerName,
      modelId: row.modelId,
    };
    modelRefMap.set(row.id, ref);
    if (!modelRefMap.has(row.modelId)) {
      modelRefMap.set(row.modelId, ref);
    }
  }
  return modelRefMap;
}

/**
 * Exports user settings and portable default model references.
 */
export async function exportSettingsSection(
  userId: string,
): Promise<DataExportPayload["settings"]> {
  const [settingsRow] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  if (!settingsRow) return undefined;

  const modelRefMap = await buildModelRefMap(userId, [
    settingsRow.defaultChatModelId,
    settingsRow.defaultEmbeddingModelId,
    settingsRow.defaultKbModelId,
    settingsRow.defaultOcrModelId,
  ]);

  return {
    globalSystemPrompt: settingsRow.globalSystemPrompt,
    defaultChatModelRef: toPortableModelRef(
      settingsRow.defaultChatModelId,
      modelRefMap,
    ),
    defaultEmbeddingModelRef: toPortableModelRef(
      settingsRow.defaultEmbeddingModelId,
      modelRefMap,
    ),
    defaultKbModelRef: toPortableModelRef(
      settingsRow.defaultKbModelId,
      modelRefMap,
    ),
    defaultOcrModelRef: toPortableModelRef(
      settingsRow.defaultOcrModelId,
      modelRefMap,
    ),
    memoryEnabled: settingsRow.memoryEnabled,
    defaultAutoApprove: settingsRow.defaultAutoApprove,
    internalToolApprovals: settingsRow.internalToolApprovals,
  };
}

/**
 * Exports user AI providers and their associated models.
 */
export async function exportProvidersSection(
  userId: string,
  providerIds?: string[],
): Promise<DataExportPayload["providers"]> {
  const conds = [eq(aiProvider.userId, userId)];
  if (providerIds?.length) conds.push(inArray(aiProvider.id, providerIds));
  const providers = await db
    .select()
    .from(aiProvider)
    .where(and(...conds));
  const ids = providers.map((p) => p.id);
  const models = ids.length
    ? await db
        .select()
        .from(aiModel)
        .where(
          and(eq(aiModel.userId, userId), inArray(aiModel.providerId, ids)),
        )
    : [];
  const modelsByProvider = groupBy(models, (m) => m.providerId);

  return providers.map((p) => ({
    name: p.name,
    baseUrl: p.baseUrl,
    requiresKey: p.requiresKey,
    // Strip secrets on export; headers are intentionally omitted.
    apiKey: null,
    isEnabled: p.isEnabled,
    models: (modelsByProvider.get(p.id) ?? []).map((m) => ({
      modelId: m.modelId,
      label: m.label,
      modelType: toProviderModelType(m.modelType),
      contextWindow: m.contextWindow,
      embeddingDimensions: m.embeddingDimensions,
      capabilities: {
        tools: m.capTools,
        vision: m.capVision,
        reasoning: m.capReasoning,
        structuredOutput: m.capStructuredOutput,
      },
      reasoningEffortFormat:
        (m.reasoningEffortFormat as ReasoningEffortFormat) || "none",
      modelOptions: parseJsonRecord(m.modelOptions),
      isManuallyAdded: m.isManuallyAdded,
      isEnabled: m.isEnabled,
    })),
  }));
}

/**
 * Exports user projects and their scoped metadata.
 */
export async function exportProjectsSection(
  userId: string,
  projectIds?: string[],
): Promise<DataExportPayload["projects"]> {
  const conds = [eq(project.userId, userId)];
  if (projectIds?.length) conds.push(inArray(project.id, projectIds));
  const rows = await db
    .select()
    .from(project)
    .where(and(...conds));
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    globalPrompt: p.globalPrompt,
    tools: p.tools,
    skillMode: p.skillMode,
    skillIds: p.skillIds,
    promptMode: p.promptMode,
    promptIds: p.promptIds,
    subagentIds: p.subagentIds,
    memoryEnabled: p.memoryEnabled,
    autoSaveMemory: p.autoSaveMemory,
    knowledgebaseId: p.knowledgebaseId,
  }));
}

/**
 * Exports user agents with portable model references.
 */
export async function exportAgentsSection(
  userId: string,
  agentIds?: string[],
): Promise<DataExportPayload["agents"]> {
  const conds = [eq(agent.userId, userId)];
  if (agentIds?.length) conds.push(inArray(agent.id, agentIds));
  const rows = await db
    .select()
    .from(agent)
    .where(and(...conds));
  const modelRefMap = await buildModelRefMap(
    userId,
    rows.map((a) => a.modelId),
  );
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    description: a.description,
    prompt: a.prompt,
    subagentPrompt: a.subagentPrompt,
    modelRef: toPortableModelRef(a.modelId, modelRefMap),
    reasoningEffort: a.reasoningEffort,
    knowledgebaseIds: a.knowledgebaseIds,
    tools: a.tools,
    skillMode: a.skillMode,
    skillIds: a.skillIds,
    promptMode: a.promptMode,
    promptIds: a.promptIds,
    subagentIds: a.subagentIds,
    guardrails: a.guardrails,
  }));
}

/**
 * Exports user prompt templates.
 */
export async function exportPromptsSection(
  userId: string,
  promptIds?: string[],
): Promise<DataExportPayload["prompts"]> {
  const conds = [eq(prompt.userId, userId)];
  if (promptIds?.length) conds.push(inArray(prompt.id, promptIds));
  const rows = await db
    .select()
    .from(prompt)
    .where(and(...conds));
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    shortcut: p.shortcut,
    content: p.content,
    projectIds: p.projectIds,
    agentIds: p.agentIds,
  }));
}

/**
 * Exports user skills.
 */
export async function exportSkillsSection(
  userId: string,
  skillIds?: string[],
): Promise<DataExportPayload["skills"]> {
  const conds = [eq(skill.userId, userId)];
  if (skillIds?.length) conds.push(inArray(skill.id, skillIds));
  const rows = await db
    .select()
    .from(skill)
    .where(and(...conds));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    displayName: s.displayName,
    description: s.description,
    content: s.content,
    files: s.files,
    enabled: s.enabled,
    projectIds: s.projectIds,
    agentIds: s.agentIds,
  }));
}

/**
 * Exports user memories.
 */
export async function exportMemoriesSection(
  userId: string,
  memoryIds?: string[],
): Promise<DataExportPayload["memories"]> {
  const conds = [eq(userMemory.userId, userId)];
  if (memoryIds?.length) conds.push(inArray(userMemory.id, memoryIds));
  const rows = await db
    .select()
    .from(userMemory)
    .where(and(...conds));
  return rows.map((m) => ({
    id: m.id,
    projectId: m.projectId,
    content: m.content,
  }));
}

/**
 * Exports user MCP server configurations.
 */
export async function exportMcpServersSection(
  userId: string,
  mcpServerIds?: string[],
): Promise<DataExportPayload["mcpServers"]> {
  const conds = [eq(mcpServer.userId, userId)];
  if (mcpServerIds?.length) conds.push(inArray(mcpServer.id, mcpServerIds));
  const rows = await db
    .select()
    .from(mcpServer)
    .where(and(...conds));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    url: s.url,
    authType: s.authType as "none" | "headers" | "oauth",
    // Strip headers & oauthClientSecret on export.
    oauthClientId: s.oauthClientId,
    oauthScope: s.oauthScope,
    enabled: s.enabled,
    alwaysOn: s.alwaysOn,
    isPublic: s.isPublic,
    autoApprovedTools: s.autoApprovedTools,
    blockedTools: s.blockedTools,
  }));
}

/**
 * Exports user UI templates.
 */
export async function exportUiTemplatesSection(
  userId: string,
  uiTemplateIds?: string[],
): Promise<DataExportPayload["uiTemplates"]> {
  const conds = [eq(uiTemplate.userId, userId)];
  if (uiTemplateIds?.length) conds.push(inArray(uiTemplate.id, uiTemplateIds));
  const rows = await db
    .select()
    .from(uiTemplate)
    .where(and(...conds));
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    spec: t.spec,
    defaultState: t.defaultState,
    enabled: t.enabled,
  }));
}

/** Returns the configured model ID for workflow node kinds that reference an AI model. */
function getNodeModelId(data: WorkflowNodeData): string | undefined {
  if (
    data.kind === "ai_step" ||
    data.kind === "if_condition" ||
    data.kind === "filter"
  ) {
    return data.modelId;
  }
  return undefined;
}

/**
 * Exports user workflows, including nodes, edges, and portable references.
 */
export async function exportWorkflowsSection(
  userId: string,
  workflowIds?: string[],
): Promise<DataExportPayload["workflows"]> {
  const conds = [eq(workflow.userId, userId)];
  if (workflowIds?.length) conds.push(inArray(workflow.id, workflowIds));
  const rows = await db
    .select()
    .from(workflow)
    .where(and(...conds));
  const ids = rows.map((w) => w.id);
  const [nodes, edges] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(workflowNode)
          .where(inArray(workflowNode.workflowId, ids))
      : [],
    ids.length
      ? db
          .select()
          .from(workflowEdge)
          .where(inArray(workflowEdge.workflowId, ids))
      : [],
  ]);
  const modelRefMap = await buildModelRefMap(userId, [
    ...rows.map((w) => w.modelId),
    ...nodes.map((n) => getNodeModelId(n.data)),
  ]);
  const nodesByWorkflow = groupBy(nodes, (n) => n.workflowId);
  const edgesByWorkflow = groupBy(edges, (e) => e.workflowId);

  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    description: w.description,
    globalContext: w.globalContext,
    modelRef: toPortableModelRef(w.modelId, modelRefMap),
    reasoningEffort: w.reasoningEffort,
    tools: w.tools,
    skillMode: w.skillMode,
    skillIds: w.skillIds,
    knowledgeBaseIds: w.knowledgeBaseIds,
    subagentIds: w.subagentIds,
    requiresFileUpload: w.requiresFileUpload,
    canvasConfig: w.canvasConfig as WorkflowCanvasConfig,
    approvalConfig: w.approvalConfig as WorkflowApprovalConfig,
    // Strip webhookSecret, sensitive http_request header values, and raw modelId on export.
    nodes: (nodesByWorkflow.get(w.id) ?? []).map((n) => {
      const sanitized = stripSensitiveNodeHeaders(n.data);
      const nodeModelId = getNodeModelId(sanitized);
      const nodeModelRef = nodeModelId
        ? toPortableModelRef(nodeModelId, modelRefMap)
        : null;
      const { modelId: _rawModelId, ...rest } =
        sanitized as typeof sanitized & {
          modelId?: string;
        };
      return {
        id: n.id,
        type: n.type,
        name: n.name,
        position: n.position,
        data: nodeModelId ? { ...rest, modelRef: nodeModelRef } : rest,
      };
    }) as NonNullable<DataExportPayload["workflows"]>[number]["nodes"],
    edges: (edgesByWorkflow.get(w.id) ?? []).map((e) => ({
      id: e.id,
      sourceNodeId: e.sourceNodeId,
      targetNodeId: e.targetNodeId,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    })),
  }));
}

/**
 * Exports user chats and their message histories.
 */
export async function exportChatsSection(
  userId: string,
  chatIds?: string[],
): Promise<DataExportPayload["chats"]> {
  const conds = [eq(chat.userId, userId)];
  if (chatIds?.length) {
    conds.push(inArray(chat.id, chatIds));
  } else {
    conds.push(isNull(chat.workflowId));
  }
  const rows = await db
    .select()
    .from(chat)
    .where(and(...conds));
  const ids = rows.map((c) => c.id);
  const messages = ids.length
    ? await db
        .select()
        .from(message)
        .where(inArray(message.chatId, ids))
        .orderBy(asc(message.createdAt))
    : [];
  const messagesByChat = groupBy(messages, (m) => m.chatId);

  return rows.map((c) => ({
    id: c.id,
    title: c.title,
    projectId: c.projectId,
    agentId: c.agentId,
    knowledgebaseId: c.knowledgebaseId,
    currentLeafId: c.currentLeafId,
    forkedFromChatId: c.forkedFromChatId,
    forkGroupId: c.forkGroupId,
    // Attachments are intentionally excluded.
    messages: (messagesByChat.get(c.id) ?? []).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      parentId: m.parentId,
      metadata: m.metadata,
      createdAt: m.createdAt.toISOString(),
    })),
  }));
}
