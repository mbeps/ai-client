import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { readRequestSession } from "@/lib/auth/read-request-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { listModelsForUser } from "@/lib/providers/list-models-for-user";
import {
  isUserStorageFull,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";

const headers = { "Cache-Control": "no-store" };

function failure(
  status: number,
  error: {
    code: string;
    message: string;
    ref?: string;
  },
) {
  return NextResponse.json(
    { error: error.message, code: error.code, ref: error.ref },
    { status, headers },
  );
}

/** Loads the registry without queuing behind Server Actions. */
export async function GET(): Promise<NextResponse> {
  const session = await readRequestSession();
  if (!session.ok) {
    return failure(
      session.error.code === ERROR_CODE.UNAUTHORIZED ? 401 : 500,
      session.error,
    );
  }
  const userId = session.value.user.id;
  try {
    if (await isUserStorageFull(userId)) {
      return failure(507, {
        code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
        message: STORAGE_LIMIT_MESSAGE,
      });
    }
  } catch (error) {
    unstable_rethrow(error);
    return failure(500, maskInternalError("check model listing quota"));
  }

  const result = await listModelsForUser(userId);
  if (result.ok) return NextResponse.json(result.value, { headers });
  const code = result.error.code;
  switch (code) {
    case ERROR_CODE.INVALID_INPUT:
      return failure(400, result.error);
    case ERROR_CODE.INTERNAL:
      return failure(500, result.error);
    default:
      code satisfies never;
      throw new Error("Unhandled model listing failure");
  }
}
