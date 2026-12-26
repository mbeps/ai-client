import { createHash, randomUUID, timingSafeEqual } from "crypto";
import { and, eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import {
  workflow,
  workflowNode,
  workflowRun,
} from "@/drizzle/schemas/workflow-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { readBoundedText } from "@/lib/http/read-bounded-json";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  isUserStorageFull,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import { idField } from "@/schemas/shared-fields";

const log = getLogger(["app", "api", "webhooks", "workflow"]);

const WEBHOOK_MAX_BODY_BYTES = 256 * 1024;

const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-webhook-secret",
]);

/** Compares provided and expected webhook secrets in constant time using SHA-256 digests. */
function verifySecretTimingSafe(
  provided: string | null,
  expected: string | null,
): boolean {
  if (!provided || !expected) return false;
  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

const HTTP_TOKEN_HEADER_REGEX = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Extracts the inbound webhook secret from the configured header or `Authorization: Bearer`. */
function extractProvidedSecret(
  request: NextRequest,
  customHeaderName?: string,
): string | null {
  const trimmed = customHeaderName?.trim().toLowerCase() ?? "";
  const headerName =
    trimmed && HTTP_TOKEN_HEADER_REGEX.test(trimmed)
      ? trimmed
      : "x-webhook-secret";
  const directHeader = request.headers.get(headerName);
  if (directHeader) return directHeader;

  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

/** Copies request headers while stripping sensitive auth, cookie, and secret headers. */
function collectSafeHeaders(
  headers: Headers,
  customSecretHeader?: string,
): Record<string, string> {
  const blocked = customSecretHeader?.trim().toLowerCase();
  const safe: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(lower) || (blocked && lower === blocked)) {
      return;
    }
    safe[key] = value;
  });
  return safe;
}

/** Builds a deterministic Inngest idempotency key for a workflow webhook delivery. */
function buildWorkflowDeliveryId(
  workflowId: string,
  rawDeliveryId: string | null,
): string {
  if (!rawDeliveryId) {
    return `webhook:${workflowId}:${randomUUID()}`;
  }
  const digest = createHash("sha256")
    .update(rawDeliveryId)
    .digest("hex")
    .slice(0, 32);
  return `webhook:${workflowId}:${digest}`;
}

/**
 * Inbound HTTP webhook trigger endpoint (`POST /api/webhooks/workflows/[workflowId]`).
 * Enforces rate limits, bounded body size, active `webhook_trigger` node lookup,
 * timing-safe secret verification, and workflow-scoped Inngest idempotency.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ workflowId: string }> },
) {
  let workflowId = "";
  try {
    ({ workflowId } = await context.params);
    if (!idField.safeParse(workflowId).success) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rate = checkRateLimit(
      `webhook:${workflowId}`,
      env.RATE_LIMIT_UPLOAD_RPM,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many webhook requests" },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const [wf] = await db
      .select()
      .from(workflow)
      .where(eq(workflow.id, workflowId))
      .limit(1);

    if (!wf) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [webhookNode] = await db
      .select()
      .from(workflowNode)
      .where(
        and(
          eq(workflowNode.workflowId, wf.id),
          eq(workflowNode.type, "webhook_trigger"),
        ),
      )
      .limit(1);

    if (!webhookNode) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const customHeaderName =
      webhookNode.data.kind === "webhook_trigger"
        ? webhookNode.data.secretHeaderName
        : undefined;

    const providedSecret = extractProvidedSecret(request, customHeaderName);
    if (!verifySecretTimingSafe(providedSecret, wf.webhookSecret)) {
      log.warn("Rejected webhook request with invalid secret", { workflowId });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (await isUserStorageFull(wf.userId)) {
      return NextResponse.json(
        {
          error: STORAGE_LIMIT_MESSAGE,
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
        },
        { status: 507 },
      );
    }

    const bodyResult = await readBoundedText(request, WEBHOOK_MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: bodyResult.error, code: bodyResult.code },
        { status: bodyResult.status },
      );
    }

    const rawText = bodyResult.text;
    let parsedBody: unknown = rawText;
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = rawText;
      }
    } else {
      parsedBody = {};
    }

    const query = Object.fromEntries(request.nextUrl.searchParams.entries());
    const initialData = {
      webhook: {
        body: parsedBody,
        headers: collectSafeHeaders(request.headers, customHeaderName),
        query,
        receivedAt: new Date().toISOString(),
      },
    };

    const rawDeliveryId =
      request.headers.get("x-request-id") ||
      request.headers.get("x-webhook-delivery");
    const deliveryId = buildWorkflowDeliveryId(wf.id, rawDeliveryId);

    const [createdRun] = await db
      .insert(workflowRun)
      .values({
        workflowId: wf.id,
        userId: wf.userId,
        triggerType: "webhook",
        status: "running",
        dryRun: false,
        initialData,
        nodeStates: {},
        contextData: {},
        inputAttachmentIds: [],
        outputAttachmentIds: [],
      })
      .returning();

    try {
      const sendResult = await inngest.send({
        id: deliveryId,
        name: "workflows/execute.run",
        data: {
          runId: createdRun.id,
          workflowId: wf.id,
          userId: wf.userId,
        },
      });

      if (
        rawDeliveryId &&
        Array.isArray(sendResult?.ids) &&
        sendResult.ids.length === 0
      ) {
        await db.delete(workflowRun).where(eq(workflowRun.id, createdRun.id));
        return NextResponse.json(
          { ok: true, deduplicated: true },
          { status: 202 },
        );
      }
    } catch (err) {
      log.error("Failed to dispatch webhook workflow run {runId}", {
        runId: createdRun.id,
        workflowId: wf.id,
        error: err instanceof Error ? err.message : String(err),
      });
      await db
        .update(workflowRun)
        .set({
          status: "failed",
          errorMessage: "Failed to dispatch workflow execution",
          updatedAt: new Date(),
        })
        .where(eq(workflowRun.id, createdRun.id));
      return NextResponse.json(
        { error: "Failed to dispatch workflow execution" },
        { status: 503 },
      );
    }

    return NextResponse.json(
      { ok: true, runId: createdRun.id },
      { status: 202 },
    );
  } catch (err) {
    const ref = randomUUID().slice(0, 8);
    log.error("Unhandled error in workflow webhook (ref: {ref}): {error}", {
      ref,
      workflowId,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: `Internal server error (Ref: ${ref})` },
      { status: 500 },
    );
  }
}
