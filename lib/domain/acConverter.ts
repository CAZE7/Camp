/**
 * lib/domain/acConverter.ts — Gemeinsame Prädikate für 230-V-AC-Wandler
 * (`inverter` und `powerstation`).
 *
 * Reine Fachlogik ohne React-/UI-Abhängigkeiten: wird von `lib/verify/ampacity.ts`,
 * `useLiveValidation.ts` und `useDashboardMetrics.ts` gemeinsam genutzt, damit
 * Wechselrichter und Powerstations identische AC-Sicherheits- und Ladeprüfungen
 * durchlaufen.
 */

export type AcConverterNodeType = 'inverter' | 'powerstation';

export function isAcConverterNodeType(type: string | null | undefined): type is AcConverterNodeType {
  return type === 'inverter' || type === 'powerstation';
}

export function hasExplicitAcConverterField(raw: unknown): boolean {
  return raw !== undefined && raw !== null && raw !== '';
}

export function parsePositiveAcConverterRating(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : Number.NaN;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return Number.NaN;
    const parsed = Number(trimmed.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.NaN;
  }
  return Number.NaN;
}

/**
 * Prüft, ob ein AC-Wandler (`inverter` oder `powerstation`) als Kombi-Gerät
 * mit Transferschalter oder integriertem AC-Ladegerät konfiguriert ist.
 *
 * WICHTIG: Bewusst NICHT über `constraints.maxChargeCurrent`, weil
 * `lib/electricalGraph/constraints.ts` bei Powerstations `maxDcInAmps`
 * (DC-Ladeeingang / Alternator-Charger) auf `maxChargeCurrent` abbildet.
 */
export function isCombiAcConverterData(data: Record<string, unknown> | undefined): boolean {
  return (
    data?.hasTransferSwitch === true || Number.isFinite(parsePositiveAcConverterRating(data?.chargerAmps))
  );
}

export function hasAcConverterTransferSwitchScope(data: Record<string, unknown> | undefined): boolean {
  if (data?.hasTransferSwitch === false) return false;
  return data?.hasTransferSwitch === true || hasExplicitAcConverterField(data?.transferSwitchAmps);
}

export function readAcConverterChargerAmps(data: Record<string, unknown> | undefined): number {
  const parsed = parsePositiveAcConverterRating(data?.chargerAmps);
  return Number.isFinite(parsed) ? parsed : 0;
}
