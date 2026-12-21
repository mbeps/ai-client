import { INTERNAL_TOOL_NAMES } from "@/config/tool-approval";
import { checkVisionSupport } from "@/lib/chat/vision-guard";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";

/**
 * Validates that model capabilities satisfy user and tool requirements.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function validateModelCapabilities(params: {
  isToolCallingModel: boolean;
  hasExternalMcpTools: boolean;
  selectedTools?: string[];
  thread: Parameters<typeof checkVisionSupport>[0];
  capVision?: boolean;
}): void {
  const {
    isToolCallingModel,
    hasExternalMcpTools,
    selectedTools,
    thread,
    capVision,
  } = params;

  const requestedExternalMcp =
    hasExternalMcpTools ||
    Boolean(
      selectedTools?.some(
        (id: string) =>
          !id.startsWith("internal:tool:") && !INTERNAL_TOOL_NAMES.has(id),
      ),
    );

  if (!isToolCallingModel && requestedExternalMcp) {
    throw new ToolsNotSupportedError();
  }

  if (!checkVisionSupport(thread, Boolean(capVision))) {
    throw new VisionNotSupportedError();
  }
}
