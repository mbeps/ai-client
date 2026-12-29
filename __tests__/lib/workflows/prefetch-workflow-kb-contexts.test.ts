import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  RAG_MODE: "hybrid" as "hybrid" | "vector" | "file_read",
  TRANSFORM_TOP_K: 5,
}));
const mockExploreKbGraph = vi.hoisted(() => vi.fn());
const mockHybridSearch = vi.hoisted(() => vi.fn());
const mockResolveLinkedSubagents = vi.hoisted(() => vi.fn());
const mockDbWhere = vi.hoisted(() => vi.fn());

vi.mock("@/config/env", () => ({ env: mockEnv }));
vi.mock("@/lib/rag/explore-kb-graph", () => ({
  exploreKbGraph: mockExploreKbGraph,
}));
vi.mock("@/lib/rag/hybrid-search", () => ({
  hybridSearch: mockHybridSearch,
}));
vi.mock("@/lib/agents/resolve-linked-subagents", () => ({
  resolveLinkedSubagents: mockResolveLinkedSubagents,
}));
vi.mock("@/drizzle/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: mockDbWhere,
      }),
    }),
  },
}));

import { fetchWorkflowKbContext } from "@/lib/workflows/fetch-workflow-kb-context";
import { prefetchWorkflowKbContexts } from "@/lib/workflows/prefetch-workflow-kb-contexts";

describe("fetchWorkflowKbContext & prefetchWorkflowKbContexts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "hybrid";
  });

  it("fetchWorkflowKbContext handles empty KBs, hybrid search, file_read catalog, and errors", async () => {
    const wf = { id: "wf-1", name: "WF", description: "desc", globalContext: null };

    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: [] }),
    ).toBe("");

    mockHybridSearch.mockResolvedValueOnce({ ok: true, value: { hits: [{ content: "chunk A" }, { content: "chunk B" }], degraded: false } });
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toBe("\n\nKnowledge Base Context:\nchunk A\n---\nchunk B");

    mockHybridSearch.mockResolvedValueOnce({ ok: true, value: { hits: [], degraded: false } });
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toBe("");

    mockEnv.RAG_MODE = "file_read";
    mockExploreKbGraph.mockResolvedValueOnce({
      documents: [{ name: "Spec.md", documentType: "technical_spec", summary: "API spec" }],
    });
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toContain('- "Spec.md" (technical_spec): API spec');

    mockExploreKbGraph.mockResolvedValueOnce({ documents: [] });
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toBe("");

    mockExploreKbGraph.mockRejectedValueOnce(new Error("Qdrant down"));
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toBe("");

    mockExploreKbGraph.mockRejectedValueOnce("non-error");
    expect(
      await fetchWorkflowKbContext({ userId: "u1", workflowRow: wf, readyKbIds: ["kb-1"] }),
    ).toBe("");

    mockExploreKbGraph.mockRejectedValueOnce(new Error("Transient Qdrant"));
    await expect(
      fetchWorkflowKbContext({
        userId: "u1",
        workflowRow: wf,
        readyKbIds: ["kb-1"],
        throwOnError: true,
      }),
    ).rejects.toThrow("Transient Qdrant");
  });

  it("omits keys whose hybrid search returns a failure so step execution can retry", async () => {
    mockDbWhere.mockResolvedValueOnce([{ id: "kb-ok" }, { id: "kb-fail" }]);
    mockHybridSearch
      .mockResolvedValueOnce({ ok: true, value: { hits: [{ content: "ok chunk" }], degraded: false } })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Transient failure" },
      });

    const result = await prefetchWorkflowKbContexts({
      ownerId: "u1",
      workflowRow: { id: "wf-1", name: "WF", knowledgeBaseIds: ["kb-ok"] },
      nodes: [
        {
          id: "n1",
          type: "ai_step",
          name: "Step 1",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", knowledgeBaseIds: ["kb-fail"] },
        } as any,
      ],
    });

    expect(result).toEqual({
      "kb-ok": "\n\nKnowledge Base Context:\nok chunk",
    });
    expect(Object.hasOwn(result, "kb-fail")).toBe(false);
  });

  it("prefetchWorkflowKbContexts deduplicates workflow, step-override, and linked-agent KB sets", async () => {
    const wf = {
      id: "wf-1",
      name: "WF",
      knowledgeBaseIds: ["kb-1", "kb-2"],
    };

    // No KBs anywhere returns empty object without querying DB
    expect(
      await prefetchWorkflowKbContexts({
        ownerId: "u1",
        workflowRow: { id: "wf-0", name: "Empty" },
        nodes: [{ id: "n0", type: "http_request", name: "HTTP", position: { x: 0, y: 0 }, data: { kind: "http_request" } } as any],
      }),
    ).toEqual({});
    expect(mockDbWhere).not.toHaveBeenCalled();

    // Resolves linked agents (ignoring nodes that override KB IDs) and filters to ready KBs
    mockResolveLinkedSubagents.mockResolvedValueOnce([
      { id: "ag-1", knowledgebaseIds: ["kb-3"] },
    ]);
    mockDbWhere.mockResolvedValueOnce([{ id: "kb-1" }, { id: "kb-3" }]);
    mockHybridSearch
      .mockResolvedValueOnce({ ok: true, value: { hits: [{ content: "wf ctx" }], degraded: false } })
      .mockResolvedValueOnce({ ok: true, value: { hits: [{ content: "ag ctx" }], degraded: false } });

    const result = await prefetchWorkflowKbContexts({
      ownerId: "u1",
      workflowRow: wf,
      nodes: [
        {
          id: "n1",
          type: "ai_step",
          name: "Step 1",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", agentId: "ag-1" },
        } as any,
        {
          id: "n2",
          type: "ai_step",
          name: "Step 2",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", agentId: "ag-1", knowledgeBaseIds: ["kb-1"] },
        } as any,
        {
          id: "n3",
          type: "ai_step",
          name: "Step 3",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", knowledgeBaseIds: ["kb-unready"] },
        } as any,
        {
          id: "n4",
          type: "ai_step",
          name: "Step 4",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", agentId: "ag-missing" },
        } as any,
      ],
    });

    expect(result).toEqual({
      "kb-1": "\n\nKnowledge Base Context:\nwf ctx",
      "kb-3": "\n\nKnowledge Base Context:\nag ctx",
    });
    expect(mockHybridSearch).toHaveBeenCalledTimes(2);

    // Returns {} when no candidate KBs are ready
    mockDbWhere.mockResolvedValueOnce([]);
    expect(
      await prefetchWorkflowKbContexts({
        ownerId: "u1",
        workflowRow: { id: "wf-2", name: "NotReady", knowledgeBaseIds: ["kb-x"] },
        nodes: [],
      }),
    ).toEqual({});
  });
});
