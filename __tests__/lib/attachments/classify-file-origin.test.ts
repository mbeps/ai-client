import { describe, expect, it } from "vitest";
import { classifyFileOrigin } from "@/lib/attachments/classify-file-origin";

describe("classifyFileOrigin", () => {
  it("classifies assistant role as agent", () => {
    expect(classifyFileOrigin({ role: "assistant" })).toBe("agent");
  });

  it("classifies workflowRunId as agent", () => {
    expect(classifyFileOrigin({ workflowRunId: "run-123" })).toBe("agent");
  });

  it("classifies agent-outputs and workflow-outputs keys as agent", () => {
    expect(
      classifyFileOrigin({ key: "agent-outputs/u1/id-report.xlsx" }),
    ).toBe("agent");
    expect(
      classifyFileOrigin({ key: "workflow-outputs/u1/id-report.xlsx" }),
    ).toBe("agent");
  });

  it("classifies user uploads and empty inputs as user", () => {
    expect(
      classifyFileOrigin({
        role: "user",
        key: "attachments/u1/id-upload.xlsx",
        workflowRunId: null,
      }),
    ).toBe("user");
    expect(classifyFileOrigin({ workflowRunId: "   " })).toBe("user");
    expect(classifyFileOrigin({})).toBe("user");
  });
});
