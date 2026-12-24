import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inngest } from "@/lib/inngest/client";

const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockSelectWhere = vi.hoisted(() =>
  vi.fn(() => ({ limit: mockSelectLimit })),
);
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() =>
  vi.fn(() => ({ returning: mockInsertReturning })),
);
const mockUpdateWhere = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockUpdateSet = vi.hoisted(() =>
  vi.fn(() => ({ where: mockUpdateWhere })),
);
const mockDeleteWhere = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockCheckRateLimit = vi.hoisted(() =>
  vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
);
const mockIsUserStorageFull = vi.hoisted(() =>
  vi.fn().mockResolvedValue(false),
);

vi.mock("@/lib/storage/storage-quota", () => ({
  isUserStorageFull: mockIsUserStorageFull,
  STORAGE_LIMIT_MESSAGE:
    "Storage limit reached. Free up space in Settings > Storage.",
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: mockSelectWhere,
      })),
    })),
    insert: vi.fn(() => ({ values: mockInsertValues })),
    update: vi.fn(() => ({ set: mockUpdateSet })),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
  },
}));

import { POST } from "@/app/api/webhooks/workflows/[workflowId]/route";

const WF_UUID = "00000000-0000-4000-8000-000000000001";

describe("POST /api/webhooks/workflows/[workflowId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectWhere.mockImplementation(() => ({ limit: mockSelectLimit }));
    mockInsertReturning.mockResolvedValue([{ id: "run-wh-1" }]);
    mockCheckRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
  });

  it("returns uniform 401 for non-UUID workflowId before rate-limiting or DB lookup", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/workflows/wf-1", {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: "wf-1" }) });
    expect(res.status).toBe(401);
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockSelectLimit).not.toHaveBeenCalled();
  });

  it("returns uniform 401 when workflow does not exist", async () => {
    mockSelectLimit.mockResolvedValueOnce([]);
    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(401);
  });

  it("returns uniform 401 when workflow has no webhook_trigger node", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "sec-123" }])
      .mockResolvedValueOnce([]);

    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(401);
  });

  it("returns 401 on missing or invalid webhook secret", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);

    const reqMissing = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      body: "{}",
    });
    const resMissing = await POST(reqMissing, {
      params: Promise.resolve({ workflowId: WF_UUID }),
    });
    expect(resMissing.status).toBe(401);

    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);

    const reqWrong = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: { "x-webhook-secret": "wrong-secret" },
      body: "{}",
    });
    const resWrong = await POST(reqWrong, {
      params: Promise.resolve({ workflowId: WF_UUID }),
    });
    expect(resWrong.status).toBe(401);
  });

  it("returns 202 and dispatches workflows/execute.run with timing-safe verified secret (custom header & Bearer)", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: {
            kind: "webhook_trigger",
            variableName: "hook",
            secretHeaderName: "x-custom-sig",
          },
        },
      ]);

    const req = new NextRequest(
      "http://localhost:3000/api/webhooks/workflows/wf-1?source=stripe",
      {
        method: "POST",
        headers: {
          "x-custom-sig": "super-secret",
          "content-type": "application/json",
          cookie: "session=hidden",
        },
        body: JSON.stringify({ event: "invoice.paid" }),
      },
    );

    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toEqual({ ok: true, runId: "run-wh-1" });
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "workflows/execute.run",
        data: { runId: "run-wh-1", workflowId: WF_UUID, userId: "u1" },
      }),
    );

    // Bearer token + non-JSON plain text body fallback
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);

    const reqBearer = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: { authorization: "Bearer super-secret" },
      body: "plain text payload",
    });
    const resBearer = await POST(reqBearer, {
      params: Promise.resolve({ workflowId: WF_UUID }),
    });
    expect(resBearer.status).toBe(202);
  });

  it("falls back to x-webhook-secret when secretHeaderName is invalid and marks run failed with 503 if inngest.send throws", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: {
            kind: "webhook_trigger",
            variableName: "webhook",
            secretHeaderName: "invalid header name",
          },
        },
      ]);

    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest unreachable"));

    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: { "x-webhook-secret": "super-secret" },
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(503);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Failed to dispatch workflow execution",
      }),
    );
  });

  it("enforces rate limiting with 429 and Retry-After header", async () => {
    mockCheckRateLimit.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 42,
    });
    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
  });

  it("enforces 256 KB body cap returning 413", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);

    const hugeBody = "x".repeat(256 * 1024 + 1);
    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: { "x-webhook-secret": "super-secret" },
      body: hugeBody,
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(413);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("scopes deliveryId idempotency key to workflowId and deletes orphaned run on Inngest dedup", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);
    vi.mocked(inngest.send).mockResolvedValueOnce({ ids: [] });

    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: {
        "x-webhook-secret": "super-secret",
        "x-webhook-delivery": "deliv-123",
      },
      body: JSON.stringify({ ok: true }),
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(202);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.stringMatching(/^webhook:00000000-0000-4000-8000-000000000001:[0-9a-f]{32}$/),
      }),
    );
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body).toEqual({ ok: true, deduplicated: true });
  });

  it("returns 507 with STORAGE_LIMIT_EXCEEDED when user storage is full", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "super-secret" }])
      .mockResolvedValueOnce([
        {
          id: "n1",
          type: "webhook_trigger",
          data: { kind: "webhook_trigger", variableName: "webhook" },
        },
      ]);
    mockIsUserStorageFull.mockResolvedValueOnce(true);

    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      headers: { "x-webhook-secret": "super-secret" },
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(507);
    expect(await res.json()).toEqual({
      error: "Storage limit reached. Free up space in Settings > Storage.",
      code: "STORAGE_LIMIT_EXCEEDED",
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("returns opaque 500 JSON with Ref on unexpected errors", async () => {
    mockSelectLimit.mockRejectedValueOnce(new Error("DB connection dropped"));
    const req = new NextRequest(`http://localhost:3000/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/Ref: [0-9a-f]{8}/);
    expect(body.error).not.toContain("DB connection dropped");
  });

  it("accepts an empty body and a node without webhook-specific data", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "secret" }])
      .mockResolvedValueOnce([{ data: { kind: "other" } }]);
    const req = new NextRequest(`http://localhost/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST", headers: { "x-webhook-secret": "secret" },
    });
    const res = await POST(req, { params: Promise.resolve({ workflowId: WF_UUID }) });
    expect(res.status).toBe(202);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({
      initialData: expect.objectContaining({ webhook: expect.objectContaining({ body: {} }) }),
    }));
  });

  it("handles non-Error dispatch and database failures", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_UUID, userId: "u1", webhookSecret: "secret" }])
      .mockResolvedValueOnce([{ data: { kind: "webhook_trigger" } }]);
    vi.mocked(inngest.send).mockRejectedValueOnce("dispatch failed");
    const request = () => new NextRequest(`http://localhost/api/webhooks/workflows/${WF_UUID}`, {
      method: "POST", headers: { "x-webhook-secret": "secret" }, body: "{}",
    });
    expect((await POST(request(), { params: Promise.resolve({ workflowId: WF_UUID }) })).status).toBe(503);
    mockSelectLimit.mockRejectedValueOnce("database failed");
    expect((await POST(request(), { params: Promise.resolve({ workflowId: WF_UUID }) })).status).toBe(500);
  });
});
