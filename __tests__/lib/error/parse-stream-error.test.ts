import { describe, expect, it } from "vitest";
import { parseStreamError } from "@/lib/error/parse-stream-error";

describe("parseStreamError", () => {
  it("preserves known codes and approved metadata only", () => {
    const event = {
      type: "error",
      code: "MODEL_MALFORMED_ID",
      message: "Some models have invalid IDs",
      invalidCount: 2,
      internal: { diagnostic: "private diagnostic" },
    };
    expect(parseStreamError(event, "Fallback")).toEqual({
      type: "error",
      code: "MODEL_MALFORMED_ID",
      message: "Some models have invalid IDs",
      invalidCount: 2,
    });
  });

  it("accepts a legacy event without a code", () => {
    const event = { type: "error", message: "Generation did not complete" };
    expect(parseStreamError(event, "Fallback")).toEqual(event);
  });

  it("masks unknown wire codes without exposing their text", () => {
    expect(parseStreamError({
      type: "error",
      code: "UNRECOGNIZED_ERROR",
      message: "private diagnostic",
    }, "Fallback")).toEqual({ type: "error", message: "Fallback" });
  });

  it("does not swallow a programmer exception during parsing", () => {
    const defect = new Error("Getter defect");
    const event = {
      get type() {
        throw defect;
      },
    };
    expect(() => parseStreamError(event, "Fallback")).toThrow(defect);
  });

});
