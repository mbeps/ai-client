import { inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@/config/routes";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  workflow,
  workflowNode,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";
import type { JobItem } from "@/types/jobs";

// Spy on drizzle-orm inArray while preserving real implementation
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    inArray: vi.fn((...args: Parameters<typeof actual.inArray>) =>
      actual.inArray(...args),
    ),
  };
});

// Mock auth session
const mockRequireSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

// Mock Inngest run service
const mockFetchUserInngestRuns = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inngest/run-service/fetch-user-inngest-runs", () => ({
  fetchUserInngestRuns: mockFetchUserInngestRuns,
}));

// Mock Drizzle database
const mockDbData = vi.hoisted(() => ({
  chats: [] as any[],
  messages: [] as any[],
  workflowRuns: [] as any[],
  workflowNodes: [] as any[],
  translations: [] as any[],
  kbDocs: [] as any[],
  knowledgebases: [] as any[],
}));

const mockWhere = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());

vi.mock("@/drizzle/db", () => {
  const queryBuilder = {
    from: vi.fn((table: any) => {
      if (table === chat) {
        return {
          where: vi.fn().mockImplementation(() => Promise.resolve(mockDbData.chats)),
        };
      }
      if (table === message) {
        return {
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.messages)),
        };
      }
      if (table === workflowRun) {
        return {
          leftJoin: vi.fn().mockReturnValue({
            where: vi
              .fn()
              .mockImplementation(() => Promise.resolve(mockDbData.workflowRuns)),
          }),
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.workflowRuns)),
        };
      }
      if (table === workflowNode) {
        return {
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.workflowNodes)),
        };
      }
      if (table === workflowTranslation) {
        return {
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.translations)),
        };
      }
      if (table === kbDocument) {
        return {
          innerJoin: vi.fn().mockReturnValue({
            where: vi
              .fn()
              .mockImplementation(() => Promise.resolve(mockDbData.kbDocs)),
          }),
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.kbDocs)),
        };
      }
      if (table === knowledgebase) {
        return {
          where: vi
            .fn()
            .mockImplementation(() => Promise.resolve(mockDbData.knowledgebases)),
        };
      }
      return {
        where: mockWhere,
      };
    }),
  };

  mockSelect.mockReturnValue(queryBuilder);

  return {
    db: {
      select: mockSelect,
    },
  };
});

import { listJobs } from "@/actions/jobs/list-jobs";

describe("listJobs Server Action", () => {
  const mockUser = { id: "user-123", email: "test@example.com" };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({
      user: mockUser,
      session: { id: "session-abc" },
    });
    mockDbData.chats = [];
    mockDbData.messages = [];
    mockDbData.workflowRuns = [];
    mockDbData.workflowNodes = [];
    mockDbData.translations = [];
    mockDbData.kbDocs = [];
    mockDbData.knowledgebases = [];
  });

  describe("Authentication", () => {
    it("returns unauthorized error when session is missing", async () => {
      const { AppException } = await import("@/lib/error/app-exception");
      const { ERROR_CODE } = await import("@/lib/error/error-code");
      mockRequireSession.mockRejectedValueOnce(
        new AppException({
          code: ERROR_CODE.UNAUTHORIZED,
          message: "Unauthorized",
        }),
      );

      const res = await listJobs();
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "UNAUTHORIZED",
          message: "Unauthorized",
        }),
      });
    });
  });

  describe("Offline resilience & Empty states", () => {
    it("returns offline flag and empty jobs when run-service reports offline", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: false, error: { code: "UPSTREAM_HTTP", message: "Inngest daemon unreachable" } });

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result).toEqual({
        jobs: [],
        offline: true,
        error: "Inngest daemon unreachable",
      });
      // Only the parallel active workflow runs query runs; no entity enrichment queries run.
      expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    it("returns empty jobs list when no runs exist", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result).toEqual({
        jobs: [],
      });
      // Only the parallel active workflow runs query runs; no entity enrichment queries run.
      expect(mockSelect).toHaveBeenCalledTimes(1);
    });
  });

  describe("Successful Retrieval and Database Enrichment", () => {
    it("enriches chat job with title and direct chat URL", async () => {
      const rawJob: JobItem = {
        id: "run-chat-1",
        functionId: "fn-chat",
        functionName: "Generate Chat",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "chat-100",
        url: "/chats/chat-100",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.chats = [
        {
          id: "chat-100",
          title: "My Research Chat",
          projectId: null,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.title).toBe("My Research Chat");
      expect(enriched.url).toBe(ROUTES.CHATS.detail("chat-100"));
      expect(enriched.entityDeleted).toBe(false);
    });

    it("enriches chat job with project chat URL when projectId is present", async () => {
      const rawJob: JobItem = {
        id: "run-chat-2",
        functionId: "fn-chat",
        functionName: "Generate Chat",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "chat-200",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.chats = [
        {
          id: "chat-200",
          title: "Project Architecture Discussion",
          projectId: "project-abc",
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.title).toBe("Project Architecture Discussion");
      expect(enriched.url).toBe(ROUTES.PROJECTS.chat("project-abc", "chat-200"));
      expect(enriched.entityDeleted).toBe(false);
    });

    it.each([
      { runStatus: "RUNNING", entityStatus: "running", expectedStatus: "RUNNING" },
      { runStatus: "COMPLETED", entityStatus: "completed", expectedStatus: "COMPLETED" },
      { runStatus: "COMPLETED", entityStatus: "failed", expectedStatus: "FAILED" },
    ] as const)("enriches workflow job with workflow name and runs URL ($runStatus / $entityStatus)", async ({ runStatus, entityStatus, expectedStatus }) => {
      const rawJob: JobItem = {
        id: "run-wf-1",
        functionId: "fn-workflow",
        functionName: "Execute Workflow",
        eventName: "workflows/execute.run",
        type: "workflow",
        title: "DAG Workflow",
        status: runStatus,
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "run-wf-1",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.workflowRuns = [
        {
          id: "run-wf-1",
          workflowId: "wf-xyz",
          workflowName: "CSV to JSON Processor",
          status: entityStatus,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.title).toBe("CSV to JSON Processor");
      expect(enriched.url).toBe(
        ROUTES.WORKFLOWS.AUTOMATIONS.runs("wf-xyz", "run-wf-1"),
      );
      expect(enriched.entityDeleted).toBe(false);
      expect(enriched.status).toBe(expectedStatus);
      expect(enriched.errorMessage).toBe(
        expectedStatus === "FAILED" ? "Job execution failed" : undefined,
      );
    });

    it.each([
      { runStatus: "RUNNING", entityStatus: "running", expectedStatus: "RUNNING" },
      { runStatus: "COMPLETED", entityStatus: "completed", expectedStatus: "COMPLETED" },
      { runStatus: "COMPLETED", entityStatus: "failed", expectedStatus: "FAILED" },
    ] as const)("enriches translation job with language pair and translation URL ($runStatus / $entityStatus)", async ({ runStatus, entityStatus, expectedStatus }) => {
      const rawJob: JobItem = {
        id: "run-trans-1",
        functionId: "fn-translate",
        functionName: "Execute Translate",
        eventName: "workflows/translate.execute",
        type: "translation",
        title: "Document Translation",
        status: runStatus,
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "trans-500",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.translations = [
        {
          id: "trans-500",
          sourceLanguage: "English",
          targetLanguage: "Spanish",
          status: entityStatus,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.subtitle).toBe("English → Spanish");
      expect(enriched.url).toBe(ROUTES.WORKFLOWS.TRANSLATION.path);
      expect(enriched.entityDeleted).toBe(false);
      expect(enriched.status).toBe(expectedStatus);
      expect(enriched.errorMessage).toBe(
        expectedStatus === "FAILED" ? "Job execution failed" : undefined,
      );
    });

    it("enriches KB document ingest job with document name and KB URL", async () => {
      const rawJob: JobItem = {
        id: "run-kb-doc-1",
        functionId: "fn-kb-ingest",
        functionName: "Ingest Document",
        eventName: "knowledgebase/document.ingest",
        type: "kb-ingest",
        title: "Document Ingestion",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "doc-999",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.kbDocs = [
        {
          id: "doc-999",
          name: "Annual-Report-2026.pdf",
          kbId: "kb-444",
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.title).toBe("Annual-Report-2026.pdf");
      expect(enriched.url).toBe(ROUTES.KNOWLEDGEBASES.detail("kb-444"));
      expect(enriched.entityDeleted).toBe(false);
    });

    it("enriches KB reindex job with KB name and KB URL", async () => {
      const rawJob: JobItem = {
        id: "run-kb-reindex-1",
        functionId: "fn-kb-reindex",
        functionName: "Reindex Knowledge Base",
        eventName: "knowledgebase/reindex",
        type: "kb-reindex",
        title: "Knowledge Base Reindex",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "kb-777",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.knowledgebases = [
        {
          id: "kb-777",
          name: "Company Policies",
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.title).toBe("Company Policies");
      expect(enriched.url).toBe(ROUTES.KNOWLEDGEBASES.detail("kb-777"));
      expect(enriched.entityDeleted).toBe(false);
    });
  });

  describe("Deleted Entity Fallback Handling", () => {
    it("handles deleted chat entity by setting fallback title, clearing URL, and marking entityDeleted", async () => {
      const rawJob: JobItem = {
        id: "run-chat-del",
        functionId: "fn-chat",
        functionName: "Generate Chat",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        entityId: "deleted-chat-id",
        url: "/chats/deleted-chat-id",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      // No chats found in DB
      mockDbData.chats = [];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.entityDeleted).toBe(true);
      expect(enriched.title).toBe("Chat (Deleted or Unavailable)");
      expect(enriched.url).toBeUndefined();
    });

    it("handles deleted workflow entity", async () => {
      const rawJob: JobItem = {
        id: "run-wf-del",
        functionId: "fn-workflow",
        functionName: "Execute Workflow",
        eventName: "workflows/execute.run",
        type: "workflow",
        title: "DAG Workflow",
        status: "FAILED",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "deleted-run-id",
        url: "/workflow-builder?runId=deleted-run-id",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.workflowRuns = [];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.entityDeleted).toBe(true);
      expect(enriched.title).toBe("Workflow (Deleted or Unavailable)");
      expect(enriched.url).toBeUndefined();
    });

    it("handles deleted translation entity", async () => {
      const rawJob: JobItem = {
        id: "run-trans-del",
        functionId: "fn-trans",
        functionName: "Translate",
        eventName: "workflows/translate.execute",
        type: "translation",
        title: "Document Translation",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "deleted-trans-id",
        url: "/translation",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.translations = [];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.entityDeleted).toBe(true);
      expect(enriched.title).toBe("Translation (Deleted or Unavailable)");
      expect(enriched.url).toBeUndefined();
    });

    it("handles deleted KB document entity", async () => {
      const rawJob: JobItem = {
        id: "run-kb-doc-del",
        functionId: "fn-kb-ingest",
        functionName: "Ingest",
        eventName: "knowledgebase/document.ingest",
        type: "kb-ingest",
        title: "Document Ingestion",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "deleted-doc-id",
        url: "/knowledgebases",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.kbDocs = [];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.entityDeleted).toBe(true);
      expect(enriched.title).toBe("Document (Deleted or Unavailable)");
      expect(enriched.url).toBeUndefined();
    });

    it("handles deleted KB reindex entity", async () => {
      const rawJob: JobItem = {
        id: "run-kb-del",
        functionId: "fn-kb-reindex",
        functionName: "Reindex",
        eventName: "knowledgebase/reindex",
        type: "kb-reindex",
        title: "Knowledge Base Reindex",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "deleted-kb-id",
        url: "/knowledgebases/deleted-kb-id",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.knowledgebases = [];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      const enriched = result.jobs[0];
      expect(enriched.entityDeleted).toBe(true);
      expect(enriched.title).toBe("Knowledge Base (Deleted or Unavailable)");
      expect(enriched.url).toBeUndefined();
    });
  });

  describe("Edge cases & Defensive handling", () => {
    it("preserves jobs with no entityId without marking entityDeleted", async () => {
      const rawJob: JobItem = {
        id: "run-other-1",
        functionId: "fn-other",
        functionName: "Sync Task",
        eventName: "custom/sync.task",
        type: "other",
        title: "Custom Sync Task",
        subtitle: "Background Sync",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: "2026-09-28T10:00:01Z",
        endedAt: null,
        url: "/settings",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0]).toEqual(rawJob);
      expect(result.jobs[0].entityDeleted).toBeUndefined();
      // Only the parallel active workflow runs query runs; no entity enrichment queries run.
      expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    it("returns stopped completed chat runs as cancelled when filtering cancelled jobs", async () => {
      const job: JobItem = {
        id: "run-stopped",
        functionId: "fn-chat",
        functionName: "Chat",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "COMPLETED",
        queuedAt: "2026-09-28T09:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "chat-1",
      };
      mockFetchUserInngestRuns.mockResolvedValueOnce({
        ok: true,
        value: [job, { ...job, id: "run-completed" }],
      });
      mockDbData.chats = [{ id: "chat-1", title: "Chat", projectId: null }];
      mockDbData.messages = [
        { chatId: "chat-1", metadata: JSON.stringify({ stopped: true, stoppedRunId: "run-stopped" }) },
        { chatId: "chat-1", metadata: JSON.stringify({ stopped: true, stoppedRunId: "run-another" }) },
        { chatId: "chat-1", metadata: JSON.stringify({ stopped: false }) },
      ];

      const result = await listJobs({ status: ["CANCELLED"] });

      expect(mockFetchUserInngestRuns).toHaveBeenCalledWith(
        "user-123",
        expect.objectContaining({ status: ["CANCELLED", "COMPLETED"] }),
      );
      expect(result.ok && result.value.jobs).toEqual([
        expect.objectContaining({ id: "run-stopped", status: "CANCELLED" }),
      ]);
    });

    it("deduplicates entity IDs when multiple jobs share the same entityId", async () => {
      const job1: JobItem = {
        id: "run-1",
        functionId: "fn-chat",
        functionName: "Chat 1",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "COMPLETED",
        queuedAt: "2026-09-28T09:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "same-chat-id",
      };
      const job2: JobItem = {
        id: "run-2",
        functionId: "fn-chat",
        functionName: "Chat 2",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Chat Response",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "same-chat-id",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [job1, job2] });

      mockDbData.chats = [
        {
          id: "same-chat-id",
          title: "Deduplicated Chat",
          projectId: null,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(2);
      expect(result.jobs[0].title).toBe("Deduplicated Chat");
      expect(result.jobs[1].title).toBe("Deduplicated Chat");
    });

    it("handles jobs with 'other' type and an entityId without modifying them", async () => {
      const rawJob: JobItem = {
        id: "run-other-entity",
        functionId: "fn-other",
        functionName: "Sync Task",
        eventName: "custom/sync.task",
        type: "other",
        title: "Custom Sync Task",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "custom-entity-123",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0].title).toBe("Custom Sync Task");
      expect(result.jobs[0].entityDeleted).toBeUndefined();
    });

    it("falls back to job title when chat record has empty title", async () => {
      const rawJob: JobItem = {
        id: "run-chat-empty-title",
        functionId: "fn-chat",
        functionName: "Generate Chat",
        eventName: "chat/response.generate",
        type: "chat",
        title: "Default Chat Title",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "chat-empty",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.chats = [
        {
          id: "chat-empty",
          title: "",
          projectId: null,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs[0].title).toBe("Default Chat Title");
    });

    it("keeps workflow title when workflowName is not present in record", async () => {
      const rawJob: JobItem = {
        id: "run-wf-no-name",
        functionId: "fn-workflow",
        functionName: "Execute Workflow",
        eventName: "workflows/execute.run",
        type: "workflow",
        title: "Default Workflow Title",
        status: "RUNNING",
        queuedAt: "2026-09-28T10:00:00Z",
        startedAt: null,
        endedAt: null,
        entityId: "run-wf-no-name",
      };

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [rawJob] });

      mockDbData.workflowRuns = [
        {
          id: "run-wf-no-name",
          workflowId: "wf-xyz",
          workflowName: null,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const result = (res as any).value;

      expect(result.jobs[0].title).toBe("Default Workflow Title");
      expect(result.jobs[0].url).toBe(
        ROUTES.WORKFLOWS.AUTOMATIONS.runs("wf-xyz", "run-wf-no-name"),
      );
    });

    it("forwards filter options to fetchUserInngestRuns", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });

      const options = { status: ["RUNNING" as const], limit: 10 };
      await listJobs(options);

      expect(mockFetchUserInngestRuns).toHaveBeenCalledWith(
        mockUser.id,
        options,
      );
    });

    it("enriches workflow job awaiting human review with approval metadata", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "inngest-wf-1",
            functionId: "fn-workflow",
            functionName: "Workflow Runner",
            eventName: "workflows/execute.run",
            type: "workflow",
            title: "DAG Workflow",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: null,
            entityId: "run-review-1",
          },
        ] });

      mockDbData.workflowRuns = [
        {
          id: "run-review-1",
          workflowId: "wf-1",
          workflowName: "Expense Approval",
          status: "awaiting_review",
          currentNodeId: "node-review",
          nodeStates: {
            "node-review": {
              status: "awaiting_review",
              gateId: "gate-99",
              reviewPhase: "before",
            },
          },
        },
      ];
      mockDbData.workflowNodes = [{ id: "node-review", name: "Manager Signoff" }];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const job = (res as any).value.jobs[0];
      expect(job.approval).toEqual({
        kind: "workflow-review",
        runId: "run-review-1",
        nodeId: "node-review",
        nodeName: "Manager Signoff",
        gateId: "gate-99",
        reviewPhase: "before",
      });
    });

    it("enriches running chat job with pending tool approvals from currentLeafId message", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "inngest-chat-1",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: null,
            entityId: "chat-1",
          },
          {
            id: "inngest-chat-2",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response No Approval",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: null,
            entityId: "chat-2",
          },
        ] });

      mockDbData.chats = [
        {
          id: "chat-1",
          title: "Ops Chat",
          projectId: null,
          currentLeafId: "msg-leaf-1",
        },
        {
          id: "chat-2",
          title: "Plain Chat",
          projectId: null,
          currentLeafId: "msg-leaf-2",
        },
      ];
      mockDbData.messages = [
        {
          id: "msg-leaf-1",
          metadata: JSON.stringify({
            pendingApprovals: [
              {
                approvalId: "app-1",
                toolCallId: "tc-1",
                toolName: "run_query",
                args: { sql: "SELECT 1" },
                signature: "sig-1",
              },
            ],
          }),
        },
        {
          id: "msg-leaf-2",
          metadata: JSON.stringify({ pendingApprovals: [] }),
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const job = (res as any).value.jobs[0];
      expect((res as any).value.jobs[1].approval).toBeUndefined();
      expect(job.approval).toEqual({
        kind: "chat-tool",
        assistantMessageId: "msg-leaf-1",
        pendingApprovals: [
          {
            approvalId: "app-1",
            toolCallId: "tc-1",
            toolName: "run_query",
            args: { sql: "SELECT 1" },
            signature: "sig-1",
          },
        ],
      });
    });

    it("enriches COMPLETED orchestrator chat job with pending tool approvals", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "inngest-chat-completed-approval",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: "2026-09-28T10:00:05Z",
            entityId: "chat-completed",
          },
        ] });

      mockDbData.chats = [
        {
          id: "chat-completed",
          title: "Paused Orchestrator Chat",
          projectId: null,
          currentLeafId: "msg-leaf-completed",
        },
      ];
      mockDbData.messages = [
        {
          id: "msg-leaf-completed",
          metadata: JSON.stringify({
            pendingApprovals: [
              {
                approvalId: "app-comp-1",
                toolCallId: "tc-comp-1",
                toolName: "create_skill",
                args: { name: "test" },
                signature: "sig-comp-1",
              },
            ],
          }),
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const job = (res as any).value.jobs[0];
      expect(job.approval).toEqual({
        kind: "chat-tool",
        assistantMessageId: "msg-leaf-completed",
        pendingApprovals: [
          {
            approvalId: "app-comp-1",
            toolCallId: "tc-comp-1",
            toolName: "create_skill",
            args: { name: "test" },
            signature: "sig-comp-1",
          },
        ],
      });
    });

    it("enriches workflow job awaiting_tool_approval with pendingToolApprovals and returns undefined when none", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "inngest-wf-tool-1",
            functionId: "workflow-run",
            functionName: "Workflow Runner",
            eventName: "workflows/execute.run",
            type: "workflow",
            title: "Tool Approval Flow",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: null,
            entityId: "run-tool-1",
          },
          {
            id: "inngest-wf-tool-2",
            functionId: "workflow-run",
            functionName: "Workflow Runner",
            eventName: "workflows/execute.run",
            type: "workflow",
            title: "Empty Tool Approval Flow",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: "2026-09-28T10:00:01Z",
            endedAt: null,
            entityId: "run-tool-2",
          },
        ] });

      mockDbData.workflowRuns = [
        {
          id: "run-tool-1",
          workflowId: "wf-1",
          workflowName: "Tool Flow",
          status: "awaiting_tool_approval",
          currentNodeId: "node-tool-1",
          nodeStates: {
            "node-tool-1": {
              gateId: "gate-tool-1",
              pendingToolApprovals: [
                {
                  approvalId: "app-wf-1",
                  toolCallId: "tc-wf-1",
                  toolName: "send_email",
                  args: { to: "a@b.com" },
                  signature: "sig-wf-1",
                },
              ],
            },
          },
        },
        {
          id: "run-tool-2",
          workflowId: "wf-2",
          workflowName: "Empty Tool Flow",
          status: "awaiting_tool_approval",
          currentNodeId: "node-tool-2",
          nodeStates: {
            "node-tool-2": {
              gateId: "gate-tool-2",
              pendingToolApprovals: [],
            },
          },
        },
      ];
      mockDbData.workflowNodes = [{ id: "node-tool-1", name: "Send Email Node" }];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs;
      expect(jobs[0].approval).toEqual({
        kind: "workflow-tool",
        runId: "run-tool-1",
        nodeId: "node-tool-1",
        nodeName: "Send Email Node",
        gateId: "gate-tool-1",
        pendingApprovals: [
          {
            approvalId: "app-wf-1",
            toolCallId: "tc-wf-1",
            toolName: "send_email",
            args: { to: "a@b.com" },
            signature: "sig-wf-1",
          },
        ],
      });
      expect(jobs[1].approval).toBeUndefined();
    });

    it("rejects invalid listJobs options with INVALID_INPUT without querying Inngest", async () => {
      const tooHigh = await listJobs({ limit: 500 });
      expect(tooHigh).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });

      const tooLow = await listJobs({ limit: 0 });
      expect(tooLow).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });

      const nonInt = await listJobs({ limit: 1.5 });
      expect(nonInt).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });

      const badStatus = await listJobs({ status: ["INVALID" as any] });
      expect(badStatus).toEqual({
        ok: false,
        error: expect.objectContaining({ code: "INVALID_INPUT" }),
      });

      expect(mockFetchUserInngestRuns).not.toHaveBeenCalled();

      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });
      const valid = await listJobs({ limit: 25, status: ["RUNNING", "COMPLETED"] });
      expect(valid.ok).toBe(true);
      expect(mockFetchUserInngestRuns).toHaveBeenCalledWith("user-123", {
        limit: 25,
        status: ["RUNNING", "COMPLETED"],
      });
    });

    it("deduplicates runningChatLeafIds for message query and attaches approval only to RUNNING over historical COMPLETED runs", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "run-hist-1",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T09:00:00Z",
            startedAt: "2026-09-28T09:00:01Z",
            endedAt: "2026-09-28T09:00:10Z",
            entityId: "chat-dup",
          },
          {
            id: "run-active",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "RUNNING",
            queuedAt: "2026-09-28T10:00:00Z",
            startedAt: null,
            endedAt: null,
            entityId: "chat-dup",
          },
          {
            id: "run-hist-2",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T09:30:00Z",
            startedAt: "2026-09-28T09:30:01Z",
            endedAt: "2026-09-28T09:30:10Z",
            entityId: "chat-dup",
          },
          {
            id: "run-hist-3",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T09:45:00Z",
            startedAt: "2026-09-28T09:45:01Z",
            endedAt: "2026-09-28T09:45:10Z",
            entityId: "chat-dup",
          },
        ] });

      mockDbData.chats = [
        {
          id: "chat-dup",
          title: "Busy Chat",
          projectId: null,
          currentLeafId: "msg-leaf-dup",
        },
      ];
      mockDbData.messages = [
        {
          id: "msg-leaf-dup",
          metadata: JSON.stringify({
            pendingApprovals: [
              {
                approvalId: "app-dup-1",
                toolCallId: "tc-dup-1",
                toolName: "run_query",
                args: { sql: "SELECT 1" },
                signature: "sig-dup-1",
              },
            ],
          }),
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];

      // message inArray must receive deduplicated leaf IDs
      expect(inArray).toHaveBeenCalledWith(message.id, ["msg-leaf-dup"]);

      // Only the RUNNING run gets the approval
      expect(jobs[0].approval).toBeUndefined();
      expect(jobs[1].approval).toEqual({
        kind: "chat-tool",
        assistantMessageId: "msg-leaf-dup",
        pendingApprovals: [
          {
            approvalId: "app-dup-1",
            toolCallId: "tc-dup-1",
            toolName: "run_query",
            args: { sql: "SELECT 1" },
            signature: "sig-dup-1",
          },
        ],
      });
      expect(jobs[2].approval).toBeUndefined();
      expect(jobs[3].approval).toBeUndefined();
    });

    it("attaches approval only to the most recent COMPLETED run when no RUNNING run exists", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "run-c-old",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T08:00:00Z",
            startedAt: "2026-09-28T08:00:01Z",
            endedAt: "2026-09-28T08:00:10Z",
            entityId: "chat-parked",
          },
          {
            id: "run-c-newest",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T11:00:00Z",
            startedAt: "2026-09-28T11:00:01Z",
            endedAt: "2026-09-28T11:00:10Z",
            entityId: "chat-parked",
          },
          {
            id: "run-c-mid",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "COMPLETED",
            queuedAt: "2026-09-28T09:00:00Z",
            startedAt: "2026-09-28T09:00:01Z",
            endedAt: "2026-09-28T09:00:10Z",
            entityId: "chat-parked",
          },
        ] });

      mockDbData.chats = [
        {
          id: "chat-parked",
          title: "Parked Chat",
          projectId: null,
          currentLeafId: "msg-leaf-parked",
        },
      ];
      mockDbData.messages = [
        {
          id: "msg-leaf-parked",
          metadata: JSON.stringify({
            pendingApprovals: [
              {
                approvalId: "app-p-1",
                toolCallId: "tc-p-1",
                toolName: "create_skill",
                args: {},
                signature: "sig-p-1",
              },
            ],
          }),
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];
      expect(jobs[0].approval).toBeUndefined();
      expect(jobs[1].approval).toBeDefined();
      expect(jobs[2].approval).toBeUndefined();
    });

    it("prefers the most recent RUNNING run using startedAt falling back to queuedAt", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [
          {
            id: "run-r-queued-only",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "RUNNING",
            queuedAt: "2026-09-28T09:00:00Z",
            startedAt: null,
            endedAt: null,
            entityId: "chat-r2",
          },
          {
            id: "run-r-started",
            functionId: "chat-response",
            functionName: "Chat Runner",
            eventName: "chat/response.generate",
            type: "chat",
            title: "Chat Response",
            status: "RUNNING",
            queuedAt: "2026-09-28T09:59:00Z",
            startedAt: "2026-09-28T10:00:00Z",
            endedAt: null,
            entityId: "chat-r2",
          },
        ] });

      mockDbData.chats = [
        {
          id: "chat-r2",
          title: "Dual Running Chat",
          projectId: null,
          currentLeafId: "msg-leaf-r2",
        },
      ];
      mockDbData.messages = [
        {
          id: "msg-leaf-r2",
          metadata: JSON.stringify({
            pendingApprovals: [
              {
                approvalId: "app-r2-1",
                toolCallId: "tc-r2-1",
                toolName: "run_query",
                args: {},
                signature: "sig-r2-1",
              },
            ],
          }),
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];
      expect(jobs[0].approval).toBeUndefined();
      expect(jobs[1].approval).toBeDefined();
    });
  });

  describe("Active DB workflow run merge (WF9-02)", () => {
    const createdAt = new Date("2026-12-29T10:00:00.000Z");
    const updatedAt = new Date("2026-12-29T10:00:05.000Z");

    it("synthesizes active running DB workflow runs omitted by Inngest even when Inngest returns empty", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });
      mockDbData.workflowRuns = [
        {
          id: "wf-run-active-1",
          workflowId: "wf-1",
          workflowName: "Slow AI Pipeline",
          status: "running",
          currentNodeId: null,
          nodeStates: {},
          createdAt,
          updatedAt,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];

      expect(jobs).toEqual([
        {
          id: "workflow-run:wf-run-active-1",
          functionId: "run-workflow-automation",
          functionName: "run-workflow-automation",
          eventName: "workflows/execute.run",
          type: "workflow",
          title: "Slow AI Pipeline",
          status: "RUNNING",
          queuedAt: createdAt.toISOString(),
          startedAt: updatedAt.toISOString(),
          endedAt: null,
          url: ROUTES.WORKFLOWS.AUTOMATIONS.runs("wf-1", "wf-run-active-1"),
          entityId: "wf-run-active-1",
          entityDeleted: false,
        },
      ]);
    });

    it("synthesizes pending DB workflow runs as QUEUED with null startedAt and fallback title", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });
      mockDbData.workflowRuns = [
        {
          id: "wf-run-pending-1",
          workflowId: "wf-2",
          workflowName: null,
          status: "pending",
          currentNodeId: null,
          nodeStates: {},
          createdAt,
          updatedAt,
        },
      ];

      const res = await listJobs({ status: ["QUEUED"] });
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];

      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        id: "workflow-run:wf-run-pending-1",
        title: "DAG Workflow",
        status: "QUEUED",
        queuedAt: createdAt.toISOString(),
        startedAt: null,
        endedAt: null,
        entityId: "wf-run-pending-1",
        entityDeleted: false,
      });
    });

    it("deduplicates DB workflow runs already returned by Inngest", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({
        ok: true,
        value: [
          {
            id: "inngest-real-ulid",
            functionId: "run-workflow-automation",
            functionName: "run-workflow-automation",
            eventName: "workflows/execute.run",
            type: "workflow",
            title: "DAG Workflow",
            status: "RUNNING",
            queuedAt: createdAt.toISOString(),
            startedAt: updatedAt.toISOString(),
            endedAt: null,
            entityId: "wf-run-dup-1",
          },
        ],
      });
      mockDbData.workflowRuns = [
        {
          id: "wf-run-dup-1",
          workflowId: "wf-1",
          workflowName: "Deduped Workflow",
          status: "running",
          currentNodeId: null,
          nodeStates: {},
          createdAt,
          updatedAt,
        },
      ];

      const res = await listJobs();
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];

      expect(jobs).toHaveLength(1);
      expect(jobs[0].id).toBe("inngest-real-ulid");
      expect(jobs[0].title).toBe("Deduped Workflow");
    });

    it("filters out synthetic DB workflow runs when options.status excludes them", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });
      mockDbData.workflowRuns = [
        {
          id: "wf-run-running-1",
          workflowId: "wf-1",
          workflowName: "Running Flow",
          status: "running",
          currentNodeId: null,
          nodeStates: {},
          createdAt,
          updatedAt,
        },
      ];

      const res = await listJobs({ status: ["COMPLETED"] });
      expect(res.ok).toBe(true);
      expect((res as any).value.jobs).toEqual([]);
    });

    it("attaches approval metadata and node name to synthetic awaiting workflow runs", async () => {
      mockFetchUserInngestRuns.mockResolvedValueOnce({ ok: true, value: [] });
      mockDbData.workflowRuns = [
        {
          id: "wf-run-review-synth",
          workflowId: "wf-3",
          workflowName: "Approval Flow",
          status: "awaiting_review",
          currentNodeId: "node-rev-1",
          nodeStates: {
            "node-rev-1": {
              status: "awaiting_review",
              gateId: "gate-synth-1",
              reviewPhase: "before",
            },
          },
          createdAt,
          updatedAt,
        },
      ];
      mockDbData.workflowNodes = [{ id: "node-rev-1", name: "Human Gate" }];

      const res = await listJobs({ status: ["RUNNING"] });
      expect(res.ok).toBe(true);
      const jobs = (res as any).value.jobs as JobItem[];

      expect(jobs).toHaveLength(1);
      expect(jobs[0].approval).toEqual({
        kind: "workflow-review",
        runId: "wf-run-review-synth",
        nodeId: "node-rev-1",
        nodeName: "Human Gate",
        gateId: "gate-synth-1",
        reviewPhase: "before",
      });
    });
  });
});
