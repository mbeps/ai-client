import type { DeleteChatFileResult } from "@/types/actions/chats/delete-chat-file";
import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";
import type { Agent } from "@/types/agent/agent";
import type { Attachment } from "@/types/attachment/attachment";
import type { AttachmentRow } from "@/types/attachment/attachment-row";
import type { AddMessageParams } from "@/types/chat/add-message-params";
import type { Chat } from "@/types/chat/chat";
import type { ChatRow } from "@/types/chat/chat-row";
import type { CommonError } from "@/types/error/common-error";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Memory } from "@/types/memory/memory";
import type { MessageRow } from "@/types/message/message-row";
import type { Project } from "@/types/project/project";
import type { Prompt } from "@/types/prompt/prompt";
import type { Result } from "@/types/result";
import type { Skill } from "@/types/skill/skill";
import type { UserSettingsRow } from "@/types/user/user-settings-row";
import type { WorkflowItem } from "@/types/workflows/workflow";

/**
 * Global application state shape for the Zustand store.
 * Single source of truth for all entities: projects, assistants, prompts, knowledge bases,
 * chats, MCP servers, and transform agents. Separates optimistic in-memory mutations from
 * database persistence via dedicated "Db" suffixed actions. Chat data is persisted
 * asynchronously via server actions to prevent UI blocking.
 *
 * State structure enables efficient filtering, searching, and relationship traversal
 * without N+1 queries. MCP prompts are ephemeral (cleared on store reset) and discovered
 * on-demand from active servers.
 *
 * @see lib/store/ for store actions and selectors
 * @author Maruf Bepary
 */
export type AppState = {
  // ---- Entity Collections ----

  /**
   * All projects in the workspace.
   * Shared containers for related chats. Empty array until loadProjects is called.
   */
  projects: Project[];

  /**
   * All unified AI Agents (built-in + custom).
   */
  agents: Agent[];

  /**
   * All quick-insert prompts (slash-commands).
   * Power-user snippets for efficient input and common tasks.
   */
  prompts: Prompt[];

  /**
   * All user-defined Agent Skills.
   * Modular packages of procedural knowledge and instructions adhering to Open Agent Skills format.
   */
  skills: Skill[];

  /**
   * All accessible knowledge bases with document counts and storage totals.
   */
  knowledgebases: KnowledgebaseWithCount[];

  /**
   * All saved memories for the authenticated user.
   */
  memories: Memory[];

  /**
   * Application-wide user settings.
   * Contains default models, global system prompt, and user preferences. One per user.
   */
  userSettings: UserSettingsRow | null;

  /**
   * All chats keyed by their ID.
   * Conversation threads with branching message trees. Maps chatId -> Chat object.
   */
  chats: Record<string, Chat>;

  /**
   * All configured MCP servers.
   * Tool providers that extend AI capabilities with external services and integrations.
   */
  mcpServers: McpServer[];

  /**
   * All publicly shared MCP servers from the community.
   * Read-only variants with credentials stripped. Available for installation.
   */
  publicMcpServers: PublicMcpServer[];

  /**
   * All visual DAG workflows configured by the user.
   */
  workflows: WorkflowItem[];

  /**
   * All discovered MCP prompts (ephemeral).
   * Dynamically loaded from active servers; not persisted across store resets.
   * Populated by loadMcpPrompts action.
   */
  mcpPrompts: DiscoveredPrompt[];

  /**
   * Error message from the most recent entity load failure, or null.
   * Shared across all entity loaders; cleared on next successful load or reset.
   */
  loadError: string | null;

  // ---- Workflow Actions ----

  /**
   * Loads all visual DAG workflows for the current user from the server.
   */
  loadWorkflows: () => Promise<boolean>;

  /**
   * Triggers discovery of prompts from all enabled MCP servers.
   * Populates mcpPrompts array with discovered prompt definitions from active servers.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadMcpPrompts: () => Promise<boolean>;

  // ---- Chat Message Actions ----

  /**
   * Adds a new message to a chat conversation.
   * Optimistic update: adds to store immediately, persists to database asynchronously.
   * Uses parentId to enable tree structure for branching conversations.
   *
   * @param chatId - ID of the chat to add message to
   * @param input - Message fields (role, content, parentId and optional id,
   * metadata, attachments, reasoning)
   */
  addMessage: (chatId: string, input: AddMessageParams) => void;

  /**
   * Deletes a message from local store only.
   * Does not persist to database. Use deleteMessageDb for full deletion.
   *
   * @param chatId - ID of the chat containing the message
   * @param messageId - ID of the message to delete
   */
  deleteMessage: (chatId: string, messageId: string) => void;

  /**
   * Deletes a message from both local store and database.
   * Async operation that cascades to remove all child messages in the tree.
   *
   * @param chatId - ID of the chat containing the message
   * @param messageId - ID of the message to delete
   * @returns Promise resolving when deletion completes on server
   */
  deleteMessageDb: (chatId: string, messageId: string) => Promise<void>;

  /**
   * Deletes an attachment or external asset reference from a chat message.
   * Updates store optimistically and rolls back only the target chat on failure.
   */
  deleteChatFileDb: (
    chatId: string,
    target: {
      messageId: string;
      attachmentId?: string;
      url?: string;
    },
  ) => Promise<Result<DeleteChatFileResult, CommonError> | undefined>;

  /**
   * Sets the current leaf message (active branch endpoint) in the message tree.
   * Determines which message thread continues when user replies.
   * Persists the selection to the database for conversation continuity across sessions.
   *
   * @param chatId - ID of the chat to update
   * @param leafId - ID of the message to set as current leaf
   * @returns Promise resolving when update completes on server
   */
  setCurrentLeafDb: (
    chatId: string,
    leafId: string,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  /**
   * Updates attachments for a specific message (local store only).
   * Used when processing or extracting content from uploaded files.
   * Does not persist to database.
   *
   * @param chatId - ID of the chat containing the message
   * @param messageId - ID of the message to update
   * @param attachments - New attachment array to replace existing attachments
   */
  updateMessageAttachments: (
    chatId: string,
    messageId: string,
    attachments: Attachment[],
  ) => void;

  /**
   * Updates message metadata (tool calls, reasoning tokens) in store and database.
   * Metadata is JSON-serialized before storage. Persists immediately to server.
   *
   * @param chatId - ID of the chat containing the message
   * @param messageId - ID of the message to update
   * @param metadata - JSON-serialized metadata or null to clear
   * @returns Promise resolving when update completes on server
   */
  updateMessageMetadataDb: (
    chatId: string,
    messageId: string,
    metadata: string | null,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  // ---- Chat Persistence Actions ----

  /**
   * Renames a chat in both local store and database.
   * Immediately reflects in UI. Persists title change to server.
   *
   * @param id - ID of the chat to rename
   * @param title - New title for the chat
   * @returns Promise resolving when rename completes on server
   */
  renameChatDb: (
    id: string,
    title: string,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  /**
   * Moves a chat to a different project or unbinds it from all projects.
   * Persists the change to the database for consistent organization.
   *
   * @param id - ID of the chat to move
   * @param projectId - Target project ID, or null to unbind from projects
   * @returns Promise resolving when move completes on server
   */
  moveChatDb: (
    id: string,
    projectId: string | null,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  // ---- Resource Loading Actions ----

  /**
   * Loads all projects for the current user from the server.
   * Populates projects array on app startup and refresh.
   *
   * @returns Promise resolving when projects are loaded
   */
  loadProjects: () => Promise<boolean>;

  /**
   * Loads all unified AI Agents (custom + built-in) for the current user from the server.
   * Populates agents array on app startup.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadAgents: () => Promise<boolean>;

  /**
   * Removes an agent from the in-memory store and unbinds its ID from
   * parent agents, projects, and chats.
   *
   * @param agentId - ID of the deleted agent
   */
  deleteAgent: (agentId: string) => void;

  /**
   * Loads all quick-insert prompts for the current user from the server.
   * Populates prompts array for command palette and snippet insertion.
   *
   * @returns Promise resolving when prompts are loaded
   */
  loadPrompts: () => Promise<boolean>;

  /**
   * Loads all Agent Skills for the current user from the server.
   * Populates skills array for skill catalog, mention commands, and management.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadSkills: () => Promise<boolean>;

  /**
   * Loads all accessible knowledge bases (with counts) into the store.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadKnowledgebases: () => Promise<boolean>;

  /**
   * Loads user-wide settings (global prompt, default model, preferences) from the server.
   * Initializes userSettings on app startup.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadUserSettings: () => Promise<boolean>;

  /**
   * Partially updates the in-memory user settings state.
   */
  updateUserSettingsState: (settings: Partial<UserSettingsRow>) => void;

  /**
   * Loads all MCP servers configured by the current user.
   * Populates mcpServers array with user's tool provider integrations.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadMcpServers: () => Promise<boolean>;

  /**
   * Loads all publicly shared MCP servers available to the user.
   * Populates publicMcpServers with community-curated tool providers.
   *
   * @returns Promise resolving to true on success, false on failure or stale epoch
   */
  loadPublicMcpServers: () => Promise<boolean>;

  // ---- Chat Loading & Creation Actions ----

  /**
   * Hydrates the store with chat data from database rows.
   * Combines ChatRow, MessageRow, and AttachmentRow into enriched Chat/Message types.
   * Clears existing chats before loading.
   *
   * @param rows - Array of chat rows from database
   * @param messageRows - Array of message rows associated with chats
   * @param attachmentRows - Optional array of attachment rows for messages
   */
  loadChats: (
    rows: ChatRow[],
    messageRows: MessageRow[],
    attachmentRows?: AttachmentRow[],
  ) => void;

  /**
   * Inserts or updates a single chat in the store.
   * Used when creating new chats or receiving server responses.
   * Upsert semantics: creates if not exists, overwrites if exists.
   *
   * @param chat - Chat object to insert or update
   */
  upsertChat: (chat: Chat) => void;
  upsertChats: (chats: Chat[]) => void;

  /**
   * Creates a new chat in both local store and database.
   * Returns the ID of the newly created chat for immediate navigation.
   *
   * @param title - Optional chat title; auto-generated if not provided
   * @param projectId - Optional project to bind chat to
   * @param assistantId - Optional assistant persona for the chat
   * @returns Promise resolving with the ID of created chat
   */
  createChatDb: (
    title?: string,
    projectId?: string,
    agentId?: string,
  ) => Promise<Result<string, CommonError>>;

  /**
   * Forks a chat from a specific persisted message and adds the new chat to the store.
   */
  forkChatDb: (
    chatId: string,
    messageId: string,
    title?: string,
  ) => Promise<Result<ChatRow, CommonError>>;

  /**
   * Duplicates an entire chat into an independent copy and adds it to the store.
   */
  duplicateChatDb: (
    chatId: string,
    title?: string,
  ) => Promise<Result<ChatRow, CommonError>>;

  /**
   * Deletes a chat from both local store and database.
   * Cascades to delete all messages and attachments in the chat.
   *
   * @param chatId - ID of the chat to delete
   * @returns Promise resolving when deletion completes on server
   */
  deleteChatDb: (
    chatId: string,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  /**
   * Binds or unbinds a chat to a knowledge base for RAG context.
   * Null kbId removes the knowledge base binding. Persists to database.
   *
   * @param chatId - ID of the chat to update
   * @param kbId - Knowledge base ID to bind, or null to unbind
   * @returns Promise resolving when change completes on server
   */
  setKnowledgebaseDb: (
    chatId: string,
    kbId: string | null,
  ) => Promise<Result<unknown, CommonError> | undefined>;

  /**
   * Loads all memories for the current user.
   */
  loadMemories: () => Promise<boolean>;

  /**
   * Optimistically adds a memory to the local store.
   */
  addMemory: (memory: Memory) => void;

  /**
   * Optimistically updates a memory in the local store.
   */
  updateMemory: (memory: Memory) => void;

  /**
   * Optimistically removes multiple memories from the local store.
   */
  removeMemories: (ids: string[]) => void;

  resetEntityState: () => void;
  resetChatState: () => void;
};
