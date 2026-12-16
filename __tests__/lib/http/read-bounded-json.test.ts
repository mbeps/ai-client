import { describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { readBoundedJson, readBoundedText } from "@/lib/http/read-bounded-json";

function createStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("readBoundedText", () => {
  it("rejects oversized Content-Length with 413 and cancels request body", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const req = {
      headers: new Headers({ "content-length": "100" }),
      body: { cancel } as unknown as ReadableStream<Uint8Array>,
      text: vi.fn(),
    };

    const result = await readBoundedText(req, 50);

    expect(result).toEqual({
      ok: false,
      status: 413,
      error: "Payload too large",
      code: ERROR_CODE.FILE_TOO_LARGE,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("swallows rejection when body.cancel() fails on oversized Content-Length and handles null body", async () => {
    const cancel = vi.fn().mockRejectedValue(new Error("already locked"));
    const reqWithBody = {
      headers: new Headers({ "content-length": "200" }),
      body: { cancel } as unknown as ReadableStream<Uint8Array>,
      text: vi.fn(),
    };

    const res1 = await readBoundedText(reqWithBody, 50);
    expect(res1.ok).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);

    const reqNullBody = {
      headers: new Headers({ "content-length": "200" }),
      body: null,
      text: vi.fn(),
    };

    const res2 = await readBoundedText(reqNullBody, 50);
    expect(res2).toEqual({
      ok: false,
      status: 413,
      error: "Payload too large",
      code: ERROR_CODE.FILE_TOO_LARGE,
    });
  });

  it("proceeds when Content-Length is non-finite or within maxBytes and reads multi-chunk stream", async () => {
    const reqNonFinite = {
      headers: new Headers({ "content-length": "abc" }),
      body: createStream(["hello ", "world"]),
      text: vi.fn(),
    };

    const res1 = await readBoundedText(reqNonFinite, 50);
    expect(res1).toEqual({ ok: true, text: "hello world" });

    const reqWithinLimit = {
      headers: new Headers({ "content-length": "11" }),
      body: createStream(["hello ", "world"]),
      text: vi.fn(),
    };

    const res2 = await readBoundedText(reqWithinLimit, 11);
    expect(res2).toEqual({ ok: true, text: "hello world" });

    const reqEmptyChunk = {
      headers: new Headers(),
      body: {
        getReader: () => ({
          read: vi
            .fn()
            .mockResolvedValueOnce({ done: false, value: undefined })
            .mockResolvedValueOnce({
              done: false,
              value: new TextEncoder().encode("ok"),
            })
            .mockResolvedValueOnce({ done: true, value: undefined }),
          cancel: vi.fn(),
        }),
      } as unknown as ReadableStream<Uint8Array>,
      text: vi.fn(),
    };
    expect(await readBoundedText(reqEmptyChunk, 10)).toEqual({
      ok: true,
      text: "ok",
    });
  });

  it("cancels stream reader and returns 413 when streamed bytes exceed maxBytes mid-stream", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    let readCount = 0;
    const body = {
      getReader: () => ({
        read: vi.fn(async () => {
          readCount += 1;
          if (readCount === 1) {
            return { done: false, value: new TextEncoder().encode("123456") };
          }
          if (readCount === 2) {
            return { done: false, value: new TextEncoder().encode("78901") };
          }
          return { done: true, value: undefined };
        }),
        cancel,
      }),
    } as unknown as ReadableStream<Uint8Array>;

    const req = {
      headers: new Headers(),
      body,
      text: vi.fn(),
    };

    const result = await readBoundedText(req, 10);
    expect(result).toEqual({
      ok: false,
      status: 413,
      error: "Payload too large",
      code: ERROR_CODE.FILE_TOO_LARGE,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("swallows reader.cancel() rejection when streamed bytes exceed maxBytes", async () => {
    const cancel = vi.fn().mockRejectedValue(new Error("cancel failed"));
    const body = {
      getReader: () => ({
        read: vi
          .fn()
          .mockResolvedValueOnce({
            done: false,
            value: new TextEncoder().encode("too-long-payload"),
          }),
        cancel,
      }),
    } as unknown as ReadableStream<Uint8Array>;

    const req = {
      headers: new Headers(),
      body,
      text: vi.fn(),
    };

    const result = await readBoundedText(req, 5);
    expect(result.ok).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("falls back to req.text() when body is null and enforces UTF-8 byte length", async () => {
    const okReq = {
      headers: new Headers(),
      body: null,
      text: vi.fn().mockResolvedValue("ok"),
    };
    expect(await readBoundedText(okReq, 5)).toEqual({ ok: true, text: "ok" });

    // Multi-byte UTF-8: "€" is 3 bytes in UTF-8
    const multiByteReq = {
      headers: new Headers(),
      body: null,
      text: vi.fn().mockResolvedValue("€€"),
    };
    expect(await readBoundedText(multiByteReq, 5)).toEqual({
      ok: false,
      status: 413,
      error: "Payload too large",
      code: ERROR_CODE.FILE_TOO_LARGE,
    });
  });
});

describe("readBoundedJson", () => {
  it("parses valid JSON within byte budget", async () => {
    const req = {
      headers: new Headers(),
      body: createStream(['{"hello":"world"}']),
      text: vi.fn(),
    };

    expect(await readBoundedJson(req, 100)).toEqual({
      ok: true,
      data: { hello: "world" },
    });
  });

  it("returns 400 INVALID_INPUT on invalid JSON", async () => {
    const req = {
      headers: new Headers(),
      body: createStream(["{bad json"]),
      text: vi.fn(),
    };

    expect(await readBoundedJson(req, 100)).toEqual({
      ok: false,
      status: 400,
      error: "Invalid JSON payload",
      code: ERROR_CODE.INVALID_INPUT,
    });
  });

  it("propagates 413 FILE_TOO_LARGE when payload exceeds maxBytes", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const req = {
      headers: new Headers({ "content-length": "500" }),
      body: { cancel } as unknown as ReadableStream<Uint8Array>,
      text: vi.fn(),
    };

    expect(await readBoundedJson(req, 100)).toEqual({
      ok: false,
      status: 413,
      error: "Payload too large",
      code: ERROR_CODE.FILE_TOO_LARGE,
    });
  });
});
