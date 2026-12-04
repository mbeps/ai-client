import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";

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
    const uniqueLowerIdx = memoryIndexes.find(
      (i) => i.config.name === "user_memory_user_id_lower_content_idx",
    );
    expect(uniqueLowerIdx?.config.unique).toBe(true);
  });
});
