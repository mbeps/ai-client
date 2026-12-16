import { describe, expect, it } from "vitest";
import { groupModelsByProvider } from "@/lib/providers/group-models-by-provider";

interface TestModel {
  id: string;
  providerName: string;
}

describe("groupModelsByProvider", () => {
  it("returns empty array for empty input", () => {
    expect(groupModelsByProvider([])).toEqual([]);
  });

  it("groups models by providerName preserving insertion order", () => {
    const models: TestModel[] = [
      { id: "gpt-4o", providerName: "OpenAI" },
      { id: "claude-3-7", providerName: "Anthropic" },
      { id: "o3-mini", providerName: "OpenAI" },
      { id: "gemini-2.5", providerName: "Google" },
      { id: "claude-3-5", providerName: "Anthropic" },
    ];

    expect(groupModelsByProvider(models)).toEqual([
      {
        provider: "OpenAI",
        items: [
          { id: "gpt-4o", providerName: "OpenAI" },
          { id: "o3-mini", providerName: "OpenAI" },
        ],
      },
      {
        provider: "Anthropic",
        items: [
          { id: "claude-3-7", providerName: "Anthropic" },
          { id: "claude-3-5", providerName: "Anthropic" },
        ],
      },
      {
        provider: "Google",
        items: [{ id: "gemini-2.5", providerName: "Google" }],
      },
    ]);
  });
});
