import type { CellObject, WorkBook, WorkSheet } from "xlsx";

const TIME_ONLY =
  /^(?:\d{1,2}:\d{1,2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]m)?|\d{1,2}\s*[ap]m)$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/i;
const ZONED_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:Z|[+-]\d{2}:?\d{2})$/i;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MINUTES_PER_DAY = 1440;
const MILLIS_PER_DAY = 86_400_000;
const LEGACY_DATE_EPOCH = Date.UTC(1899, 11, 30);
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** Converts supported English month abbreviations without relying on locale parsing. */
function getNamedDateSerial(text: string): number | undefined {
  const dateText = text.replace(/^([a-z]{3}) (\d{1,2}) (\d{4})$/i, "$2 $1 $3");
  const match = /^(\d{1,2})[- ]([a-z]{3})[- ](\d{4})$/i.exec(dateText);
  if (!match) return;

  const day = Number(match[1]);
  const month = MONTHS.indexOf(match[2].toLowerCase());
  if (month === -1) return;

  const date = new Date(0);
  date.setUTCFullYear(Number(match[3]), month, day);
  if (date.getUTCMonth() === month && date.getUTCDate() === day) {
    return (date.getTime() - LEGACY_DATE_EPOCH) / MILLIS_PER_DAY;
  }
}

/** Identifies time and timestamp text that the new parser treats as numbers. */
function isLegacyTimeText(text: string): boolean {
  return (
    TIME_ONLY.test(text) ||
    ISO_TIMESTAMP.test(text) ||
    ZONED_TIMESTAMP.test(text)
  );
}

/**
 * Restores legacy values in place, once per freshly parsed delimited sheet.
 * SheetJS 0.20.3 keeps input text in `w` for these sheets only.
 */
export function normaliseDelimitedSheet(
  workbook: WorkBook,
  sheet: WorkSheet,
): void {
  if (workbook.Workbook || workbook.bookType) return;

  for (const address of Object.keys(sheet)) {
    if (address.startsWith("!")) continue;

    const cell: CellObject = sheet[address];
    if (cell.f) {
      // A delimited formula has no cached result. Leave its slot empty.
      delete sheet[address];
      continue;
    }

    const text = cell.w;
    if (text === undefined) continue;
    if (cell.t === "e" || (cell.t === "n" && isLegacyTimeText(text.trim()))) {
      sheet[address] = { t: "s", v: text };
      continue;
    }

    if (cell.t === "s") {
      const serial = getNamedDateSerial(text.trim());
      if (serial !== undefined) sheet[address] = { t: "n", v: serial };
      continue;
    }

    if (cell.t === "n" && typeof cell.v === "number" && DATE_ONLY.test(text)) {
      const date = new Date(text);
      if (date.getUTCDate() === Number(text.slice(-2))) {
        // The old parser applied the date's local offset even for date-only ISO text.
        cell.v -= date.getTimezoneOffset() / MINUTES_PER_DAY;
      }
    }
  }
}
