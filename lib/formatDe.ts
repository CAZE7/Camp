/**
 * lib/formatDe.ts — Gemeinsame, reine Zahlenformatierung im deutschen Stil
 * (Dezimalkomma statt Punkt) für Domänenlogik (`lib/`) und UI (`components/`).
 *
 * Keine App-Schicht-Imports (ADR-0008 / `scripts/architecture/libBoundary.test.ts`).
 */

function normalizeFractionDigits(fractionDigits: number): number {
  if (!Number.isFinite(fractionDigits)) return 0;
  return Math.max(0, Math.min(20, Math.trunc(fractionDigits)));
}

function normalizeNegativeZeroText(formatted: string): string {
  return /^-0(?:,0+)?$/.test(formatted) ? formatted.slice(1) : formatted;
}

/**
 * Formatiert eine endliche Zahl mit fester Nachkommastellen-Anzahl und
 * deutschem Dezimalkomma (z. B. `formatDeFixed(1.533, 2)` → `'1,53'`,
 * `formatDeFixed(12, 1)` → `'12,0'`, `formatDeFixed(-0.001, 2)` → `'0,00'`).
 */
export function formatDeFixed(value: number, fractionDigits: number): string {
  if (!Number.isFinite(value)) return String(value);
  const digits = normalizeFractionDigits(fractionDigits);
  return normalizeNegativeZeroText(value.toFixed(digits).replace('.', ','));
}

/**
 * Formatiert eine endliche Zahl mit deutschem Dezimalkomma ohne unnötige
 * Nachkomma-Nullen (z. B. `2.5` → `'2,5'`, `1.5` → `'1,5'`, `16` → `'16'`).
 *
 * Mit optionalem `maxFractionDigits` wird zunächst auf diese Stellenzahl
 * gerundet und anschließend werden nachgestellte Nullen nach dem Komma
 * entfernt (z. B. `formatDeDecimal(2.5, 2)` → `'2,5'`, `formatDeDecimal(2, 2)` → `'2'`).
 */
export function formatDeDecimal(value: number, maxFractionDigits?: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (maxFractionDigits !== undefined) {
    const fixed = formatDeFixed(value, maxFractionDigits);
    if (!fixed.includes(',')) return fixed;
    return fixed.replace(/(,\d*?[1-9])0+$/, '$1').replace(/,0+$/, '');
  }
  const normalized = Object.is(value, -0) ? 0 : value;
  return String(normalized).replace('.', ',');
}
