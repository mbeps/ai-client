import { describe, expect, it } from "vitest";
import { RAG_CONFIG } from "@/config/rag";

describe("config/rag", () => {
  it("defines search, timeout, and graph bounds configuration", () => {
    expect(RAG_CONFIG.SEARCH_CANDIDATE_LIMIT).toBe(20);
    expect(RAG_CONFIG.LLM_TIMEOUT).toEqual({
      firstChunkMs: 180_000,
      stepMs: 260_000,
    });
    expect(RAG_CONFIG.EMBEDDING_TIMEOUT_MS).toBe(60_000);
    expect(RAG_CONFIG.MAX_GRAPH_DOCS).toBe(30);
    expect(RAG_CONFIG.MAX_GRAPH_RELATIONS).toBe(60);
  });
});
