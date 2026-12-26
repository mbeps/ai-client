import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  mcpOAuthCredential,
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import {
  workflow,
  workflowEdge,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";

describe("Phase 3 Drizzle Schema Invariants", () => {
  it("sets ai_model.context_window default to 128000 (DB-03)", () => {
    expect(aiModel.contextWindow.default).toBe(128000);
  });

  it("defines ON DELETE SET NULL foreign keys on chat and project (DB-08)", () => {
    const chatFks = getTableConfig(chat).foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      foreignTable: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(chatFks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          columns: ["project_id"],
          foreignTable: "project",
          onDelete: "set null",
        }),
        expect.objectContaining({
          columns: ["knowledgebase_id"],
          foreignTable: "knowledgebase",
          onDelete: "set null",
        }),
      ]),
    );

    const projectFks = getTableConfig(project).foreignKeys.map((fk) => ({
      columns: fk.reference().columns.map((c) => c.name),
      foreignTable: getTableConfig(fk.reference().foreignTable).name,
      onDelete: fk.onDelete,
    }));
    expect(projectFks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          columns: ["knowledgebase_id"],
          foreignTable: "knowledgebase",
          onDelete: "set null",
        }),
      ]),
    );
  });

  it("drops duplicate user_settings_user_id_idx and defines composite & expression indexes (DB-16)", () => {
    const userSettingsIndexes = getTableConfig(userSettings).indexes.map(
      (i) => i.config.name,
    );
    expect(userSettingsIndexes).not.toContain("user_settings_user_id_idx");

    const chatIndexes = getTableConfig(chat).indexes.map((i) => i.config.name);
    expect(chatIndexes).toContain("chat_user_id_workflow_id_updated_at_idx");

    const messageIndexes = getTableConfig(message).indexes.map(
      (i) => i.config.name,
    );
    expect(messageIndexes).not.toContain("message_chat_id_idx");
    expect(messageIndexes).toContain("message_chat_id_created_at_idx");

    const kbDocIndexes = getTableConfig(kbDocument).indexes.map(
      (i) => i.config.name,
    );
    expect(kbDocIndexes).toContain("kb_document_kb_id_status_idx");

    const wfRunIndexes = getTableConfig(workflowRun).indexes.map(
      (i) => i.config.name,
    );
    expect(wfRunIndexes).toContain(
      "workflow_run_workflow_id_user_id_created_at_idx",
    );

    const memoryIndexes = getTableConfig(userMemory).indexes;
    const memoryIndexNames = memoryIndexes.map((i) => i.config.name);
    expect(memoryIndexNames).toContain("user_memory_user_id_updated_at_idx");
    expect(memoryIndexNames).toContain("user_memory_project_id_updated_at_idx");
    const globalUniqueIdx = memoryIndexes.find(
      (i) => i.config.name === "user_memory_user_global_lower_content_idx",
    );
    const projectUniqueIdx = memoryIndexes.find(
      (i) => i.config.name === "user_memory_user_project_lower_content_idx",
    );
    expect(globalUniqueIdx?.config.unique).toBe(true);
    expect(projectUniqueIdx?.config.unique).toBe(true);
  });

  describe("Wave 1B Bundled Migration Invariants (C1-15, C1-16, C1-17, C1-19, C1-20)", () => {
    const indexNames = (table: Parameters<typeof getTableConfig>[0]) =>
      getTableConfig(table).indexes.map((i) => i.config.name);

    const checkNames = (table: Parameters<typeof getTableConfig>[0]) =>
      getTableConfig(table).checks.map((c) => c.name);

    it("drops all 10 redundant leftmost-prefix B-tree indexes (C1-15)", () => {
      expect(indexNames(aiProvider)).not.toContain("ai_provider_user_id_idx");
      expect(indexNames(chat)).not.toContain("chat_user_id_idx");
      expect(indexNames(kbDocument)).not.toContain("kb_document_kb_id_idx");
      expect(indexNames(skill)).not.toContain("skill_user_id_idx");
      expect(indexNames(userMcpServerInstall)).not.toContain(
        "user_mcp_server_install_user_id_idx",
      );
      expect(indexNames(userMemory)).not.toContain("user_memory_user_id_idx");
      expect(indexNames(workflowRun)).not.toContain(
        "workflow_run_workflow_id_idx",
      );
      expect(indexNames(workflowTranslation)).not.toContain(
        "workflow_translation_user_id_idx",
      );
      expect(indexNames(aiModel)).not.toContain("ai_model_user_id_idx");
      expect(indexNames(aiModel)).not.toContain("ai_model_provider_id_idx");
    });

    it("adds missing FK and query-path indexes (C1-16)", () => {
      expect(indexNames(chat)).toEqual(
        expect.arrayContaining([
          "chat_project_id_idx",
          "chat_knowledgebase_id_idx",
          "chat_agent_id_idx",
        ]),
      );
      expect(indexNames(kbDocument)).toContain("kb_document_user_id_idx");
      expect(indexNames(mcpOAuthCredential)).toContain(
        "mcp_oauth_credential_server_id_idx",
      );
      expect(indexNames(project)).toContain("project_knowledgebase_id_idx");
      expect(indexNames(knowledgebase)).toContain(
        "knowledgebase_metadata_model_id_idx",
      );
      expect(indexNames(workflowEdge)).toContain(
        "workflow_edge_source_target_idx",
      );
      expect(indexNames(userSettings)).toEqual(
        expect.arrayContaining([
          "user_settings_default_chat_model_id_idx",
          "user_settings_default_embedding_model_id_idx",
          "user_settings_default_kb_model_id_idx",
        ]),
      );
    });

    it("defines 10 stable enum CHECKs, 7 numeric/graph bounds, and composite unique edge index (C1-17)", () => {
      expect(checkNames(message)).toContain("message_role_check");
      expect(checkNames(agent)).toEqual(
        expect.arrayContaining([
          "agent_skill_mode_check",
          "agent_prompt_mode_check",
        ]),
      );
      expect(checkNames(project)).toEqual(
        expect.arrayContaining([
          "project_skill_mode_check",
          "project_prompt_mode_check",
        ]),
      );
      expect(checkNames(workflow)).toContain("workflow_skill_mode_check");
      expect(checkNames(mcpServer)).toContain("mcp_server_auth_type_check");
      expect(checkNames(workflowRun)).toEqual(
        expect.arrayContaining([
          "workflow_run_trigger_type_check",
          "workflow_run_status_check",
        ]),
      );
      expect(checkNames(workflowTranslation)).toContain(
        "workflow_translation_status_check",
      );

      expect(checkNames(aiModel)).toEqual(
        expect.arrayContaining([
          "ai_model_context_window_check",
          "ai_model_embedding_dimensions_check",
        ]),
      );
      expect(checkNames(attachment)).toContain("attachment_size_check");
      expect(checkNames(kbDocument)).toEqual(
        expect.arrayContaining([
          "kb_document_size_check",
          "kb_document_chunk_count_check",
          "kb_document_token_count_check",
        ]),
      );
      expect(checkNames(subagentScratchpad)).toContain(
        "subagent_scratchpad_version_check",
      );
      expect(checkNames(workflowEdge)).toContain(
        "workflow_edge_no_self_loop_check",
      );

      const uniqueEdgeIdx = getTableConfig(workflowEdge).indexes.find(
        (i) => i.config.name === "workflow_edge_unique_tuple_idx",
      );
      expect(uniqueEdgeIdx?.config.unique).toBe(true);
    });

    it("drops unused agent.avatar and workflow_translation.attachment_{name,type} columns (C1-19)", () => {
      expect("avatar" in agent).toBe(false);
      expect("attachmentName" in workflowTranslation).toBe(false);
      expect("attachmentType" in workflowTranslation).toBe(false);
    });

    it("sets attachment.workflow_run_id FK to ON DELETE CASCADE (C1-20)", () => {
      const attFks = getTableConfig(attachment).foreignKeys.map((fk) => ({
        columns: fk.reference().columns.map((c) => c.name),
        foreignTable: getTableConfig(fk.reference().foreignTable).name,
        onDelete: fk.onDelete,
      }));
      expect(attFks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            columns: ["workflow_run_id"],
            foreignTable: "workflow_run",
            onDelete: "cascade",
          }),
        ]),
      );
    });

    it("applies Phase 7 REF-21 index hygiene on message and workflow_edge", () => {
      const msgIndexes = getTableConfig(message).indexes;
      const authorIdx = msgIndexes.find(
        (i) => i.config.name === "message_author_user_id_idx",
      );
      expect(authorIdx).toBeDefined();
      expect(authorIdx?.config.where).toBeDefined();

      expect(indexNames(workflowEdge)).toContain(
        "workflow_edge_target_node_id_idx",
      );
      expect(indexNames(workflowEdge)).not.toContain(
        "workflow_edge_workflow_id_idx",
      );
    });
  });
});
