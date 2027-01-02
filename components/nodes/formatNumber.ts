/**
 * Zahlen auf Bauteilkarten — deutsche Schreibweise.
 *
 * Befund L18 (Layout-Runde 27.10.2026): Die Karten renderten Rohwerte
 * („Strom: 11.1 A“, „Nutzung: 0.5 h/Tag“, „Leistung: 99999 W“), während die
 * Validierung dieselben Größen deutsch formatiert („50.000 W“). Zwei
 * Zahlenschreibweisen in einer Anwendung sind ein Lesefehler, kein Stil.
 *
 * Bewusst keine Rechnung: Hier wird nur dargestellt. Welche Zahl
 * gemeint ist (W, A, Ah, h/Tag), steht am Aufrufer — die Einheiten gehören
 * nicht in den Formatierer.
 *
 * `NumberFormat` wird einmal gebaut und wiederverwendet: Die Karten werden
 * je Planstand mehrfach gerendert (Kanvas, Detailübersicht, Export), und ein
 * frisches Intl-Objekt pro Zahl ist dort messbar teurer.
 */

const CACHE = new Map<number, Intl.NumberFormat>();

function formatter(maxDigits: number): Intl.NumberFormat {
  const cached = CACHE.get(maxDigits);
  if (cached) return cached;
  const created = new Intl.NumberFormat('de-DE', { maximumFractionDigits: maxDigits });
  CACHE.set(maxDigits, created);
  return created;
}

/**
 * Zahl in deutscher Schreibweise: Tausenderpunkt, Komma als Dezimaltrenner,
 * höchstens `maxDigits` Nachkommastellen (gerundet, nicht abgeschnitten).
 *
 * Unbekannte Werte (`null`/`undefined`/NaN/∞) werden als `fallback`
 * dargestellt — **nicht** als „gültig“ unterschoben (Regel M: kein stiller
 * Default an einer Stelle, die eine Aussage über ein Bauteil trifft). Der
 * Aufrufer entscheidet, was „unbekannt“ heißt; hier steht die Zahl, die er
 * dafür vorgesehen hat.
 */
export function formatNumberDe(value: number | null | undefined, maxDigits = 2, fallback = '—'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback;
  return formatter(maxDigits).format(value);
}

const FIXED_CACHE = new Map<number, Intl.NumberFormat>();

function fixedFormatter(digits: number): Intl.NumberFormat {
  const cached = FIXED_CACHE.get(digits);
  if (cached) return cached;
  const created = new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  FIXED_CACHE.set(digits, created);
  return created;
}

/**
 * Zahl in deutscher Schreibweise mit fester Nachkommastellenzahl und
 * Tausenderpunkt (z. B. `6,0`, `1.500`).
 */
export function formatFixedDe(value: number, digits: number): string {
  return fixedFormatter(digits).format(value);
}

/**
 * Zahl mit fester Nachkommastellenzahl und deutschem Dezimalkomma — ohne
 * `Intl` und ohne Tausendergruppen, damit Server- und Client-Ausgabe
 * unabhängig von ICU identisch sind.
 */
export function formatFixedComma(value: number, digits = 1): string {
  return value.toFixed(digits).replace('.', ',');
}

/**
 * Zahl für deutsche CSV-Exporte (Dezimalkomma, ohne Tausendertrenner):
 * Ganzzahlen ohne Nachkommastellen (`6`), Dezimalzahlen mit fester
 * Nachkommastellenzahl (`6,5`), ungültige Werte (`null`/`undefined`/NaN/∞)
 * als leerer String.
 */
export function formatDeNumber(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(decimals).replace('.', ',');
}
