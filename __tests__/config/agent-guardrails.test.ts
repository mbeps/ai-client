import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";

describe("config/agent-guardrails", () => {
  it("exports DEFAULT_AGENT_GUARDRAILS with expected defaults", () => {
    expect(DEFAULT_AGENT_GUARDRAILS).toEqual({
      maxSteps: 10,
      scratchpadAccess: "read_write",
      isolateTools: true,
    });
  });
});
