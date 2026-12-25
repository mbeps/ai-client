import { z } from "zod";
import { ARTIFACT_TYPES } from "@/config/artifacts";
import { ROLES } from "@/config/permissions";
import { PROMPTS } from "@/config/prompts";
import { tryParseJson } from "@/lib/app-tools/normalise-tool-input";
import {
  agentIdOrBuiltInField,
  subagentTargetIdField,
} from "@/schemas/agent/agent";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";
import { dateField, idField, modelIdField } from "@/schemas/shared-fields";

/**
 * Maximum allowed serialized metadata length (1 MB) for chat messages.
 */
export const MAX_MESSAGE_METADATA_LENGTH = 1_000_000;

/**
 * Validates per-chat or per-tool execution approval mode.
 */
export const approvalModeSchema = z.enum(["ask", "auto"]);

/**
 * Validates a single user decision for a pending tool approval request.
 */
export const approvalDecisionSchema = z
  .object({
    approvalId: z.string().min(1).max(100),
    approved: z.boolean(),
  })
  .strict();

/**
 * Validates a message object for persistence to the database.
 * Enforces UUID format for id and parentId, ensures content is non-empty.
 * Role enumeration constrains to valid message types (user, assistant, system).
 * Metadata stores JSON-serialized tool calls and extended-thinking tokens.
 * Use when saving individual messages in a chat conversation tree structure.
 *
 * @see {@link actions/chats/}} for message persistence actions
 * @see {@link types/message/message.ts} for Message type
 * @author Maruf Bepary
 */
export const persistMessageSchema = z
  .object({
    id: idField,
    role: z.enum(["user", "assistant", "system"]),
    content: z.string(),
    parentId: idField.nullable(),
    metadata: z.string().max(MAX_MESSAGE_METADATA_LENGTH).nullable().optional(),
  })
  .refine(
    (val) => {
      if (val.role !== "user") {
        return true;
      }
      if (val.content.trim().length > 0) {
        return true;
      }
      if (val.metadata) {
        try {
          const parsed = JSON.parse(val.metadata) as {
            hasAttachments?: unknown;
          };
          if (parsed?.hasAttachments === true) {
            return true;
          }
        } catch {
          return false;
        }
      }
      return false;
    },
    { message: "User message content cannot be empty", path: ["content"] },
  );

/**
 * Validates chat creation data from form input or API calls.
 * Title optional (1-255 chars); projectId and agentId optional IDs for binding chats to resources.
 * Null values allow chats without project or agent association (standalone chats).
 * Use when creating a new conversation thread via createChat server action.
 * Enables flexible chat organization via optional project/agent scoping.
 *
 * @see {@link actions/chats/create-chat.ts} for chat creation action
 * @author Maruf Bepary
 */
export const createChatSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  projectId: idField.nullable().optional(),
  agentId: agentIdOrBuiltInField.nullable().optional(),
});

/**
 * Validates chat title updates during rename operations.
 * Requires title to be non-empty (1-255 chars).
 * Single-field schema for efficient rename requests.
 * Use when renaming an existing chat conversation via renameChat server action.
 *
 * @see {@link actions/chats/rename-chat.ts} for rename action
 * @author Maruf Bepary
 */
export const renameChatSchema = z.object({
  title: z.string().min(1).max(255),
});

/**
 * Validates chat project reassignment data when moving a chat between projects.
 * Accepts a valid UUID for projectId or null to remove project binding.
 * Allows "unbinding" chats from projects (standalone mode) when null is provided.
 * Use when reassigning a chat to a different project or unbinding it via moveChatserver action.
 *
 * @see {@link actions/chats/move-chat.ts} for move action
 * @author Maruf Bepary
 */
export const moveChatSchema = z.object({
  projectId: idField.nullable(),
});

/**
 * Validates the full chat object for the store.
 * Includes metadata for navigation and display (projectName, agentName).
 * currentLeafId tracks the active message in the tree for branching conversations.
 * All fields required for complete chat state representation in Zustand store.
 *
 * @author Maruf Bepary
 */
export const chatSchema = z.object({
  id: idField,
  title: z.string(),
  projectId: idField.nullable().optional(),
  agentId: agentIdOrBuiltInField.nullable().optional(),
  workflowId: idField.nullable().optional(),
  knowledgebaseId: idField.nullable().optional(),
  forkedFromChatId: idField.nullable().optional(),
  forkedFromMessageId: idField.nullable().optional(),
  forkPointMessageId: idField.nullable().optional(),
  forkGroupId: idField.nullable().optional(),
  projectName: z.string().optional(),
  agentName: z.string().optional(),
  createdAt: dateField.optional(),
  updatedAt: z.date(),
  currentLeafId: idField.nullable(),
  access: z
    .object({
      role: z.enum([...ROLES, "owner"]),
      ownerId: z.string(),
      ownerName: z.string(),
    })
    .optional(),
});

/**
 * Validates input for forking a chat from a specific persisted message.
 */
export const forkChatSchema = z.object({
  chatId: idField,
  messageId: idField,
  title: z.string().trim().min(1).max(255).optional(),
});

/**
 * Validates input for duplicating an entire chat into an independent copy.
 */
export const duplicateChatSchema = z.object({
  chatId: idField,
  title: z.string().trim().min(1).max(255).optional(),
});

/**
 * Validates the payload for manually compacting a chat conversation.
 *
 * @author Maruf Bepary
 */
export const compactChatSchema = z
  .object({
    chatId: idField,
    modelId: modelIdField.optional(),
  })
  .strict();

/**
 * Validates the POST request body for the chat API endpoint.
 * The client sends only identifiers — the full message thread is loaded
 * server-side from the database (loadThreadFromDb), so no `messages` array
 * is accepted. Strict object: unknown fields (including legacy `messages`)
 * fail validation.
 */
export const chatRequestSchema = z
  .object({
    chatId: idField,
    userMessageId: idField,
    model: modelIdField.optional(),
    selectedServerIds: z.array(z.string()).max(20).optional(),
    selectedTools: z.array(z.string()).max(100).optional(),
    selectedAgentId: agentIdOrBuiltInField.optional(),
    selectedSkillIds: z.array(z.string()).max(20).optional(),
    selectedKbIds: z.array(idField).max(5).optional(),
    subagentsEnabled: z.boolean().optional(),
    subagentIds: z.array(subagentTargetIdField).max(20).optional(),
    subagentModelId: modelIdField.optional(),
    reasoningEffort: reasoningEffortSchema.optional(),
    approvalMode: approvalModeSchema.optional(),
  })
  .strict();

/**
 * Base fields for manage_artifact tool to avoid code duplication in the union schema.
 */
const manageArtifactBaseFields = {
  type: z
    .enum(ARTIFACT_TYPES)
    .describe(PROMPTS.SCHEMA.MANAGE_ARTIFACT.TYPE_DESCRIPTION),
  id: z.string().optional().describe("Unique identifier for the artifact."),
  title: z
    .string()
    .optional()
    .describe(PROMPTS.SCHEMA.MANAGE_ARTIFACT.TITLE_DESCRIPTION),
  content: z
    .string()
    .optional()
    .describe(PROMPTS.SCHEMA.MANAGE_ARTIFACT.CONTENT_DESCRIPTION),
  sheets: z
    .array(
      z.object({
        name: z.string(),
        data: z.array(z.array(z.unknown())),
        columns: z
          .array(z.object({ header: z.string(), width: z.number().optional() }))
          .optional(),
      }),
    )
    .optional()
    .describe(
      "Alternative to content for spreadsheet type. Pass sheets directly as a structured array instead of a JSON string.",
    ),
};

/**
 * Unwraps JSON strings and nested `{ [key]: ... }` wrappers from AI model tool calls,
 * allowing advertised JSON Schemas to remain flat single-object schemas.
 */
function unwrapToolWrapper(val: unknown, key: string): unknown {
  const target = tryParseJson(val);
  if (
    typeof target === "object" &&
    target !== null &&
    !Array.isArray(target) &&
    key in target &&
    typeof (target as Record<string, unknown>)[key] === "object" &&
    (target as Record<string, unknown>)[key] !== null
  ) {
    return (target as Record<string, unknown>)[key];
  }
  return target;
}

const manageArtifactBaseSchema = z.object(manageArtifactBaseFields);

/**
 * Validates parameters for the internal manage_artifact tool.
 * Uses preprocess to tolerate JSON strings and nested 'artifact' wrappers,
 * while advertising a clean single-object schema to AI models without anyOf.
 */
export const manageArtifactSchema = Object.assign(
  z.preprocess(
    (val) => unwrapToolWrapper(val, "artifact"),
    manageArtifactBaseSchema,
  ),
  { shape: manageArtifactBaseSchema.shape },
);

const searchKnowledgeBaseBaseSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(
      "Search query to find relevant information in the knowledge base. Be specific and focused.",
    ),
});

/**
 * Validates parameters for the internal search_knowledge_base tool.
 * Uses preprocess to tolerate JSON strings and nested wrappers,
 * advertising a clean single-object schema to AI models without anyOf.
 */
export const searchKnowledgeBaseSchema = Object.assign(
  z.preprocess(
    (val) => unwrapToolWrapper(val, "search_knowledge_base"),
    searchKnowledgeBaseBaseSchema,
  ),
  { shape: searchKnowledgeBaseBaseSchema.shape },
);

/**
 * Validates chat knowledge base update requests.
 * Accepts a valid UUID for chatId and a valid UUID (or null) for knowledgebaseId.
 * Null value allows disabling RAG context for the chat.
 * Use when associating or disassociating a knowledge base with a chat via updateChatKnowledgebase action.
 *
 * @see {@link actions/chats/update-chat-knowledgebase.ts} for update action
 * @author Maruf Bepary
 */
export const updateChatKnowledgebaseSchema = z.object({
  chatId: idField,
  knowledgebaseId: idField.nullable(),
});

/**
 * Validates the DELETE /api/chat/stop request body.
 * Only requires chatId to identify which chat's generation to cancel.
 *
 * @author Maruf Bepary
 */
export const stopChatRequestSchema = z.object({ chatId: idField }).strict();
