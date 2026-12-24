"use server";

import { requireSession } from "@/lib/auth/require-session";
import {
  exportAgentsSection,
  exportChatsSection,
  exportMcpServersSection,
  exportMemoriesSection,
  exportProjectsSection,
  exportPromptsSection,
  exportProvidersSection,
  exportSettingsSection,
  exportSkillsSection,
  exportUiTemplatesSection,
  exportWorkflowsSection,
} from "@/lib/data-transfer/export-sections";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import {
  DATA_TRANSFER_FORMAT,
  exportDataInputSchema,
} from "@/schemas/data-transfer/data-transfer";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type {
  DataExportPayload,
  ExportDataInput,
} from "@/types/schemas/data-transfer/data-transfer";

/**
 * Exports selected workspace data sections into the unified v1 JSON envelope.
 * Strictly scopes all queries to `session.user.id` and strips secrets (`apiKey`,
 * `headers`, `oauthClientSecret`, `webhookSecret`, and sensitive `http_request` header values).
 */
export const exportData = defineAction(
  async (
    input: ExportDataInput,
  ): Promise<Result<DataExportPayload, CommonError>> => {
    const session = await requireSession();
    const parsed = exportDataInputSchema.parse(input);
    const userId = session.user.id;
    const selected = new Set(parsed.sections);
    const f = parsed.filters;

    const payload: DataExportPayload = {
      format: DATA_TRANSFER_FORMAT,
      version: "1",
      exportedAt: new Date().toISOString(),
    };

    const runners: Record<string, () => Promise<void>> = {
      settings: async () => {
        const res = await exportSettingsSection(userId);
        if (res) payload.settings = res;
      },
      providers: async () => {
        payload.providers = await exportProvidersSection(
          userId,
          f?.providerIds,
        );
      },
      projects: async () => {
        payload.projects = await exportProjectsSection(userId, f?.projectIds);
      },
      agents: async () => {
        payload.agents = await exportAgentsSection(userId, f?.agentIds);
      },
      prompts: async () => {
        payload.prompts = await exportPromptsSection(userId, f?.promptIds);
      },
      skills: async () => {
        payload.skills = await exportSkillsSection(userId, f?.skillIds);
      },
      memories: async () => {
        payload.memories = await exportMemoriesSection(userId, f?.memoryIds);
      },
      mcpServers: async () => {
        payload.mcpServers = await exportMcpServersSection(
          userId,
          f?.mcpServerIds,
        );
      },
      uiTemplates: async () => {
        payload.uiTemplates = await exportUiTemplatesSection(
          userId,
          f?.uiTemplateIds,
        );
      },
      workflows: async () => {
        payload.workflows = await exportWorkflowsSection(
          userId,
          f?.workflowIds,
        );
      },
      chats: async () => {
        payload.chats = await exportChatsSection(userId, f?.chatIds);
      },
    };

    await Promise.all(
      Array.from(selected)
        .filter((section) => section in runners)
        .map((section) => runners[section]()),
    );

    return ok(payload);
  },
);
