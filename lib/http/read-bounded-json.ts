import { ERROR_CODE } from "@/lib/error/error-code";

export type BoundedTextResult =
  | { ok: true; text: string }
  | {
      ok: false;
      status: 413;
      error: string;
      code: typeof ERROR_CODE.FILE_TOO_LARGE;
    };

export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      status: 400 | 413;
      error: string;
      code: typeof ERROR_CODE.INVALID_INPUT | typeof ERROR_CODE.FILE_TOO_LARGE;
    };

export type BoundedReadableRequest = Pick<Request, "headers" | "body" | "text">;

/**
 * Reads a UTF-8 `Request` body up to `maxBytes`, returning `413`
 * without buffering unbounded payloads into memory.
 */
export async function readBoundedText(
  req: BoundedReadableRequest,
  maxBytes: number,
): Promise<BoundedTextResult> {
  const contentLength = req.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await req.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        status: 413,
        error: "Payload too large",
        code: ERROR_CODE.FILE_TOO_LARGE,
      };
    }
  }

  let rawText: string;
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return {
            ok: false,
            status: 413,
            error: "Payload too large",
            code: ERROR_CODE.FILE_TOO_LARGE,
          };
        }
        chunks.push(value);
      }
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder().decode(combined);
  } else {
    rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Payload too large",
        code: ERROR_CODE.FILE_TOO_LARGE,
      };
    }
  }

  return { ok: true, text: rawText };
}

/**
 * Reads and parses a JSON `Request` body up to `maxBytes`, returning `413`
 * without buffering unbounded payloads into memory.
 */
export async function readBoundedJson(
  req: BoundedReadableRequest,
  maxBytes: number,
): Promise<BoundedJsonResult> {
  const textResult = await readBoundedText(req, maxBytes);
  if (!textResult.ok) {
    return textResult;
  }

  try {
    return { ok: true, data: JSON.parse(textResult.text) };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid JSON payload",
      code: ERROR_CODE.INVALID_INPUT,
    };
  }
}
