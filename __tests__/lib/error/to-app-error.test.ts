import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import { APICallError } from "ai";
import { describe, expect, it } from "vitest";
import { ZodError, z } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { toAppError } from "@/lib/error/to-app-error";

describe("toAppError", () => {
  it("unwraps an AppException to its inner AppError", () => {
    const original = { code: ERROR_CODE.FORBIDDEN, message: "Forbidden access" };
    const exception = new AppException(original);
    const result = toAppError(exception);
    expect(result).toEqual(original);
  });

  it("masks untrusted lookalikes instead of forwarding their message", () => {
    const errorObj = { code: ERROR_CODE.NOT_FOUND, message: "Not Found" };
    const result = toAppError(errorObj);
    expect(result.code).toBe(ERROR_CODE.INTERNAL);
  });

  it("maps ZodError to INVALID_INPUT with issues list", () => {
    const schema = z.object({ email: z.string().email() });
    const parseResult = schema.safeParse({ email: "not-an-email" });
    if (!parseResult.success) {
      const appError = toAppError(parseResult.error);
      expect(appError.code).toBe(ERROR_CODE.INVALID_INPUT);
      expect(appError.issues).toBeDefined();
      expect(Array.isArray(appError.issues)).toBe(true);
    }

    const primitiveParse = z.string().safeParse(123);
    if (!primitiveParse.success) {
      const appError = toAppError(primitiveParse.error);
      expect(appError.code).toBe(ERROR_CODE.INVALID_INPUT);
      expect(appError.issues).toBeDefined();
    }

    const emptyZodError = new ZodError([]);
    expect(toAppError(emptyZodError).message).toBe("Invalid input");
  });

  it("maps Postgres unique violation (23505) to CONFLICT", () => {
    const pgError = Object.assign(new Error("duplicate key value"), {
      code: "23505",
    });
    const appError = toAppError(pgError);
    expect(appError.code).toBe(ERROR_CODE.CONFLICT);
  });

  it("maps Postgres unique violation in cause to CONFLICT", () => {
    const wrapped = new Error("drizzle error", {
      cause: { code: "23505" },
    });
    const appError = toAppError(wrapped);
    expect(appError.code).toBe(ERROR_CODE.CONFLICT);
  });

  it("maps AI SDK APICallError 429 to RATE_LIMIT", () => {
    const apiError = new APICallError({
      message: "Rate limit reached",
      url: "https://api.openai.com/v1/chat",
      requestBodyValues: {},
      statusCode: 429,
    });
    const appError = toAppError(apiError);
    expect(appError.code).toBe(ERROR_CODE.RATE_LIMIT);
  });

  it("maps AI SDK APICallError 404 to UPSTREAM_HTTP", () => {
    const apiError = new APICallError({
      message: "Not found",
      url: "https://openrouter.ai/api/v1/models",
      requestBodyValues: {},
      statusCode: 404,
    });
    const appError = toAppError(apiError);
    expect(appError.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
    expect(appError.status).toBe(404);
  });

  it("maps AI SDK APICallError 401 and 403 to INVALID_API_KEY", () => {
    const apiError401 = new APICallError({
      message: "Unauthorized",
      url: "https://api.openai.com/v1/chat",
      requestBodyValues: {},
      statusCode: 401,
    });
    expect(toAppError(apiError401).code).toBe(ERROR_CODE.INVALID_API_KEY);

    const apiError403 = new APICallError({
      message: "Forbidden",
      url: "https://api.openai.com/v1/chat",
      requestBodyValues: {},
      statusCode: 403,
    });
    expect(toAppError(apiError403).code).toBe(ERROR_CODE.INVALID_API_KEY);
  });

  it("maps provider message patterns to corresponding codes", () => {
    expect(toAppError(new Error("Rate limit reached for requests")).code).toBe(
      ERROR_CODE.RATE_LIMIT,
    );
    expect(toAppError(new Error("Incorrect API key provided")).code).toBe(
      ERROR_CODE.INVALID_API_KEY,
    );
    expect(
      toAppError(new Error("Maximum context length exceeded in prompt")).code,
    ).toBe(ERROR_CODE.CONTEXT_WINDOW_EXCEEDED);
    expect(
      toAppError(new Error("Safety content filter rejected the request")).code,
    ).toBe(ERROR_CODE.CONTENT_FILTER);
  });

  it("maps known legacy Error messages like 'Not Found' and 'Unauthorized'", () => {
    expect(toAppError(new Error("Not Found")).code).toBe(ERROR_CODE.NOT_FOUND);
    expect(toAppError(new Error("Unauthorized")).code).toBe(
      ERROR_CODE.UNAUTHORIZED,
    );
    const providerErr = Object.assign(new Error("No model"), {
      code: ERROR_CODE.PROVIDER_NOT_CONFIGURED,
    });
    expect(toAppError(providerErr).code).toBe(ERROR_CODE.INTERNAL);

    const ragEmptyErr = Object.assign(new Error("Empty extraction"), {
      code: ERROR_CODE.RAG_EXTRACTION_EMPTY,
    });
    expect(toAppError(ragEmptyErr).code).toBe(ERROR_CODE.INTERNAL);

    const kbNotReadyErr = Object.assign(new Error("KB not ready"), {
      code: ERROR_CODE.KB_NOT_READY,
    });
    expect(toAppError(kbNotReadyErr).code).toBe(ERROR_CODE.INTERNAL);
  });

  it("maps TimeoutError and AbortError", () => {
    const timeout = new Error("The operation timed out");
    timeout.name = "TimeoutError";
    const appError = toAppError(timeout);
    expect(appError.code).toBe(ERROR_CODE.UPSTREAM_HTTP);

    const abort = new Error("Operation aborted");
    abort.name = "AbortError";
    const abortAppError = toAppError(abort);
    expect(abortAppError.code).toBe(ERROR_CODE.INTERNAL);
  });

  it("maps arbitrary unknown throws to INTERNAL with a ref", () => {
    const err = new Error("Unexpected database segfault");
    const appError = toAppError(err);
    expect(appError.code).toBe(ERROR_CODE.INTERNAL);
    expect(typeof appError.ref).toBe("string");
    expect(appError.message).toContain("Something went wrong");

    const errNoStack = new Error("No stack available");
    delete (errNoStack as any).stack;
    const appErrorNoStack = toAppError(errNoStack);
    expect(appErrorNoStack.code).toBe(ERROR_CODE.INTERNAL);
  });

  it("does not leak raw Postgres or Node error codes", () => {
    const nodeErr = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
      code: "ECONNREFUSED",
    });
    expect(toAppError(nodeErr).code).toBe(ERROR_CODE.INTERNAL);

    const pgObj = { code: "42P01", message: "relation does not exist" };
    expect(toAppError(pgObj).code).toBe(ERROR_CODE.INTERNAL);
  });

  it("unwraps AI_RetryError.lastError and classifies responseBody", () => {
    const inner = new APICallError({
      message: "Bad Request",
      url: "https://api.example.com/v1/chat?api_key=secret123",
      requestBodyValues: {},
      statusCode: 400,
      responseBody: '{"error":{"message":"maximum context length exceeded"}}',
    });
    const retryErr = Object.assign(new Error("Failed after 3 attempts"), {
      name: "AI_RetryError",
      lastError: inner,
    });
    expect(toAppError(retryErr).code).toBe(ERROR_CODE.CONTEXT_WINDOW_EXCEEDED);
  });

  it("maps HTTP 402 to RATE_LIMIT and strips query strings from UPSTREAM_HTTP url", () => {
    const billingErr = new APICallError({
      message: "Payment Required",
      url: "https://api.example.com/v1/chat?token=secret",
      requestBodyValues: {},
      statusCode: 402,
    });
    expect(toAppError(billingErr).code).toBe(ERROR_CODE.RATE_LIMIT);

    const notFoundErr = new APICallError({
      message: "Not found",
      url: "https://api.example.com/v1/chat?api_key=secret",
      requestBodyValues: {},
      statusCode: 404,
    });
    const mapped = toAppError(notFoundErr);
    expect(mapped.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
    expect(mapped).not.toHaveProperty("url");
  });

  it("handles generic APICallError with arbitrary statusCode", () => {
    const apiError500 = new APICallError({
      message: "Gateway timeout",
      url: "https://api.openai.com/v1/chat",
      requestBodyValues: {},
      statusCode: 502,
    });
    const appError = toAppError(apiError500);
    expect(appError.code).toBe(ERROR_CODE.UPSTREAM_HTTP);
    expect(appError.status).toBe(502);
  });

  it("maps non-Error throws to INTERNAL with a ref", () => {
    const appError = toAppError("bare string thrown");
    expect(appError.code).toBe(ERROR_CODE.INTERNAL);
    expect(typeof appError.ref).toBe("string");
  });

  it("wires normalizeRateLimitMessage into HTTP 429 APICallError", () => {
    const rateLimitErr = new APICallError({
      message: "Rate limit",
      url: "https://openrouter.ai/api/v1/chat/completions",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: '{"error":{"message":"free-models-per-day"}}',
    });
    const appError = toAppError(rateLimitErr);
    expect(appError.code).toBe(ERROR_CODE.RATE_LIMIT);
    expect(appError.message).toContain("daily limit for free models on OpenRouter");
  });

  it("formatZodErrorIssues formats nested paths, root issues, and empty issue lists", () => {
    const schema = z.object({
      nested: z.object({ field: z.string().min(3, "Too short") }),
    });
    const parsed = schema.safeParse({ nested: { field: "a" } });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(formatZodErrorIssues(parsed.error)).toEqual([
        "nested.field: Too short",
      ]);
    }

    const rootParsed = z.string().min(2, "Root invalid").safeParse("a");
    expect(rootParsed.success).toBe(false);
    if (!rootParsed.success) {
      expect(formatZodErrorIssues(rootParsed.error)).toEqual(["Root invalid"]);
    }

    expect(formatZodErrorIssues(new ZodError([]))).toEqual([]);
  });

  it("masks INTERNAL lookalikes and cyclic retry messages", () => {
    const untrusted = {
      code: ERROR_CODE.INTERNAL,
      ref: "secret",
      message: "secret",
      callback: () => "secret",
    };
    const cyclic = { name: "AI_RetryError", lastError: untrusted };
    cyclic.lastError = Object.assign(untrusted, { name: "AI_RetryError", lastError: cyclic });
    for (const error of [untrusted, cyclic]) {
      const result = toAppError(error);
      expect(result).toMatchObject({ code: ERROR_CODE.INTERNAL, ref: expect.stringMatching(/^[0-9a-f]{8}$/) });
      expect(JSON.stringify(result)).not.toContain("secret");
    }
  });

  it("forwards RateLimitError.retryAfter to retryAfterSeconds and omits when undefined", () => {
    const withRetry = new RateLimitError("Slow down", 42);
    expect(toAppError(withRetry)).toEqual({
      code: ERROR_CODE.RATE_LIMIT,
      message: "Slow down",
      retryAfterSeconds: 42,
    });

    const withoutRetry = new RateLimitError("Slow down");
    const mapped = toAppError(withoutRetry);
    expect(mapped).toEqual({
      code: ERROR_CODE.RATE_LIMIT,
      message: "Slow down",
    });
    expect("retryAfterSeconds" in mapped).toBe(false);
  });

  it("masks Error with code INTERNAL behind ref instead of leaking raw message", () => {
    const internalErr = Object.assign(new Error("Secret DB connection string"), {
      code: ERROR_CODE.INTERNAL,
    });
    const mapped = toAppError(internalErr);
    expect(mapped.code).toBe(ERROR_CODE.INTERNAL);
    expect(mapped.message).toMatch(/^Something went wrong\. \(Ref: [0-9a-f-]+\)$/);
    expect(mapped.message).not.toContain("Secret DB");
  });

  it("guards against self-referential AI_RetryError cycles", () => {
    const cyclicErr: Record<string, unknown> = Object.assign(
      new Error("Retry loop"),
      { name: "AI_RetryError" },
    );
    cyclicErr.lastError = cyclicErr;

    const mapped = toAppError(cyclicErr);
    expect(mapped.code).toBe(ERROR_CODE.INTERNAL);
    expect(typeof mapped.ref).toBe("string");
  });

  it("uses normalizeRateLimitMessage for non-HTTP rate-limit Errors", () => {
    const openRouterErr = new Error(
      "Rate limit: You have reached your daily limit for free-models-per-day",
    );
    const mapped = toAppError(openRouterErr);
    expect(mapped.code).toBe(ERROR_CODE.RATE_LIMIT);
    expect(mapped.message).toContain("daily limit for free models on OpenRouter");
  });

  it("covers all classifyHttpApiError branches including invalid/missing url and statusCode-only errors", () => {
    const contextErr = {
      statusCode: 400,
      message: "maximum context length exceeded",
    };
    expect(toAppError(contextErr).code).toBe(ERROR_CODE.CONTEXT_WINDOW_EXCEEDED);

    const filterErr = {
      statusCode: 400,
      message: "content filter triggered",
    };
    expect(toAppError(filterErr).code).toBe(ERROR_CODE.CONTENT_FILTER);

    const keyErr = {
      statusCode: 400,
      message: "Incorrect API key provided",
    };
    expect(toAppError(keyErr).code).toBe(ERROR_CODE.INVALID_API_KEY);

    const invalidUrlErr = {
      statusCode: 503,
      url: "not-a-valid-url?secret=abc",
    };
    expect(toAppError(invalidUrlErr)).toEqual({
      code: ERROR_CODE.UPSTREAM_HTTP,
      message: "Upstream AI provider returned HTTP 503.",
      status: 503,
    });

    const noUrlErr = { statusCode: 500 };
    expect(toAppError(noUrlErr)).toEqual({
      code: ERROR_CODE.UPSTREAM_HTTP,
      message: "Upstream AI provider returned HTTP 500.",
      status: 500,
    });
  });
});

it.each([new ToolsNotSupportedError(), new VisionNotSupportedError()])(
  "preserves capability error $code",
  (error) => expect(toAppError(error)).toEqual({ code: error.code, message: error.message }),
);

it.each([
  { code: "INVALID_INPUT", message: "Invalid", issues: ["issue"] },
  { code: "RATE_LIMIT", message: "Rate limit", retryAfterSeconds: 3 },
  { code: "INTERNAL", message: "Private detail", ref: "deadbeef" },
  { code: "MODEL_MALFORMED_ID", message: "Malformed", invalidCount: 1 },
  { code: "UPSTREAM_HTTP", message: "Unavailable", status: 503 },
] as const)("keeps the public metadata for $code", (error) => {
  const message = error.code === "INTERNAL" ? "Something went wrong. (Ref: deadbeef)" : error.message;
  expect(toAppError(new AppException(error))).toEqual({ ...error, message });
});
