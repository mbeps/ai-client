import type { JobType } from "@/types/jobs";

/**
 * Resolves job category type based on triggering event name.
 *
 * @param eventName - Target event name
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function resolveJobType(eventName?: string | null): JobType {
  switch (eventName) {
    case "chat/response.generate":
    case "chat/approval.respond":
      return "chat";
    case "workflows/execute.run":
      return "workflow";
    case "workflows/translate.execute":
      return "translation";
    case "knowledgebase/document.ingest":
      return "kb-ingest";
    case "knowledgebase/reindex":
      return "kb-reindex";
    default:
      return "other";
  }
}
