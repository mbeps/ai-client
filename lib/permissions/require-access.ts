import { ERROR_CODE } from "@/lib/error/error-code";
import { can } from "@/lib/permissions/can";
import { getAccess } from "@/lib/permissions/get-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { Action } from "@/types/sharing/action";
import type { ResourceAccess } from "@/types/sharing/resource-access";
import type { ResourceKind } from "@/types/sharing/resource-kind";

/**
 * The single authorization gate for actions and routes.
 * No access is `NOT_FOUND` (no existence leak); insufficient role is `FORBIDDEN`.
 */
export async function requireAccess(
  userId: string,
  kind: ResourceKind,
  id: string,
  action: Action,
): Promise<Result<ResourceAccess, CommonError>> {
  const access = await getAccess(userId, kind, id);
  if (!access)
    return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
  if (!can(access.role, kind, action)) {
    return fail({ code: ERROR_CODE.FORBIDDEN, message: "Forbidden" });
  }
  return ok(access);
}
