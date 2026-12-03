import { NonRetriableError } from "inngest";
import { AppException } from "@/lib/error/app-exception";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { fetchWithSsrfGuard } from "@/lib/network/safe-fetch";
import { compileWorkflowTemplate } from "@/lib/workflows/compile-template";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

const DEFAULT_HTTP_TIMEOUT_MS = 15000;

function buildCompiledHeaders(
  headers: Array<{ key: string; value: string }>,
  context: Record<string, unknown>,
  idempotencyKey: string,
): Record<string, string> {
  const result: Record<string, string> = {
    "Idempotency-Key": idempotencyKey,
  };
  for (const header of headers) {
    const key = header.key.trim();
    if (!key) continue;
    result[key] = compileWorkflowTemplate(header.value, context);
  }
  return result;
}

/**
 * Executes an outbound HTTP Request node with template compilation, post-compilation SSRF checks,
 * dry-run protection for mutating verbs, and retriable vs non-retriable HTTP error classification.
 */
export async function executeHttpRequestNode(params: {
  runId: string;
  nodeId: string;
  data: HttpRequestNodeData;
  context: Record<string, unknown>;
  dryRun: boolean;
}): Promise<{
  status: number;
  statusText: string;
  data: unknown;
  summary: string;
}> {
  const { runId, nodeId, data, context, dryRun } = params;
  const compiledUrl = compileWorkflowTemplate(data.url, context);

  if (dryRun && data.method !== "GET") {
    if (await isBlockedUrl(compiledUrl)) {
      throw new NonRetriableError("Blocked URL: SSRF protection");
    }
    return {
      status: 200,
      statusText: "DRY_RUN",
      data: { dryRun: true, method: data.method, url: compiledUrl },
      summary: `Dry run: skipped mutating ${data.method} request`,
    };
  }

  const headers = buildCompiledHeaders(
    data.headers,
    context,
    `${runId}:${nodeId}`,
  );
  const compiledBody =
    data.method !== "GET" && data.body
      ? compileWorkflowTemplate(data.body, context)
      : undefined;

  let response: Response;
  try {
    response = await fetchWithSsrfGuard(
      compiledUrl,
      {
        method: data.method ?? "GET",
        headers,
        body: compiledBody,
        signal: AbortSignal.timeout(data.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS),
      },
      { stripAllHeadersOnCrossOrigin: true },
    );
  } catch (error) {
    if (error instanceof AppException) {
      if (error.message.includes("blocked/internal")) {
        throw new NonRetriableError("Blocked URL: SSRF protection");
      }
      throw new NonRetriableError(error.message);
    }
    throw error;
  }

  if (response.status >= 400) {
    const isRetriable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    const message = `HTTP ${response.status} ${response.statusText}`.trim();
    if (isRetriable) {
      throw new Error(message);
    }
    throw new NonRetriableError(message);
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsedData: unknown = null;
  if (response.status !== 204 && response.status !== 205) {
    const rawText = await response.text();
    if (rawText.trim() !== "") {
      parsedData = contentType.includes("application/json")
        ? JSON.parse(rawText)
        : rawText;
    }
  }

  return {
    status: response.status,
    statusText: response.statusText,
    data: parsedData,
    summary: `${data.method} ${compiledUrl} -> ${response.status}`,
  };
}
