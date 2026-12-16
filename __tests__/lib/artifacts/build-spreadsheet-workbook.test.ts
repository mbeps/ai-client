import * as xlsx from "xlsx";
import { describe, expect, it } from "vitest";
import { buildSpreadsheetWorkbook } from "@/lib/artifacts/build-spreadsheet-workbook";

describe("buildSpreadsheetWorkbook", () => {
  it("tolerates malformed rows in array and object sheets", () => {
    const wb = buildSpreadsheetWorkbook(xlsx, JSON.stringify({ sheets: [
      { name: "Array", data: [["header"], null, ["value"]] },
      { name: "Objects", data: [{ name: "Alice" }, null, 42] },
    ] }));
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Array, { header: 1, blankrows: true })).toEqual([["header"], [], ["value"]]);
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Objects)).toEqual([{ name: "Alice" }]);
  });
  it("builds multi-sheet workbook from AOA with {v} cell objects and sanitizes/dedupes <=31-char sheet names", () => {
    const longPrefix = "VeryLongDepartmentFinancialSummary";
    const content = JSON.stringify({
      sheets: [
        {
          name: `${longPrefix}A`,
          data: [
            [{ v: "Month" }, { v: "Amount" }],
            ["July", { v: 1000 }],
          ],
        },
        {
          name: `${longPrefix}B`,
          data: [
            ["Month", "Amount"],
            ["August", 2000],
          ],
        },
        {
          name: "Bad:Name\\With/Chars?*[]",
          data: [["Col"], ["Val"]],
        },
      ],
    });

    const wb = buildSpreadsheetWorkbook(xlsx, content);

    expect(wb.SheetNames).toHaveLength(3);
    for (const name of wb.SheetNames) {
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name).not.toMatch(/[:\\/?*[\]]/);
    }
    expect(new Set(wb.SheetNames.map((n) => n.toLowerCase())).size).toBe(3);
    expect(xlsx.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })).toEqual([
      ["Month", "Amount"],
      ["July", 1000],
    ]);
  });

  it("handles 3D nested array data and AOO sheets", () => {
    const content = JSON.stringify({
      sheets: [
        {
          name: "Nested3D",
          data: [
            [
              ["A", "B"],
              [1, 2],
            ],
          ],
        },
        {
          name: "Objects",
          data: [
            { item: "Apples", qty: { v: 10 } },
            { item: "Oranges", qty: 20 },
          ],
        },
      ],
    });

    const wb = buildSpreadsheetWorkbook(xlsx, content);

    expect(wb.SheetNames).toEqual(["Nested3D", "Objects"]);
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Nested3D, { header: 1 })).toEqual([
      ["A", "B"],
      [1, 2],
    ]);
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Objects)).toEqual([
      { item: "Apples", qty: 10 },
      { item: "Oranges", qty: 20 },
    ]);
  });

  it("handles legacy top-level AOA, AOO, single-sheet object, and CSV fallback", () => {
    const aoaWb = buildSpreadsheetWorkbook(
      xlsx,
      JSON.stringify([
        ["X", "Y"],
        [1, 2],
      ]),
    );
    expect(aoaWb.SheetNames).toEqual(["Sheet1"]);

    const aooWb = buildSpreadsheetWorkbook(
      xlsx,
      JSON.stringify([{ name: "Alice", score: 99 }]),
    );
    expect(aooWb.SheetNames).toEqual(["Sheet1"]);
    expect(xlsx.utils.sheet_to_json(aooWb.Sheets.Sheet1)).toEqual([
      { name: "Alice", score: 99 },
    ]);

    const singleWb = buildSpreadsheetWorkbook(
      xlsx,
      JSON.stringify({ name: "OnlySheet", data: [["H"], ["V"]] }),
    );
    expect(singleWb.SheetNames).toEqual(["OnlySheet"]);

    const csvWb = buildSpreadsheetWorkbook(xlsx, "Name,Age\nBob,30\n");
    expect(csvWb.SheetNames.length).toBeGreaterThan(0);
    expect(xlsx.utils.sheet_to_json(csvWb.Sheets[csvWb.SheetNames[0]])).toEqual([
      { Name: "Bob", Age: 30 },
    ]);
  });
});
