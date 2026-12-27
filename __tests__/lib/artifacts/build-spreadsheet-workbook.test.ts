import * as xlsx from "xlsx";
import { describe, expect, it } from "vitest";
import { buildSpreadsheetWorkbook } from "@/lib/artifacts/build-spreadsheet-workbook";
import { normaliseDelimitedSheet } from "@/lib/artifacts/normalise-delimited-sheet";

describe("buildSpreadsheetWorkbook", () => {
  it.each([["CSV", ","], ["TSV", "\t"]])(
    "preserves legacy %s cell values in preview and reopened export",
    (_format, separator) => {
      const headings = [
        "Time", "Timestamp", "Error", "Formula", "Number", "Boolean",
        "Summer", "Winter", "Slash date", "Date and time",
        "Hour", "Short time", "Zoned timestamp", "Named date", "Invalid date", "Month first", "Unknown month",
      ];
      const values = [
        "12:30:00", "2026-12-24T07:42:00Z", "#N/A", "=1+2", "30", "TRUE",
        '"2025-06-01"', "2025-12-01", "6/1/25", "2025-06-01 12:30:00",
        "5 PM", "12:5", "2025-06-01 12:34:56Z", "01-Jun-2025", "31-Feb-2025", "Jun 1 2025", "01-Abc-2025",
      ];
      const summerOffset = new Date("2025-06-01").getTimezoneOffset() / 1440;
      const winterOffset = new Date("2025-12-01").getTimezoneOffset() / 1440;
      const expected = [
        headings,
        ["12:30:00", "2026-12-24T07:42:00Z", "#N/A", null, 30, true,
          45809 - summerOffset, 45992 - winterOffset, 45809, 45809 + 12.5 / 24,
          "5 PM", "12:5", "2025-06-01 12:34:56Z", 45809, "31-Feb-2025", 45809, "01-Abc-2025"],
      ];
      const workbook = buildSpreadsheetWorkbook(
        xlsx,
        `${headings.join(separator)}\n${values.join(separator)}\n`,
      );
      const reopened = xlsx.read(
        xlsx.write(workbook, { type: "buffer", bookType: "xlsx" }),
        { type: "buffer" },
      );

      for (const book of [workbook, reopened]) {
        const sheet = book.Sheets[book.SheetNames[0]];
        expect(JSON.parse(JSON.stringify(xlsx.utils.sheet_to_json(sheet, {
          header: 1,
        })))).toEqual(expected);
      }
      expect(reopened.Sheets[reopened.SheetNames[0]].D2?.f).toBeUndefined();
    },
  );

  it("tolerates malformed rows in array and object sheets", () => {
    const wb = buildSpreadsheetWorkbook(xlsx, JSON.stringify({ sheets: [
      { name: "Array", data: [["header"], null, ["value"]] },
      { name: "Objects", data: [{ name: "Alice" }, null, 42] },
    ] }));
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Array, { header: 1, blankrows: true })).toEqual([["header"], [], ["value"]]);
    expect(xlsx.utils.sheet_to_json(wb.Sheets.Objects)).toEqual([{ name: "Alice" }]);
  });

  it("keeps malformed sheets empty, assigns unique fallback names, and ignores unsupported JSON", () => {
    const book = buildSpreadsheetWorkbook(xlsx, JSON.stringify({
      sheets: [{ name: "Sheet2", data: [] }, null, { name: " ", data: null }],
    }));
    expect(book.SheetNames).toEqual(["Sheet2", "Sheet2_2", "Sheet3"]);
    expect(xlsx.utils.sheet_to_json(book.Sheets.Sheet3)).toEqual([]);
    expect(buildSpreadsheetWorkbook(xlsx, "null").SheetNames).toEqual([]);
  });

  it("does not normalise non-delimited spreadsheet content", () => {
    const workbook = buildSpreadsheetWorkbook(
      xlsx,
      "<table><tr><td>Count</td></tr><tr><td>42</td></tr></table>",
    );
    expect(workbook.bookType).toBe("html");
    expect(workbook.Sheets[workbook.SheetNames[0]].A2.v).toBe(42);
  });

  it("visits only populated cells without rewriting unrelated data", () => {
    const sheet: xlsx.WorkSheet = {
      "!ref": "A1:XFD1048576",
      A1: { t: "n", v: 42 },
      B1: { t: "n", v: 45718, w: "2025-02-30" },
      XFD1048576: { t: "e", v: 42, w: "#N/A" },
    };
    normaliseDelimitedSheet(xlsx.utils.book_new(), sheet);
    expect(sheet).toEqual({
      "!ref": "A1:XFD1048576",
      A1: { t: "n", v: 42 },
      B1: { t: "n", v: 45718, w: "2025-02-30" },
      XFD1048576: { t: "s", v: "#N/A" },
    });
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
