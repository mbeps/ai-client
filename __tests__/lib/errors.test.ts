import { describe, expect, it } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isApiKeyError } from "@/lib/error/is-api-key-error";
import { KnowledgebaseNotReadyError } from "@/lib/error/knowledgebase-not-ready-error";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";

describe("lib/errors", () => {
  it("RateLimitError has correct properties", () => {
    const err = new RateLimitError("Rate limit exceeded", 30);
    expect(err.name).toBe("RateLimitError");
    expect(err.code).toBe(ERROR_CODE.RATE_LIMIT);
    expect(err.status).toBe(429);
    expect(err.isRetryable).toBe(true);
    expect(err.retryAfter).toBe(30);
    expect(err.message).toBe("Rate limit exceeded");

    const errNoRetry = new RateLimitError("Rate limited");
    expect(errNoRetry.retryAfter).toBeUndefined();
  });

  it("ProviderNotConfiguredError with default and custom message", () => {
    const defaultErr = new ProviderNotConfiguredError();
    expect(defaultErr.name).toBe("ProviderNotConfiguredError");
    expect(defaultErr.code).toBe(ERROR_CODE.PROVIDER_NOT_CONFIGURED);
    expect(defaultErr.message).toBe("No AI provider/model configured for this request");

    const customErr = new ProviderNotConfiguredError("Custom provider missing");
    expect(customErr.message).toBe("Custom provider missing");
  });

  it("ProviderKeyCorruptedError with default and custom message", () => {
    const defaultErr = new ProviderKeyCorruptedError();
    expect(defaultErr.name).toBe("ProviderKeyCorruptedError");
    expect(defaultErr.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);

    const customErr = new ProviderKeyCorruptedError("Corrupted key payload");
    expect(customErr.message).toBe("Corrupted key payload");
  });

  it("KnowledgebaseNotReadyError has correct properties", () => {
    const err = new KnowledgebaseNotReadyError("kb-123", "indexing");
    expect(err.name).toBe("KnowledgebaseNotReadyError");
    expect(err.code).toBe(ERROR_CODE.KB_NOT_READY);
    expect(err.kbId).toBe("kb-123");
    expect(err.status).toBe("indexing");
    expect(err.message).toContain("status: indexing");
  });

  it("VisionNotSupportedError and ToolsNotSupportedError have correct defaults and codes", () => {
    const visionDefault = new VisionNotSupportedError();
    expect(visionDefault.name).toBe("VisionNotSupportedError");
    expect(visionDefault.code).toBe(ERROR_CODE.VISION_NOT_SUPPORTED);
    const visionCustom = new VisionNotSupportedError("Vision not here");
    expect(visionCustom.message).toBe("Vision not here");

    const toolsDefault = new ToolsNotSupportedError();
    expect(toolsDefault.name).toBe("ToolsNotSupportedError");
    expect(toolsDefault.code).toBe(ERROR_CODE.TOOLS_NOT_SUPPORTED);
    const toolsCustom = new ToolsNotSupportedError("Tools disabled");
    expect(toolsCustom.message).toBe("Tools disabled");
  });

  it("RagExtractionEmptyError with default and custom message", () => {
    const defaultErr = new RagExtractionEmptyError();
    expect(defaultErr.name).toBe("RagExtractionEmptyError");
    expect(defaultErr.code).toBe(ERROR_CODE.RAG_EXTRACTION_EMPTY);

    const customErr = new RagExtractionEmptyError("Custom empty");
    expect(customErr.message).toBe("Custom empty");
  });

  it("isApiKeyError recognizes missing API key messages", () => {
    expect(
      isApiKeyError(
        "API key not found for this provider. Please configure it in Settings > App.",
      ),
    ).toBe(true);
    expect(isApiKeyError("No AI provider is enabled")).toBe(true);
    expect(isApiKeyError("No provider/model configured for this request")).toBe(true);
    expect(isApiKeyError("Something completely different")).toBe(false);
  });
});
