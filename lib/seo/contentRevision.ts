/**
 * lib/seo/contentRevision.ts — Prüfung und Normierung redaktioneller Stand-Angaben.
 *
 * Redaktionelle Durchsichten werden als ISO-Monat (`YYYY-MM`) oder ISO-Datum
 * (`YYYY-MM-DD`) gepflegt. Sitemap (`<lastmod>`) und JSON-LD (`dateModified`)
 * erhalten daraus deterministisch ein vollständiges ISO-Datum (`YYYY-MM-DD`),
 * ohne jemals `new Date()` oder Build-Zeitstempel zu verwenden.
 *
 * Kein React, keine App-Importe — erfüllt ARCHITECTURE-RULES Rule A.
 */

const CONTENT_REVISION_PATTERN = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/** Prüft, ob eine Zeichenkette ein gültiger ISO-Monat (`YYYY-MM`) oder ein gültiges ISO-Datum (`YYYY-MM-DD`) ist. */
export function isValidContentRevision(value: string): boolean {
  const match = CONTENT_REVISION_PATTERN.exec(value);
  if (!match) return false;
  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  if (!yearStr || !monthStr) return false;

  const year = Number(yearStr);
  const month = Number(monthStr);
  if (month < 1 || month > 12) return false;

  if (dayStr !== undefined) {
    const day = Number(dayStr);
    if (day < 1 || day > daysInMonth(year, month)) return false;
  }

  return true;
}

/** Prüft, ob eine Zeichenkette bereits ein normiertes ISO-Datum (`YYYY-MM-DD`) ist. */
export function isNormalizedContentRevision(value: string): boolean {
  return ISO_DATE_PATTERN.test(value) && isValidContentRevision(value);
}

/**
 * Normiert eine redaktionelle Stand-Angabe deterministisch auf `YYYY-MM-DD`
 * (`YYYY-MM` → `YYYY-MM-01`, `YYYY-MM-DD` unverändert), ohne `new Date()`.
 */
export function normalizeContentRevision(value: string): string {
  if (!isValidContentRevision(value)) {
    throw new RangeError(
      `Ungültiger contentRevision-Wert "${value}": erwartet wird YYYY-MM oder YYYY-MM-DD.`
    );
  }
  return value.length === 7 ? `${value}-01` : value;
}
