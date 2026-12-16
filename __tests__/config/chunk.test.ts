import { afterEach, describe, expect, it, vi } from "vitest";

describe("chunk configuration", () => {
  afterEach(() => {
    vi.doUnmock("@/config/env");
    vi.resetModules();
  });

  it.each([
    [{ DEFAULT_CHUNK_SIZE: 2048, DEFAULT_CHUNK_OVERLAP: 128 }, 2048, 128],
    [{}, 1000, 200],
  ])("uses configured or fallback chunk dimensions", async (env, size, overlap) => {
    vi.resetModules();
    vi.doMock("@/config/env", () => ({ env }));
    const { CHUNK_CONSTANTS } = await import("@/config/chunk");
    expect(CHUNK_CONSTANTS).toEqual({ DEFAULT_CHARS: size, DEFAULT_OVERLAP: overlap, SEPARATORS: ["\n\n", "\n", ". ", " ", ""], RRF_K: 60 });
  });
});
