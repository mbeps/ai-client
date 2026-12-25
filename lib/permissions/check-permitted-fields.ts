import { EDITOR_FIELDS } from "@/config/permissions";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { Role } from "@/types/sharing/role";

/**
 * Validates an update payload against the caller's field allowlist.
 * Owners may write anything. Editors may write only `EDITOR_FIELDS[kind]`.
 * Any other role has an empty allowlist. A disallowed key rejects the whole payload
 * (never silently dropped) so the UI cannot mislead.
 *
 * @returns The untouched payload, or `FORBIDDEN` naming the rejected fields.
 */
export function checkPermittedFields<T extends Record<string, unknown>>(
  kind: ResourceKind,
  role: Role,
  data: T,
): Result<T, CommonError> {
  if (role === "owner") return ok(data);

  const allowed: readonly string[] =
    role === "editor" ? EDITOR_FIELDS[kind] : [];
  const rejected = Object.entries(data)
    .filter(([key, value]) => value !== undefined && !allowed.includes(key))
    .map(([key]) => key);
  if (rejected.length > 0) {
    return fail({
      code: ERROR_CODE.FORBIDDEN,
      message: `Forbidden Fields: ${rejected.join(", ")}`,
    });
  }
  return ok(data);
}
