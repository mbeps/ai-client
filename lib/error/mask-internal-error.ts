import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "error"]);

/** Correlates a failure without logging potentially credential-bearing exception text. */
export function maskInternalError(operation: string) {
  const ref = crypto.randomUUID().slice(0, 8);
  log.error("Internal failure in {operation} (ref: {ref})", { operation, ref });
  return {
    code: ERROR_CODE.INTERNAL,
    message: `Something went wrong. (Ref: ${ref})`,
    ref,
  };
}
