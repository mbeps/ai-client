import { NonRetriableError } from "inngest";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { readBoundedText } from "@/lib/http/read-bounded-json";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";
import { fetchWithSsrfGuard } from "@/lib/network/safe-fetch";
import { compileWorkflowTemplate } from "@/lib/workflows/compile-template";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

const DEFAULT_HTTP_TIMEOUT_MS = 15000;
const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;

/** Strips carriage return and line feed characters to prevent HTTP header injection. */
function stripCrlf(value: string): string {
  return value.replace(/[\r\n]/g, "");
}

/** Compiles template-interpolated HTTP headers with CRLF characters stripped. */
function buildCompiledHeaders(
  headers: Array<{ key: string; value: string }>,
  context: Record<string, unknown>,
  idempotencyKey: string,
): Record<string, string> {
  const result: Record<string, string> = {
    "Idempotency-Key": stripCrlf(idempotencyKey),
  };
  for (const header of headers) {
    const key = stripCrlf(header.key).trim();
    if (!key) continue;
    result[key] = stripCrlf(compileWorkflowTemplate(header.value, context));
  }
  return result;
}

/** Executes an HTTP request through the SSRF URL guard and timeout wrapper. */
async function sendGuardedHttpRequest(
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetchWithSsrfGuard(url, init, {
      stripAllHeadersOnCrossOrigin: true,
    });
  } catch (error) {
    if (error instanceof AppException) {
      if (error.message.includes("blocked/internal")) {
        throw new NonRetriableError("Blocked URL: SSRF protection");
      }
      throw new NonRetriableError(error.message);
    }
    throw error;
  }
}

/** Throws an error if the HTTP response status is not 2xx. */
async function assertHttpSuccessStatus(response: Response): Promise<void> {
  if (response.status < 400) return;
  await response.body?.cancel().catch(() => undefined);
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

/** Parses an HTTP response body as JSON when appropriate, otherwise returns text. */
async function parseHttpResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const bodyResult = await readBoundedText(response, MAX_HTTP_RESPONSE_BYTES);
  if (!bodyResult.ok) {
    throw new NonRetriableError("HTTP response exceeds 2 MB limit");
  }
  const rawText = bodyResult.text;
  if (rawText.trim() === "") return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return rawText;
  try {
    return JSON.parse(rawText);
  } catch {
    return rawText;
  }
}

/**
 * Executes an outbound HTTP Request node with template compilation, post-compilation SSRF checks,
 * dry-run protection for mutating verbs, and retriable vs non-retriable HTTP error classification.
 */
export async function executeHttpRequestNode(params: {
  runId: string;
  nodeId: string;
  stepIdPrefix?: string;
  data: HttpRequestNodeData;
  context: Record<string, unknown>;
  dryRun: boolean;
  abortSignal?: AbortSignal;
}): Promise<{
  status: number;
  statusText: string;
  data: unknown;
  summary: string;
}> {
  const {
    runId,
    nodeId,
    stepIdPrefix = "",
    data,
    context,
    dryRun,
    abortSignal,
  } = params;
  const compiledUrl = compileWorkflowTemplate(data.url, context);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(compiledUrl);
  } catch {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid HTTP request URL: must be a valid http(s) URL",
    });
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid HTTP request URL: must be a valid http(s) URL",
    });
  }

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
    `${stepIdPrefix}${runId}:${nodeId}`,
  );
  const compiledBody =
    data.method !== "GET" && data.body
      ? compileWorkflowTemplate(data.body, context)
      : undefined;

  const timeoutSignal = AbortSignal.timeout(
    data.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS,
  );
  const response = await sendGuardedHttpRequest(compiledUrl, {
    method: data.method ?? "GET",
    headers,
    body: compiledBody,
    signal: abortSignal
      ? AbortSignal.any([abortSignal, timeoutSignal])
      : timeoutSignal,
  });

  await assertHttpSuccessStatus(response);
  const parsedData = await parseHttpResponseBody(response);

  return {
    status: response.status,
    statusText: response.statusText,
    data: parsedData,
    summary: `${data.method} ${compiledUrl} -> ${response.status}`,
  };
}
