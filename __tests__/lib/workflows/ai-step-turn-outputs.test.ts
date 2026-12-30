import { NonRetriableError } from "inngest";
import { describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import {
  classifyAiStepError,
  collectStepTurnOutputs,
  extractResumedToolResults,
} from "@/lib/workflows/ai-step-turn-outputs";

describe("ai-step-turn-outputs & resumed tool fallback", () => {
  it("collectStepTurnOutputs handles write_* tools, args path extraction, non-artifact payloads, and empty steps", async () => {
    const emit = vi.fn();
    const out = await collectStepTurnOutputs({
      steps: [
        {},
        {
          toolCalls: [
            { toolCallId: "t1", toolName: "write_cell", args: { file_path: "/tmp/args.xlsx" } },
            { toolCallId: "t2", toolName: "manage_artifact", input: {} },
          ],
          toolResults: [
            { toolCallId: "t1", toolName: "write_cell", output: "ok" },
            { toolCallId: "t2", toolName: "manage_artifact", result: { ok: true } },
          ],
        },
      ],
      resumedResults: [],
      toolSourceMap: { write_cell: "ExcelMCP", manage_artifact: "Internal" },
      nodeId: "n1",
      initialWorkbookFilePath: null,
      emit,
    });

    expect(out.stepHasSpreadsheetMutations).toBe(true);
    expect(out.activeWorkbookFilePath).toBe("/tmp/args.xlsx");
    expect(out.stepArtifact).toBeNull();
    expect(out.toolCalls).toHaveLength(2);
  });

  it("collectStepTurnOutputs prioritizes AI SDK v7 output/input over legacy result/args and handles resumedResults", async () => {
    const emit = vi.fn();
    const out = await collectStepTurnOutputs({
      steps: [
        {
          toolCalls: [
            { toolCallId: "t2", toolName: "read_data", input: { id: "v7" }, args: { id: "legacy" } },
          ],
          toolResults: [
            { toolCallId: "t2", toolName: "read_data", output: { rows: 5 }, result: { rows: 0 } },
          ],
        },
      ],
      resumedResults: [
        { toolCallId: "t1", toolName: "manage_artifact", args: undefined, result: { type: "markdown", content: "# R1" } },
      ],
      toolSourceMap: { manage_artifact: "Internal", read_data: "ExcelMCP" },
      nodeId: "n1",
      initialWorkbookFilePath: null,
      emit,
    });

    expect(out.stepArtifact).toEqual({
      type: "markdown",
      title: "Artifact",
      content: "# R1",
    });
    expect(out.toolCalls[1]).toMatchObject({
      toolCallId: "t2",
      args: { id: "v7" },
      result: { rows: 5 },
    });
  });

  it("collectStepTurnOutputs collects persistedAttachmentIds and detects spreadsheet refs across resumed and live turns", async () => {
    const emit = vi.fn();
    const out = await collectStepTurnOutputs({
      steps: [
        {
          toolCalls: [
            { toolCallId: "t2", toolName: "download_file", input: {} },
            { toolCallId: "t3", toolName: "export_pdf", input: {} },
          ],
          toolResults: [
            {
              toolCallId: "t2",
              toolName: "download_file",
              output: {
                s3Persisted: true,
                attachmentId: "att-xlsx",
                filename: "report.xlsx",
              },
            },
            {
              toolCallId: "t3",
              toolName: "export_pdf",
              output: {
                s3Persisted: true,
                attachmentId: "  ",
              },
            },
          ],
        },
      ],
      resumedResults: [
        {
          toolCallId: "t1",
          toolName: "export_img",
          args: {},
          result: {
            s3Persisted: true,
            attachmentId: "att-img",
            filename: "chart.png",
            mimeType: "image/png",
          },
        },
        {
          toolCallId: "t0",
          toolName: "export_csv",
          args: {},
          result: {
            s3Persisted: true,
            attachmentId: "att-csv",
            mimeType: "text/csv",
          },
        },
      ],
      toolSourceMap: {
        download_file: "ExcelMCP",
        export_pdf: "PdfMCP",
        export_img: "ImgMCP",
        export_csv: "CsvMCP",
      },
      nodeId: "n1",
      initialWorkbookFilePath: null,
      emit,
    });

    expect(out.persistedAttachmentIds).toEqual([
      "att-img",
      "att-csv",
      "att-xlsx",
    ]);
    expect(out.hasPersistedSpreadsheet).toBe(true);

    const nonSheet = await collectStepTurnOutputs({
      steps: [
        {
          toolCalls: [{ toolCallId: "t1", toolName: "export_img", input: {} }],
          toolResults: [
            {
              toolCallId: "t1",
              toolName: "export_img",
              output: { s3Persisted: true, attachmentId: "att-png" },
            },
          ],
        },
      ],
      resumedResults: [],
      toolSourceMap: { export_img: "ImgMCP" },
      nodeId: "n1",
      initialWorkbookFilePath: null,
      emit,
    });
    expect(nonSheet.persistedAttachmentIds).toEqual(["att-png"]);
    expect(nonSheet.hasPersistedSpreadsheet).toBe(false);
  });

  it("extractResumedToolResults reconstructs Round 1 tool calls and unwrapped outputs", () => {
    expect(extractResumedToolResults(undefined)).toEqual([]);
    const results = extractResumedToolResults([
      { role: "user", content: "hi" },
      { role: "assistant", content: "plain string" },
      { role: "tool", content: "non-array" as any },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Calling tools" },
          { type: "tool-call", toolCallId: "tc-1", toolName: "read_sheet", input: { sheet: "S1" } },
          { type: "tool-call", toolCallId: "tc-2", toolName: "echo", input: { msg: "hi" } },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "tc-1",
            toolName: "read_sheet",
            output: { type: "json", value: { ok: true } },
          },
          {
            type: "tool-result",
            toolCallId: "tc-2",
            toolName: "echo",
            output: "raw-text" as any,
          },
          {
            type: "tool-approval-response",
            approvalId: "ap-x",
            approved: true,
          } as any,
        ],
      },
    ]);

    expect(results).toEqual([
      { toolCallId: "tc-1", toolName: "read_sheet", args: { sheet: "S1" }, result: { ok: true } },
      { toolCallId: "tc-2", toolName: "echo", args: { msg: "hi" }, result: "raw-text" },
    ]);
  });

  it("classifyAiStepError covers rate limit, generic Error, and non-Error values", () => {
    expect(classifyAiStepError(new ToolsNotSupportedError()).code).toBe(
      "TOOLS_NOT_SUPPORTED",
    );
    expect(classifyAiStepError(new VisionNotSupportedError()).code).toBe(
      "VISION_NOT_SUPPORTED",
    );
    expect(
      classifyAiStepError({ statusCode: 429, message: "Rate limit exceeded" }).code,
    ).toBe(ERROR_CODE.RATE_LIMIT);
    expect(
      classifyAiStepError(
        new NonRetriableError(
          "Invalid template expression '{{badhelper trigger}}' in workflow template",
        ),
      ),
    ).toEqual({
      code: ERROR_CODE.INVALID_INPUT,
      message:
        "Invalid template expression '{{badhelper trigger}}' in workflow template",
    });
    for (const error of [new Error("Custom error"), "non-error"]) {
      expect(classifyAiStepError(error)).toMatchObject({
        code: "INTERNAL",
        message: expect.stringContaining("Something went wrong"),
        ref: expect.any(String),
      });
    }
  });
});
