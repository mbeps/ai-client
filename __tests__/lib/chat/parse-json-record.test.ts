import { describe, expect, it } from "vitest";
import { parseJsonRecord } from "@/lib/chat/parse-json-record";

describe("parseJsonRecord", () => {
  it("parses valid JSON object strings", () => {
    expect(parseJsonRecord('{"a":1,"nested":{"ok":true}}')).toEqual({
      a: 1,
      nested: { ok: true },
    });
  });

  it("returns plain object records as-is", () => {
    const input = { b: "x", count: 2 };
    expect(parseJsonRecord(input)).toEqual({ b: "x", count: 2 });
  });

  it("returns null for invalid JSON strings", () => {
    expect(parseJsonRecord("{bad")).toBeNull();
    expect(parseJsonRecord("")).toBeNull();
  });

  it("returns null for JSON arrays and JS arrays", () => {
    expect(parseJsonRecord("[1,2,3]")).toBeNull();
    expect(parseJsonRecord([1, 2, 3])).toBeNull();
  });

  it("returns null for JSON primitive strings and non-object values", () => {
    expect(parseJsonRecord('"str"')).toBeNull();
    expect(parseJsonRecord("123")).toBeNull();
    expect(parseJsonRecord("null")).toBeNull();
    expect(parseJsonRecord(null)).toBeNull();
    expect(parseJsonRecord(undefined)).toBeNull();
    expect(parseJsonRecord(42)).toBeNull();
    expect(parseJsonRecord(true)).toBeNull();
  });
});
