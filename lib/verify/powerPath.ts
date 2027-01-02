/**
 * lib/verify/powerPath.ts — PASS 4: Spannungsfall über Leitung und Pfad,
 * Energiebilanz.
 *
 * Die Rechnung selbst steht in `physics.ts` (ΔU = k·L·I_b·ρ(T)/A). Dieser Pass
 * beantwortet die zwei Fragen, die daraus folgen:
 *
 *   1. VDR-001: Hält EINE Leitung das Budget der Lastklasse ihres Verbrauchers?
 *   2. VDR-002: Hält der PFAD von der Quelle zum Verbraucher das Budget?
 *   3. PWR-001: Deckt die Peukert-gewichtete nutzbare Kapazität den Tagesbedarf?
 *
 * Der Pfadwert läuft auf dem Port-Graphen (Dijkstra über die ΔU-Gewichte),
 * damit ein Verbraucher niemals »durch eine Last hindurch« erreicht wird. In
 * jedem DC-Segment haben primäre Energiequellen (`SOURCE`) Vorrang vor
 * Wandlerausgängen; DC-Eingänge von Wandlern (`role: 'target'`) gelten niemals
 * als Quelle. Ein Wandlerausgang (`CONVERTER` mit `outputDomain: 'DC_ELV'` und
 * `role: 'source'`) dient nur dann als Segmentursprung, wenn das DC-Segment
 * keine primäre Quelle enthält (der Wandler ist im Port-Graphen keine
 * Durchführung).
 *
 * Pfadregel ohne stille Annahme: Hat ein Kabel auf dem günstigsten Weg keine
 * Länge/keinen Querschnitt/keinen Strom, wird der Verbraucher UNPROVABLE — es
 * wird NICHT mit 0 m oder einem Tabellen-Ersatzwert »weitergerechnet«.
 */

import { dcReturnPairsFor, type PassContext } from './context';
import { auditEvent, checkOrNotApplicable, passedCheck } from './events';
import { behaviorOf, labelOfNode } from './graph';
import { summarizeHouseBankCapacity } from '../electricalGraph/houseBankCapacity';
import { formatDeDecimal, formatDeFixed } from '../formatDe';
import { normalizeBatteryChemistry, peukertExponentOf, usableCapacityWithPeukertAh } from '../peukert';
import { VDE_BATTERY_DOD, VDE_DOD_REFERENCE } from '../vde-standards';
import {
  copperResistivityAt,
  voltageDropBudgetPercent,
  voltageDropPercent,
  voltageDropVolts,
  VOLTAGE_DROP_PCT_ALARM,
} from './physics';
import { buildPortGraph, type PortGraph } from './topology';
import { nominalVoltageOfCable } from './graph';
import { sortedCables } from './pathSearch';
import {
  createShoreOnlyAcContext,
  isShoreOnlyConsumer230v,
  resolveConsumer230vEfficiency,
} from '../domain/converterEfficiency';
import {
  LOAD_CLASS_LABELS,
  type AuditEvent,
  type CableModel,
  type CheckResult,
  type CircuitComponent,
  type LoadClass,
  type PortRef,
} from './types';

/** Lastklasse des Verbrauchers am Ende einer Leitung (sonst 'standard'). */
function loadClassAt(graph: PassContext['graph'], nodeId: string): LoadClass {
  const behavior = behaviorOf(graph, nodeId);
  return behavior.kind === 'LOAD' ? behavior.loadClass : 'standard';
}

/** Grenze, ab der der Spannungsfall zusätzlich als sicherheitskritisch gilt. */
export const VOLTAGE_DROP_CRITICAL_PERCENT = VOLTAGE_DROP_PCT_ALARM;

function severityForDrop(percent: number): 'CODE_VIOLATION' | 'CRITICAL_SAFETY' {
  return percent > VOLTAGE_DROP_CRITICAL_PERCENT ? 'CRITICAL_SAFETY' : 'CODE_VIOLATION';
}

function remedyForDrop(
  percent: number,
  budget: number,
  crossSectionMm2: number | null,
  currentA: number | null,
  lengthM: number | null
): string {
  const neededFactor = percent / budget;
  const parts: string[] = [];
  if (crossSectionMm2 !== null && neededFactor > 1) {
    const target = crossSectionMm2 * neededFactor;
    parts.push(
      `Querschnitt ${formatDeDecimal(crossSectionMm2)} mm² → mindestens ${formatDeDecimal(Math.ceil(target * 10) / 10)} mm² (nächster Normquerschnitt)`
    );
  } else {
    parts.push('Querschnitt erhöhen');
  }
  if (lengthM !== null && lengthM > 0)
    parts.push(`Leitungsweg verkürzen (aktuell ${formatDeFixed(lengthM, 2)} m)`);
  if (currentA !== null) parts.push(`Betriebsstrom senken (aktuell ${formatDeFixed(currentA, 1)} A)`);
  return `${parts.join(' ODER ')}.`;
}

interface DropTrace {
  dropV: number;
  percent: number;
  nominalV: number;
  /** Die Größen, die das Urteil tragen (BEFUND T-2). */
  trace: {
    currentA: number;
    lengthM: number;
    crossSectionMm2: number;
    currentPathFactor: 1 | 2;
    resistivityOhmMm2PerM: number;
    conductorTemperatureC: number;
    dropV: number;
    nominalV: number;
    lengthIsAssumption: boolean;
  };
}

function cableDropPercent(context: PassContext, cable: CableModel): number | null {
  return dropOfCable(context, cable)?.percent ?? null;
}

function buildCableDropPercentMap(context: PassContext): ReadonlyMap<string, number> {
  const dropByCableId = new Map<string, number>();
  for (const cable of context.graph.cables) {
    const percent = cableDropPercent(context, cable);
    if (percent !== null) {
      dropByCableId.set(cable.edgeId, percent);
    }
  }
  return dropByCableId;
}

export function dropOfCable(
  context: PassContext,
  cable: CableModel,
  currentPathFactor: 1 | 2 = cable.carrier === 'dc' ? 1 : 2,
  minCurrentA?: number,
  fallbackNominalV?: number
): DropTrace | null {
  const rawCurrentA =
    cable.currentA !== null
      ? cable.currentA
      : typeof minCurrentA === 'number' && Number.isFinite(minCurrentA) && minCurrentA > 0
        ? minCurrentA
        : null;
  if (
    cable.lengthM === null ||
    cable.crossSectionMm2 === null ||
    rawCurrentA === null ||
    !Number.isFinite(cable.lengthM) ||
    cable.lengthM < 0 ||
    !Number.isFinite(cable.crossSectionMm2) ||
    cable.crossSectionMm2 <= 0 ||
    !Number.isFinite(rawCurrentA) ||
    rawCurrentA < 0
  ) {
    return null;
  }
  const effectiveCurrentA =
    typeof minCurrentA === 'number' && Number.isFinite(minCurrentA) && minCurrentA > rawCurrentA
      ? minCurrentA
      : rawCurrentA;
  const nominalV =
    cable.carrier === 'solar' &&
    cable.from.polarity === 'negative' &&
    cable.to.polarity === 'negative' &&
    typeof fallbackNominalV === 'number' &&
    Number.isFinite(fallbackNominalV) &&
    fallbackNominalV > 0
      ? fallbackNominalV
      : nominalVoltageOfCable(cable, context.graph.systemVoltageV);
  if (!Number.isFinite(nominalV) || nominalV <= 0) return null;
  const dropV = voltageDropVolts({
    lengthM: cable.lengthM,
    crossSectionMm2: cable.crossSectionMm2,
    currentA: effectiveCurrentA,
    temperatureC: context.options.voltageDropTemperatureC,
    currentPathFactor,
  });
  const temperatureC = context.options.voltageDropTemperatureC;
  return {
    dropV,
    percent: voltageDropPercent(dropV, nominalV),
    nominalV,
    // BEFUND T-2: der Rechenweg wird mitgeliefert, nicht rekonstruierbar
    // versteckt. Jede Zahl ist die, die oben tatsächlich eingesetzt wurde.
    trace: {
      currentA: effectiveCurrentA,
      lengthM: cable.lengthM,
      crossSectionMm2: cable.crossSectionMm2,
      currentPathFactor,
      resistivityOhmMm2PerM: copperResistivityAt(temperatureC),
      conductorTemperatureC: temperatureC,
      dropV,
      nominalV,
      lengthIsAssumption: cable.lengthIsAssumption === true,
    },
  };
}

/** Erste fehlende Größe einer Leitung als Klartext (für UNPROVABLE-Meldungen). */
function missingDatum(cable: CableModel): string {
  const missing: string[] = [];
  if (cable.lengthM === null) missing.push('Länge');
  if (cable.crossSectionMm2 === null) missing.push('Querschnitt');
  if (cable.currentA === null) missing.push('Betriebsstrom');
  if (cable.dcIslandVoltageV === null) {
    missing.push(
      cable.dcIslandStatus === 'voltage-conflict'
        ? 'eindeutige Inselspannung (Spannungskonflikt)'
        : cable.dcIslandStatus === 'no-battery'
          ? 'Ausgangsspannung des DC-DC-Wandlers'
          : 'eindeutige Inselspannung (Banktopologie)'
    );
  }
  return missing.join(', ');
}

// ============================================================================
// VDR-001 — Spannungsfall einer Leitung
// ============================================================================

export function checkVoltageDropEdge(context: PassContext): CheckResult {
  const ruleId = 'VDR-001-voltage-drop-edge' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;
  // BEFUND K-2b (Behebung 2026-11-06) + AC-Zuleitungs-Erweiterung: AC-Leitungen
  // werden auch zu Umschaltern (`TRANSFER_SWITCH`), Verteilern (`PASSIVE`) und
  // Schutzorganen (`PROTECTION`) gegen das 2-%-AC-Budget geprüft; für DC/Solar
  // bleibt der bestehende Ziel-Filter (`LOAD` / `CONVERTER`-Eingang) unverändert.
  const loadCables = sortedCables(context.graph).filter((cable) => {
    if (cable.carrier !== 'dc' && cable.carrier !== 'solar' && cable.carrier !== 'ac') return false;
    const targetBehavior = behaviorOf(context.graph, cable.to.nodeId);
    if (cable.carrier === 'ac') {
      return (
        targetBehavior.kind === 'LOAD' ||
        (targetBehavior.kind === 'CONVERTER' && cable.to.role === 'target') ||
        targetBehavior.kind === 'TRANSFER_SWITCH' ||
        targetBehavior.kind === 'PASSIVE' ||
        targetBehavior.kind === 'PROTECTION'
      );
    }
    if (cable.carrier === 'dc') {
      // DC-Spannungsfall wird als Vollkreis (Plus-Hinleiter + gepaarter Minus-Rückleiter)
      // je positiver Last-/Wandler-Eingangsleitung bewertet.
      if (cable.from.polarity !== 'positive' || cable.to.polarity !== 'positive') return false;
    }
    return (
      targetBehavior.kind === 'LOAD' || (targetBehavior.kind === 'CONVERTER' && cable.to.role === 'target')
    );
  });
  if (loadCables.length === 0) {
    // Ohne Verbraucher, Wandler-Eingänge oder AC-Zuleitungen gibt es kein Spannungsfallbudget zu prüfen.
    return passedCheck(ruleId, 0);
  }

  const returnPairs = dcReturnPairsFor(context);

  for (const cable of loadCables) {
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = `${labelOfNode(context.graph, cable.from.nodeId)} → ${labelOfNode(context.graph, cable.to.nodeId)}`;
    const targetKind = behaviorOf(context.graph, cable.to.nodeId).kind;
    const targetSubject =
      targetKind === 'CONVERTER' ? 'Wandlers' : targetKind === 'LOAD' ? 'Verbrauchers' : 'AC-Stromkreises';

    if (cable.carrier === 'dc') {
      const plusDrop = dropOfCable(context, cable, 1);
      if (plusDrop === null) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Leitung ${label}: ${missingDatum(cable)} fehlt — der Spannungsfall ist nicht bestimmbar.`,
            autoFixRemedy: `Länge (m), Querschnitt (mm²) und Leistung/Strom des ${targetSubject} eintragen, damit ΔU = (L_+·I/A_+ + L_-·I/A_-)·ρ(T) gerechnet werden kann.`,
          })
        );
        continue;
      }

      const negativeIds = returnPairs.negativeEdgeIdsByPositiveEdgeId.get(cable.edgeId) ?? [];
      const hasAmbiguousReturn = negativeIds.some(
        (negId) => returnPairs.byNegativeEdgeId.get(negId)?.reason === 'ambiguous'
      );
      if (negativeIds.length === 0 || hasAmbiguousReturn) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: hasAmbiguousReturn
              ? `Leitung ${label}: der zugeordnete DC-Minus-Rückleiter ist mehrdeutig — der Vollkreis-Spannungsfall ist nicht eindeutig bestimmbar.`
              : `Leitung ${label}: kein zugeordneter DC-Minus-Rückleiter gefunden — der Vollkreis-Spannungsfall ist nicht bestimmbar.`,
            autoFixRemedy:
              'DC-Minus-Rückleitung eindeutig mit demselben Stromkreis verbinden, damit Hin- und Rückleiter gemeinsam geprüft werden können.',
          })
        );
        continue;
      }

      const negPairs: Array<{ cable: CableModel; drop: DropTrace }> = [];
      let missingReturnMessage: string | null = null;
      for (const negId of negativeIds) {
        const negCable = context.graph.cableById.get(negId);
        if (!negCable) {
          missingReturnMessage = `Leitung ${label}: zugeordneter DC-Minus-Rückleiter (${negId}) fehlt im Leitungsmodell — der Vollkreis-Spannungsfall ist nicht bestimmbar.`;
          break;
        }
        const negDrop = dropOfCable(context, negCable, 1, plusDrop.trace.currentA, plusDrop.nominalV);
        if (negDrop === null) {
          const negLabel = `${labelOfNode(context.graph, negCable.from.nodeId)} → ${labelOfNode(context.graph, negCable.to.nodeId)}`;
          missingReturnMessage = `Leitung ${label}: im zugeordneten DC-Minus-Rückleiter (${negLabel}) fehlt ${missingDatum(negCable)} — der Vollkreis-Spannungsfall ist nicht bestimmbar.`;
          break;
        }
        negPairs.push({ cable: negCable, drop: negDrop });
      }

      if (missingReturnMessage !== null) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: missingReturnMessage,
            autoFixRemedy: `Länge (m), Querschnitt (mm²) und Leistung/Strom auf Hin- und Rückleiter des ${targetSubject} vervollständigen.`,
          })
        );
        continue;
      }

      evaluated += 1;
      const totalDropV = plusDrop.dropV + negPairs.reduce((sum, entry) => sum + entry.drop.dropV, 0);
      const totalPercent = plusDrop.percent + negPairs.reduce((sum, entry) => sum + entry.drop.percent, 0);
      const totalLengthM =
        plusDrop.trace.lengthM + negPairs.reduce((sum, entry) => sum + entry.drop.trace.lengthM, 0);
      const minCrossSectionMm2 = Math.min(
        plusDrop.trace.crossSectionMm2,
        ...negPairs.map((entry) => entry.drop.trace.crossSectionMm2)
      );
      const lengthIsAssumption =
        plusDrop.trace.lengthIsAssumption || negPairs.some((entry) => entry.drop.trace.lengthIsAssumption);

      const loadClass = loadClassAt(context.graph, cable.to.nodeId);
      const budget = voltageDropBudgetPercent(loadClass, 'dc');
      if (totalPercent > budget + 1e-9) {
        const bottleneck = [{ cable, drop: plusDrop }, ...negPairs].sort((a, b) => {
          const diff = b.drop.percent - a.drop.percent;
          if (Math.abs(diff) > 1e-12) return diff;
          return a.cable.edgeId.localeCompare(b.cable.edgeId);
        })[0]!;
        events.push(
          auditEvent({
            ruleId,
            entity,
            severity: severityForDrop(totalPercent),
            calculatedValue: totalPercent,
            allowedLimit: budget,
            unit: '%',
            details: {
              voltageDropTrace: {
                currentA: plusDrop.trace.currentA,
                lengthM: totalLengthM,
                crossSectionMm2: minCrossSectionMm2,
                currentPathFactor: 1,
                resistivityOhmMm2PerM: plusDrop.trace.resistivityOhmMm2PerM,
                conductorTemperatureC: plusDrop.trace.conductorTemperatureC,
                dropV: totalDropV,
                nominalV: plusDrop.nominalV,
                lengthIsAssumption,
              },
            },
            message: `Leitung ${label} (inkl. Rückleiter): ΔU = ${formatDeFixed(totalPercent, 2)} % (${formatDeFixed(totalDropV, 2)} V von ${formatDeDecimal(plusDrop.nominalV)} V) überschreitet das Budget ${formatDeDecimal(budget)} % der Lastklasse „${LOAD_CLASS_LABELS[loadClass]}“${lengthIsAssumption ? ' — mindestens eine Länge ist eine Planungsannahme' : ''}.`,
            autoFixRemedy: remedyForDrop(
              totalPercent,
              budget,
              bottleneck.cable.crossSectionMm2,
              bottleneck.cable.currentA,
              totalLengthM
            ),
          })
        );
      }
      continue;
    }

    const drop = dropOfCable(context, cable, 2);
    if (drop === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leitung ${label}: ${missingDatum(cable)} fehlt — der Spannungsfall ist nicht bestimmbar.`,
          autoFixRemedy: `Länge (m), Querschnitt (mm²) und Leistung/Strom des ${targetSubject} eintragen, damit ΔU = 2·L·I_b·ρ(T)/A gerechnet werden kann.`,
        })
      );
      continue;
    }

    evaluated += 1;
    const loadClass = loadClassAt(context.graph, cable.to.nodeId);
    const budget = voltageDropBudgetPercent(loadClass, cable.carrier === 'water' ? undefined : cable.carrier);
    if (drop.percent > budget + 1e-9) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: severityForDrop(drop.percent),
          calculatedValue: drop.percent,
          allowedLimit: budget,
          unit: '%',
          details: { voltageDropTrace: drop.trace },
          message: `Leitung ${label}: ΔU = ${formatDeFixed(drop.percent, 2)} % (${formatDeFixed(drop.dropV, 2)} V von ${formatDeDecimal(drop.nominalV)} V) überschreitet das Budget ${formatDeDecimal(budget)} % der Lastklasse „${LOAD_CLASS_LABELS[loadClass]}“${cable.lengthIsAssumption ? ' — die Länge ist eine Planungsannahme' : ''}.`,
          autoFixRemedy: remedyForDrop(
            drop.percent,
            budget,
            cable.crossSectionMm2,
            cable.currentA,
            cable.lengthM
          ),
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// VDR-002 — Spannungsfall über den Gesamtpfad (Dijkstra)
// ============================================================================

export interface VoltageDropPathStep {
  cable: CableModel;
  dropPercent: number;
}

export interface VoltageDropPathResult {
  steps: readonly VoltageDropPathStep[];
  totalPercent: number;
}

/** Polarität eines stromführenden 230-V-AC-Außenleiters (inkl. `positive` an AC-verfeinerten Durchführungen). */
function isAcLinePolarity(polarity: PortRef['polarity']): boolean {
  return polarity === 'line' || polarity === 'positive';
}

/**
 * Wählt alle zulässigen positiven DC-Ziel-Ports einer Komponente deterministisch
 * (nach `port.key` sortiert). Für Wandler (`CONVERTER`) gelten nur Eingänge
 * (`role: 'target'`), niemals DC-Ausgänge (`role: 'source'`).
 */
export function dcPositiveTargetPorts(component: CircuitComponent): PortRef[] {
  const isConverter = component.behavior.kind === 'CONVERTER';
  return [...component.ports]
    .filter(
      (port) =>
        port.domain === 'DC_ELV' && port.polarity === 'positive' && (!isConverter || port.role === 'target')
    )
    .sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Wählt alle zulässigen AC-Außenleiter-Ziel-Ports (`AC_LV`, `line`) einer
 * Komponente deterministisch (nach `port.key` sortiert). Für Wandler
 * (`CONVERTER`) gelten nur Eingänge (`role: 'target'`), niemals AC-Ausgänge
 * (`role: 'source'`).
 */
export function acLineTargetPorts(component: CircuitComponent): PortRef[] {
  const isConverter = component.behavior.kind === 'CONVERTER';
  return [...component.ports]
    .filter(
      (port) =>
        port.domain === 'AC_LV' && port.polarity === 'line' && (!isConverter || port.role === 'target')
    )
    .sort((a, b) => a.key.localeCompare(b.key));
}

export interface SegmentSourceGroups {
  primarySources: ReadonlySet<string>;
  converterSources: ReadonlySet<string>;
}

export type AcSupplyMode = 'shore' | 'inverter';

export interface AcModeVoltageDropPath {
  mode: AcSupplyMode;
  sources: ReadonlySet<string>;
  path: VoltageDropPathResult | null;
}

function traversalStateKey(portKey: string, lastWasSeries: boolean): string {
  return `${portKey}|${lastWasSeries ? '1' : '0'}`;
}

function isTraversablePowerCable(cable: CableModel, isAcSegment: boolean): boolean {
  if (isAcSegment) {
    return (
      cable.carrier === 'ac' && isAcLinePolarity(cable.from.polarity) && isAcLinePolarity(cable.to.polarity)
    );
  }
  return (
    (cable.carrier === 'dc' || cable.carrier === 'solar') &&
    cable.from.polarity === 'positive' &&
    cable.to.polarity === 'positive'
  );
}

function classifySegmentSource(
  context: PassContext,
  port: PortRef,
  isAcSegment: boolean
): 'primary' | 'converter' | null {
  if (isAcSegment) {
    if (port.domain !== 'AC_LV' || port.polarity !== 'line') return null;
    const component = context.graph.components.get(port.nodeId);
    if (component?.behavior.kind === 'SOURCE' && component.behavior.carrier === 'ac') {
      return 'primary';
    }
    if (
      component?.behavior.kind === 'CONVERTER' &&
      port.role === 'source' &&
      component.behavior.outputDomain === 'AC_LV'
    ) {
      return 'converter';
    }
    return null;
  }
  if (port.polarity !== 'positive') return null;
  const component = context.graph.components.get(port.nodeId);
  if (component?.behavior.kind === 'SOURCE') {
    return 'primary';
  }
  if (
    component?.behavior.kind === 'CONVERTER' &&
    port.role === 'source' &&
    (component.behavior.outputDomain === 'DC_ELV' ||
      (component.behavior.dcOutputSource === true && port.handleId === 'dc_out_plus'))
  ) {
    return 'converter';
  }
  return null;
}

/**
 * Bestimmt die strukturell erreichbaren primären Quellen (`SOURCE`) und
 * Wandlerausgänge (`CONVERTER` mit `role: 'source'`) für `targetPortKey`
 * getrennt, ohne zwei aufeinanderfolgende bauteilinterne `series`-Kanten zu
 * begehen (verhindert transitive Überbrückung eines verriegelten Umschalters
 * über `ac_shore_in → ac_out → ac_inv_in`).
 */
export function selectSegmentSourceGroups(
  context: PassContext,
  portGraph: PortGraph,
  targetPortKey: string
): SegmentSourceGroups {
  const targetPort = portGraph.ports.get(targetPortKey);
  const isAcSegment = targetPort?.domain === 'AC_LV';
  const primarySources = new Set<string>();
  const converterSources = new Set<string>();
  const seen = new Set<string>([traversalStateKey(targetPortKey, false)]);
  const queue: Array<{ key: string; lastWasSeries: boolean }> = [
    { key: targetPortKey, lastWasSeries: false },
  ];

  let head = 0;
  while (head < queue.length) {
    const current = queue[head]!;
    head += 1;

    const port = portGraph.ports.get(current.key);
    if (port) {
      const role = classifySegmentSource(context, port, isAcSegment);
      if (role === 'primary') {
        primarySources.add(port.key);
      } else if (role === 'converter') {
        converterSources.add(port.key);
      }
    }

    for (const edge of portGraph.adjacency.get(current.key) ?? []) {
      let nextLastWasSeries: boolean;
      if (edge.kind === 'series') {
        if (current.lastWasSeries) continue;
        nextLastWasSeries = true;
      } else {
        if (edge.kind !== 'cable' || !edge.cableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable || !isTraversablePowerCable(cable, isAcSegment)) continue;
        nextLastWasSeries = false;
      }
      const nextState = traversalStateKey(edge.to, nextLastWasSeries);
      if (seen.has(nextState)) continue;
      seen.add(nextState);
      queue.push({ key: edge.to, lastWasSeries: nextLastWasSeries });
    }
  }

  return { primarySources, converterSources };
}

interface MutableSegmentSourceGroups {
  primarySources: Set<string>;
  converterSources: Set<string>;
}

/**
 * Berechnet je Port alle strukturell erreichbaren Primär- und Wandlerquellen
 * per Rückwärts-BFS ab jeder Kandidatenquelle. Da der Port-Graph ungerichtet
 * ist und die Regel „keine zwei aufeinanderfolgenden `series`-Kanten“ sowie
 * alle Kantenfilter symmetrisch sind, ist das Ergebnis identisch zu
 * `selectSegmentSourceGroups` für jeden Ziel-Port.
 */
function buildSourceReachabilityByPort(
  context: PassContext,
  portGraph: PortGraph,
  isAcSegment: boolean
): ReadonlyMap<string, SegmentSourceGroups> {
  const reachabilityByPort = new Map<string, MutableSegmentSourceGroups>();

  for (const sourcePort of portGraph.ports.values()) {
    const role = classifySegmentSource(context, sourcePort, isAcSegment);
    if (role === null) continue;

    const seen = new Set<string>([traversalStateKey(sourcePort.key, false)]);
    const queue: Array<{ key: string; lastWasSeries: boolean }> = [
      { key: sourcePort.key, lastWasSeries: false },
    ];
    let head = 0;

    while (head < queue.length) {
      const current = queue[head]!;
      head += 1;

      let groups = reachabilityByPort.get(current.key);
      if (!groups) {
        groups = { primarySources: new Set<string>(), converterSources: new Set<string>() };
        reachabilityByPort.set(current.key, groups);
      }
      if (role === 'primary') {
        groups.primarySources.add(sourcePort.key);
      } else {
        groups.converterSources.add(sourcePort.key);
      }

      for (const edge of portGraph.adjacency.get(current.key) ?? []) {
        let nextLastWasSeries: boolean;
        if (edge.kind === 'series') {
          if (current.lastWasSeries) continue;
          nextLastWasSeries = true;
        } else {
          if (edge.kind !== 'cable' || !edge.cableId) continue;
          const cable = context.graph.cableById.get(edge.cableId);
          if (!cable || !isTraversablePowerCable(cable, isAcSegment)) continue;
          nextLastWasSeries = false;
        }
        const nextState = traversalStateKey(edge.to, nextLastWasSeries);
        if (seen.has(nextState)) continue;
        seen.add(nextState);
        queue.push({ key: edge.to, lastWasSeries: nextLastWasSeries });
      }
    }
  }

  return reachabilityByPort;
}

/**
 * Bestimmt die zulässigen Segmentursprünge für `targetPortKey` innerhalb seiner
 * strukturell erreichbaren DC- oder AC-Komponente (über `series`-Kanten und
 * positive `dc`/`solar`- bzw. `line`-`ac`-Leitungen, unabhängig von fehlenden
 * Leitungsmaßen).
 *
 * Primäre Quellen (`SOURCE`) haben Vorrang vor Wandlerausgängen, damit ein
 * parallel angeschlossenes Ladegerät eine fehlerhafte/unvollständige
 * Primärzuleitung (Batterie) nicht überbrückt. Wandler-Eingänge (`role: 'target'`)
 * werden niemals als Quelle angesetzt. Nur wenn das Segment keine primäre Quelle
 * enthält, fallen passende Wandlerausgänge (`role: 'source'`) als
 * Segmentursprung ein.
 */
export function selectSegmentSources(
  context: PassContext,
  portGraph: PortGraph,
  targetPortKey: string
): ReadonlySet<string> {
  const { primarySources, converterSources } = selectSegmentSourceGroups(context, portGraph, targetPortKey);
  return primarySources.size > 0 ? primarySources : converterSources;
}

interface FrontierEntry {
  key: string;
  lastWasSeries: boolean;
  state: string;
  cost: number;
}

function compareFrontier(a: FrontierEntry, b: FrontierEntry): number {
  return a.cost === b.cost ? a.state.localeCompare(b.state) : a.cost - b.cost;
}

function heapPush(heap: FrontierEntry[], entry: FrontierEntry): void {
  heap.push(entry);
  let idx = heap.length - 1;
  while (idx > 0) {
    const parentIdx = (idx - 1) >> 1;
    const parent = heap[parentIdx]!;
    if (compareFrontier(entry, parent) >= 0) break;
    heap[idx] = parent;
    heap[parentIdx] = entry;
    idx = parentIdx;
  }
}

function heapPop(heap: FrontierEntry[]): FrontierEntry {
  const min = heap[0]!;
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let idx = 0;
    const len = heap.length;
    while (true) {
      const leftIdx = idx * 2 + 1;
      const rightIdx = leftIdx + 1;
      let smallestIdx = idx;
      if (leftIdx < len && compareFrontier(heap[leftIdx]!, heap[smallestIdx]!) < 0) {
        smallestIdx = leftIdx;
      }
      if (rightIdx < len && compareFrontier(heap[rightIdx]!, heap[smallestIdx]!) < 0) {
        smallestIdx = rightIdx;
      }
      if (smallestIdx === idx) break;
      heap[idx] = heap[smallestIdx]!;
      heap[smallestIdx] = last;
      idx = smallestIdx;
    }
  }
  return min;
}

interface DijkstraTree {
  best: ReadonlyMap<string, number>;
  previous: ReadonlyMap<string, { fromState: string; cable: CableModel | null; percent: number }>;
  firstSettledStateByPort: ReadonlyMap<string, string>;
}

function runVoltageDropDijkstra(
  context: PassContext,
  portGraph: PortGraph,
  isAcSegment: boolean,
  sortedSources: readonly string[],
  options: {
    stopAtPortKey?: string;
    cableDropPercentMap?: ReadonlyMap<string, number>;
  } = {}
): DijkstraTree {
  const best = new Map<string, number>();
  // Auch bauteilinterne Durchführungen (kind 'series') werden als Schritt
  // festgehalten, damit die Rückverfolgung den GESAMTEN Pfad rekonstruiert und
  // nicht am ersten Zwischenknoten abbricht.
  const previous = new Map<string, { fromState: string; cable: CableModel | null; percent: number }>();
  const done = new Set<string>();
  const firstSettledStateByPort = new Map<string, string>();
  const frontier: FrontierEntry[] = [];

  for (const key of sortedSources) {
    const state = traversalStateKey(key, false);
    best.set(state, 0);
    heapPush(frontier, { key, lastWasSeries: false, state, cost: 0 });
  }

  const { stopAtPortKey, cableDropPercentMap } = options;

  while (frontier.length > 0) {
    const current = heapPop(frontier);
    if (done.has(current.state)) continue;
    done.add(current.state);
    if (!firstSettledStateByPort.has(current.key)) {
      firstSettledStateByPort.set(current.key, current.state);
    }
    if (stopAtPortKey !== undefined && current.key === stopAtPortKey) {
      break;
    }

    for (const edge of portGraph.adjacency.get(current.key) ?? []) {
      let nextKey: string;
      let nextLastWasSeries: boolean;
      let added = 0;
      let usedCable: CableModel | null = null;
      if (edge.kind === 'series') {
        if (current.lastWasSeries) continue;
        nextKey = edge.to;
        nextLastWasSeries = true;
      } else {
        if (edge.kind !== 'cable' || !edge.cableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable || !isTraversablePowerCable(cable, isAcSegment)) continue;
        const dropPercent = cableDropPercentMap
          ? cableDropPercentMap.get(cable.edgeId)
          : (cableDropPercent(context, cable) ?? undefined);
        if (dropPercent === undefined) continue; // Datenlücke: Kante ist nicht traversierbar
        nextKey = edge.to;
        nextLastWasSeries = false;
        added = dropPercent;
        usedCable = cable;
      }
      const nextState = traversalStateKey(nextKey, nextLastWasSeries);
      if (done.has(nextState)) continue;
      const candidate = current.cost + added;
      const known = best.get(nextState);
      if (known === undefined || candidate < known - 1e-12) {
        best.set(nextState, candidate);
        previous.set(nextState, { fromState: current.state, cable: usedCable, percent: added });
        heapPush(frontier, {
          key: nextKey,
          lastWasSeries: nextLastWasSeries,
          state: nextState,
          cost: candidate,
        });
      }
    }
  }

  return { best, previous, firstSettledStateByPort };
}

function reconstructPathFromTree(tree: DijkstraTree, targetPortKey: string): VoltageDropPathResult | null {
  const targetState = tree.firstSettledStateByPort.get(targetPortKey);
  if (targetState === undefined) return null;
  const steps: VoltageDropPathStep[] = [];
  let cursor = targetState;
  while (tree.previous.has(cursor)) {
    const step = tree.previous.get(cursor)!;
    if (step.cable) steps.push({ cable: step.cable, dropPercent: step.percent });
    cursor = step.fromState;
  }
  steps.reverse();
  return { steps, totalPercent: tree.best.get(targetState) ?? 0 };
}

/**
 * Günstigster Pfad (kleinster ΔU) von einem expliziten oder automatisch
 * gewählten Quellensatz zu einem Ziel-Port. Nur Leitungen mit vollständigen
 * Daten sind traversierbar — ein Kabel mit Datenlücke macht den Pfad
 * UNPROVABLE, nicht »kurz«. Zwei aufeinanderfolgende `series`-Kanten sind
 * gesperrt, sodass verriegelte Umschalter niemals transitiv überbrückt werden.
 */
function bestPathTo(
  context: PassContext,
  portGraph: PortGraph,
  targetPortKey: string,
  explicitSources?: ReadonlySet<string>
): VoltageDropPathResult | null {
  // Versorgungspfad = PLUSpotential (DC) bzw. Außenleiter L (AC) von der
  // primären Quelle (bzw. in einem reinen Wandlersegment oder AC-Inselmodus
  // vom Wandlerausgang) bis zur Last; Wandler-Eingänge wirken niemals als
  // Quelle. Der Rückweg steckt im Round-Trip-Faktor 2 von `dropOfCable` — ein
  // Pfad über Minus-/Neutral- oder Masseleitungen würde ihn doppelt zählen.
  const isAcSegment = portGraph.ports.get(targetPortKey)?.domain === 'AC_LV';
  const sources = explicitSources ?? selectSegmentSources(context, portGraph, targetPortKey);
  if (sources.size === 0) return null;

  const sortedSources = [...sources].sort((a, b) => a.localeCompare(b));
  const tree = runVoltageDropDijkstra(context, portGraph, isAcSegment, sortedSources, {
    stopAtPortKey: targetPortKey,
  });
  return reconstructPathFromTree(tree, targetPortKey);
}

function matchingNegativePortsOnComponent(
  component: CircuitComponent | undefined,
  positivePort: PortRef | undefined
): PortRef[] {
  if (!component) return [];
  const allNeg = [...component.ports]
    .filter((port) => port.domain === 'DC_ELV' && port.polarity === 'negative')
    .sort((a, b) => a.key.localeCompare(b.key));
  if (allNeg.length <= 1 || !positivePort) return allNeg;
  if (positivePort.handleId === 'dc_in_plus') {
    const matched = allNeg.filter((port) => port.handleId === 'dc_in_minus');
    if (matched.length > 0) return matched;
  } else if (positivePort.handleId === 'dc_out_plus') {
    const matched = allNeg.filter((port) => port.handleId === 'dc_out_minus');
    if (matched.length > 0) return matched;
  }
  return allNeg;
}

/**
 * Günstigster DC-Minus-Rückpfad (kleinster ΔU mit `currentPathFactor: 1` je
 * negativer DC-Leitung über Shunts, Minus-Sammelschienen und Durchführungen)
 * von den negativen Quell-Ports zum negativen Ziel-Port.
 */
function bestDcNegativeReturnPathTo(
  context: PassContext,
  portGraph: PortGraph,
  targetNegPortKey: string,
  sourceNegPortKeys: ReadonlySet<string>,
  minReturnCurrentA?: number,
  fallbackNominalV?: number
): VoltageDropPathResult | null {
  if (sourceNegPortKeys.size === 0) return null;

  const best = new Map<string, number>();
  const previous = new Map<string, { fromState: string; cable: CableModel | null; percent: number }>();
  const done = new Set<string>();
  const frontier: Array<{ key: string; lastWasSeries: boolean; state: string; cost: number }> = [];
  for (const key of [...sourceNegPortKeys].sort((a, b) => a.localeCompare(b))) {
    const state = traversalStateKey(key, false);
    best.set(state, 0);
    frontier.push({ key, lastWasSeries: false, state, cost: 0 });
  }

  let targetState: string | null = null;

  while (frontier.length > 0) {
    frontier.sort((a, b) => (a.cost === b.cost ? a.state.localeCompare(b.state) : a.cost - b.cost));
    const current = frontier.shift();
    if (!current || done.has(current.state)) continue;
    done.add(current.state);
    if (current.key === targetNegPortKey) {
      targetState = current.state;
      break;
    }

    for (const edge of portGraph.adjacency.get(current.key) ?? []) {
      let nextKey: string;
      let nextLastWasSeries: boolean;
      let added = 0;
      let usedCable: CableModel | null = null;
      if (edge.kind === 'series') {
        if (current.lastWasSeries) continue;
        nextKey = edge.to;
        nextLastWasSeries = true;
      } else {
        if (edge.kind !== 'cable' || !edge.cableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable) continue;
        if (cable.carrier !== 'dc' && cable.carrier !== 'solar') continue;
        if (cable.from.polarity !== 'negative' || cable.to.polarity !== 'negative') continue;
        const drop = dropOfCable(context, cable, 1, minReturnCurrentA, fallbackNominalV);
        if (drop === null) continue; // Datenlücke: Kante ist nicht traversierbar
        nextKey = edge.to;
        nextLastWasSeries = false;
        added = drop.percent;
        usedCable = cable;
      }
      const nextState = traversalStateKey(nextKey, nextLastWasSeries);
      if (done.has(nextState)) continue;
      const candidate = current.cost + added;
      const known = best.get(nextState);
      if (known === undefined || candidate < known - 1e-12) {
        best.set(nextState, candidate);
        previous.set(nextState, { fromState: current.state, cable: usedCable, percent: added });
        frontier.push({ key: nextKey, lastWasSeries: nextLastWasSeries, state: nextState, cost: candidate });
      }
    }
  }

  if (targetState === null) return null;
  const steps: VoltageDropPathStep[] = [];
  let cursor = targetState;
  while (previous.has(cursor)) {
    const step = previous.get(cursor);
    if (!step) break;
    if (step.cable) steps.unshift({ cable: step.cable, dropPercent: step.percent });
    cursor = step.fromState;
  }
  return { steps, totalPercent: best.get(targetState) ?? 0 };
}

/**
 * Vollkreis-Spannungsfall für DC-Komponenten: summiert den günstigsten positiven
 * Versorgungspfad und den günstigsten negativen Rückpfad derselben Segmentquellen.
 * Reine Solar-Pfade (einleiterig mit `currentPathFactor: 2`) bleiben unverändert.
 */
function findLowestDropDcFullLoopForPorts(
  context: PassContext,
  portGraph: PortGraph,
  component: CircuitComponent,
  positiveTargetPorts: readonly PortRef[],
  cached?: {
    dcReachability: ReadonlyMap<string, SegmentSourceGroups>;
    getDijkstraTree: (isAcSegment: boolean, sources: ReadonlySet<string>) => DijkstraTree;
  }
): VoltageDropPathResult | null {
  let best: VoltageDropPathResult | null = null;
  for (const posPort of positiveTargetPorts) {
    let posSources: ReadonlySet<string>;
    let posPath: VoltageDropPathResult | null;
    if (cached) {
      const groups = cached.dcReachability.get(posPort.key);
      if (!groups) continue;
      posSources = groups.primarySources.size > 0 ? groups.primarySources : groups.converterSources;
      if (posSources.size === 0) continue;
      const tree = cached.getDijkstraTree(false, posSources);
      posPath = reconstructPathFromTree(tree, posPort.key);
    } else {
      posSources = selectSegmentSources(context, portGraph, posPort.key);
      if (posSources.size === 0) continue;
      posPath = bestPathTo(context, portGraph, posPort.key, posSources);
    }
    if (!posPath) continue;

    let candidate: VoltageDropPathResult;
    if (posPath.steps.length === 0 || posPath.steps.every((step) => step.cable.carrier === 'solar')) {
      candidate = posPath;
    } else {
      const negSources = new Set<string>();
      for (const srcPortKey of posSources) {
        const srcPort = portGraph.ports.get(srcPortKey);
        if (!srcPort) continue;
        const srcComp = context.graph.components.get(srcPort.nodeId);
        for (const negPort of matchingNegativePortsOnComponent(srcComp, srcPort)) {
          negSources.add(negPort.key);
        }
      }
      const negTargetPorts = matchingNegativePortsOnComponent(component, posPort);
      if (negSources.size === 0 || negTargetPorts.length === 0) continue;

      const terminalPosCable = posPath.steps[posPath.steps.length - 1]?.cable;
      const terminalPosCurrentA = terminalPosCable?.currentA ?? undefined;
      const terminalPosNominalV = terminalPosCable
        ? nominalVoltageOfCable(terminalPosCable, context.graph.systemVoltageV)
        : undefined;
      let bestNeg: VoltageDropPathResult | null = null;
      for (const negTargetPort of negTargetPorts) {
        const negCandidate = bestDcNegativeReturnPathTo(
          context,
          portGraph,
          negTargetPort.key,
          negSources,
          terminalPosCurrentA,
          terminalPosNominalV
        );
        if (!negCandidate) continue;
        if (!bestNeg || negCandidate.totalPercent < bestNeg.totalPercent - 1e-12) {
          bestNeg = negCandidate;
        }
      }
      if (!bestNeg) continue;
      candidate = {
        steps: [...posPath.steps, ...bestNeg.steps],
        totalPercent: posPath.totalPercent + bestNeg.totalPercent,
      };
    }

    if (!best || candidate.totalPercent < best.totalPercent - 1e-12) {
      best = candidate;
    }
  }
  return best;
}

function findLowestDropPathForPorts(
  context: PassContext,
  portGraph: PortGraph,
  targetPorts: readonly PortRef[],
  explicitSources?: ReadonlySet<string>
): VoltageDropPathResult | null {
  let best: VoltageDropPathResult | null = null;
  for (const port of targetPorts) {
    const candidate = bestPathTo(context, portGraph, port.key, explicitSources);
    if (!candidate) continue;
    if (!best || candidate.totalPercent < best.totalPercent - 1e-12) {
      best = candidate;
    }
  }
  return best;
}

function evaluateAcModePathsForPorts(
  context: PassContext,
  portGraph: PortGraph,
  targetPorts: readonly PortRef[]
): AcModeVoltageDropPath[] {
  const primarySources = new Set<string>();
  const converterSources = new Set<string>();
  for (const port of targetPorts) {
    const groups = selectSegmentSourceGroups(context, portGraph, port.key);
    for (const key of groups.primarySources) primarySources.add(key);
    for (const key of groups.converterSources) converterSources.add(key);
  }

  const results: AcModeVoltageDropPath[] = [];
  if (primarySources.size > 0) {
    results.push({
      mode: 'shore',
      sources: primarySources,
      path: findLowestDropPathForPorts(context, portGraph, targetPorts, primarySources),
    });
  }
  if (converterSources.size > 0) {
    results.push({
      mode: 'inverter',
      sources: converterSources,
      path: findLowestDropPathForPorts(context, portGraph, targetPorts, converterSources),
    });
  }
  return results;
}

/**
 * Ermittelt alle auswertbaren AC-Versorgungsbetriebsarten (`shore` / `inverter`)
 * zu einer Komponente über ihre zulässigen AC-Außenleiter-Ziel-Ports
 * (`acLineTargetPorts`).
 *
 * Landstrom- (`SOURCE`) und Wechselrichter-Betriebsarten (`CONVERTER`) werden
 * getrennt ausgewertet, sodass an einem verriegelten Umschalter kein kurzer
 * Zweig einen überbudgetierten oder unvollständigen zweiten Zweig verdeckt.
 */
export function findAcModePathsToComponent(
  context: PassContext,
  portGraph: PortGraph,
  nodeId: string
): AcModeVoltageDropPath[] {
  const component = context.graph.components.get(nodeId);
  if (!component) return [];
  const targetPorts = acLineTargetPorts(component);
  if (targetPorts.length === 0) return [];

  return evaluateAcModePathsForPorts(context, portGraph, targetPorts);
}

/**
 * Ermittelt den günstigsten vollständigen DC-/Solar-Pluspfad oder
 * AC-Außenleiterpfad (kleinster ΔU) zu einer Komponente über ihre zulässigen
 * Ziel-Ports (`dcPositiveTargetPorts` / `acLineTargetPorts`).
 *
 * Mit optionalem `domain` wird gezielt nur die angegebene Domäne (`DC_ELV` oder
 * `AC_LV`) durchsucht, damit Kombi-Wandler mit beiden Eingängen eindeutig
 * aufgelöst werden.
 *
 * Liefert `null`, wenn die Komponente unbekannt ist, keine passenden Ziel-Ports
 * besitzt oder kein vollständiger Versorgungspfad existiert.
 */
export function findLowestDropPathToComponent(
  context: PassContext,
  portGraph: PortGraph,
  nodeId: string,
  domain?: 'DC_ELV' | 'AC_LV'
): VoltageDropPathResult | null {
  const component = context.graph.components.get(nodeId);
  if (!component) return null;
  if (domain === 'DC_ELV') {
    const dcPorts = dcPositiveTargetPorts(component);
    if (dcPorts.length === 0) return null;
    return findLowestDropDcFullLoopForPorts(context, portGraph, component, dcPorts);
  }
  if (domain === 'AC_LV') {
    const acPorts = acLineTargetPorts(component);
    if (acPorts.length === 0) return null;
    return findLowestDropPathForPorts(context, portGraph, acPorts);
  }
  const dcPorts = dcPositiveTargetPorts(component);
  const acPorts = acLineTargetPorts(component);
  const bestDc =
    dcPorts.length > 0 ? findLowestDropDcFullLoopForPorts(context, portGraph, component, dcPorts) : null;
  const bestAc = acPorts.length > 0 ? findLowestDropPathForPorts(context, portGraph, acPorts) : null;
  if (bestDc && bestAc) {
    return bestDc.totalPercent <= bestAc.totalPercent + 1e-12 ? bestDc : bestAc;
  }
  return bestDc ?? bestAc;
}

function sourceLabelsForPortKeys(
  context: PassContext,
  portGraph: PortGraph,
  sourcePortKeys: ReadonlySet<string>
): string[] {
  return [
    ...new Set(
      [...sourcePortKeys]
        .map((portKey) => portGraph.ports.get(portKey)?.nodeId)
        .filter((nodeId): nodeId is string => nodeId !== undefined)
        .map((nodeId) => labelOfNode(context.graph, nodeId))
    ),
  ].sort((a, b) => a.localeCompare(b));
}

export function checkVoltageDropPath(context: PassContext): CheckResult {
  const ruleId = 'VDR-002-voltage-drop-path' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const loads = [...context.graph.components.values()]
    .filter((component) => component.behavior.kind === 'LOAD' || component.behavior.kind === 'CONVERTER')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  if (loads.length === 0) return passedCheck(ruleId, 0);

  const portGraph = context.portGraph ?? buildPortGraph(context.graph);
  const cableDropPercentMap = buildCableDropPercentMap(context);
  const dijkstraTreeCache = new Map<string, DijkstraTree>();
  let dcReachability: ReadonlyMap<string, SegmentSourceGroups> | null = null;
  let acReachability: ReadonlyMap<string, SegmentSourceGroups> | null = null;

  const getDijkstraTree = (isAcSegment: boolean, sources: ReadonlySet<string>): DijkstraTree => {
    const sortedSources = [...sources].sort((a, b) => a.localeCompare(b));
    const cacheKey = `${isAcSegment ? 'ac' : 'dc'}|${sortedSources.join('\0')}`;
    let tree = dijkstraTreeCache.get(cacheKey);
    if (!tree) {
      tree = runVoltageDropDijkstra(context, portGraph, isAcSegment, sortedSources, {
        cableDropPercentMap,
      });
      dijkstraTreeCache.set(cacheKey, tree);
    }
    return tree;
  };

  const bestCachedPathForPorts = (
    targetPorts: readonly PortRef[],
    isAcSegment: boolean,
    explicitSources: ReadonlySet<string>
  ): VoltageDropPathResult | null => {
    if (explicitSources.size === 0) return null;
    const tree = getDijkstraTree(isAcSegment, explicitSources);
    let best: VoltageDropPathResult | null = null;
    for (const port of targetPorts) {
      const candidate = reconstructPathFromTree(tree, port.key);
      if (!candidate) continue;
      if (!best || candidate.totalPercent < best.totalPercent - 1e-12) {
        best = candidate;
      }
    }
    return best;
  };

  const emitPathFindings = (
    load: CircuitComponent,
    carrier: 'ac' | undefined,
    best: VoltageDropPathResult | null,
    modeSuffix: string,
    unverifiableCounterexample?: readonly string[]
  ): void => {
    const entity = { kind: 'node' as const, id: load.nodeId };
    const label = labelOfNode(context.graph, load.nodeId);
    const isConverter = load.behavior.kind === 'CONVERTER';
    const subject = isConverter ? 'Wandler' : 'Verbraucher';

    if (!best) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${subject} ${label}${modeSuffix}: kein vollständig bekannter Versorgungspfad — mindestens eine Leitung auf dem Weg hat keine Länge/keinen Querschnitt/keinen Strom.`,
          autoFixRemedy: isConverter
            ? 'Längen und Querschnitte der Leitungen auf dem Weg von der Quelle zum Wandler vervollständigen; erst dann ist der kumulierte Spannungsfall prüfbar.'
            : 'Längen und Querschnitte der Leitungen auf dem Weg von der Quelle zum Verbraucher vervollständigen; erst dann ist der kumulierte Spannungsfall prüfbar.',
          ...(unverifiableCounterexample ? { counterexample: unverifiableCounterexample } : {}),
        })
      );
      return;
    }

    if (best.steps.length === 0) return; // Verbraucher sitzt direkt an der Quelle: kein Pfadbudget
    evaluated += 1;
    const loadClass = loadClassAt(context.graph, load.nodeId);
    const budget = voltageDropBudgetPercent(loadClass, carrier);
    if (best.totalPercent > budget + 1e-9) {
      const path = [
        labelOfNode(context.graph, best.steps[0]?.cable.from.nodeId ?? load.nodeId),
        ...best.steps.map((step) => labelOfNode(context.graph, step.cable.to.nodeId)),
      ];
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: severityForDrop(best.totalPercent),
          calculatedValue: best.totalPercent,
          allowedLimit: budget,
          unit: '%',
          message: `${subject} ${label}${modeSuffix}: kumulierter Spannungsfall ${formatDeFixed(best.totalPercent, 2)} % über ${best.steps.length} Leitung(en) des günstigsten Versorgungspfades überschreitet das Budget ${formatDeDecimal(budget)} % (Lastklasse „${LOAD_CLASS_LABELS[loadClass]}“).`,
          autoFixRemedy: `Querschnitt auf dem Pfad erhöhen (größte Einzelbeiträge zuerst: ${best.steps
            .slice()
            .sort((a, b) => b.dropPercent - a.dropPercent)
            .map(
              (step) =>
                `${labelOfNode(context.graph, step.cable.from.nodeId)} → ${labelOfNode(context.graph, step.cable.to.nodeId)}`
            )
            .join(', ')}) ODER Leitungsweg verkürzen ODER Last reduzieren.`,
          // BEFUND T-2: Der Pfadwert ist die Summe der Einzelbeiträge; der
          // Rechenweg je Kante steht daneben, damit die Summe nachprüfbar ist.
          details: {
            voltageDropTrace: {
              // Der Pfadwert ist eine Summe; die Einzelwerte stehen daneben,
              // damit die Summe nachvollziehbar bleibt (Betriebsstrom,
              // Leitungslänge) bzw. der engste Querschnitt als Engstelle
              // benannt ist. `nominalV` ist die Bezugsspannung des
              // Verbrauchers; ΔU ergibt sich aus Prozent × U_n.
              currentA: best.steps.reduce((sum, step) => sum + (step.cable.currentA ?? 0), 0),
              lengthM: best.steps.reduce((sum, step) => sum + (step.cable.lengthM ?? 0), 0),
              crossSectionMm2: best.steps.reduce(
                (min, step) => Math.min(min, step.cable.crossSectionMm2 ?? Number.POSITIVE_INFINITY),
                Number.POSITIVE_INFINITY
              ),
              currentPathFactor:
                carrier === 'ac' || best.steps.every((step) => step.cable.carrier === 'solar') ? 2 : 1,
              resistivityOhmMm2PerM: copperResistivityAt(context.options.voltageDropTemperatureC),
              conductorTemperatureC: context.options.voltageDropTemperatureC,
              dropV:
                (best.totalPercent *
                  nominalVoltageOfCable(best.steps[0]!.cable, context.graph.systemVoltageV)) /
                100,
              nominalV: nominalVoltageOfCable(best.steps[0]!.cable, context.graph.systemVoltageV),
              lengthIsAssumption: best.steps.some((step) => step.cable.lengthIsAssumption === true),
            },
          },
          counterexample: path,
        })
      );
    }
  };

  for (const load of loads) {
    // Kombi-Wechselrichter, Powerstations und Elektroblocks können sowohl
    // DC_ELV- als auch AC_LV-Eingänge besitzen — jede verbundene Domäne wird
    // getrennt mit ihrem eigenen Budget geprüft, ohne DC- und AC-Kanten zu mischen.
    const dcPorts = dcPositiveTargetPorts(load);
    if (dcPorts.length > 0) {
      if (!dcReachability) {
        dcReachability = buildSourceReachabilityByPort(context, portGraph, false);
      }
      const bestDc = findLowestDropDcFullLoopForPorts(context, portGraph, load, dcPorts, {
        dcReachability,
        getDijkstraTree,
      });
      emitPathFindings(load, undefined, bestDc, '');
    }

    const acPorts = acLineTargetPorts(load);
    if (acPorts.length > 0) {
      if (!acReachability) {
        acReachability = buildSourceReachabilityByPort(context, portGraph, true);
      }
      const primarySources = new Set<string>();
      const converterSources = new Set<string>();
      for (const port of acPorts) {
        const groups = acReachability.get(port.key);
        if (!groups) continue;
        for (const key of groups.primarySources) primarySources.add(key);
        for (const key of groups.converterSources) converterSources.add(key);
      }

      const acModePaths: AcModeVoltageDropPath[] = [];
      if (primarySources.size > 0) {
        acModePaths.push({
          mode: 'shore',
          sources: primarySources,
          path: bestCachedPathForPorts(acPorts, true, primarySources),
        });
      }
      if (converterSources.size > 0) {
        acModePaths.push({
          mode: 'inverter',
          sources: converterSources,
          path: bestCachedPathForPorts(acPorts, true, converterSources),
        });
      }

      if (acModePaths.length === 0) {
        emitPathFindings(load, 'ac', null, '');
      } else {
        const label = labelOfNode(context.graph, load.nodeId);
        for (const modeEntry of acModePaths) {
          const modeSuffix =
            acModePaths.length > 1
              ? modeEntry.mode === 'shore'
                ? ' (Landstrombetrieb)'
                : ' (Wechselrichterbetrieb)'
              : '';
          const sourceLabels = sourceLabelsForPortKeys(context, portGraph, modeEntry.sources);
          const unverifiableCounterexample = sourceLabels.length > 0 ? [...sourceLabels, label] : undefined;
          emitPathFindings(load, 'ac', modeEntry.path, modeSuffix, unverifiableCounterexample);
        }
      }
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// PWR-001 — Energiebilanz (Peukert)
// ============================================================================

export function checkEnergyBalance(context: PassContext): CheckResult {
  const ruleId = 'PWR-001-energy-balance' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const houseBatteries = [...context.graph.components.values()]
    .filter(
      (component) =>
        component.behavior.kind === 'SOURCE' &&
        component.behavior.carrier === 'dc' &&
        component.behavior.role === 'house-battery'
    )
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));

  const powerstations = [...context.graph.components.values()]
    .filter(
      (component) => component.behavior.kind === 'CONVERTER' && component.behavior.dcOutputSource === true
    )
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));

  if (houseBatteries.length === 0 && powerstations.length === 0) {
    const hasLoads = [...context.graph.components.values()].some(
      (component) => component.behavior.kind === 'LOAD'
    );
    if (!hasLoads) return passedCheck(ruleId, 0);
    return checkOrNotApplicable(
      ruleId,
      [
        auditEvent({
          ruleId,
          entity: { kind: 'system', id: 'energy' },
          kind: 'UNVERIFIABLE',
          message:
            'Energiebilanz: Der Plan hat Verbraucher, aber keine Aufbaubatterie (Rolle „house“) — die nutzbare Kapazität ist nicht bestimmbar.',
          autoFixRemedy:
            'Aufbaubatterie mit Rolle „house“, Kapazität (Ah) und Chemie anlegen oder die Verbraucher einer vorhandenen Batterie zuordnen.',
        }),
      ],
      0
    );
  }

  const nodeById = new Map(context.nodes.map((node) => [node.id, node]));
  const validPowerstations: Array<{ nominalAh: number; capacityWh: number; dod: number; exponentK: number }> =
    [];
  let hasMissingPowerstationData = false;

  for (const ps of powerstations) {
    const psNode = nodeById.get(ps.nodeId);
    const data = psNode?.data as Record<string, unknown> | undefined;
    const capacityWh = ps.behavior.kind === 'CONVERTER' ? (ps.behavior.capacityWh ?? null) : null;
    const chemistry = normalizeBatteryChemistry(data?.chemistry);
    const missingCapacity = capacityWh === null || !(capacityWh > 0);
    const missingChemistry = chemistry === null;
    if (missingCapacity || missingChemistry) {
      hasMissingPowerstationData = true;
      const missingField =
        missingCapacity && missingChemistry
          ? 'Kapazität (capacityWh) und Chemie (chemistry)'
          : missingCapacity
            ? 'Kapazität (capacityWh)'
            : 'Chemie (chemistry)';
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: ps.nodeId },
          kind: 'UNVERIFIABLE',
          message: `Powerstation „${labelOfNode(context.graph, ps.nodeId)}“: ${missingField} fehlt oder ist ungültig — die nutzbare Speicherkapazität ist nicht bestimmbar.`,
          autoFixRemedy:
            'Speicherkapazität in Wh (capacityWh) und Zellchemie (z. B. LiFePO4) im Powerstation-Inspektor eintragen.',
        })
      );
      continue;
    }
    const dod = VDE_BATTERY_DOD[chemistry] ?? VDE_DOD_REFERENCE;
    const nominalAh = capacityWh / context.graph.systemVoltageV;
    const exponentK = peukertExponentOf(data);
    validPowerstations.push({ nominalAh, capacityWh, dod, exponentK });
  }

  const psNominalAh = validPowerstations.reduce((sum, entry) => sum + entry.nominalAh, 0);
  const psNominalWh = validPowerstations.reduce((sum, entry) => sum + entry.capacityWh, 0);
  const psWeightedDodSum = validPowerstations.reduce((sum, entry) => sum + entry.nominalAh * entry.dod, 0);
  const psMaxPeukertExponent = validPowerstations.reduce(
    (max, entry) => (entry.exponentK > max ? entry.exponentK : max),
    1
  );

  const initialBankSummary = summarizeHouseBankCapacity(context.nodes, {
    bankModel: context.graph.batteryBanks,
    referenceVoltageV: context.graph.systemVoltageV,
  });

  if (
    initialBankSummary.nominalEnergyWh + psNominalWh <= 0 &&
    initialBankSummary.nominalCapacityAh + psNominalAh <= 0
  ) {
    if (!hasMissingPowerstationData) {
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'system', id: 'energy' },
          kind: 'UNVERIFIABLE',
          message:
            'Energiebilanz: keine Aufbaubatterie mit Kapazität (Ah) — die nutzbare Kapazität ist nicht bestimmbar.',
          autoFixRemedy:
            'Kapazität (Ah) und Chemie der Aufbaubatterie eintragen; ohne diese Angaben ist der Tagesbedarf nicht gegen die Batterie zu prüfen.',
        })
      );
    }
    return checkOrNotApplicable(ruleId, events, evaluated);
  }

  const loads = [...context.graph.components.values()]
    .filter((component) => component.behavior.kind === 'LOAD')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));

  const shoreAcContext = createShoreOnlyAcContext(context.nodes, context.edges, context.graph.ac);

  let dailyWh = 0;
  let missing = 0;
  for (const load of loads) {
    const node = context.nodes.find((entry) => entry.id === load.nodeId);
    if (
      node?.type === 'consumer230v' &&
      isShoreOnlyConsumer230v(node.id, context.nodes, context.edges, shoreAcContext)
    ) {
      continue;
    }
    const data = node?.data as Record<string, unknown> | undefined;
    const watts = typeof data?.watts === 'number' && data.watts > 0 ? data.watts : null;
    const hours = typeof data?.hours === 'number' && data.hours >= 0 ? data.hours : null;
    if (watts === null || hours === null) {
      // Auch das vollständige Fehlen beider Werte ist eine Datenlücke, keine
      // Null-Last. Vorher wurde sie stillschweigend übersprungen — die Bilanz
      // konnte dadurch bestehen, obwohl ein Verbraucher gar nicht eingerechnet war.
      missing += 1;
      const bothMissing = watts === null && hours === null;
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: load.nodeId },
          kind: 'UNVERIFIABLE',
          message: bothMissing
            ? `Verbraucher ${labelOfNode(context.graph, load.nodeId)}: Leistung UND Nutzungsdauer (h/Tag) fehlen — der Tagesbedarf ist unvollständig.`
            : `Verbraucher ${labelOfNode(context.graph, load.nodeId)}: Leistung oder Nutzungsdauer (h/Tag) fehlt — der Tagesbedarf ist unvollständig.`,
          autoFixRemedy:
            'Leistung (W) und tägliche Nutzungsdauer (h) eintragen; der Tagesbedarf wird sonst zu klein gerechnet.',
        })
      );
      continue;
    }
    const energyWh = watts * hours;
    // 230-V-Lasten ziehen über den Wechselrichter mehr aus der Batterie als
    // ihre Wirkleistung: P_DC = P_AC / η (maßgeblicher WR oder Standard 85 %).
    const inverterEff =
      node?.type === 'consumer230v'
        ? resolveConsumer230vEfficiency(node, context.nodes, context.edges).fraction
        : 1;
    dailyWh += node?.type === 'consumer230v' ? energyWh / inverterEff : energyWh;
  }
  dailyWh += context.options.additionalDailyEnergyWh ?? 0;

  evaluated += 1;
  const loadAh = dailyWh / context.graph.systemVoltageV;
  const referenceCurrentA = context.options.energyReferenceCurrentA ?? loadAh / 24;
  const bankSummary = summarizeHouseBankCapacity(context.nodes, {
    bankModel: context.graph.batteryBanks,
    averageSystemCurrentA: referenceCurrentA,
    referenceVoltageV: context.graph.systemVoltageV,
  });
  if (bankSummary.hasAmbiguousTopology) {
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'system', id: 'energy' },
        kind: 'UNVERIFIABLE',
        message:
          'Energiebilanz: Die Verschaltung mehrerer Aufbaubatterien ist noch nicht festgelegt — es wird konservativ nur mit der kleinsten Einzelbatterie gerechnet.',
        autoFixRemedy:
          'Verschaltung der Aufbaubatterien (z. B. Parallel- oder Reihenschaltung) im Batterie-Inspektor festlegen.',
      })
    );
  }
  if (bankSummary.hasMixedVoltages) {
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'system', id: 'energy' },
        kind: 'UNVERIFIABLE',
        message:
          'Energiebilanz: Die Aufbaubatterien haben unterschiedliche Nennspannungen — die Gesamtkapazität wird über die Energie in Wh statt über direkte Ah-Addition bewertet.',
        autoFixRemedy:
          'Nennspannungen der Aufbaubatterien angleichen oder getrennte Spannungsebenen im Plan sauber trennen.',
      })
    );
  }

  const storageParallelUnits = Math.max(1, bankSummary.totalParallelStrings + validPowerstations.length);
  const psPerUnitCurrentA = referenceCurrentA / storageParallelUnits;
  const psUsableAh = validPowerstations.reduce(
    (sum, entry) =>
      sum + usableCapacityWithPeukertAh(entry.nominalAh, entry.dod, psPerUnitCurrentA, entry.exponentK),
    0
  );
  const psUsableWh = psUsableAh * context.graph.systemVoltageV;
  const capacityAh = bankSummary.nominalCapacityAh + psNominalAh;
  const usableAh = bankSummary.usableCapacityAh + psUsableAh;
  const capacityWh = bankSummary.nominalEnergyWh + psNominalWh;
  const usableWh = bankSummary.usableEnergyWh + psUsableWh;
  const dod =
    capacityAh > 0
      ? (bankSummary.nominalCapacityAh * bankSummary.effectiveDod + psWeightedDodSum) / capacityAh
      : VDE_DOD_REFERENCE;
  const exponentK = Math.max(
    bankSummary.houseBankCount > 0 ? bankSummary.maxPeukertExponent : 1,
    psMaxPeukertExponent
  );
  if (bankSummary.hasMixedVoltages) {
    if (usableWh + 1e-6 < dailyWh) {
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'system', id: 'energy' },
          calculatedValue: dailyWh,
          allowedLimit: usableWh,
          unit: 'Wh',
          message: `Energiebilanz: Tagesbedarf ${formatDeFixed(dailyWh, 0)} Wh übersteigt die nutzbare Energie ${formatDeFixed(usableWh, 0)} Wh (${formatDeFixed(capacityWh, 0)} Wh × DoD ${formatDeFixed(dod, 2)} × Peukert k = ${formatDeFixed(exponentK, 2)})${missing > 0 ? ` — ${missing} Verbraucher ohne vollständige Angaben, der Bedarf ist real höher` : ''}.`,
          autoFixRemedy: `Speicherenergie auf ≥ ${Math.ceil(dailyWh / (dod * 0.9))} Wh erhöhen, Verbrauch senken oder Ladung (Solar/Landstrom) in die Bilanz aufnehmen.`,
        })
      );
    }
  } else if (usableAh + 1e-9 < loadAh) {
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'system', id: 'energy' },
        calculatedValue: loadAh,
        allowedLimit: usableAh,
        unit: 'Ah',
        message: `Energiebilanz: Tagesbedarf ${formatDeFixed(loadAh, 1)} Ah (${formatDeFixed(dailyWh, 0)} Wh) übersteigt die nutzbare Kapazität ${formatDeFixed(usableAh, 1)} Ah (${formatDeDecimal(capacityAh)} Ah × DoD ${formatDeDecimal(dod)} × Peukert k = ${formatDeFixed(exponentK, 2)})${missing > 0 ? ` — ${missing} Verbraucher ohne vollständige Angaben, der Bedarf ist real höher` : ''}.`,
        autoFixRemedy: `Batteriekapazität auf ≥ ${Math.ceil(loadAh / (dod * 0.9))} Ah erhöhen, Verbrauch senken oder Ladung (Solar/Landstrom) in die Bilanz aufnehmen.`,
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

/** Alle Prüfungen des Passes 4 in Prüfreihenfolge. */
export function runPass4(context: PassContext): CheckResult[] {
  return [checkVoltageDropEdge(context), checkVoltageDropPath(context), checkEnergyBalance(context)];
}
