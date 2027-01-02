/**
 * lib/domain/converterEfficiency.ts
 *
 * Zentrale Domänen-Wahrheit für Wandler-Wirkungsgrade (Wechselrichter,
 * MPPT-Solarladeregler, DC-DC-Ladebooster, AC-Ladegeräte, generische Lader
 * sowie Kombi-Ladegeräte in Wechselrichtern).
 *
 * Framework-frei (ARCH-001 Regel A & B): keine Imports aus `components/`,
 * `store/`, `app/` oder React Flow. Alle UI-Komponenten und Rechenmodule
 * delegieren Normalisierung, Standardwerte und 230-V-Verbraucher-Zuordnung
 * hierher (Regel D & M).
 */

import { reachableNodeIds, type Edge, type Node } from './graph';
import { edgeDomainOf } from './handleDomains';
export {
  createShoreOnlyAcContext,
  isShoreOnlyConsumer230v,
  type ShoreOnlyAcContext,
} from '../electricalGraph/acSystem';

/** Wandler-Kategorien mit eigenem kanonischem Standard-Wirkungsgrad. */
export type ConverterEfficiencyKind =
  'inverter' | 'inverterCharger' | 'mpptController' | 'dcdcCharger' | 'acBatteryCharger' | 'charger';

/**
 * Kanonische Standard-Wirkungsgrade in Prozent (1…100).
 *
 * - `inverter`: 85 % (konservativer VDE-/Planer-Standard für 12 V → 230 V)
 * - `mpptController`: 95 % (typischer MPPT-Solarladeregler)
 * - `dcdcCharger`, `acBatteryCharger`, `charger`, `inverterCharger`: 90 %
 */
export const DEFAULT_CONVERTER_EFFICIENCY_PERCENT: Readonly<Record<ConverterEfficiencyKind, number>> = {
  inverter: 85,
  inverterCharger: 90,
  mpptController: 95,
  dcdcCharger: 90,
  acBatteryCharger: 90,
  charger: 90,
};

/** Kanonische Standard-Wirkungsgrade als Bruch (0 < η ≤ 1). */
export const DEFAULT_CONVERTER_EFFICIENCY_FRACTION: Readonly<Record<ConverterEfficiencyKind, number>> = {
  inverter: 0.85,
  inverterCharger: 0.9,
  mpptController: 0.95,
  dcdcCharger: 0.9,
  acBatteryCharger: 0.9,
  charger: 0.9,
};

export interface ResolvedConverterEfficiency {
  /** Normalisierter Wirkungsgrad als Bruch in (0, 1], z. B. 0.85. */
  fraction: number;
  /** Normalisierter Wirkungsgrad in Prozent (0, 100], z. B. 85. */
  percent: number;
  /** true, wenn kein gültiger Wert hinterlegt war und der Standardwert greift (Regel M). */
  isDefault: boolean;
}

function roundPercent(fraction: number): number {
  return Math.round(fraction * 1_000_000) / 10_000;
}

/**
 * Normalisiert einen Roh-Wirkungsgrad in den Bruchbereich (0, 1].
 *
 * - Legacy-Dezimalwerte `0 < raw <= 1` bleiben unverändert (inkl. `1` = 100 %).
 * - Prozentwerte `1 < raw <= 100` werden durch 100 geteilt (z. B. `85` → `0.85`,
 *   `98.5` → `0.985`, `100` → `1.0`).
 * - Fehlende, nicht-endliche oder unphysikalische Werte (`<= 0` oder `> 100`)
 *   fallen auf `fallbackFraction` zurück.
 */
export function normalizeEfficiencyFraction(raw: unknown, fallbackFraction: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0 || raw > 100) {
    return fallbackFraction;
  }
  return raw <= 1 ? raw : raw / 100;
}

/**
 * Löst den Wirkungsgrad eines Wandlers vollständig auf (Bruch, Prozentanzeige
 * und Fallback-Kennzeichnung für Regel M).
 */
export function resolveConverterEfficiency(
  kind: ConverterEfficiencyKind,
  raw: unknown
): ResolvedConverterEfficiency {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0 && raw <= 100) {
    const fraction = raw <= 1 ? raw : raw / 100;
    const percent = raw <= 1 ? roundPercent(raw) : raw;
    return { fraction, percent, isDefault: false };
  }
  return {
    fraction: DEFAULT_CONVERTER_EFFICIENCY_FRACTION[kind],
    percent: DEFAULT_CONVERTER_EFFICIENCY_PERCENT[kind],
    isDefault: true,
  };
}

/** Normalisierter Wirkungsgrad als Bruch (0, 1] für den angegebenen Wandlertyp. */
export function converterEfficiencyFraction(kind: ConverterEfficiencyKind, raw: unknown): number {
  return resolveConverterEfficiency(kind, raw).fraction;
}

/** Normalisierter Wirkungsgrad in Prozent (0, 100] für Anzeige und Eingabefelder. */
export function converterEfficiencyPercent(kind: ConverterEfficiencyKind, raw: unknown): number {
  return resolveConverterEfficiency(kind, raw).percent;
}

/**
 * Berechnet den DC-Eingangsstrom eines Wechselrichters aus Leistung (W),
 * Entladeschlussspannung (V) und (optionalem) Wirkungsgrad.
 *
 * Gemeinsame Rechenfunktion für UI-Komponenten (`InverterInspector`,
 * `ExpertPanelDrawer`, Regel D).
 */
export function calculateInverterDcInputCurrent(
  powerWatts: number,
  floorVoltageV: number,
  rawEfficiency?: unknown
): number {
  if (!Number.isFinite(powerWatts) || powerWatts <= 0) return 0;
  if (!Number.isFinite(floorVoltageV) || floorVoltageV <= 0) return 0;
  const eta = converterEfficiencyFraction('inverter', rawEfficiency);
  return powerWatts / (floorVoltageV * eta);
}

/**
 * Ermittelt den speisenden Wechselrichter für einen `consumer230v`-Knoten:
 *
 * 1. Explizite Zuordnung über `consumer.data.acSourceId`:
 *    - Zeigt sie auf einen `inverter`, wird dieser verwendet.
 *    - Zeigt sie auf eine andere vorhandene 230-V-Quelle (z. B. `shorePower`),
 *      ist kein Wechselrichter zugeordnet (`undefined`).
 * 2. Verbundene 230-V-AC-Insel über `edges` (ohne über den Landstrom-Eingang
 *    `ac_in` eines Wechselrichters hinweg zu laufen):
 *    - Ein gefundener Wechselrichter wird direkt verwendet.
 *    - Bei mehreren Wechselrichtern in derselben Insel wird deterministisch
 *      konservativ der mit dem niedrigsten Wirkungsgrad gewählt (Tie-Break: ID).
 * 3. Kein verknüpfter Wechselrichter → `undefined` (Aufrufer fällt auf 85 % zurück).
 */
export function resolveConsumer230vInverter(
  consumer: Node,
  nodes: readonly Node[],
  edges?: readonly Edge[]
): Node | undefined {
  const nodeById = new Map<string, Node>(nodes.map((n) => [n.id, n]));
  const data = consumer.data as Record<string, unknown> | undefined;
  const acSourceId = typeof data?.acSourceId === 'string' ? data.acSourceId.trim() : '';

  if (acSourceId.length > 0) {
    const explicitSource = nodeById.get(acSourceId);
    if (explicitSource) {
      return explicitSource.type === 'inverter' || explicitSource.type === 'powerstation'
        ? explicitSource
        : undefined;
    }
  }

  if (!edges || edges.length === 0) {
    return undefined;
  }

  const isAcOutputEdge = (edge: Edge): boolean => {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const edgeData = edge.data as { edgeDomain?: string } | undefined;
    const domain =
      edgeData?.edgeDomain ??
      edgeDomainOf(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
    if (domain !== 'AC_230V') return false;
    // Landstrom-Eingang (`ac_in`) eines Wechselrichters / einer Powerstation speist den WR, nicht umgekehrt.
    if (
      (targetNode?.type === 'inverter' || targetNode?.type === 'powerstation') &&
      edge.targetHandle === 'ac_in'
    )
      return false;
    if (
      (sourceNode?.type === 'inverter' || sourceNode?.type === 'powerstation') &&
      edge.sourceHandle === 'ac_in'
    )
      return false;
    return true;
  };

  const reachable = reachableNodeIds(consumer.id, edges, isAcOutputEdge);
  const inverters: Node[] = [];
  for (const id of reachable) {
    const candidate = nodeById.get(id);
    if (candidate?.type === 'inverter' || candidate?.type === 'powerstation') {
      inverters.push(candidate);
    }
  }

  if (inverters.length === 0) return undefined;
  if (inverters.length === 1) return inverters[0];

  // Deterministisch und konservativ: kleinster Wirkungsgrad, Tie-Break über ID.
  inverters.sort((a, b) => {
    const effA = converterEfficiencyFraction(
      'inverter',
      (a.data as Record<string, unknown> | undefined)?.efficiency
    );
    const effB = converterEfficiencyFraction(
      'inverter',
      (b.data as Record<string, unknown> | undefined)?.efficiency
    );
    if (effA !== effB) return effA - effB;
    return a.id.localeCompare(b.id);
  });
  return inverters[0];
}

/**
 * Löst den maßgeblichen Wechselrichter-Wirkungsgrad für einen `consumer230v`
 * auf (über `acSourceId` oder verbundene AC-Insel; sonst Standard 85 %).
 */
export function resolveConsumer230vEfficiency(
  consumer: Node,
  nodes: readonly Node[],
  edges?: readonly Edge[]
): ResolvedConverterEfficiency {
  const inverter = resolveConsumer230vInverter(consumer, nodes, edges);
  if (!inverter) {
    return resolveConverterEfficiency('inverter', undefined);
  }
  const inverterData = inverter.data as Record<string, unknown> | undefined;
  return resolveConverterEfficiency('inverter', inverterData?.efficiency);
}
