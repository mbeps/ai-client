import { z } from "zod";
import {
  UI_TEMPLATE_DESCRIPTION_MAX_LENGTH,
  UI_TEMPLATE_NAME_MAX_LENGTH,
  UI_TEMPLATE_SLUG_REGEX,
} from "@/config/ui-templates";
import { agentGuardrailsSchema } from "@/schemas/agent/agent";
import { hasUrlCredentials } from "@/schemas/providers/mcp-server";
import {
  REASONING_EFFORTS,
  registryProviderSchema,
} from "@/schemas/providers/provider-registry";
import { bundledFilesSchema, skillSlugSchema } from "@/schemas/skill/skill";
import {
  workflowApprovalConfigSchema,
  workflowCanvasConfigSchema,
  workflowNodeSchema,
} from "@/schemas/workflows/workflow";

/** Format identifier written into every unified JSON export envelope. */
export const DATA_TRANSFER_FORMAT = "ai-client-export" as const;

/** All workspace data sections supported by unified JSON export and import. */
export const DATA_TRANSFER_SECTIONS = [
  "settings",
  "providers",
  "projects",
  "agents",
  "prompts",
  "skills",
  "memories",
  "mcpServers",
  "uiTemplates",
  "workflows",
  "chats",
] as const;

/** Conflict resolution strategies available during import. */
const CONFLICT_STRATEGIES = ["skip", "overwrite", "duplicate"] as const;

/** Upper bound for uploaded JSON import files, checked before reading into memory. */
export const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024;

const dataTransferSectionSchema = z.enum(DATA_TRANSFER_SECTIONS);
const conflictStrategySchema = z.enum(CONFLICT_STRATEGIES);

const portableModelRefSchema = z.object({
  providerName: z.string().min(1).max(100),
  modelId: z.string().min(1).max(255),
});

const exportedSettingsSchema = z.object({
  globalSystemPrompt: z.string().max(5000).nullable().optional(),
  defaultChatModelRef: portableModelRefSchema.nullable().optional(),
  defaultEmbeddingModelRef: portableModelRefSchema.nullable().optional(),
  defaultKbModelRef: portableModelRefSchema.nullable().optional(),
  defaultOcrModelRef: portableModelRefSchema.nullable().optional(),
  memoryEnabled: z.boolean().optional(),
  defaultAutoApprove: z.boolean().optional(),
  internalToolApprovals: z.string().nullable().optional(),
});

const skillModeSchema = z.enum(["dynamic", "none", "specific"]);
const promptModeSchema = z.enum(["all", "none", "specific"]);

const exportedProjectSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(200),
  description: z.string().nullable().optional(),
  globalPrompt: z.string().nullable().optional(),
  tools: z.array(z.string()).nullable().optional(),
  skillMode: skillModeSchema.optional(),
  skillIds: z.array(z.string()).optional(),
  promptMode: promptModeSchema.optional(),
  promptIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  memoryEnabled: z.boolean().optional(),
  autoSaveMemory: z.boolean().optional(),
  knowledgebaseId: z.string().nullable().optional(),
});

const exportedAgentSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(200),
  description: z.string().nullable().optional(),
  prompt: z.string().nullable().optional(),
  subagentPrompt: z.string().nullable().optional(),
  modelRef: portableModelRefSchema.nullable().optional(),
  reasoningEffort: z.enum(REASONING_EFFORTS).nullable().optional(),
  knowledgebaseIds: z.array(z.string()).optional(),
  tools: z.array(z.string()).nullable().optional(),
  skillMode: skillModeSchema.optional(),
  skillIds: z.array(z.string()).optional(),
  promptMode: promptModeSchema.optional(),
  promptIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  guardrails: agentGuardrailsSchema.optional(),
});

const exportedPromptSchema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().min(1).max(200),
  shortcut: z
    .string()
    .min(1)
    .max(50)
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Shortcuts can only contain letters, numbers, dots, underscores, and hyphens",
    ),
  content: z.string().min(1),
  projectIds: z.array(z.string()).optional(),
  agentIds: z.array(z.string()).optional(),
});

const exportedSkillSchema = z.object({
  id: z.string().min(1).optional(),
  name: skillSlugSchema,
  displayName: z.string().min(1).max(200),
  description: z.string().min(1).max(500),
  content: z.string().min(1),
  files: bundledFilesSchema.optional(),
  enabled: z.boolean().optional(),
  projectIds: z.array(z.string()).optional(),
  agentIds: z.array(z.string()).optional(),
});

const exportedMemorySchema = z.object({
  id: z.string().min(1).optional(),
  projectId: z.string().nullable().optional(),
  content: z.string().min(1),
});

const httpUrlSchema = z
  .url("Invalid URL")
  .max(2048)
  .refine((val) => {
    const u = new URL(val);
    return u.protocol === "http:" || u.protocol === "https:";
  }, "URL must use http(s)")
  .refine(
    (val) => !hasUrlCredentials(val),
    "URL must not contain embedded credentials or secret query parameters; use Headers or OAuth instead",
  );

const exportedMcpServerSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(200),
  url: httpUrlSchema,
  authType: z.enum(["none", "headers", "oauth"]).optional(),
  oauthClientId: z.string().nullable().optional(),
  oauthScope: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
  alwaysOn: z.boolean().optional(),
  isPublic: z.boolean().optional(),
  autoApprovedTools: z.array(z.string()).optional(),
  blockedTools: z.array(z.string()).optional(),
});

const exportedUiTemplateSchema = z.object({
  id: z.string().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(UI_TEMPLATE_NAME_MAX_LENGTH)
    .regex(
      UI_TEMPLATE_SLUG_REGEX,
      "Template name must contain only lowercase letters, numbers, and hyphens",
    ),
  description: z.string().trim().min(1).max(UI_TEMPLATE_DESCRIPTION_MAX_LENGTH),
  spec: z
    .string()
    .min(1)
    .refine((val) => {
      try {
        JSON.parse(val);
        return true;
      } catch {
        return false;
      }
    }, "UI spec must be valid JSON"),
  defaultState: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

const exportedWorkflowEdgeSchema = z.object({
  id: z.string().min(1).optional(),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  sourceHandle: z.string().min(1).optional(),
  targetHandle: z.string().min(1).optional(),
});

const exportedWorkflowSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(200),
  description: z.string().nullable().optional(),
  globalContext: z.string().nullable().optional(),
  modelRef: portableModelRefSchema.nullable().optional(),
  reasoningEffort: z.enum(REASONING_EFFORTS).nullable().optional(),
  tools: z.array(z.string()).optional(),
  skillMode: skillModeSchema.optional(),
  skillIds: z.array(z.string()).optional(),
  knowledgeBaseIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  requiresFileUpload: z.boolean().optional(),
  canvasConfig: workflowCanvasConfigSchema.optional(),
  approvalConfig: workflowApprovalConfigSchema.optional(),
  nodes: z.array(workflowNodeSchema).max(100).optional(),
  edges: z.array(exportedWorkflowEdgeSchema).max(250).optional(),
});

const exportedMessageSchema = z.object({
  id: z.string().min(1),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  parentId: z.string().nullable().optional(),
  metadata: z.string().nullable().optional(),
  createdAt: z.iso.datetime().optional(),
});

const exportedChatSchema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().min(1).max(500),
  projectId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  knowledgebaseId: z.string().nullable().optional(),
  currentLeafId: z.string().nullable().optional(),
  forkedFromChatId: z.string().nullable().optional(),
  forkGroupId: z.string().nullable().optional(),
  messages: z.array(exportedMessageSchema).max(5000).optional(),
});

/** Validates filters accepted by `exportData`. */
const exportDataFiltersSchema = z.object({
  chatIds: z.array(z.string().min(1)).max(2000).optional(),
  projectIds: z.array(z.string().min(1)).max(500).optional(),
  agentIds: z.array(z.string().min(1)).max(500).optional(),
  promptIds: z.array(z.string().min(1)).max(1000).optional(),
  skillIds: z.array(z.string().min(1)).max(500).optional(),
  workflowIds: z.array(z.string().min(1)).max(500).optional(),
  providerIds: z.array(z.string().min(1)).max(100).optional(),
  mcpServerIds: z.array(z.string().min(1)).max(200).optional(),
  uiTemplateIds: z.array(z.string().min(1)).max(500).optional(),
  memoryIds: z.array(z.string().min(1)).max(5000).optional(),
});

/** Input schema for the unified `exportData` Server Action. */
export const exportDataInputSchema = z.object({
  sections: z.array(dataTransferSectionSchema).min(1),
  filters: exportDataFiltersSchema.optional(),
});

/** Unified v1 JSON export/import envelope schema. */
export const dataExportPayloadSchema = z.object({
  format: z.literal(DATA_TRANSFER_FORMAT),
  version: z.literal("1"),
  exportedAt: z.iso.datetime(),
  settings: exportedSettingsSchema.optional(),
  providers: z.array(registryProviderSchema).max(100).optional(),
  projects: z.array(exportedProjectSchema).max(500).optional(),
  agents: z.array(exportedAgentSchema).max(500).optional(),
  prompts: z.array(exportedPromptSchema).max(1000).optional(),
  skills: z.array(exportedSkillSchema).max(500).optional(),
  memories: z.array(exportedMemorySchema).max(5000).optional(),
  mcpServers: z.array(exportedMcpServerSchema).max(200).optional(),
  uiTemplates: z.array(exportedUiTemplateSchema).max(500).optional(),
  workflows: z.array(exportedWorkflowSchema).max(500).optional(),
  chats: z.array(exportedChatSchema).max(2000).optional(),
});

/** Input schema for the unified `importData` Server Action. */
export const importDataInputSchema = z.object({
  payload: dataExportPayloadSchema,
  sections: z.array(dataTransferSectionSchema).optional(),
  conflictStrategy: conflictStrategySchema.default("skip"),
  dryRun: z.boolean().optional(),
});

export type DataTransferSection = z.infer<typeof dataTransferSectionSchema>;
export type ConflictStrategy = z.infer<typeof conflictStrategySchema>;
export type ExportDataInput = z.infer<typeof exportDataInputSchema>;
export type DataExportPayload = z.infer<typeof dataExportPayloadSchema>;
export type ImportDataInput = z.input<typeof importDataInputSchema>;
export type PortableModelRef = z.infer<typeof portableModelRefSchema>;
export type ExportedChatMessage = z.infer<typeof exportedMessageSchema>;

/** Per-section outcome counts returned by `importData`. */
export interface SectionImportCounts {
  created: number;
  updated: number;
  skipped: number;
}

/** Result summary returned by `importData` (for both dry-run preview and real execution). */
export interface ImportDataSummary {
  dryRun: boolean;
  counts: Record<DataTransferSection, SectionImportCounts>;
  warnings: string[];
}
