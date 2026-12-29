vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    S3_BUCKET: "test-bucket",
    S3_REGION: "us-east-1",
    S3_ENDPOINT: "http://localhost:9000",
    S3_ACCESS_KEY: "test-access-key",
    S3_SECRET_KEY: "test-secret-key",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const mockSend = vi.hoisted(() => vi.fn());

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: vi.fn().mockImplementation(function () {
    return { send: mockSend };
  }),
  PutObjectCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "PutObjectCommand", ...params };
  }),
  GetObjectCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "GetObjectCommand", ...params };
  }),
  DeleteObjectCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "DeleteObjectCommand", ...params };
  }),
  DeleteObjectsCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "DeleteObjectsCommand", ...params };
  }),
  HeadBucketCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "HeadBucketCommand", ...params };
  }),
  CreateBucketCommand: vi.fn().mockImplementation(function (params: object) {
    return { _type: "CreateBucketCommand", ...params };
  }),
}));

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi
    .fn()
    .mockResolvedValue("https://example.com/presigned-url?token=abc"),
}));

import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { afterEach } from "vitest";
import { deleteObject, deleteObjects } from "@/lib/storage/delete-object";
import { downloadObject } from "@/lib/storage/download-object";
import { getPresignedUrl } from "@/lib/storage/get-presigned-url";
import { S3_BUCKET } from "@/lib/storage/s3-instance";
import { uploadObject } from "@/lib/storage/upload-object";

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("S3_BUCKET constant", () => {
  it("is the bucket name from env", () => {
    expect(S3_BUCKET).toBe("test-bucket");
  });
});

describe("uploadObject", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSend.mockResolvedValue({});
  });

  it("calls s3Client.send with a PutObjectCommand", async () => {
    const key = "attachments/user-1/file.png";
    const body = Buffer.from("image data");
    const contentType = "image/png";

    await uploadObject(key, body, contentType);

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[0][0].Bucket).toBe("test-bucket");
    const cmd = mockSend.mock.calls[1][0];
    expect(cmd.Bucket).toBe("test-bucket");
    expect(cmd.Key).toBe(key);
    expect(cmd.Body).toEqual(body);
    expect(cmd.ContentType).toBe(contentType);
  });

  it("throws when s3Client.send rejects", async () => {
    mockSend.mockRejectedValueOnce(new Error("S3 network error"));
    await expect(
      uploadObject("key", Buffer.from("data"), "text/plain"),
    ).rejects.toThrow("S3 network error");
  });

  it("accepts Uint8Array as body", async () => {
    const body = new Uint8Array([1, 2, 3]);
    await expect(
      uploadObject("key", body, "application/octet-stream"),
    ).resolves.not.toThrow();
  });
});

describe("deleteObject", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSend.mockResolvedValue({});
  });

  it("calls s3Client.send with a DeleteObjectCommand for the given key", async () => {
    const key = "attachments/user-1/old-file.pdf";
    await deleteObject(key);

    expect(mockSend).toHaveBeenCalledOnce();
    const cmd = mockSend.mock.calls[0][0];
    expect(cmd.Bucket).toBe("test-bucket");
    expect(cmd.Key).toBe(key);
  });

  it("throws when s3Client.send rejects", async () => {
    mockSend.mockRejectedValueOnce(new Error("access denied"));
    await expect(deleteObject("some-key")).rejects.toThrow("access denied");
  });
});

describe("deleteObjects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSend.mockResolvedValue({});
  });

  it("is a no-op when given an empty key array", async () => {
    await deleteObjects([]);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("bounds concurrent DeleteObjectCommand calls to concurrency (default 10)", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockSend.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return {};
    });

    const keys = Array.from({ length: 25 }, (_, i) => `k-${i}`);
    await deleteObjects(keys);

    expect(mockSend).toHaveBeenCalledTimes(25);
    expect(maxInFlight).toBeLessThanOrEqual(10);
    expect(mockSend.mock.calls.every((c) => c[0]._type === "DeleteObjectCommand")).toBe(true);
  });

  it("respects custom concurrency and clamps invalid values to 1", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockSend.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return {};
    });

    await deleteObjects(["a", "b", "c", "d"], 0);
    expect(mockSend).toHaveBeenCalledTimes(4);
    expect(maxInFlight).toBe(1);
  });

  it("continues deleting remaining keys and logs when individual deletes fail", async () => {
    mockSend
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce("string-failure")
      .mockResolvedValueOnce({});

    await expect(
      deleteObjects(["ok-1", "err-1", "err-2", "ok-2"], 2),
    ).resolves.toEqual({ deleted: ["ok-1", "ok-2"], failed: ["err-1", "err-2"] });
    expect(mockSend).toHaveBeenCalledTimes(4);
  });
});


describe("getPresignedUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSignedUrl as ReturnType<typeof vi.fn>).mockResolvedValue(
      "https://example.com/presigned-url?token=abc",
    );
  });

  it("returns a presigned URL string", async () => {
    const url = await getPresignedUrl("attachments/user-1/file.png");
    expect(url).toBe("https://example.com/presigned-url?token=abc");
  });

  it("calls getSignedUrl with default expiry of 3600 seconds", async () => {
    await getPresignedUrl("test-key");
    expect(getSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { expiresIn: 3600 },
    );
  });

  it("passes custom expiresIn when provided", async () => {
    await getPresignedUrl("test-key", 7200);
    expect(getSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { expiresIn: 7200 },
    );
  });

  it("throws when signing fails", async () => {
    (getSignedUrl as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("signing failed"),
    );
    await expect(getPresignedUrl("bad-key")).rejects.toThrow("signing failed");
  });
});

describe("downloadObject", () => {
  it("rejects oversized responses even when the body cannot be cancelled", async () => {
    mockSend.mockResolvedValueOnce({ ContentLength: 10, Body: null });
    await expect(downloadObject("large", { maxBytes: 1 })).rejects.toMatchObject({ error: { code: "FILE_TOO_LARGE" } });
    mockSend.mockResolvedValueOnce({ ContentLength: 10, Body: {} });
    await expect(downloadObject("large", { maxBytes: 1 })).rejects.toMatchObject({ error: { code: "FILE_TOO_LARGE" } });
  });

  it("forwards an abort signal to the storage client", async () => {
    const controller = new AbortController();
    mockSend.mockResolvedValueOnce({ Body: (async function* () { yield Buffer.from("ok"); })() });
    await expect(downloadObject("key", { signal: controller.signal })).resolves.toEqual(Buffer.from("ok"));
    expect(mockSend).toHaveBeenCalledWith(expect.anything(), { abortSignal: controller.signal });
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a Buffer from S3 stream chunks", async () => {
    const chunks = [new Uint8Array([72, 101, 108]), new Uint8Array([108, 111])];

    async function* asyncGen() {
      for (const chunk of chunks) yield chunk;
    }

    mockSend.mockResolvedValueOnce({ Body: asyncGen() });

    const result = await downloadObject("test-key");
    expect(result).toBeInstanceOf(Buffer);
    expect(result).toEqual(Buffer.from([72, 101, 108, 108, 111]));
  });

  it("throws when response body is empty (null)", async () => {
    mockSend.mockResolvedValueOnce({ Body: null });
    await expect(downloadObject("missing-key")).rejects.toThrow(
      'Empty body for key "missing-key"',
    );
  });

  it("throws when response body is undefined", async () => {
    mockSend.mockResolvedValueOnce({ Body: undefined });
    await expect(downloadObject("no-body")).rejects.toThrow(
      'Empty body for key "no-body"',
    );
  });

  it("throws when s3Client.send rejects", async () => {
    mockSend.mockRejectedValueOnce(new Error("NoSuchKey"));
    await expect(downloadObject("ghost-key")).rejects.toThrow("NoSuchKey");
  });

  it("throws AppException(FILE_TOO_LARGE) and destroys Body when ContentLength exceeds maxBytes", async () => {
    const destroy = vi.fn();
    mockSend.mockResolvedValueOnce({
      ContentLength: 2048,
      Body: { destroy },
    });

    await expect(
      downloadObject("large-key", { maxBytes: 1024 }),
    ).rejects.toMatchObject({
      name: "AppException",
      error: expect.objectContaining({ code: "FILE_TOO_LARGE" }),
    });
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("throws AppException(FILE_TOO_LARGE) and cancels Body when streamed bytes exceed maxBytes", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const body = {
      cancel,
      async *[Symbol.asyncIterator]() {
        yield new Uint8Array(600);
        yield new Uint8Array(600);
      },
    };
    mockSend.mockResolvedValueOnce({ Body: body });

    await expect(
      downloadObject("stream-large-key", { maxBytes: 1024 }),
    ).rejects.toMatchObject({
      name: "AppException",
      error: expect.objectContaining({ code: "FILE_TOO_LARGE" }),
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("ensureBucket", () => {
  // Reset module cache before each test so bucketVerified starts false
  let ensureBucket: () => Promise<void>;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    const mod = await import("@/lib/storage/ensure-bucket");
    ensureBucket = mod.ensureBucket;
  });

  it("does nothing when bucket already exists (HeadBucket succeeds)", async () => {
    mockSend.mockResolvedValueOnce({});
    await expect(ensureBucket()).resolves.not.toThrow();
    expect(mockSend).toHaveBeenCalledOnce();
  });

  it("creates bucket when HeadBucket returns 404 status", async () => {
    const notFoundErr = Object.assign(new Error("Not Found"), {
      $metadata: { httpStatusCode: 404 },
    });
    mockSend.mockRejectedValueOnce(notFoundErr).mockResolvedValueOnce({});

    await ensureBucket();
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it("creates bucket when HeadBucket throws error with name 'NotFound'", async () => {
    const notFoundErr = Object.assign(new Error("NotFound"), {
      name: "NotFound",
    });
    mockSend.mockRejectedValueOnce(notFoundErr).mockResolvedValueOnce({});

    await ensureBucket();
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it("rethrows unexpected errors from HeadBucket", async () => {
    mockSend.mockRejectedValueOnce(new Error("credentials error"));
    await expect(ensureBucket()).rejects.toThrow("credentials error");
  });
});

describe("s3Client HMR singleton", () => {
  afterEach(() => {
    delete (globalThis as { __aiClientS3?: unknown }).__aiClientS3;
    vi.resetModules();
  });

  it("caches s3Client on globalThis.__aiClientS3 in development when not in Vitest", async () => {
    vi.resetModules();
    vi.doMock("@/config/env", () => ({
      env: {
        S3_ENDPOINT: "http://localhost:9000",
        S3_REGION: "us-east-1",
        S3_ACCESS_KEY: "k",
        S3_SECRET_KEY: "s",
        S3_BUCKET: "b",
        S3_FORCE_PATH_STYLE: true,
        NODE_ENV: "development",
        VITEST: undefined,
      },
    }));

    const { S3Client } = await import("@aws-sdk/client-s3");
    const callsBefore = (S3Client as unknown as ReturnType<typeof vi.fn>).mock.calls.length;

    const mod1 = await import("@/lib/storage/s3-instance");
    vi.resetModules();
    vi.doMock("@/config/env", () => ({
      env: {
        S3_ENDPOINT: "http://localhost:9000",
        S3_REGION: "us-east-1",
        S3_ACCESS_KEY: "k",
        S3_SECRET_KEY: "s",
        S3_BUCKET: "b",
        S3_FORCE_PATH_STYLE: true,
        NODE_ENV: "development",
        VITEST: undefined,
      },
    }));
    const mod2 = await import("@/lib/storage/s3-instance");

    expect(mod1.s3Client).toBe(mod2.s3Client);
    expect(
      (S3Client as unknown as ReturnType<typeof vi.fn>).mock.calls.length - callsBefore,
    ).toBe(1);
  });

  it("does not cache on globalThis in production", async () => {
    vi.resetModules();
    vi.doMock("@/config/env", () => ({
      env: {
        S3_ENDPOINT: "http://localhost:9000",
        S3_REGION: "us-east-1",
        S3_ACCESS_KEY: "k",
        S3_SECRET_KEY: "s",
        S3_BUCKET: "b",
        S3_FORCE_PATH_STYLE: true,
        NODE_ENV: "production",
        VITEST: undefined,
      },
    }));

    await import("@/lib/storage/s3-instance");
    expect((globalThis as { __aiClientS3?: unknown }).__aiClientS3).toBeUndefined();
  });
});
