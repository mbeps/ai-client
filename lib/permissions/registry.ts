import { agent } from "@/drizzle/schemas/agent-schema";
import { chat } from "@/drizzle/schemas/chat-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import {
  agentShare,
  chatShare,
  knowledgebaseShare,
  projectShare,
  promptShare,
  skillShare,
  workflowShare,
} from "@/drizzle/schemas/share-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { ShareRegistryEntry } from "@/types/sharing/share-registry-entry";

/** The only place resource tables are wired to their grant tables. */
export const SHARE_REGISTRY: Record<ResourceKind, ShareRegistryEntry> = {
  chat: { table: chat, shareTable: chatShare },
  project: { table: project, shareTable: projectShare },
  agent: { table: agent, shareTable: agentShare },
  knowledgebase: { table: knowledgebase, shareTable: knowledgebaseShare },
  workflow: { table: workflow, shareTable: workflowShare },
  prompt: { table: prompt, shareTable: promptShare },
  skill: { table: skill, shareTable: skillShare },
};
