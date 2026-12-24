import { describe, expect, it } from "vitest";
import {
  getInteractiveUiActions,
  groupInteractiveUiByCategory,
} from "@/config/interactive-ui-catalog-meta";
import { generativeUICatalog } from "@/lib/generative-ui/catalog";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";

describe("interactive-ui-catalog-meta", () => {
  it("categorizes every component in generativeUICatalog exactly once", () => {
    const groups = groupInteractiveUiByCategory();
    const seen = groups.flatMap(([, items]) => items.map((item) => item.name));

    expect(groups.length).toBe(4);
    expect(new Set(seen).size).toBe(seen.length);
    expect(new Set(seen)).toEqual(new Set(generativeUICatalog.componentNames));
  });

  it("provides a valid sample spec for every component", () => {
    const groups = groupInteractiveUiByCategory();

    for (const [, items] of groups) {
      for (const item of items) {
        const parsed = parseGenerativeUISpec(item.sampleSpec);
        expect(parsed.ok, `${item.name} sample spec failed to parse`).toBe(
          true,
        );
        if (parsed.ok) {
          const validated = generativeUICatalog.validate(parsed.spec);
          expect(
            validated.success,
            `${item.name} sample spec failed catalog validation: ${JSON.stringify(validated.error)}`,
          ).toBe(true);
        }
      }
    }
  });

  it("exposes slots and prop metadata derived from the catalog schemas", () => {
    const allItems = groupInteractiveUiByCategory().flatMap(
      ([, items]) => items,
    );
    const stack = allItems.find((item) => item.name === "Stack");
    const metric = allItems.find((item) => item.name === "Metric");

    expect(stack?.slots).toEqual(["default"]);
    expect(stack?.props.find((prop) => prop.name === "direction")?.type).toBe(
      '"vertical" | "horizontal"',
    );
    expect(metric?.slots).toEqual([]);
    expect(metric?.props.find((prop) => prop.name === "value")?.type).toBe(
      "string | number",
    );
    expect(metric?.props.find((prop) => prop.name === "label")?.required).toBe(
      true,
    );
  });

  it("exposes catalog actions with parameter metadata", () => {
    const actions = getInteractiveUiActions();

    expect(actions.map((action) => action.name)).toEqual(
      generativeUICatalog.actionNames,
    );
    const sendChat = actions.find(
      (action) => action.name === "sendChatMessage",
    );
    expect(sendChat?.params).toEqual([
      { name: "message", type: "string", required: true },
    ]);
  });
});
