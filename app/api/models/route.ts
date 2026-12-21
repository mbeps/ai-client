import { NextResponse } from "next/server";
import { listModels } from "@/actions/models/list-models";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Serves the authenticated user's AI models over a parallel HTTP GET endpoint
 * so initial model loading is not queued behind Next.js's sequential Server
 * Action FIFO queue. Reuses `listModels` for auth, validation, and querying.
 *
 * @author Maruf Bepary
 */
export async function GET(): Promise<NextResponse> {
  const res = await listModels({});
  if (!res.ok) {
    const status = res.error.code === ERROR_CODE.UNAUTHORIZED ? 401 : 500;
    return NextResponse.json(
      { error: res.error.message, code: res.error.code },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(res.value, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
