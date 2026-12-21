import { ROUTES } from "@/config/routes";
import type { JobType } from "@/types/jobs";

const ENTITY_ID_KEYS = [
  "chatId",
  "runId",
  "translationId",
  "documentId",
  "kbId",
] as const;

/**
 * Extracts payload entity id.
 *
 * @param payloadData - Target payload data
 * @returns The resolved result
 * @author Maruf Bepary
 */
function extractPayloadEntityId(
  payloadData?: Record<string, unknown>,
): string | undefined {
  if (!payloadData) return undefined;
  for (const key of ENTITY_ID_KEYS) {
    if (payloadData[key]) {
      return String(payloadData[key]);
    }
  }
  return undefined;
}

/**
 * Resolves transform url.
 *
 * @param payloadData - Target payload data
 * @param entityId - Target entity id
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveWorkflowUrl(
  payloadData?: Record<string, unknown>,
  entityId?: string,
): string {
  if (payloadData?.workflowId && entityId) {
    return ROUTES.WORKFLOWS.AUTOMATIONS.runs(
      String(payloadData.workflowId),
      entityId,
    );
  }
  if (entityId) {
    return `${ROUTES.WORKFLOWS.AUTOMATIONS.path}?runId=${entityId}`;
  }
  return ROUTES.WORKFLOWS.AUTOMATIONS.path;
}

/**
 * Represents metadata result.
 *
 * @author Maruf Bepary
 */
type MetadataResult = {
  title: string;
  subtitle?: string;
  url?: string;
};

/**
 * Represents metadata builder.
 *
 * @author Maruf Bepary
 */
type MetadataBuilder = (
  payloadData: Record<string, unknown> | undefined,
  entityId: string | undefined,
  fallbackTitle: string,
) => MetadataResult;

const JOB_METADATA_BUILDERS: Record<JobType, MetadataBuilder> = {
  chat: (payloadData, entityId) => ({
    title: "Chat Response",
    subtitle: payloadData?.model ? `Model: ${payloadData.model}` : undefined,
    url: entityId ? ROUTES.CHATS.detail(entityId) : undefined,
  }),
  workflow: (payloadData, entityId) => ({
    title: "DAG Workflow",
    subtitle: payloadData?.workflowName
      ? String(payloadData.workflowName)
      : undefined,
    url: resolveWorkflowUrl(payloadData, entityId),
  }),
  translation: (payloadData) => ({
    title: "Document Translation",
    subtitle:
      payloadData?.sourceLanguage && payloadData?.targetLanguage
        ? `${payloadData.sourceLanguage} → ${payloadData.targetLanguage}`
        : undefined,
    url: ROUTES.WORKFLOWS.TRANSLATION.path,
  }),
  "kb-ingest": (payloadData, entityId) => ({
    title: "Document Ingestion",
    subtitle: payloadData?.documentName
      ? String(payloadData.documentName)
      : entityId
        ? `Document ${entityId}`
        : undefined,
    url: ROUTES.KNOWLEDGEBASES.path,
  }),
  "kb-reindex": (payloadData, entityId) => ({
    title: "Knowledge Base Reindex",
    subtitle: payloadData?.kbTitle
      ? String(payloadData.kbTitle)
      : entityId
        ? `KB ${entityId}`
        : undefined,
    url: entityId
      ? ROUTES.KNOWLEDGEBASES.detail(entityId)
      : ROUTES.KNOWLEDGEBASES.path,
  }),
  other: (_payloadData, _entityId, fallbackTitle) => ({
    title: fallbackTitle,
  }),
};

/**
 * Resolves job metadata.
 *
 * @param jobType - Target job type
 * @param eventName - Target event name
 * @param functionName - Target function name
 * @param payloadData - Target payload data
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function resolveJobMetadata(
  jobType: JobType,
  eventName: string,
  functionName: string,
  payloadData?: Record<string, unknown>,
): {
  title: string;
  subtitle?: string;
  entityId?: string;
  url?: string;
} {
  const entityId = extractPayloadEntityId(payloadData);
  const fallbackTitle = functionName || eventName || "Background Job";
  const builder = JOB_METADATA_BUILDERS[jobType];
  const built = builder(payloadData, entityId, fallbackTitle);

  return {
    title: built.title,
    subtitle: built.subtitle,
    entityId,
    url: built.url,
  };
}
