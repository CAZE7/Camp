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

import type { PassContext } from './context';
import { auditEvent, checkOrNotApplicable, passedCheck } from './events';
import { behaviorOf, labelOfNode } from './graph';
import { summarizeHouseBankCapacity } from '../electricalGraph/houseBankCapacity';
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
import type { AuditEvent, CableModel, CheckResult, CircuitComponent, LoadClass, PortRef } from './types';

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
    if (target > 70) {
      return `Maximaler Standardquerschnitt 70 mm² reicht nicht aus (rechnerisch ≥ ${Math.ceil(target * 10) / 10} mm²) — bitte kürzere Leitung wählen, Sammelschiene näher platzieren oder eine höhere Systemspannung (24 V / 48 V) einsetzen.`;
    }
    parts.push(
      `Querschnitt ${crossSectionMm2} mm² → mindestens ${Math.ceil(target * 10) / 10} mm² (nächster Normquerschnitt)`
    );
  } else {
    parts.push('Querschnitt erhöhen');
  }
  if (lengthM !== null && lengthM > 0) parts.push(`Leitungsweg verkürzen (aktuell ${lengthM.toFixed(2)} m)`);
  if (currentA !== null) parts.push(`Betriebsstrom senken (aktuell ${currentA.toFixed(1)} A)`);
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

function dropOfCable(context: PassContext, cable: CableModel): DropTrace | null {
  if (
    cable.lengthM === null ||
    cable.crossSectionMm2 === null ||
    cable.currentA === null ||
    !Number.isFinite(cable.lengthM) ||
    cable.lengthM < 0 ||
    !Number.isFinite(cable.crossSectionMm2) ||
    cable.crossSectionMm2 <= 0 ||
    !Number.isFinite(cable.currentA) ||
    cable.currentA < 0
  ) {
    return null;
  }
  const nominalV = nominalVoltageOfCable(cable, context.graph.systemVoltageV);
  if (!Number.isFinite(nominalV) || nominalV <= 0) return null;
  const dropV = voltageDropVolts({
    lengthM: cable.lengthM,
    crossSectionMm2: cable.crossSectionMm2,
    currentA: cable.currentA,
    temperatureC: context.options.voltageDropTemperatureC,
    currentPathFactor: 2,
  });
  const temperatureC = context.options.voltageDropTemperatureC;
  return {
    dropV,
    percent: voltageDropPercent(dropV, nominalV),
    nominalV,
    // BEFUND T-2: der Rechenweg wird mitgeliefert, nicht rekonstruierbar
    // versteckt. Jede Zahl ist die, die oben tatsächlich eingesetzt wurde.
    trace: {
      currentA: cable.currentA,
      lengthM: cable.lengthM,
      crossSectionMm2: cable.crossSectionMm2,
      currentPathFactor: 2,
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
    return (
      targetBehavior.kind === 'LOAD' || (targetBehavior.kind === 'CONVERTER' && cable.to.role === 'target')
    );
  });
  if (loadCables.length === 0) {
    // Ohne Verbraucher, Wandler-Eingänge oder AC-Zuleitungen gibt es kein Spannungsfallbudget zu prüfen.
    return passedCheck(ruleId, 0);
  }

  for (const cable of loadCables) {
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = `${labelOfNode(context.graph, cable.from.nodeId)} → ${labelOfNode(context.graph, cable.to.nodeId)}`;
    const targetKind = behaviorOf(context.graph, cable.to.nodeId).kind;
    const drop = dropOfCable(context, cable);
    if (drop === null) {
      const targetSubject =
        targetKind === 'CONVERTER' ? 'Wandlers' : targetKind === 'LOAD' ? 'Verbrauchers' : 'AC-Stromkreises';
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
          message: `Leitung ${label}: ΔU = ${drop.percent.toFixed(2)} % (${drop.dropV.toFixed(2)} V von ${drop.nominalV} V) überschreitet das Budget ${budget} % der Lastklasse „${loadClass}“${cable.lengthIsAssumption ? ' — die Länge ist eine Planungsannahme' : ''}.`,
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

/**
 * Bestimmt die zulässigen Segmentursprünge für `targetPortKey` innerhalb seiner
 * strukturell erreichbaren DC- oder AC-Komponente (über `series`-Kanten und
 * positive `dc`/`solar`- bzw. `line`-`ac`-Leitungen, unabhängig von fehlenden
 * Leitungsmaßen).
 *
 * Primäre Quellen (`SOURCE`) haben Vorrang vor Wandlerausgängen, damit ein
 * parallel angeschlossenes Ladegerät oder ein Wechselrichter an einem
 * Umschalter eine fehlerhafte/unvollständige Primärzuleitung (Batterie bzw.
 * Landstrom) nicht überbrückt. Wandler-Eingänge (`role: 'target'`) werden
 * niemals als Quelle angesetzt. Nur wenn das Segment keine primäre Quelle
 * enthält, fallen passende Wandlerausgänge (`role: 'source'`) als
 * Segmentursprung ein.
 */
export function selectSegmentSources(
  context: PassContext,
  portGraph: PortGraph,
  targetPortKey: string
): ReadonlySet<string> {
  const targetPort = portGraph.ports.get(targetPortKey);
  const isAcSegment = targetPort?.domain === 'AC_LV';
  const primarySources = new Set<string>();
  const converterSources = new Set<string>();
  const seen = new Set<string>([targetPortKey]);
  const queue: string[] = [targetPortKey];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    const port = portGraph.ports.get(current);
    if (isAcSegment) {
      if (port && port.domain === 'AC_LV' && port.polarity === 'line') {
        const component = context.graph.components.get(port.nodeId);
        if (component?.behavior.kind === 'SOURCE' && component.behavior.carrier === 'ac') {
          primarySources.add(port.key);
        } else if (
          component?.behavior.kind === 'CONVERTER' &&
          port.role === 'source' &&
          component.behavior.outputDomain === 'AC_LV'
        ) {
          converterSources.add(port.key);
        }
      }
    } else if (port && port.polarity === 'positive') {
      const component = context.graph.components.get(port.nodeId);
      if (component?.behavior.kind === 'SOURCE') {
        primarySources.add(port.key);
      } else if (
        component?.behavior.kind === 'CONVERTER' &&
        port.role === 'source' &&
        (component.behavior.outputDomain === 'DC_ELV' ||
          (component.behavior.dcOutputSource === true && port.handleId === 'dc_out_plus'))
      ) {
        converterSources.add(port.key);
      }
    }

    for (const edge of portGraph.adjacency.get(current) ?? []) {
      if (seen.has(edge.to)) continue;
      if (edge.kind !== 'series') {
        if (edge.kind !== 'cable' || !edge.cableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable) continue;
        if (isAcSegment) {
          if (cable.carrier !== 'ac') continue;
          if (!isAcLinePolarity(cable.from.polarity) || !isAcLinePolarity(cable.to.polarity)) continue;
        } else {
          if (cable.carrier !== 'dc' && cable.carrier !== 'solar') continue;
          if (cable.from.polarity !== 'positive' || cable.to.polarity !== 'positive') continue;
        }
      }
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }

  return primarySources.size > 0 ? primarySources : converterSources;
}

/**
 * Günstigster Pfad (kleinster ΔU) von irgendeinem Segmentursprung zu einem
 * Ziel-Port. Nur Leitungen mit vollständigen Daten sind traversierbar — ein
 * Kabel mit Datenlücke macht den Pfad UNPROVABLE, nicht »kurz«.
 */
function bestPathTo(
  context: PassContext,
  portGraph: PortGraph,
  targetPortKey: string
): VoltageDropPathResult | null {
  // Versorgungspfad = PLUSpotential (DC) bzw. Außenleiter L (AC) von der
  // primären Quelle (bzw. in einem reinen Wandlersegment vom Wandlerausgang)
  // bis zur Last; Wandler-Eingänge wirken niemals als Quelle. Der Rückweg
  // steckt im Round-Trip-Faktor 2 von `dropOfCable` — ein Pfad über Minus-/
  // Neutral- oder Masseleitungen würde ihn doppelt zählen.
  const isAcSegment = portGraph.ports.get(targetPortKey)?.domain === 'AC_LV';
  const sources = selectSegmentSources(context, portGraph, targetPortKey);
  if (sources.size === 0) return null;

  const best = new Map<string, number>();
  // Auch bauteilinterne Durchführungen (kind 'series') werden als Schritt
  // festgehalten, damit die Rückverfolgung den GESAMTEN Pfad rekonstruiert und
  // nicht am ersten Zwischenknoten abbricht.
  const previous = new Map<string, { from: string; cable: CableModel | null; percent: number }>();
  const done = new Set<string>();
  const frontier: Array<{ key: string; cost: number }> = [];
  for (const key of [...sources].sort((a, b) => a.localeCompare(b))) {
    best.set(key, 0);
    frontier.push({ key, cost: 0 });
  }

  while (frontier.length > 0) {
    frontier.sort((a, b) => (a.cost === b.cost ? a.key.localeCompare(b.key) : a.cost - b.cost));
    const current = frontier.shift();
    if (!current || done.has(current.key)) continue;
    done.add(current.key);
    if (current.key === targetPortKey) break;

    for (const edge of portGraph.adjacency.get(current.key) ?? []) {
      let nextKey: string;
      let added = 0;
      let usedCable: CableModel | null = null;
      if (edge.kind === 'series') {
        nextKey = edge.to;
      } else {
        if (!edge.cableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable) continue;
        if (isAcSegment) {
          if (cable.carrier !== 'ac') continue;
          if (!isAcLinePolarity(cable.from.polarity) || !isAcLinePolarity(cable.to.polarity)) continue;
        } else {
          if (cable.carrier !== 'dc' && cable.carrier !== 'solar') continue;
          if (cable.from.polarity !== 'positive' || cable.to.polarity !== 'positive') continue;
        }
        const drop = dropOfCable(context, cable);
        if (drop === null) continue; // Datenlücke: Kante ist nicht traversierbar
        nextKey = edge.to;
        added = drop.percent;
        usedCable = cable;
      }
      if (done.has(nextKey)) continue;
      const candidate = current.cost + added;
      const known = best.get(nextKey);
      if (known === undefined || candidate < known - 1e-12) {
        best.set(nextKey, candidate);
        previous.set(nextKey, { from: current.key, cable: usedCable, percent: added });
        frontier.push({ key: nextKey, cost: candidate });
      }
    }
  }

  if (!best.has(targetPortKey)) return null;
  const steps: VoltageDropPathStep[] = [];
  let cursor = targetPortKey;
  while (previous.has(cursor)) {
    const step = previous.get(cursor);
    if (!step) break;
    if (step.cable) steps.unshift({ cable: step.cable, dropPercent: step.percent });
    cursor = step.from;
  }
  return { steps, totalPercent: best.get(targetPortKey) ?? 0 };
}

function findLowestDropPathForPorts(
  context: PassContext,
  portGraph: PortGraph,
  targetPorts: readonly PortRef[]
): VoltageDropPathResult | null {
  let best: VoltageDropPathResult | null = null;
  for (const port of targetPorts) {
    const candidate = bestPathTo(context, portGraph, port.key);
    if (!candidate) continue;
    if (!best || candidate.totalPercent < best.totalPercent - 1e-12) {
      best = candidate;
    }
  }
  return best;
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
  const targetPorts =
    domain === 'DC_ELV'
      ? dcPositiveTargetPorts(component)
      : domain === 'AC_LV'
        ? acLineTargetPorts(component)
        : [...dcPositiveTargetPorts(component), ...acLineTargetPorts(component)];
  if (targetPorts.length === 0) return null;

  return findLowestDropPathForPorts(context, portGraph, targetPorts);
}

export function checkVoltageDropPath(context: PassContext): CheckResult {
  const ruleId = 'VDR-002-voltage-drop-path' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;
  const portGraph = buildPortGraph(context.graph);

  const loads = [...context.graph.components.values()]
    .filter((component) => component.behavior.kind === 'LOAD' || component.behavior.kind === 'CONVERTER')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  if (loads.length === 0) return passedCheck(ruleId, 0);

  for (const load of loads) {
    const entity = { kind: 'node' as const, id: load.nodeId };
    const label = labelOfNode(context.graph, load.nodeId);
    const isConverter = load.behavior.kind === 'CONVERTER';
    const subject = isConverter ? 'Wandler' : 'Verbraucher';

    // Kombi-Wechselrichter, Powerstations und Elektroblocks können sowohl
    // DC_ELV- als auch AC_LV-Eingänge besitzen — jede verbundene Domäne wird
    // getrennt mit ihrem eigenen Budget geprüft, ohne DC- und AC-Kanten zu mischen.
    const domainTargets: ReadonlyArray<{
      carrier: 'ac' | undefined;
      ports: PortRef[];
    }> = [
      { carrier: undefined, ports: dcPositiveTargetPorts(load) },
      { carrier: 'ac', ports: acLineTargetPorts(load) },
    ];

    for (const { carrier, ports } of domainTargets) {
      if (ports.length === 0) continue;

      const best = findLowestDropPathForPorts(context, portGraph, ports);

      if (!best) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `${subject} ${label}: kein vollständig bekannter Versorgungspfad — mindestens eine Leitung auf dem Weg hat keine Länge/keinen Querschnitt/keinen Strom.`,
            autoFixRemedy: isConverter
              ? 'Längen und Querschnitte der Leitungen auf dem Weg von der Quelle zum Wandler vervollständigen; erst dann ist der kumulierte Spannungsfall prüfbar.'
              : 'Längen und Querschnitte der Leitungen auf dem Weg von der Quelle zum Verbraucher vervollständigen; erst dann ist der kumulierte Spannungsfall prüfbar.',
          })
        );
        continue;
      }

      if (best.steps.length === 0) continue; // Verbraucher sitzt direkt an der Quelle: kein Pfadbudget
      evaluated += 1;
      const loadClass = loadClassAt(context.graph, load.nodeId);
      const budget = voltageDropBudgetPercent(loadClass, carrier);
      if (best.totalPercent > budget + 1e-9) {
        const path = [
          labelOfNode(context.graph, best.steps[0]?.cable.from.nodeId ?? load.nodeId),
          ...best.steps.map((step) => labelOfNode(context.graph, step.cable.to.nodeId)),
        ];
        const allAtMaxCrossSection = best.steps.every(
          (step) => step.cable.crossSectionMm2 !== null && step.cable.crossSectionMm2 >= 70
        );
        events.push(
          auditEvent({
            ruleId,
            entity,
            severity: severityForDrop(best.totalPercent),
            calculatedValue: best.totalPercent,
            allowedLimit: budget,
            unit: '%',
            message: `${subject} ${label}: kumulierter Spannungsfall ${best.totalPercent.toFixed(2)} % über ${best.steps.length} Leitung(en) des günstigsten Versorgungspfades überschreitet das Budget ${budget} % (Lastklasse „${loadClass}“).`,
            autoFixRemedy: allAtMaxCrossSection
              ? 'Maximaler Standardquerschnitt 70 mm² auf dem Pfad reicht nicht aus — bitte kürzere Leitung wählen, Sammelschiene näher platzieren oder eine höhere Systemspannung (24 V / 48 V) einsetzen.'
              : `Querschnitt auf dem Pfad erhöhen (größte Einzelbeiträge zuerst: ${best.steps
                  .slice()
                  .sort((a, b) => b.dropPercent - a.dropPercent)
                  .map((step) => step.cable.edgeId)
                  .join(
                    ', '
                  )}) ODER Leitungsweg verkürzen ODER Sammelschiene näher platzieren ODER Last reduzieren.`,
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
                currentPathFactor: 2,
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
          message: `Energiebilanz: Tagesbedarf ${dailyWh.toFixed(0)} Wh übersteigt die nutzbare Energie ${usableWh.toFixed(0)} Wh (${capacityWh.toFixed(0)} Wh × DoD ${dod.toFixed(2)} × Peukert k = ${exponentK.toFixed(2)})${missing > 0 ? ` — ${missing} Verbraucher ohne vollständige Angaben, der Bedarf ist real höher` : ''}.`,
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
        message: `Energiebilanz: Tagesbedarf ${loadAh.toFixed(1)} Ah (${dailyWh.toFixed(0)} Wh) übersteigt die nutzbare Kapazität ${usableAh.toFixed(1)} Ah (${capacityAh} Ah × DoD ${dod} × Peukert k = ${exponentK.toFixed(2)})${missing > 0 ? ` — ${missing} Verbraucher ohne vollständige Angaben, der Bedarf ist real höher` : ''}.`,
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
