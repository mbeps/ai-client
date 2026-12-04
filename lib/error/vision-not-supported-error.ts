import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when attempting to use vision/image analysis with a model that does not support it.
 * Thrown when attachments with images are sent to a non-vision model.
 *
 * @author Maruf Bepary
 */
export class VisionNotSupportedError extends Error {
  readonly code = ERROR_CODE.VISION_NOT_SUPPORTED;

  constructor(
    message = "The selected model does not support vision/image analysis.",
  ) {
    super(message);
    this.name = "VisionNotSupportedError";
  }
}
