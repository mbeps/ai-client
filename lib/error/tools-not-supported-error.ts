import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when attempting to call tools/functions with a model that does not support them.
 * Thrown when MCP tools or function calling is attempted with incompatible models.
 *
 * @author Maruf Bepary
 */
export class ToolsNotSupportedError extends Error {
  readonly code = ERROR_CODE.TOOLS_NOT_SUPPORTED;

  constructor(message = "The selected model does not support tool calling.") {
    super(message);
    this.name = "ToolsNotSupportedError";
  }
}
