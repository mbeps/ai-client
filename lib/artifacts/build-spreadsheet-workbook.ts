import type * as XlsxNamespace from "xlsx";
import { normaliseDelimitedSheet } from "@/lib/artifacts/normalise-delimited-sheet";

/**
 * Type alias for the dynamically imported `xlsx` namespace.
 */
type XlsxModule = typeof XlsxNamespace;

const MAX_SHEET_NAME_LENGTH = 31;
const INVALID_SHEET_CHARS_REGEX = /[:\\/?*[\]]/g;

/**
 * Unwraps accidental 3D nested array wrappers (`[[[...]]]`) produced by some models.
 *
 * @param rawData - Raw sheet rows array
 * @returns Normalized 2D rows or array of objects
 */
export function normalizeSpreadsheetRows<T>(rawData: T[]): T[] {
  return Array.isArray(rawData) &&
    rawData.length === 1 &&
    Array.isArray(rawData[0]) &&
    Array.isArray((rawData[0] as unknown[])[0])
    ? (rawData[0] as unknown as T[])
    : rawData;
}

/**
 * Unwraps SheetJS cell objects (`{ v: ... }`) to their raw primitive value.
 */
function unpackCellValue(cell: unknown): unknown {
  if (cell && typeof cell === "object" && "v" in cell) {
    return (cell as { v: unknown }).v;
  }
  return cell;
}

/**
 * Unwraps all SheetJS cell object values in a row object.
 */
function unpackObjectRow(row: unknown): Record<string, unknown> {
  if (!row || typeof row !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row)) {
    out[key] = unpackCellValue(val);
  }
  return out;
}

/**
 * Sanitizes and deduplicates an Excel worksheet name to at most 31 characters,
 * stripping forbidden characters (`: \ / ? * [ ]`).
 *
 * @param rawName - Candidate sheet name
 * @param usedLowerNames - Mutable set of lowercased names already added to the workbook
 * @param fallbackIndex - 1-based fallback index when `rawName` is empty
 * @returns Valid, unique worksheet name
 */
function sanitizeSheetName(
  rawName: string | undefined,
  usedLowerNames: Set<string>,
  fallbackIndex: number,
): string {
  const cleaned = (rawName ?? "")
    .replace(INVALID_SHEET_CHARS_REGEX, "_")
    .trim();
  const base = (cleaned || `Sheet${fallbackIndex}`).slice(
    0,
    MAX_SHEET_NAME_LENGTH,
  );

  let candidate = base;
  let counter = 2;
  while (usedLowerNames.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    candidate = `${base.slice(0, MAX_SHEET_NAME_LENGTH - suffix.length)}${suffix}`;
    counter++;
  }
  usedLowerNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Converts normalised rows into a SheetJS worksheet and appends it under a
 * sanitised, unique sheet name.
 */
function appendSheetToWorkbook(
  xlsx: XlsxModule,
  workbook: XlsxNamespace.WorkBook,
  rawName: string | undefined,
  rawRows: unknown[],
  usedLowerNames: Set<string>,
): void {
  const rows = normalizeSpreadsheetRows(rawRows);
  const isAOA = rows.length > 0 && Array.isArray(rows[0]);
  const worksheet = isAOA
    ? xlsx.utils.aoa_to_sheet(
        rows.map((row) => (Array.isArray(row) ? row.map(unpackCellValue) : [])),
      )
    : xlsx.utils.json_to_sheet(rows.map(unpackObjectRow));

  const safeName = sanitizeSheetName(
    rawName,
    usedLowerNames,
    workbook.SheetNames.length + 1,
  );
  xlsx.utils.book_append_sheet(workbook, worksheet, safeName);
}

/**
 * Builds an XLSX `WorkBook` from spreadsheet artifact content.
 * Supports multi-sheet JSON (`{ sheets }`), single-sheet JSON (`{ name, data }`),
 * legacy AOA/AOO arrays, 3D nested arrays, `{ v }` cell objects, and CSV strings.
 *
 * @param xlsx - Dynamically or statically imported `xlsx` module
 * @param content - Raw spreadsheet artifact content (JSON or CSV)
 * @returns Populated XLSX `WorkBook`
 */
export function buildSpreadsheetWorkbook(
  xlsx: XlsxModule,
  content: string,
): XlsxNamespace.WorkBook {
  const workbook = xlsx.utils.book_new();
  const usedLowerNames = new Set<string>();

  try {
    const parsed: unknown = JSON.parse(content);

    if (
      parsed &&
      typeof parsed === "object" &&
      Array.isArray((parsed as { sheets?: unknown }).sheets)
    ) {
      const sheets = (
        parsed as { sheets: Array<{ name?: string; data?: unknown[] }> }
      ).sheets;
      for (const sheet of sheets) {
        appendSheetToWorkbook(
          xlsx,
          workbook,
          sheet?.name,
          Array.isArray(sheet?.data) ? sheet.data : [],
          usedLowerNames,
        );
      }
      return workbook;
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      Array.isArray((parsed as { data?: unknown }).data)
    ) {
      const obj = parsed as { name?: string; data: unknown[] };
      appendSheetToWorkbook(xlsx, workbook, obj.name, obj.data, usedLowerNames);
      return workbook;
    }

    if (Array.isArray(parsed)) {
      appendSheetToWorkbook(xlsx, workbook, "Sheet1", parsed, usedLowerNames);
    }

    return workbook;
  } catch {
    const parsedWorkbook = xlsx.read(content, { type: "string" });
    for (const sheet of Object.values(parsedWorkbook.Sheets)) {
      normaliseDelimitedSheet(parsedWorkbook, sheet);
    }
    return parsedWorkbook;
  }
}
