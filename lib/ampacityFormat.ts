/**
 * lib/ampacityFormat.ts — Gemeinsame Formatierungshelfer für die modellierte
 * DIN-VDE-0298-4-Normreihe (`VDE_SIZES`) und die Design-Stromobergrenze.
 *
 * Alle Ausgaben leiten sich aus `lib/cableSizing.ts` und `lib/electrical.ts`
 * ab, damit SEO-Texte, strukturierte Daten, `capabilities.json`, `llms.txt`
 * und interaktive Rechner nie von den realen Belastbarkeitsgrenzen wegdriften.
 */

import { MAX_STANDARD_CROSS_SECTION_MM2, MIN_STANDARD_CROSS_SECTION_MM2 } from './cableSizing';
import { DERATE_FACTOR, MAX_MODELED_AMPACITY_A, VDE_SIZES } from './electrical';

/** Größter modellierter Dauerstrom im Design (Tabellenwert × Derating, auf 0,1 A gerundet). */
export const MAX_MODELED_DESIGN_CURRENT_A: number =
  Math.round(MAX_MODELED_AMPACITY_A * DERATE_FACTOR * 10) / 10;

/** Formatiert einen einzelnen Querschnitt im deutschen Stil (`1,5`, `2,5`, `185`). */
export function formatCrossSectionNumber(sizeMm2: number): string {
  return sizeMm2.toFixed(Number.isInteger(sizeMm2) ? 0 : 1).replace('.', ',');
}

/** Formatiert einen Querschnitt mit Einheit (`1,5 mm²`, `185 mm²`). */
export function formatCrossSectionMm2(sizeMm2: number): string {
  return `${formatCrossSectionNumber(sizeMm2)} mm²`;
}

/** Formatiert die kleinste Normgröße mit Einheit (`1,5 mm²`). */
export function formatMinCrossSectionLabel(minSizeMm2: number = MIN_STANDARD_CROSS_SECTION_MM2): string {
  return formatCrossSectionMm2(minSizeMm2);
}

/** Formatiert die größte Normgröße mit Einheit (`185 mm²`). */
export function formatMaxCrossSectionLabel(maxSizeMm2: number = MAX_STANDARD_CROSS_SECTION_MM2): string {
  return formatCrossSectionMm2(maxSizeMm2);
}

/** Formatiert die Spanne der Normreihe (`1,5 bis 185 mm²`). */
export function formatCrossSectionRange(sizes: readonly number[] = VDE_SIZES, separator = ' bis '): string {
  const first = sizes[0];
  const last = sizes[sizes.length - 1];
  if (first === undefined || last === undefined) return '';
  if (sizes.length === 1) return formatCrossSectionMm2(first);
  return `${formatCrossSectionNumber(first)}${separator}${formatCrossSectionNumber(last)} mm²`;
}

/** Formatiert alle Normgrößen als aufgezählte Reihe (`1,5 · 2,5 · … · 185 mm²`). */
export function formatCrossSectionList(sizes: readonly number[] = VDE_SIZES, separator = ' · '): string {
  if (sizes.length === 0) return '';
  return `${sizes.map((size) => formatCrossSectionNumber(size)).join(separator)} mm²`;
}

/** Formatiert den maximal modellierten Design-Strom (`205,8 A` bzw. `205.8 A`). */
export function formatMaxDesignCurrentLabel(
  locale: 'de' | 'en' = 'de',
  maxDesignCurrentA: number = MAX_MODELED_DESIGN_CURRENT_A
): string {
  const fixed = maxDesignCurrentA.toFixed(1);
  return `${locale === 'de' ? fixed.replace('.', ',') : fixed} A`;
}

/** Formatiert den Derating-Faktor im deutschen Stil (`0,7`). */
export function formatDerateFactorLabel(derateFactor: number = DERATE_FACTOR): string {
  return derateFactor.toFixed(1).replace('.', ',');
}
