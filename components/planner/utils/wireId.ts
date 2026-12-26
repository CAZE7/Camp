/**
 * Deterministische Kabelplan-Leitungsnummer (`-W01`, `-W02`, …).
 *
 * Gemeinsame Quelle für `buildCableSchedule` (`bom.ts`) und `searchCanvasElements`
 * (`canvasSearch.ts`), damit die Strg+F-Suche dieselben Leitungsnummern ohne
 * vollständige Spannungsfall-Berechnung indexiert und anzeigt.
 */
export function formatCableWireId(index: number): string {
  return `-W${String(index + 1).padStart(2, '0')}`;
}
