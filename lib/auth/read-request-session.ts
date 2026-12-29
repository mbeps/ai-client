import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { auth } from "@/lib/auth/auth";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";

/** Distinguishes a missing session from a session backend outage. */
export async function readRequestSession() {
  const requestHeaders = await headers();
  let session: Awaited<ReturnType<typeof auth.api.getSession>>;
  try {
    session = await auth.api.getSession({ headers: requestHeaders });
  } catch (error) {
    unstable_rethrow(error);
    return fail(maskInternalError("read request session"));
  }
  if (!session) {
    return fail({ code: ERROR_CODE.UNAUTHORIZED, message: "Unauthorized" });
  }
  return ok(session);
}
