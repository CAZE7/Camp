/**
 * lib/verify/protection.ts — PASS 5: Erdung, Fehlerstromschutz und Netzform.
 *
 * Die 230-V-Seite ist kein DC-Problem: Hier entscheidet die TOPOLOGIE, ob ein
 * Fehlerstrom überhaupt einen Pfad zum Zurückfließen hat — und damit, ob eine
 * Fehlerstrom-Schutzeinrichtung (RCD) auslösen KANN. Genau das wird hier
 * geprüft, und zwar mit den Daten, die der Plan wirklich hat:
 *
 *   - RCD-001  jeder 230-V-Stromkreis hinter einem FI ≤ 30 mA
 *   - RCD-002  Fehlerstromtyp der Wechselrichter-Insel (glatte Gleichfehlerströme)
 *   - RCD-003  kein Abzweig VOR der Fehlerstrom-Schutzeinrichtung
 *   - RCD-004  zweipolige Abschaltung der Einspeisung (nur Profil PRACTICE,
 *              weil im Repo nicht klausenbelegt — s. Regelmatrix)
 *   - RCD-005  Abschaltbedingung über `evaluateAcEdgeProtection` (EINE Quelle)
 *   - RCD-006  Selektivität zweier RCDs in Reihe
 *   - GND-001  Querschnitt der Masseanbindung (16 mm² Planungsvorgabe)
 *   - NET-001  kein PEN / deklarierte Netzform der Einspeisung
 *   - NET-002  Fehlerschleife der Insel (N-PE-Bezug + FI)
 *
 * Wichtig für die Aussagekraft: Der Plan modelliert die Fahrzeugseite
 * EINLEITERIG (L und N sind nicht als getrennte Kanten abgebildet). Alle
 * Aussagen über »vor/hinter dem FI« sind deshalb Aussagen über die Position im
 * Leitungspfad, nicht über einzelne Leiter — genau so steht es in der
 * Einschränkung der Regeln.
 */

import { acSourceKindOf, cableLoopContributionOhm, evaluateAcEdgeProtection } from '../acProtection';
import type { AcProtectionDescriptor, AcSourceKind, AcTripAssessment, AcTripVerdict } from '../acProtection';
import { findAcBackfeedFindings } from '../electricalGraph/acSystem';
import { formatDeFixed } from '../formatDe';
import { isOvercurrentProtection, type OvercurrentProtectionDevice } from './deviceClasses';

import type { PassContext } from './context';
import { auditEvent, checkOrNotApplicable, passedCheck } from './events';
import { labelOfNode } from './graph';
import { RCD_SELECTIVITY_RATIO_HEURISTIC } from './physics';
import { cachedUpstreamChain, portGraphFor, sortedCables } from './pathSearch';
import { checkAcModelScope } from './acScope';
import type { PortGraph } from './topology';
import type {
  AuditEvent,
  AuditEventDetails,
  CheckResult,
  CircuitComponent,
  PortKey,
  PortRef,
  ProtectionDevice,
  ProtectionPlacement,
} from './types';

/** Mindestquerschnitt der Masseanbindung (AutoWire-Planungsvorgabe). */
export const CHASSIS_BOND_MIN_MM2 = 16;

/** Zulässiger Bemessungsdifferenzstrom eines FI für Endstromkreise im Fahrzeug. */
export const MAX_RCD_RESIDUAL_CURRENT_A = 0.03;

type RcdDevice = Extract<ProtectionDevice, { type: 'rcd' }>;

const isRcd = (device: ProtectionDevice): device is RcdDevice => device.type === 'rcd';

/** Platzierung MIT RCD — die Typprüfung hält ihn aus der Überstromlogik heraus. */
type RcdPlacement = ProtectionPlacement & { device: RcdDevice };
const isRcdPlacement = (placement: ProtectionPlacement): placement is RcdPlacement => isRcd(placement.device);

const isOvercurrentPlacement = (
  placement: ProtectionPlacement
): placement is ProtectionPlacement & { device: OvercurrentProtectionDevice } =>
  isOvercurrentProtection(placement.device);

// ============================================================================
// AC-WALK — Erreichbarkeit auf der 230-V-Seite
// ============================================================================

interface AcWalkEntry {
  portKey: string;
  nodeId: string;
  /** Wurde auf dem Weg ein FI durchlaufen (oder sitzt er an der Einspeisung)? */
  protectedByRcd: boolean;
  /** FI-Bemessungsdifferenzströme auf dem Weg (A). */
  rcdResidualCurrentsA: readonly number[];
  /** Knoten-Namen auf dem Weg (Gegenbeispiel im Audit-Event). */
  path: readonly string[];
}

/**
 * Erreichbarkeitssuche auf der AC-Seite ab einem Einspeiseport.
 *
 * Die Suche ist gerichtet gedacht (Einspeisung → Last), läuft aber technisch
 * ungerichtet über die Port-Verbindungen: Für die Frage »gibt es einen
 * Durchgang ohne FI?« zählt jeder elektrisch leitende Weg, unabhängig von der
 * Pfeilrichtung der Zeichnung.
 */
type TransferSwitchInputHandle = 'ac_inv_in' | 'ac_shore_in';

function isInterlockedTransferSwitchComponent(context: PassContext, nodeId: string): boolean {
  const component = context.graph.components.get(nodeId);
  return component?.behavior.kind === 'TRANSFER_SWITCH' && component.behavior.interlocked === true;
}

function transferSwitchInputHandleOf(port: PortRef): TransferSwitchInputHandle | null {
  if (port.handleId === 'ac_inv_in' || port.handleId === 'ac_shore_in') return port.handleId;
  return null;
}

function acWalk(context: PassContext, portGraph: PortGraph, starts: readonly PortRef[]): AcWalkEntry[] {
  const visited = new Set<string>();
  const out: AcWalkEntry[] = [];
  const queue: Array<{
    key: string;
    protectedByRcd: boolean;
    residuals: number[];
    path: string[];
    atsInputs: ReadonlyMap<string, TransferSwitchInputHandle>;
  }> = [];

  for (const port of [...starts].sort((a, b) => a.key.localeCompare(b.key))) {
    if (visited.has(port.key)) continue;
    visited.add(port.key);
    const atsInputs = new Map<string, TransferSwitchInputHandle>();
    const inputHandle = transferSwitchInputHandleOf(port);
    if (inputHandle && isInterlockedTransferSwitchComponent(context, port.nodeId)) {
      atsInputs.set(port.nodeId, inputHandle);
    }
    queue.push({
      key: port.key,
      protectedByRcd: false,
      residuals: [],
      path: [labelOfNode(context.graph, port.nodeId)],
      atsInputs,
    });
  }

  let head = 0;
  while (head < queue.length) {
    const state = queue[head];
    head += 1;
    if (!state) continue;
    const port = portGraph.ports.get(state.key);
    if (!port) continue;
    out.push({
      portKey: state.key,
      nodeId: port.nodeId,
      protectedByRcd: state.protectedByRcd,
      rcdResidualCurrentsA: state.residuals,
      path: state.path,
    });

    for (const edge of portGraph.adjacency.get(state.key) ?? []) {
      const nextKey = edge.to;
      let protectedByRcd = state.protectedByRcd;
      let residuals = state.residuals;
      // Wird in jedem Zweig gesetzt, der nicht `continue`t.
      let nextNodeId: string;
      let throughCable = false;
      let nextAtsInputs = state.atsInputs;
      if (edge.kind === 'cable' && edge.cableId) {
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable || cable.domain !== 'AC_LV') continue;
        throughCable = true;
        nextNodeId = cable.from.nodeId === port.nodeId ? cable.to.nodeId : cable.from.nodeId;
        const rcds = cable.protections.map((placement) => placement.device).filter(isRcd);
        if (rcds.length > 0) {
          protectedByRcd = true;
          residuals = [...residuals, ...rcds.map((rcd) => rcd.ratedResidualCurrentA)];
        }
        const nextPort = portGraph.ports.get(nextKey);
        const inputHandle = nextPort ? transferSwitchInputHandleOf(nextPort) : null;
        if (nextPort && inputHandle && isInterlockedTransferSwitchComponent(context, nextPort.nodeId)) {
          const updated = new Map(state.atsInputs);
          updated.set(nextPort.nodeId, inputHandle);
          nextAtsInputs = updated;
        }
      } else if (edge.kind === 'series') {
        const target = portGraph.ports.get(edge.to);
        if (!target || target.domain !== 'AC_LV') continue;
        if (isInterlockedTransferSwitchComponent(context, port.nodeId)) {
          const fromInput = transferSwitchInputHandleOf(port);
          const toInput = transferSwitchInputHandleOf(target);
          if (fromInput && toInput && fromInput !== toInput) continue;
          const enteredInput = state.atsInputs.get(port.nodeId);
          if (enteredInput && toInput && enteredInput !== toInput) continue;
          if (fromInput && enteredInput !== fromInput) {
            const updated = new Map(state.atsInputs);
            updated.set(port.nodeId, fromInput);
            nextAtsInputs = updated;
          }
        }
        nextNodeId = target.nodeId;
      } else {
        continue;
      }
      if (visited.has(nextKey)) continue;
      visited.add(nextKey);
      queue.push({
        key: nextKey,
        protectedByRcd,
        residuals,
        path: throughCable ? [...state.path, labelOfNode(context.graph, nextNodeId)] : state.path,
        atsInputs: nextAtsInputs,
      });
    }
  }
  return out;
}

/** Einspeisepunkte der 230-V-Seite mit ihrer Schutzwirkung »ab Werk«. */
interface AcSupply {
  nodeId: string;
  label: string;
  /** FI am Einspeisepunkt laut Plandaten (`hasRcd`). */
  rcdAtSource: boolean;
  ports: readonly PortRef[];
}

function acSupplies(context: PassContext): AcSupply[] {
  const supplies: AcSupply[] = [];
  for (const component of [...context.graph.components.values()].sort((a, b) =>
    a.nodeId.localeCompare(b.nodeId)
  )) {
    const behavior = component.behavior;
    const isShore = behavior.kind === 'SOURCE' && behavior.carrier === 'ac';
    const isInverter = behavior.kind === 'CONVERTER' && behavior.outputDomain === 'AC_LV';
    if (!isShore && !isInverter) continue;
    const node = context.nodes.find((entry) => entry.id === component.nodeId);
    const hasRcd = (node?.data as { hasRcd?: unknown } | undefined)?.hasRcd === true;
    supplies.push({
      nodeId: component.nodeId,
      label: labelOfNode(context.graph, component.nodeId),
      rcdAtSource: hasRcd,
      ports: component.ports.filter((port) => port.domain === 'AC_LV'),
    });
  }
  return supplies;
}

/** 230-V-Verbraucher: Lastknoten der AC-Domäne und Wandler mit AC-Eingang. */
function acLoadNodes(context: PassContext): string[] {
  const nodes: string[] = [];
  for (const component of context.graph.components.values()) {
    const hasAcPort = component.ports.some((port) => port.domain === 'AC_LV');
    if (!hasAcPort) continue;
    const behavior = component.behavior;
    const isConsumer = behavior.kind === 'LOAD';
    const isAcFedConverter = behavior.kind === 'CONVERTER' && behavior.inputDomain === 'AC_LV';
    if (isConsumer || isAcFedConverter) nodes.push(component.nodeId);
  }
  return nodes.sort();
}

// ============================================================================
// AC-SCHUTZKETTE JE VERBRAUCHER (Auftrag Phase 8)
// ============================================================================
//
// Die frühere Prüfung suchte einen FI „im Plan" bzw. irgendwo im erreichbaren
// AC-Bereich. Das ist die falsche Frage: Ein FI schützt nur, wenn er auf dem
// VERSORGUNGSPFAD des konkreten Verbrauchers liegt (Quelle → FI → LS →
// Verteilung → Verbraucher). Genau diesen Pfad ermittelt die folgende
// Analyse, und zwar ausschließlich in der Engine — nicht im React-Hook.

/** Ein realisierter Schutzpfad eines Verbrauchers (Knoten-IDs, Quelle → Last). */
export interface AcProtectionPath {
  /** Knoten-IDs des Pfads in Flussrichtung (Quelle → Verbraucher). */
  nodeIds: readonly string[];
  /** Kanten-IDs des Pfads in derselben Reihenfolge. */
  cableIds: readonly string[];
  /** Bemessungsdifferenzströme der auf DIESEM Pfad liegenden FIs (A). */
  rcdResidualCurrentsA: readonly number[];
  /** Erreicht dieser Pfad eine 230-V-Quelle? */
  reachesSource: boolean;
}

/**
 * Ergebnis der Schutzkettenprüfung EINES 230-V-Verbrauchers.
 *
 * `status`:
 *   - `satisfied`      — jeder Versorgungspfad führt über einen FI ≤ 30 mA.
 *   - `violated`       — ein Pfad kommt ohne FI durch (oder der FI ist gröber
 *                        als 30 mA) — das ist der echte Fehlerschutz-Befund.
 *   - `incomplete`     — kein Versorgungspfad gefunden (Datenlage).
 *   - `not_applicable` — keine AC-Quelle im Plan.
 */
export interface AcProtectionChain {
  consumerId: string;
  /** Quelle, über die der Verbraucher versorgt wird (beste Pfadquelle). */
  sourceId: string | null;
  /** Knoten-IDs der Kette Quelle → Verbraucher (kürzester schutzgebender Pfad). */
  protectionChain: readonly string[];
  /** Liegt auf JEDEM Versorgungspfad ein FI ≤ 30 mA? */
  rcdPresent: boolean;
  /** Kleinster IΔn auf den Versorgungspfaden (A); `null` = kein FI gefunden. */
  rcdResidualCurrent: number | null;
  status: 'satisfied' | 'violated' | 'incomplete' | 'not_applicable';
  /** Alle betrachteten Pfade, deterministisch sortiert. */
  paths: readonly AcProtectionPath[];
  /** Der erste Pfad OHNE FI — das Gegenbeispiel der Meldung. */
  exampleUnprotectedPath: readonly string[] | null;
  /**
   * FI-Organe, die im selben AC-Netz existieren, aber auf keinem Pfad DIESES
   * Verbrauchers liegen (Auftrag Phase 8: „RCD existiert woanders, schützt
   * diesen Verbraucher aber nicht"). Kanten-IDs.
   */
  rcdsElsewhere: readonly string[];
}

/** Pfadschlüssel für deterministische Sortierung. */
const pathSortKey = (path: AcProtectionPath): string => path.nodeIds.join('>') || path.cableIds.join('>');

/** Eindeutiger Schlüssel eines AC-Versorgungspfads für die Deduplizierung. */
const pathDedupeKey = (path: AcProtectionPath): string =>
  `${path.nodeIds.join('>')}::${path.cableIds.join(',')}`;

function dedupeAcSupplyPaths(paths: readonly AcProtectionPath[]): AcProtectionPath[] {
  const byKey = new Map<string, AcProtectionPath>();
  for (const path of paths) {
    const key = pathDedupeKey(path);
    if (!byKey.has(key)) byKey.set(key, path);
  }
  return [...byKey.values()].sort(
    (a, b) =>
      pathSortKey(a).localeCompare(pathSortKey(b)) || a.cableIds.join(',').localeCompare(b.cableIds.join(','))
  );
}

function isAcOutputConverterComponent(context: PassContext, nodeId: string): boolean {
  const behavior = context.graph.components.get(nodeId)?.behavior;
  return behavior?.kind === 'CONVERTER' && behavior.outputDomain === 'AC_LV';
}

function isCombiTransferSwitchConverter(context: PassContext, nodeId: string): boolean {
  if (!isAcOutputConverterComponent(context, nodeId)) return false;
  const node = context.nodes.find((entry) => entry.id === nodeId);
  return (node?.data as { hasTransferSwitch?: unknown } | undefined)?.hasTransferSwitch === true;
}

/**
 * AC-Ausgangswandler (`inverter` / `powerstation`), deren 230-V-Eingang
 * `ac_in` über eine `AC_LV`-Leitung angeschlossen ist.
 *
 * Beide Endpunkte jeder `AC_LV`-Leitung werden geprüft, damit auch invertierte
 * Kanten (`mp1:ac_in → shore1:plus`) erkannt werden — dort meldet `handleDomain`
 * auf der Quellseite `DC_12V`, während `cable.domain === 'AC_LV'` bleibt.
 */
function acInConverterTargets(context: PassContext): string[] {
  const targets = new Set<string>();
  for (const cable of sortedCables(context.graph)) {
    if (cable.domain !== 'AC_LV') continue;
    for (const endpoint of [cable.from, cable.to]) {
      if (endpoint.handleId !== 'ac_in') continue;
      if (isAcOutputConverterComponent(context, endpoint.nodeId)) {
        targets.add(endpoint.nodeId);
      }
    }
  }
  return [...targets].sort();
}

/**
 * Knoten → Ports: Der Walk arbeitet auf dem Port-Graphen (dieselbe
 * Durchführungsdefinition wie die übrige Engine), braucht aber die
 * Zuordnung von Knoten zu Ports — einmal aufgebaut, deterministisch.
 */
function buildPortsByNode(portGraph: PortGraph): Map<string, PortKey[]> {
  const portsByNode = new Map<string, PortKey[]>();
  for (const [key, port] of [...portGraph.ports.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const list = portsByNode.get(port.nodeId) ?? [];
    list.push(key);
    portsByNode.set(port.nodeId, list);
  }
  return portsByNode;
}

/**
 * Alle einfachen AC-Pfade von einem Startknoten zu den AC-Quellen, inklusive
 * der auf dem Weg durchlaufenen FI-Organe (optional unter Ausschluss einer
 * konkreten Kante, z. B. für die vorgelagerte Schleifenimpedanz).
 *
 * Bewusst über den Port-Graphen (wie `acWalk`): Nur elektrisch leitende Wege
 * zählen, und eine Durchführung (Schiene/Leiterplatte/Sicherungskasten) wird
 * passiert, ein Verbraucher nicht. Kappe `MAX_AC_PATHS` gegen pathologische
 * Netze; der Deckel ist im Ergebnis sichtbar (mehr Pfade ⇒ bereits der erste
 * ungeschützte entscheidet).
 */
function acSupplyPaths(
  context: PassContext,
  portGraph: PortGraph,
  portsByNode: ReadonlyMap<string, readonly PortKey[]>,
  startNodeId: string,
  sourceIds: ReadonlySet<string>,
  supplyHasIntegratedRcd: ReadonlySet<string>,
  excludedCableId?: string,
  startEntryPort: PortRef | null = null,
  startOnlyAcInPorts = false
): AcProtectionPath[] {
  const paths: AcProtectionPath[] = [];
  const MAX_AC_PATHS = 64;
  const isLoad = (nodeId: string): boolean => context.graph.components.get(nodeId)?.behavior.kind === 'LOAD';
  const combiTransferSwitchIds = new Set<string>();
  for (const node of context.nodes) {
    if (isCombiTransferSwitchConverter(context, node.id)) {
      combiTransferSwitchIds.add(node.id);
    }
  }

  const walk = (
    currentNode: string,
    entryPort: PortRef | null,
    visitedNodes: ReadonlySet<string>,
    nodeIds: string[],
    cableIds: string[],
    residuals: number[]
  ): void => {
    if (paths.length >= MAX_AC_PATHS) return;
    if (isAcOutputConverterComponent(context, currentNode) && entryPort?.handleId === 'ac_in') {
      // Ein AC-Ausgangswandler (Wechselrichter/Powerstation) ist am Eingang
      // `ac_in` ein Verbraucher bzw. Pass-Through-Eingang — niemals eine
      // eigene AC-Quelle für vorgelagerte Leitungen.
      return;
    }
    let onlyAcInPorts = startOnlyAcInPorts && currentNode === startNodeId;
    let outgoingResiduals = residuals;
    if (sourceIds.has(currentNode)) {
      const rcds = supplyHasIntegratedRcd.has(currentNode)
        ? [...residuals, MAX_RCD_RESIDUAL_CURRENT_A]
        : residuals;
      paths.push({
        nodeIds: [...nodeIds],
        cableIds: [...cableIds],
        rcdResidualCurrentsA: rcds,
        reachesSource: true,
      });
      if (!combiTransferSwitchIds.has(currentNode)) return;
      // Kombi-Wechselrichter / Powerstation mit integriertem Transfer-Switch:
      // zusätzlich zum Inselpfad die vorgelagerte Einspeisung über `ac_in`
      // verfolgen (Netz-Durchschleifbetrieb).
      onlyAcInPorts = true;
      outgoingResiduals = rcds;
    }
    // Nur der eigene Startknoten darf „blind" für den Anschluss sein; jede
    // weitere Last beendet den Weg (ein Verbraucher leitet nicht weiter).
    if (!onlyAcInPorts && currentNode !== startNodeId && isLoad(currentNode)) return;
    const isInterlockedAts = isInterlockedTransferSwitchComponent(context, currentNode);
    const entryInput = isInterlockedAts && entryPort ? transferSwitchInputHandleOf(entryPort) : null;
    const ports = portsByNode.get(currentNode) ?? [];
    for (const portKeyValue of ports) {
      const port = portGraph.ports.get(portKeyValue);
      if (!port) continue;
      if (onlyAcInPorts && port.handleId !== 'ac_in') continue;
      if (entryInput !== null) {
        const exitInput = transferSwitchInputHandleOf(port);
        if (exitInput !== null && exitInput !== entryInput) continue;
      }
      for (const edge of portGraph.adjacency.get(portKeyValue) ?? []) {
        if (paths.length >= MAX_AC_PATHS) return;
        if (edge.kind !== 'cable' || !edge.cableId) continue;
        if (excludedCableId !== undefined && edge.cableId === excludedCableId) continue;
        const cable = context.graph.cableById.get(edge.cableId);
        if (!cable || cable.domain !== 'AC_LV') continue;
        const nextPort = cable.from.nodeId === currentNode ? cable.to : cable.from;
        const nextNodeId = nextPort.nodeId;
        if (visitedNodes.has(nextNodeId)) continue;
        const nextVisited = new Set(visitedNodes);
        nextVisited.add(nextNodeId);
        const rcdResiduals = cable.protections
          .map((placement) => placement.device)
          .filter(isRcd)
          .map((device) => device.ratedResidualCurrentA);
        walk(
          nextNodeId,
          nextPort,
          nextVisited,
          [...nodeIds, nextNodeId],
          [...cableIds, cable.edgeId],
          [...outgoingResiduals, ...rcdResiduals]
        );
      }
    }
  };

  walk(startNodeId, startEntryPort, new Set([startNodeId]), [startNodeId], [], []);
  return paths.sort((a, b) => pathSortKey(a).localeCompare(pathSortKey(b)));
}

/**
 * DIE AC-Schutzkettenprüfung (Auftrag Phase 8). Für JEDEN 230-V-Verbraucher
 * wird der tatsächliche Schutzpfad ermittelt — Quelle, FI, LS, Verteilung,
 * Verbraucher — und ausgewertet, ob ein FI auf DIESEM Pfad liegt.
 */
export function analyseAcProtectionChains(context: PassContext): AcProtectionChain[] {
  const portGraph = portGraphFor(context);
  const portsByNode = buildPortsByNode(portGraph);
  const supplies = acSupplies(context);
  const sourceIds = new Set(supplies.map((supply) => supply.nodeId));
  const integratedRcdSupplies = new Set(
    supplies.filter((supply) => supply.rcdAtSource).map((supply) => supply.nodeId)
  );
  const consumers = acLoadNodes(context);
  const acInTargets = acInConverterTargets(context);

  // FI-Organe des Plans (Kanten-ID → IΔn) — für „FI existiert, schützt aber
  // diesen Stromkreis nicht".
  const planRcds = new Map<string, number>();
  for (const cable of sortedCables(context.graph)) {
    if (cable.domain !== 'AC_LV') continue;
    for (const placement of cable.protections) {
      if (!isRcd(placement.device)) continue;
      planRcds.set(cable.edgeId, placement.device.ratedResidualCurrentA);
    }
  }

  const targets: Array<{ consumerId: string; onlyAcInPorts: boolean }> = [];
  const seenTargets = new Set<string>();
  for (const consumerId of consumers) {
    if (sourceIds.has(consumerId)) continue; // AC-Ausgangswandler werden gezielt über `ac_in` geprüft
    seenTargets.add(consumerId);
    targets.push({ consumerId, onlyAcInPorts: false });
  }
  for (const converterId of acInTargets) {
    if (seenTargets.has(converterId)) continue;
    seenTargets.add(converterId);
    targets.push({ consumerId: converterId, onlyAcInPorts: true });
  }

  const chains: AcProtectionChain[] = [];
  for (const { consumerId, onlyAcInPorts } of targets) {
    const walkSourceIds = onlyAcInPorts
      ? new Set([...sourceIds].filter((id) => id !== consumerId))
      : sourceIds;
    const walkIntegratedRcdSupplies = onlyAcInPorts
      ? new Set([...integratedRcdSupplies].filter((id) => id !== consumerId))
      : integratedRcdSupplies;
    const paths =
      walkSourceIds.size === 0
        ? []
        : acSupplyPaths(
            context,
            portGraph,
            portsByNode,
            consumerId,
            walkSourceIds,
            walkIntegratedRcdSupplies,
            undefined,
            null,
            onlyAcInPorts
          );
    const withSource = paths.filter((path) => path.reachesSource);
    const usedCables = new Set(withSource.flatMap((path) => [...path.cableIds]));

    const pathEvaluations = withSource.map((path) => {
      const valid = path.rcdResidualCurrentsA.filter((value) => Number.isFinite(value) && value > 0);
      return {
        path,
        effectiveResidualA: valid.length > 0 ? Math.min(...valid) : null,
      };
    });
    const unprotected = pathEvaluations
      .filter((entry) => entry.effectiveResidualA === null)
      .map((entry) => entry.path);
    const effectiveResiduals = pathEvaluations
      .map((entry) => entry.effectiveResidualA)
      .filter((value): value is number => value !== null);
    const rcdResidualCurrent = effectiveResiduals.length > 0 ? Math.max(...effectiveResiduals) : null;
    const rcdPresent = withSource.length > 0 && unprotected.length === 0;
    const overLimit = rcdResidualCurrent !== null && rcdResidualCurrent > MAX_RCD_RESIDUAL_CURRENT_A + 1e-12;

    const status: AcProtectionChain['status'] =
      sourceIds.size === 0
        ? 'not_applicable'
        : withSource.length === 0
          ? 'incomplete'
          : rcdPresent && !overLimit
            ? 'satisfied'
            : 'violated';

    // Der schutzgebende Pfad (alle Pfade mit FI, sonst der erste) — Quelle
    // ist der Startknoten des kürzesten dieser Pfade.
    const preferred =
      withSource.find((path) => path.rcdResidualCurrentsA.length > 0) ?? withSource[0] ?? paths[0] ?? null;
    const sourceId = preferred ? (preferred.nodeIds.find((id) => walkSourceIds.has(id)) ?? null) : null;

    chains.push({
      consumerId,
      sourceId,
      protectionChain: preferred ? [...preferred.nodeIds] : [consumerId],
      rcdPresent,
      rcdResidualCurrent,
      status,
      paths: withSource.length > 0 ? withSource : paths,
      exampleUnprotectedPath: unprotected[0] ? [...unprotected[0].nodeIds] : null,
      rcdsElsewhere: [...planRcds.keys()].filter((edgeId) => !usedCables.has(edgeId)).sort(),
    });
  }

  return chains.sort((a, b) => a.consumerId.localeCompare(b.consumerId));
}

// ============================================================================
// RCD-001 — Fehlerstromschutz je Stromkreis
// ============================================================================

export function checkRcdCoverage(context: PassContext): CheckResult {
  const ruleId = 'RCD-001-rcd-deviation' as const;
  const chains = analyseAcProtectionChains(context);
  const applicable = chains.filter((chain) => chain.status !== 'not_applicable');
  if (applicable.length === 0) {
    // Leere Quantifizierung ist bewiesen wahr — aber der Report weist sie als
    // »0 geprüfte Entitäten« aus (PASS ohne Scheinaussage über 230 V).
    return passedCheck(ruleId, 0);
  }

  const events: AuditEvent[] = [];
  const overLimit = rcdsOverLimit(context);
  const overLimitEdgeIds = new Set(overLimit.map((finding) => finding.edgeId));
  const reportedOverLimitEdgeIds = new Set<string>();
  let evaluated = 0;

  for (const chain of chains) {
    if (chain.status === 'not_applicable') continue;
    const label = labelOfNode(context.graph, chain.consumerId);
    const sourceLabel =
      chain.sourceId === null ? '(keine Quelle)' : labelOfNode(context.graph, chain.sourceId);

    if (chain.status === 'incomplete') {
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: chain.consumerId },
          kind: 'UNVERIFIABLE',
          message: `230-V-Stromkreis ${label}: kein Versorgungspfad zu einer AC-Quelle gefunden — ohne Pfad ist kein FI nachweisbar.`,
          autoFixRemedy:
            'Stromkreis an Landstrom bzw. Wechselrichterausgang anschließen; erst danach ist der Fehlerstromschutz prüfbar.',
          details: acChainDetails(chain),
        })
      );
      continue;
    }

    evaluated += 1;
    const overLimitHere =
      chain.rcdResidualCurrent !== null && chain.rcdResidualCurrent > MAX_RCD_RESIDUAL_CURRENT_A + 1e-12;
    if (chain.status === 'violated' && !chain.rcdPresent) {
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: chain.consumerId },
          severity: 'CRITICAL_SAFETY',
          message: `230-V-Stromkreis ${label} (Quelle ${sourceLabel}): auf dem Versorgungspfad liegt kein FI ≤ 30 mA — der Stromkreis ist nicht fehlerstromgeschützt.`,
          autoFixRemedy: `FI (30 mA, Typ A; Typ B bei möglichen glatten Gleichfehlerströmen) unmittelbar hinter der Einspeisung bzw. am Wechselrichter-Ausgang für diesen Stromkreis setzen und die 230-V-Leitung dahinter führen.`,
          counterexample: chain.exampleUnprotectedPath ?? [...chain.protectionChain],
          details: acChainDetails(chain),
        })
      );
    }
    if (
      chain.status === 'violated' &&
      chain.rcdPresent &&
      overLimitHere &&
      chain.rcdResidualCurrent !== null
    ) {
      for (const path of chain.paths) {
        const valid = path.rcdResidualCurrentsA.filter((value) => Number.isFinite(value) && value > 0);
        const pathEffective = valid.length > 0 ? Math.min(...valid) : null;
        if (pathEffective !== null && pathEffective > MAX_RCD_RESIDUAL_CURRENT_A + 1e-12) {
          for (const edgeId of path.cableIds) {
            if (overLimitEdgeIds.has(edgeId)) reportedOverLimitEdgeIds.add(edgeId);
          }
        }
      }
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: chain.consumerId },
          severity: 'CRITICAL_SAFETY',
          calculatedValue: chain.rcdResidualCurrent * 1000,
          allowedLimit: MAX_RCD_RESIDUAL_CURRENT_A * 1000,
          unit: 'mA',
          message: `230-V-Stromkreis ${label}: der FI auf dem Versorgungspfad hat IΔn = ${(chain.rcdResidualCurrent * 1000).toFixed(0)} mA und überschreitet damit die 30 mA.`,
          autoFixRemedy:
            'FI mit IΔn ≤ 30 mA einsetzen (für Personenschutz in Caravan/Motorcaravan zulässig: höchstens 30 mA).',
          details: acChainDetails(chain),
        })
      );
    }
  }

  for (const finding of overLimit) {
    // Bereits über eine verletzte Kette gemeldet (derselbe FI): keine Doppelmeldung.
    if (reportedOverLimitEdgeIds.has(finding.edgeId)) continue;
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'edge', id: finding.edgeId },
        severity: 'CRITICAL_SAFETY',
        calculatedValue: finding.ratedResidualCurrentA * 1000,
        allowedLimit: MAX_RCD_RESIDUAL_CURRENT_A * 1000,
        unit: 'mA',
        message: `FI auf Leitung ${finding.edgeId}: Bemessungsdifferenzstrom ${finding.ratedResidualCurrentA * 1000} mA überschreitet 30 mA.`,
        autoFixRemedy:
          'FI mit IΔn ≤ 30 mA einsetzen (für Personenschutz in Caravan/Motorcaravan zulässig: höchstens 30 mA).',
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated + overLimit.length);
}

/** Strukturierte Schutzketten-Details eines RCD-Befunds (Auftrag Phase 8). */
function acChainDetails(chain: AcProtectionChain): AuditEventDetails {
  return {
    protectionChain: [...chain.protectionChain],
    consumerId: chain.consumerId,
    sourceId: chain.sourceId,
    rcdPresent: chain.rcdPresent,
    rcdResidualCurrentA: chain.rcdResidualCurrent,
    rcdsElsewhere: [...chain.rcdsElsewhere],
    assumptions: [
      'Das Modell ist EINLEITERIG: Der Pfad beschreibt die Position im Leitungspfad (Quelle → FI → LS → Verteilung → Verbraucher), nicht einzelne Leiter L/N/PE.',
    ],
  };
}

/** FI-Organe mit IΔn > 30 mA auf AC-Leitungen (unabhängig vom Pfad). */
function rcdsOverLimit(context: PassContext): Array<{ edgeId: string; ratedResidualCurrentA: number }> {
  const findings: Array<{ edgeId: string; ratedResidualCurrentA: number }> = [];
  for (const cable of sortedCables(context.graph)) {
    if (cable.domain !== 'AC_LV') continue;
    for (const placement of cable.protections) {
      if (!isRcd(placement.device)) continue;
      if (placement.device.ratedResidualCurrentA > MAX_RCD_RESIDUAL_CURRENT_A + 1e-12) {
        findings.push({
          edgeId: cable.edgeId,
          ratedResidualCurrentA: placement.device.ratedResidualCurrentA,
        });
      }
    }
  }
  return findings;
}

// ============================================================================
// WECHSELRICHTER-AC-INSELN (gemeinsame Entdeckung für RCD-002 und NET-002)
// ============================================================================

interface InverterAcIsland {
  inverter: CircuitComponent;
  ports: readonly PortRef[];
  walks: readonly AcWalkEntry[];
  islandLoads: readonly string[];
  portGraph: PortGraph;
}

function discoverInverterAcIslands(context: PassContext): InverterAcIsland[] {
  const inverters = [...context.graph.components.values()]
    .filter(
      (component) => component.behavior.kind === 'CONVERTER' && component.behavior.outputDomain === 'AC_LV'
    )
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  if (inverters.length === 0) return [];

  const portGraph = portGraphFor(context);
  const loads = new Set(acLoadNodes(context));
  const islands: InverterAcIsland[] = [];

  for (const inverter of inverters) {
    const ports = inverter.ports.filter((port) => port.domain === 'AC_LV' && port.role === 'source');
    if (ports.length === 0) continue;
    const walks = acWalk(context, portGraph, ports);
    const islandLoads = [
      ...new Set(walks.map((entry) => entry.nodeId).filter((nodeId) => loads.has(nodeId))),
    ];
    islands.push({ inverter, ports, walks, islandLoads, portGraph });
  }

  return islands;
}

// ============================================================================
// RCD-002 — Fehlerstromtyp der Insel
// ============================================================================

export function checkRcdType(context: PassContext): CheckResult {
  const ruleId = 'RCD-002-rcd-type' as const;
  const islands = discoverInverterAcIslands(context);
  if (islands.length === 0) return passedCheck(ruleId, 0);

  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const { inverter, walks, islandLoads, portGraph } of islands) {
    if (islandLoads.length === 0) continue;

    // FI-Typen der Insel: Kabel-FIs im erreichbaren Bereich + integrierter FI.
    const residualTypes = new Set<string>();
    let hasUndeclaredEdgeRcd = false;
    for (const edge of walks.flatMap((entry) => portGraph.adjacency.get(entry.portKey) ?? [])) {
      if (edge.kind !== 'cable' || !edge.cableId) continue;
      const cable = context.graph.cableById.get(edge.cableId);
      if (!cable || cable.domain !== 'AC_LV') continue;
      for (const placement of cable.protections) {
        if (!isRcd(placement.device)) continue;
        if (placement.device.residualType === null) {
          hasUndeclaredEdgeRcd = true;
        } else {
          residualTypes.add(placement.device.residualType);
        }
      }
    }
    const integrated = inverter.behavior.kind === 'CONVERTER' ? inverter.behavior.hasIntegratedRcd : null;
    // Der integrierte FI hat einen eigenen Typ-/Nachweisfeldsatz am
    // Wechselrichter-Knoten. Ohne Typ bleibt er unbekannt (UNPROVABLE), statt
    // still Typ A zu unterstellen; mit Herstellernachweis ist A/F belegt.
    const inverterNode = context.nodes.find((entry) => entry.id === inverter.nodeId);
    const inverterData = inverterNode?.data as Record<string, unknown> | undefined;
    const declaredRcdType = inverterData?.rcdType;
    const integratedType =
      declaredRcdType === 'AC' ||
      declaredRcdType === 'A' ||
      declaredRcdType === 'F' ||
      declaredRcdType === 'B'
        ? declaredRcdType
        : null;
    const integratedProof = inverterData?.rcdProofNoSmoothDc === true;

    if (residualTypes.size === 0 && !hasUndeclaredEdgeRcd && integrated !== true) {
      // Kein FI vorhanden → das ist RCD-001, hier nicht doppelt gemeldet.
      continue;
    }

    evaluated += 1;
    const entity = { kind: 'node' as const, id: inverter.nodeId };
    const label = labelOfNode(context.graph, inverter.nodeId);

    const allTypes = new Set<string>(residualTypes);
    if (integrated === true && integratedType !== null) allTypes.add(integratedType);

    if (allTypes.has('AC')) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CRITICAL_SAFETY',
          message: `Wechselrichter-Insel ${label}: FI vom Typ AC ist für Inselnetze mit Halbleiterquelle unzureichend — glatte Gleichfehlerströme können ihn blind machen.`,
          autoFixRemedy: `FI Typ B (oder Typ A mit Herstellererklärung „keine glatten Gleichfehlerströme“) am ${label}-Ausgang vorsehen.`,
        })
      );
      continue;
    }

    // Formale Bedingung der Regel: residualType ∈ {B}. Ein eingetragener Typ B
    // auf der Insel ist damit belegt. Typ A/F ohne Herstellererklärung bleibt
    // eine Lücke — und ein nur integrierter FI oder FI/LS ohne Typangabe ebenfalls.
    const edgeTypesCovered = !hasUndeclaredEdgeRcd && [...residualTypes].every((type) => type === 'B');
    const integratedCovered =
      integrated !== true ||
      integratedType === 'B' ||
      ((integratedType === 'A' || integratedType === 'F') && integratedProof);
    // Ein unbekannter integrierter FI ist dann unkritisch, wenn bereits ein
    // belegter Typ-B-FI auf der Insel liegt (er deckt den Fehlerfall ab).
    const integratedUnknownCoveredByEdge =
      integrated === true && integratedType === null && residualTypes.size > 0 && edgeTypesCovered;
    if (edgeTypesCovered && (integratedCovered || integratedUnknownCoveredByEdge)) continue;

    const uncovered: string[] = [];
    if (!edgeTypesCovered) {
      const edgeItems = [...residualTypes].filter((type) => type !== 'B').sort();
      if (hasUndeclaredEdgeRcd) edgeItems.push('Typ nicht angegeben');
      uncovered.push(`Leitung: ${edgeItems.join(', ')}`);
    }
    if (!integratedCovered) {
      uncovered.push(
        integratedType === null
          ? 'integrierter FI ohne Typangabe'
          : `integrierter FI Typ ${integratedType}${integratedProof ? '' : ' ohne Herstellernachweis'}`
      );
    }
    events.push(
      auditEvent({
        ruleId,
        entity,
        kind: 'UNVERIFIABLE',
        message: `Wechselrichter-Insel ${label}: ${uncovered.join('; ')} — ob der ${label} glatte Gleichfehlerströme liefern kann, sagt der Plan nicht; Typ A ist dann NICHT belegt.`,
        autoFixRemedy: `FI-Typ im Wechselrichter-Inspektor auf B stellen oder für A/F den Herstellernachweis „erzeugt keine glatten Gleichfehlerströme“ dokumentieren; FI/LS auf den AC-Leitungen ebenfalls auf Typ B setzen.`,
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// RCD-003 — kein Abzweig vor der Schutzeinrichtung
// ============================================================================

export function checkRcdPosition(context: PassContext): CheckResult {
  const ruleId = 'RCD-003-rcd-position' as const;
  const chains = analyseAcProtectionChains(context);
  const applicable = chains.filter((chain) => chain.status !== 'not_applicable');
  if (applicable.length === 0) return passedCheck(ruleId, 0);

  // Gibt es überhaupt einen FI im Plan? Ohne einen ist diese Regel nicht
  // anwendbar — die Grundanforderung meldet RCD-001.
  const anyRcdInPlan = sortedCables(context.graph).some(
    (cable) => cable.domain === 'AC_LV' && cable.protections.some((placement) => isRcd(placement.device))
  );
  if (!anyRcdInPlan) return passedCheck(ruleId, 0);

  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const chain of chains) {
    if (chain.status === 'not_applicable') continue;
    if (chain.status === 'satisfied') {
      evaluated += 1;
      continue;
    }
    if (chain.status === 'incomplete' || chain.rcdPresent) continue;
    evaluated += 1;
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'node', id: chain.consumerId },
        severity: 'CRITICAL_SAFETY',
        message: `Abzweig vor dem FI: Stromkreis ${labelOfNode(context.graph, chain.consumerId)} ist von der Einspeisung erreichbar, ohne den vorhandenen FI zu durchlaufen.`,
        autoFixRemedy:
          'Diesen Stromkreis hinter die Fehlerstrom-Schutzeinrichtung legen (Abzweig erst nach deren Eingangsklemmen) oder einen eigenen FI ≤ 30 mA für diesen Abzweig einsetzen.',
        counterexample: chain.exampleUnprotectedPath ?? [...chain.protectionChain],
        details: acChainDetails(chain),
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// RCD-004 — zweipolige Abschaltung (Profil PRACTICE)
// ============================================================================

export function checkTwoPoleSwitching(context: PassContext): CheckResult {
  const ruleId = 'RCD-004-two-pole-switching' as const;
  const shore = context.graph.components.values();
  const shoreEntries = [...shore].filter(
    (component) => component.behavior.kind === 'SOURCE' && component.behavior.carrier === 'ac'
  );
  if (shoreEntries.length === 0) return passedCheck(ruleId, 0);

  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const entry of shoreEntries.sort((a, b) => a.nodeId.localeCompare(b.nodeId))) {
    const cables = sortedCables(context.graph).filter(
      (cable) => cable.domain === 'AC_LV' && cable.from.nodeId === entry.nodeId
    );
    const devices = cables.flatMap((cable) => cable.protections.map((placement) => placement.device));
    if (devices.length === 0) {
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: entry.nodeId },
          kind: 'UNVERIFIABLE',
          message: `Einspeisung ${labelOfNode(context.graph, entry.nodeId)}: kein Schutzorgan an der Einspeiseleitung — die Polzahl (L+N abschaltend) ist nicht bestimmbar.`,
          autoFixRemedy:
            'Schutzorgan an der Einspeiseleitung eintragen (Sicherungsgröße bzw. 230-V-Schutzorgan im Kabel-Inspektor) und dessen Polzahl im Datenblatt nachweisen.',
        })
      );
      continue;
    }
    for (const cable of cables) {
      for (const placement of cable.protections) {
        const device = placement.device;
        // Polzahl ist bei LS und FI/LS modelliert; eine Sicherung hat keine
        // Polangabe — sie bleibt ausdrücklich unbekannt (UNPROVABLE).
        const poles = device.type === 'mcb' || device.type === 'rcd' ? (device.poles ?? null) : null;
        if (poles === null) {
          events.push(
            auditEvent({
              ruleId,
              entity: { kind: 'edge', id: cable.edgeId },
              kind: 'UNVERIFIABLE',
              message: `Einspeiseleitung ${cable.edgeId}: Polzahl des Schutzorgans ist nicht angegeben — zweipolige Abschaltung (L+N) ist nicht belegt.`,
              autoFixRemedy:
                'Polzahl im Schutzorgan-Inspektor der Leitung auf 2 (L+N) stellen — einpolige Einspeise-Schutzorgane sind für Caravan-Einspeisungen nicht zulässig.',
            })
          );
          continue;
        }
        evaluated += 1;
        if (poles < 2) {
          events.push(
            auditEvent({
              ruleId,
              entity: { kind: 'edge', id: cable.edgeId },
              calculatedValue: poles,
              allowedLimit: 2,
              message: `Einspeiseleitung ${cable.edgeId}: Schutzorgan schaltet nur ${poles} Pol(e) — L und N müssen gemeinsam abgeschaltet werden.`,
              autoFixRemedy:
                'Polzahl im Schutzorgan-Inspektor auf 2 stellen (L+N gemeinsam) oder einen zweipoligen LS/FI/LS einsetzen.',
            })
          );
        }
      }
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// RCD-005 — Abschaltbedingung (Schleifenimpedanz)
// ============================================================================

interface AcSupplyPathInput {
  sourceKind: AcSourceKind;
  supplyProspectiveIkA: number | undefined;
  upstreamRcd: boolean;
  upstreamCableLoopOhm: number;
  incompleteUpstreamCableIds: readonly string[];
}

function acTripVerdictRank(verdict: AcTripVerdict): number {
  switch (verdict) {
    case 'breaking-capacity-fail':
      return 6;
    case 'fail':
      return 5;
    case 'inverter-limited':
      return 4;
    case 'borderline':
      return 3;
    case 'not-modeled':
    case 'ignored-too-weak-fuse':
      return 2;
    case 'rcd-covered':
      return 1;
    case 'ok-with-assumption':
      return 0;
  }
}

function isPassAcAssessment(assessment: AcTripAssessment): boolean {
  return (
    (assessment.verdict === 'ok-with-assumption' || assessment.verdict === 'rcd-covered') &&
    assessment.limitation !== 'breaking-capacity-reach' &&
    !assessment.descriptorAssumed
  );
}

function isStricterAcAssessment(candidate: AcTripAssessment, current: AcTripAssessment): boolean {
  const candidatePass = isPassAcAssessment(candidate);
  const currentPass = isPassAcAssessment(current);
  if (candidatePass !== currentPass) return !candidatePass;
  const rankDiff = acTripVerdictRank(candidate.verdict) - acTripVerdictRank(current.verdict);
  if (rankDiff !== 0) return rankDiff > 0;
  const candidateReach = candidate.limitation === 'breaking-capacity-reach';
  const currentReach = current.limitation === 'breaking-capacity-reach';
  if (candidateReach !== currentReach) return candidateReach;
  if (candidate.descriptorAssumed !== current.descriptorAssumed) {
    return candidate.descriptorAssumed;
  }
  if (candidate.verdict === 'breaking-capacity-fail') {
    return (candidate.prospectiveIkA ?? -1) > (current.prospectiveIkA ?? -1);
  }
  if (candidate.verdict === 'fail' || candidate.verdict === 'borderline') {
    return (candidate.zsEstimateOhm ?? -1) > (current.zsEstimateOhm ?? -1);
  }
  return false;
}

function pickStrictestAcAssessment(assessments: readonly AcTripAssessment[]): AcTripAssessment {
  let strictest = assessments[0]!;
  for (let i = 1; i < assessments.length; i += 1) {
    const candidate = assessments[i]!;
    if (isStricterAcAssessment(candidate, strictest)) {
      strictest = candidate;
    }
  }
  return strictest;
}

function isValidRcdResidualCurrent(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_RCD_RESIDUAL_CURRENT_A + 1e-12
  );
}

function pathHasValidRcd(rcdResidualCurrentsA: readonly number[]): boolean {
  return rcdResidualCurrentsA.some((value) => isValidRcdResidualCurrent(value));
}

interface UpstreamCableLoopResult {
  ohm: number;
  incompleteCableIds: string[];
}

function pathUpstreamCableLoopOhm(
  context: PassContext,
  cableIds: readonly string[]
): UpstreamCableLoopResult {
  let pathOhm = 0;
  const incompleteCableIds: string[] = [];
  for (const upstreamEdgeId of cableIds) {
    const upstreamCable = context.graph.cableById.get(upstreamEdgeId);
    const hasLength =
      upstreamCable !== undefined &&
      upstreamCable.lengthM !== null &&
      Number.isFinite(upstreamCable.lengthM) &&
      upstreamCable.lengthM > 0;
    const hasCrossSection =
      upstreamCable !== undefined &&
      upstreamCable.crossSectionMm2 !== null &&
      Number.isFinite(upstreamCable.crossSectionMm2) &&
      upstreamCable.crossSectionMm2 > 0;
    if (hasLength && hasCrossSection) {
      pathOhm += cableLoopContributionOhm(upstreamCable.lengthM!, upstreamCable.crossSectionMm2!);
    } else if (!incompleteCableIds.includes(upstreamEdgeId)) {
      incompleteCableIds.push(upstreamEdgeId);
    }
  }
  return { ohm: pathOhm, incompleteCableIds };
}

export function checkLoopImpedance(context: PassContext): CheckResult {
  const ruleId = 'RCD-005-loop-impedance' as const;
  const acCables = sortedCables(context.graph).filter((cable) => cable.domain === 'AC_LV');
  if (acCables.length === 0) return passedCheck(ruleId, 0);

  const nodeById = new Map(context.nodes.map((node) => [node.id, node]));
  const portGraph = portGraphFor(context);
  const portsByNode = buildPortsByNode(portGraph);
  const supplies = acSupplies(context);
  const sourceIds = new Set(supplies.map((supply) => supply.nodeId));
  const integratedRcdSupplies = new Set(
    supplies.filter((supply) => supply.rcdAtSource).map((supply) => supply.nodeId)
  );

  const events: AuditEvent[] = [];
  let evaluated = 0;
  const withoutDevice = sortedCables(context.graph).filter(
    (cable) =>
      cable.domain === 'AC_LV' && !cable.protections.some((placement) => isOvercurrentPlacement(placement))
  );

  for (const cable of acCables) {
    const withProtection = cable.protections.filter(isOvercurrentPlacement);
    if (withProtection.length === 0) continue;
    const edge = context.edges.find((entry) => entry.id === cable.edgeId);
    const descriptor = edge?.data?.acProtection as AcProtectionDescriptor | undefined;
    const supplyPaths =
      sourceIds.size === 0
        ? []
        : dedupeAcSupplyPaths([
            ...acSupplyPaths(
              context,
              portGraph,
              portsByNode,
              cable.from.nodeId,
              sourceIds,
              integratedRcdSupplies,
              cable.edgeId,
              cable.from
            ),
            ...acSupplyPaths(
              context,
              portGraph,
              portsByNode,
              cable.to.nodeId,
              sourceIds,
              integratedRcdSupplies,
              cable.edgeId,
              cable.to
            ),
          ]);
    const pathInputs: AcSupplyPathInput[] = supplyPaths.map((path) => {
      const terminalNodeId = path.nodeIds[path.nodeIds.length - 1];
      const terminalNode = terminalNodeId !== undefined ? nodeById.get(terminalNodeId) : undefined;
      const terminalNodeType =
        terminalNode?.type ??
        (terminalNodeId !== undefined ? context.graph.components.get(terminalNodeId)?.nodeType : undefined);
      const upstreamLoop = pathUpstreamCableLoopOhm(context, path.cableIds);
      return {
        sourceKind: acSourceKindOf(terminalNodeType),
        supplyProspectiveIkA: prospectiveIkOf(terminalNode?.data),
        upstreamRcd: pathHasValidRcd(path.rcdResidualCurrentsA),
        upstreamCableLoopOhm: upstreamLoop.ohm,
        incompleteUpstreamCableIds: upstreamLoop.incompleteCableIds,
      };
    });

    for (const placement of withProtection) {
      const device = placement.device;
      evaluated += 1;
      const entity = { kind: 'edge' as const, id: cable.edgeId };
      if (device.type === 'fuse') {
        events.push(
          auditEvent({
            ruleId,
            entity,
            severity: 'CRITICAL_SAFETY',
            message: `230-V-Leitung ${cable.edgeId}: eine DC-Sicherung (${device.ratedCurrentA} A) ist für 230 V AC unzulässig — Abschaltbedingung und AC-Schaltvermögen sind nicht gegeben.`,
            autoFixRemedy:
              'DC-Sicherung auf der 230-V-Leitung durch einen geeigneten AC-Leitungsschutzschalter (LS/MCB) oder FI/LS (RCBO) nach IEC 60898-1 ersetzen.',
          })
        );
        continue;
      }
      if (pathInputs.length === 0) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Abschaltbedingung auf Leitung ${cable.edgeId} nicht entscheidbar: keine erreichbare 230-V-AC-Quelle auf einem Versorgungspfad gefunden.`,
            autoFixRemedy:
              '230-V-Leitung mit einer Landstrom-Einspeisung oder einem Wechselrichter verbinden, damit Schleifenimpedanz und Abschaltvermögen geprüft werden können.',
          })
        );
        continue;
      }
      const assessments = pathInputs.map((input): AcTripAssessment => {
        if (input.sourceKind === 'unknown') {
          const cableLoopOhm =
            cable.lengthM !== null &&
            Number.isFinite(cable.lengthM) &&
            cable.lengthM > 0 &&
            cable.crossSectionMm2 !== null &&
            Number.isFinite(cable.crossSectionMm2) &&
            cable.crossSectionMm2 > 0
              ? cableLoopContributionOhm(cable.lengthM, cable.crossSectionMm2)
              : 0;
          return {
            verdict: 'not-modeled',
            iaA: null,
            zsMaxOhm: null,
            cableLoopOhm,
            zsEstimateOhm: null,
            descriptor: null,
            prospectiveIkA: null,
            prospectiveIkUpperBoundA: null,
            prospectiveIkSource: null,
            limitation: undefined,
            descriptorAssumed: false,
            reason:
              'Art der 230-V-AC-Quelle auf dem Versorgungspfad ist unbekannt — Schleifenimpedanz und Abschaltvermögen sind nicht bewertbar (UNKNOWN).',
          };
        }
        const result = evaluateAcEdgeProtection({
          ratedCurrentA: device.ratedCurrentA > 0 ? device.ratedCurrentA : undefined,
          descriptor,
          lengthM: cable.lengthM ?? undefined,
          crossSection: cable.crossSectionMm2 ?? undefined,
          sourceKind: input.sourceKind,
          upstreamRcd: input.upstreamRcd,
          supplyProspectiveIkA: input.supplyProspectiveIkA,
          upstreamCableLoopOhm: input.upstreamCableLoopOhm,
        });
        if (input.incompleteUpstreamCableIds.length === 0) return result;
        const preserveVerdict =
          result.verdict === 'inverter-limited' ||
          result.verdict === 'fail' ||
          (result.verdict === 'breaking-capacity-fail' && result.prospectiveIkSource === 'declared');
        if (preserveVerdict) return result;
        return {
          verdict: 'not-modeled',
          iaA: null,
          zsMaxOhm: null,
          cableLoopOhm: result.cableLoopOhm,
          zsEstimateOhm: null,
          descriptor: null,
          prospectiveIkA: null,
          prospectiveIkUpperBoundA: null,
          prospectiveIkSource: null,
          limitation: undefined,
          descriptorAssumed: false,
          reason: `Vorgelagerte AC-Zuleitung(en) ${input.incompleteUpstreamCableIds.join(', ')} ohne vollständige Länge oder Querschnitt — Schleifenimpedanz und Abschaltbedingung sind nicht bewertbar (UNKNOWN).`,
        };
      });
      const assessment = pickStrictestAcAssessment(assessments);
      if (assessment.verdict === 'fail' || assessment.verdict === 'breaking-capacity-fail') {
        const isBreakingFail = assessment.verdict === 'breaking-capacity-fail';
        events.push(
          auditEvent({
            ruleId,
            entity,
            severity: 'CRITICAL_SAFETY',
            calculatedValue: isBreakingFail ? assessment.prospectiveIkA : assessment.zsEstimateOhm,
            allowedLimit: isBreakingFail
              ? assessment.descriptor?.breakingCapacityKA !== undefined
                ? assessment.descriptor.breakingCapacityKA * 1000
                : null
              : assessment.zsMaxOhm,
            unit: isBreakingFail ? 'A' : 'Ω',
            message: `Abschaltbedingung auf Leitung ${cable.edgeId} nicht erfüllt: ${assessment.reason}`,
            autoFixRemedy: isBreakingFail
              ? 'Schutzorgan mit höherem Bemessungs-Abschaltvermögen (z. B. 10 kA) einsetzen oder Einbauort näher an die Einspeisung legen.'
              : 'Leitungslänge verkürzen, Querschnitt erhöhen (senkt Z_s) oder Schutzorgan mit kleinerem I_n/Charakteristik B wählen.',
          })
        );
        continue;
      }
      if (isPassAcAssessment(assessment)) continue;
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Abschaltbedingung auf Leitung ${cable.edgeId} nicht entscheidbar (${assessment.verdict}): ${assessment.reason}`,
          autoFixRemedy:
            assessment.limitation === 'breaking-capacity-reach'
              ? 'Mit dem Versorgungsnetzbetreiber abgestimmten Messwert (prospektiver Kurzschlussstrom) eintragen.'
              : 'Länge, Querschnitt und Schutzorgan-Datenblatt (Charakteristik, I_cn) der 230-V-Leitung sowie vorgelagerter AC-Zuleitungen vollständig eintragen.',
        })
      );
    }
  }

  for (const cable of withoutDevice) {
    events.push(
      auditEvent({
        ruleId,
        entity: { kind: 'edge', id: cable.edgeId },
        kind: 'UNVERIFIABLE',
        message: `230-V-Leitung ${cable.edgeId}: kein Schutzorgan deklariert — die Abschaltbedingung (Z_s · I_a ≤ U_0) ist nicht prüfbar.`,
        autoFixRemedy:
          'Schutzorgan der Leitung im Kabel-Inspektor angeben (Sicherungsgröße bzw. 230-V-Schutzorgan mit Charakteristik und Bemessungs-Abschaltvermögen).',
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

export function prospectiveIkOf(data: Record<string, unknown> | undefined): number | undefined {
  const value = data?.prospectiveIkA;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

// ============================================================================
// RCD-006 — Selektivität der FI-Kaskade
// ============================================================================

export function checkRcdSelectivity(context: PassContext): CheckResult {
  const ruleId = 'RCD-006-rcd-selectivity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const integratedRcdSupplyByNodeId = new Map(
    acSupplies(context)
      .filter((supply) => supply.rcdAtSource)
      .map((supply) => [supply.nodeId, supply] as const)
  );

  for (const cable of sortedCables(context.graph)) {
    if (cable.domain !== 'AC_LV') continue;
    const downstreamRcds = cable.protections.filter(isRcdPlacement);
    if (downstreamRcds.length === 0) continue;

    const chain = cachedUpstreamChain(context, cable);
    type UpstreamRcdCandidate = {
      placement: RcdPlacement;
      hostId: string;
      distanceFromStartM: number | null;
      label: string;
      isIntegratedSource: boolean;
    };

    const upstreamRcds: UpstreamRcdCandidate[] = chain.devices
      .filter((entry): entry is typeof entry & { placement: RcdPlacement } => isRcdPlacement(entry.placement))
      .map((entry) => ({
        placement: entry.placement,
        hostId: entry.hostId,
        distanceFromStartM: entry.distanceFromStartM,
        label: entry.label,
        isIntegratedSource: false,
      }));

    for (const reached of chain.reachedSupplies ?? []) {
      const supply = integratedRcdSupplyByNodeId.get(reached.nodeId);
      if (!supply) continue;
      upstreamRcds.push({
        placement: {
          device: {
            type: 'rcd',
            ratedResidualCurrentA: MAX_RCD_RESIDUAL_CURRENT_A,
            residualType: null,
            selective: false,
          },
          host: 'node',
          hostId: supply.nodeId,
          positionFromSourceM: 0,
          assumedAtSource: true,
        },
        hostId: supply.nodeId,
        distanceFromStartM: reached.distanceFromStartM,
        label: supply.label,
        isIntegratedSource: true,
      });
    }

    upstreamRcds.sort((a, b) => {
      const byDistance =
        (a.distanceFromStartM ?? Number.POSITIVE_INFINITY) -
        (b.distanceFromStartM ?? Number.POSITIVE_INFINITY);
      if (byDistance !== 0) return byDistance;
      if (a.isIntegratedSource !== b.isIntegratedSource) {
        return a.isIntegratedSource ? 1 : -1;
      }
      return `${a.hostId}:${a.label}`.localeCompare(`${b.hostId}:${b.label}`);
    });
    const upstream = upstreamRcds[0]?.placement;
    if (!upstream) continue;

    for (const downstream of downstreamRcds) {
      evaluated += 1;
      const ratio = upstream.device.ratedResidualCurrentA / downstream.device.ratedResidualCurrentA;
      if (upstream.device.selective === true && ratio >= RCD_SELECTIVITY_RATIO_HEURISTIC) continue;
      const reasons: string[] = [];
      if (upstream.device.selective !== true) reasons.push('nicht selektiv/zeitverzögert (Typ S)');
      if (ratio < RCD_SELECTIVITY_RATIO_HEURISTIC) {
        reasons.push(`Verhältnis ${formatDeFixed(ratio, 2)}:1 < ${RCD_SELECTIVITY_RATIO_HEURISTIC}:1`);
      }
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'edge', id: cable.edgeId },
          severity: 'CODE_VIOLATION',
          calculatedValue: ratio,
          allowedLimit: RCD_SELECTIVITY_RATIO_HEURISTIC,
          message: `FI-Kaskade auf Leitung ${cable.edgeId}: vorgelagerter FI (${(upstream.device.ratedResidualCurrentA * 1000).toFixed(0)} mA) und nachgelagerter FI (${(downstream.device.ratedResidualCurrentA * 1000).toFixed(0)} mA) sind nicht selektiv (${reasons.join(', ')}).`,
          autoFixRemedy:
            'Vorgelagerten FI selektiv (Typ S, zeitverzögert) ausführen UND sein IΔn mindestens verdreifachen (≥ 3:1) — oder Herstellerangaben zur Selektivität des Paares nachweisen.',
        })
      );
    }
  }

  // Weniger als zwei FI in Reihe: Regel hat keine Eingabe.
  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// GND-001 — Querschnitt der Masseanbindung
// ============================================================================

export function checkChassisBond(context: PassContext): CheckResult {
  const ruleId = 'GND-001-chassis-bond-cross-section' as const;
  const groundNodes = new Set(
    [...context.graph.components.values()]
      .filter((component) => component.behavior.kind === 'REFERENCE')
      .map((component) => component.nodeId)
  );

  const isCraftOrVehicle = context.options.context === 'VEHICLE' || context.options.context === 'MARINE';
  const acSources = [...context.graph.components.values()]
    .filter(
      (component) =>
        (component.behavior.kind === 'SOURCE' && component.behavior.carrier === 'ac') ||
        (component.behavior.kind === 'CONVERTER' && component.behavior.outputDomain === 'AC_LV')
    )
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  const requiresChassisBond = isCraftOrVehicle && acSources.length > 0;

  if (groundNodes.size === 0) {
    if (!requiresChassisBond) return passedCheck(ruleId, 0);
    const sourceLabels = acSources.map((source) => labelOfNode(context.graph, source.nodeId)).join(', ');
    const message = `230-V-Anlage (${sourceLabels}) ohne Massepunkt: Im Plan existiert kein Massepunkt für die vorgeschriebene Anbindung an die Fahrzeug- bzw. Bootsmasse.`;
    return checkOrNotApplicable(
      ruleId,
      [
        auditEvent({
          ruleId,
          entity: { kind: 'system', id: 'chassis-bond' },
          severity: 'CODE_VIOLATION',
          calculatedValue: 0,
          allowedLimit: CHASSIS_BOND_MIN_MM2,
          unit: 'mm²',
          message,
          autoFixRemedy: `Massepunkt-Knoten im Plan platzieren und mit mindestens ${CHASSIS_BOND_MIN_MM2} mm² an den gemeinsamen Minus-/PE-Potentialausgleich anbinden.`,
          counterexample: acSources.map(
            (source) => `${labelOfNode(context.graph, source.nodeId)} (ohne Massepunkt)`
          ),
        }),
      ],
      1
    );
  }

  const bondCables = sortedCables(context.graph).filter(
    (cable) => groundNodes.has(cable.from.nodeId) || groundNodes.has(cable.to.nodeId)
  );

  if (bondCables.length === 0) {
    if (!requiresChassisBond) return passedCheck(ruleId, 0);
    const sourceLabels = acSources.map((source) => labelOfNode(context.graph, source.nodeId)).join(', ');
    const message = `230-V-Anlage (${sourceLabels}) ohne angeschlossene Masseleitung: Ein Massepunkt ist vorhanden, aber keine Leitung verbindet die Anlage mit der Fahrzeugmasse.`;
    return checkOrNotApplicable(
      ruleId,
      [
        auditEvent({
          ruleId,
          entity: { kind: 'system', id: 'chassis-bond' },
          severity: 'CODE_VIOLATION',
          calculatedValue: 0,
          allowedLimit: CHASSIS_BOND_MIN_MM2,
          unit: 'mm²',
          message,
          autoFixRemedy: `Massepunkt-Knoten mit mindestens ${CHASSIS_BOND_MIN_MM2} mm² an den gemeinsamen Minus-/PE-Potentialausgleich anbinden.`,
          counterexample: acSources.map(
            (source) => `${labelOfNode(context.graph, source.nodeId)} (ohne angeschlossene Masseleitung)`
          ),
        }),
      ],
      1
    );
  }

  const events: AuditEvent[] = [];
  let evaluated = 0;
  for (const cable of bondCables) {
    evaluated += 1;
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = `${labelOfNode(context.graph, cable.from.nodeId)} → ${labelOfNode(context.graph, cable.to.nodeId)}`;
    if (cable.crossSectionMm2 === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Masseanbindung ${label}: Querschnitt fehlt — die Mindestanbindung ist nicht belegt.`,
          autoFixRemedy: `Querschnitt der Masseleitung auf mindestens ${CHASSIS_BOND_MIN_MM2} mm² setzen und eintragen.`,
        })
      );
      continue;
    }
    if (cable.crossSectionMm2 < CHASSIS_BOND_MIN_MM2 - 1e-9) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CODE_VIOLATION',
          calculatedValue: cable.crossSectionMm2,
          allowedLimit: CHASSIS_BOND_MIN_MM2,
          unit: 'mm²',
          message: `Masseanbindung ${label}: ${cable.crossSectionMm2} mm² liegt unter der Planungsvorgabe von ${CHASSIS_BOND_MIN_MM2} mm².`,
          autoFixRemedy: `Querschnitt der Masseleitung von ${cable.crossSectionMm2} mm² auf ${CHASSIS_BOND_MIN_MM2} mm² erhöhen (Karosserieanbindung).`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// NET-001 — kein PEN in der Fahrzeuginstallation
// ============================================================================

export function checkPenForbidden(context: PassContext): CheckResult {
  const ruleId = 'NET-001-pen-forbidden' as const;
  const shoreEntries = [...context.graph.components.values()]
    .filter((component) => component.behavior.kind === 'SOURCE' && component.behavior.carrier === 'ac')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  if (shoreEntries.length === 0) return passedCheck(ruleId, 0);

  const events: AuditEvent[] = [];
  let evaluated = 0;
  for (const entry of shoreEntries) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: entry.nodeId };
    const label = labelOfNode(context.graph, entry.nodeId);
    const form = entry.behavior.kind === 'SOURCE' ? (entry.behavior.declaredSystemForm ?? null) : null;
    if (form === 'TN-C') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CRITICAL_SAFETY',
          message: `Einspeisung ${label}: Netzform TN-C deklariert — die Anlage würde über einen PEN-Leiter versorgt, der in Caravan/Motorcaravan unzulässig ist.`,
          autoFixRemedy:
            'Einspeisung als TN-S ausführen (N und PE getrennt bis zur Einspeisestelle) und den Stromkreisverteiler entsprechend aufbauen.',
        })
      );
      continue;
    }
    if (form !== 'TN-S') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Einspeisung ${label}: Netzform ${form ?? '(nicht deklariert)'} — die geforderte TN-S-Ausführung ohne PEN ist nicht belegt.`,
          autoFixRemedy:
            'Netzform der Einspeisung im Inspektor als TN-S angeben oder die PEN-Freiheit projektseitig nachweisen.',
        })
      );
    }
  }

  const shoreAcPorts = shoreEntries.flatMap((entry) => entry.ports.filter((port) => port.domain === 'AC_LV'));
  if (shoreAcPorts.length > 0) {
    const portGraph = portGraphFor(context);
    const reachedCombiIds = new Set<string>();
    for (const walkEntry of acWalk(context, portGraph, shoreAcPorts)) {
      const port = portGraph.ports.get(walkEntry.portKey);
      if (!port || port.domain !== 'AC_LV' || port.handleId !== 'ac_in') continue;
      if (!isCombiTransferSwitchConverter(context, walkEntry.nodeId)) continue;
      reachedCombiIds.add(walkEntry.nodeId);
    }

    for (const nodeId of [...reachedCombiIds].sort((a, b) => a.localeCompare(b))) {
      evaluated += 1;
      const component = context.graph.components.get(nodeId);
      if (!component || component.behavior.kind !== 'CONVERTER') continue;
      if (component.behavior.neutralEarthBond !== 'always') continue;
      const label = labelOfNode(context.graph, nodeId);
      events.push(
        auditEvent({
          ruleId,
          entity: { kind: 'node', id: nodeId },
          severity: 'CRITICAL_SAFETY',
          message: `Kombi-Gerät ${label}: Feste N-PE-Brücke im Landstrom-Durchschleifbetrieb unzulässig — im Netzbetrieb würden Neutralleiter und Schutzleiter hinter dem Landstrom-FI wieder verbunden (PEN-Effekt).`,
          autoFixRemedy: `Am ${label} ein umschaltbares Erdungsrelais (N-PE-Brücke nur im Inselbetrieb aktiv) statt einer festen Brücke konfigurieren bzw. verwenden.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// NET-002 — Fehlerschleife der Insel
// ============================================================================

export function checkIslandFaultLoop(context: PassContext): CheckResult {
  const ruleId = 'NET-002-island-fault-loop' as const;
  const islands = discoverInverterAcIslands(context);
  if (islands.length === 0) return passedCheck(ruleId, 0);

  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const { inverter, ports, islandLoads, portGraph } of islands) {
    if (islandLoads.length < 2) continue;
    evaluated += 1;

    const behavior = inverter.behavior;
    if (behavior.kind !== 'CONVERTER') continue;
    const bond = behavior.neutralEarthBond ?? null;
    const entity = { kind: 'node' as const, id: inverter.nodeId };
    const label = labelOfNode(context.graph, inverter.nodeId);

    if (bond === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Insel ${label}: ${islandLoads.length} Verbraucher, aber kein N-PE-Erdungsschlüssel im Plan — ob ein Fehlerstrom überhaupt zurückfließen kann, ist nicht entscheidbar.`,
          autoFixRemedy: `Datenblattangabe des ${label} zum N-PE-Bezug im Inspektor eintragen (immer / dynamisch / nie) — ohne sie ist kein Fehlerschutz nachweisbar.`,
        })
      );
      continue;
    }

    const hasRcd = behavior.hasIntegratedRcd === true || islandHasRcd(context, portGraph, ports);
    if (bond === 'never') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CRITICAL_SAFETY',
          message: `Insel ${label}: N-PE-Bezug ausdrücklich „never“ bei ${islandLoads.length} Verbrauchern — im Fehlerfall entsteht kein geschlossener Fehlerstromkreis, ein FI kann nicht auslösen.`,
          autoFixRemedy: hasRcd
            ? `N-PE-Bezug des ${label} gemäß Datenblatt aktivieren (Schlüsselbrücke/Relais) ODER jeden Verbraucher über Trenntrafo/Schutztrennung versorgen.`
            : `N-PE-Bezug des ${label} gemäß Datenblatt aktivieren UND einen FI ≤ 30 mA (Typ B bei glatten Gleichfehlerströmen) in jedem Ausgangsstromkreis vorsehen.`,
        })
      );
      continue;
    }

    if (!hasRcd) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CRITICAL_SAFETY',
          message: `Insel ${label}: N-PE-Bezug „${bond}“ vorhanden, aber kein FI ≤ 30 mA im Inselnetz — der Fehlerschutz ist nicht vollständig.`,
          autoFixRemedy: `${label}-Ausgang mit FI/LS (30 mA, Typ B bei glatten Gleichfehlerströmen) ausführen bzw. einen vorhandenen integrierten FI im Inspektor aktivieren.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

/** FI (≤ 30 mA) im erreichbaren Inselbereich (Kabel-FIs) oder integrierter FI. */
function islandHasRcd(context: PassContext, portGraph: PortGraph, ports: readonly PortRef[]): boolean {
  const outputPorts = ports.filter((port) => port.domain === 'AC_LV' && port.role === 'source');
  if (outputPorts.length === 0) return false;
  const walks = acWalk(context, portGraph, outputPorts);
  for (const entry of walks) {
    if (pathHasValidRcd(entry.rcdResidualCurrentsA)) return true;
    for (const edge of portGraph.adjacency.get(entry.portKey) ?? []) {
      if (edge.kind !== 'cable' || !edge.cableId) continue;
      const cable = context.graph.cableById.get(edge.cableId);
      if (!cable || cable.domain !== 'AC_LV') continue;
      if (
        cable.protections.some(
          (placement) =>
            isRcd(placement.device) && isValidRcdResidualCurrent(placement.device.ratedResidualCurrentA)
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

// ============================================================================
// NET-004 — Keine parallele 230-V-Einspeisung (Rückspeisungsgefahr)
// ============================================================================

/**
 * NET-004: Prüft, ob ein 230-V-Verbraucher, ein nicht verriegelter Verteiler
 * (inkl. nicht verriegelter ATS) oder eine AC-Quelle gleichzeitig von zwei
 * oder mehr nicht verriegelten AC-Quellen gespeist wird.
 *
 * Ohne 230-V-Kanten ist die Regel nicht anwendbar (0 Entitäten), sodass reine
 * 12-V-Pläne unberührt bleiben.
 */
export function checkAcBackfeed(context: PassContext): CheckResult {
  const ruleId = 'NET-004-ac-backfeed' as const;
  const acCables = sortedCables(context.graph).filter((cable) => cable.domain === 'AC_LV');
  if (acCables.length === 0) return passedCheck(ruleId, 0);

  const findings = findAcBackfeedFindings(context.nodes, context.edges);
  const events: AuditEvent[] = findings.map((finding) => {
    const sourceLabels = finding.sourceIds.map((id) => labelOfNode(context.graph, id));
    const roleText =
      finding.kind === 'load'
        ? '230-V-Verbraucher'
        : finding.kind === 'distribution'
          ? '230-V-Verteilerknoten'
          : '230-V-Quelle';
    return auditEvent({
      ruleId,
      entity: { kind: 'node', id: finding.nodeId },
      kind: 'VIOLATION',
      severity: 'CRITICAL_SAFETY',
      calculatedValue: finding.sourceIds.length,
      allowedLimit: 1,
      unit: 'Quellen',
      equation: '|{s ∈ S_AC : s ⇝ v}| ≤ 1',
      message: `${roleText} „${finding.nodeLabel}“ wird parallel von ${finding.sourceIds.length} nicht verriegelten 230-V-Quellen gespeist (${sourceLabels.join(', ')}) — akute Rückspeisungs- und Kurzschlussgefahr.`,
      autoFixRemedy:
        'Verriegelte Netzvorrangschaltung (ATS mit aktiver Verriegelung) oder Kombi-Wechselrichter (mit integrierter Netzvorrangschaltung) in Reihe schalten ODER die 230-V-Stromkreise physisch trennen.',
      counterexample: [...finding.sourceIds, finding.nodeId],
      details: {
        ...(finding.kind === 'load' ? { consumerId: finding.nodeId } : {}),
        path: [...finding.sourceIds, finding.nodeId],
      },
    });
  });

  return checkOrNotApplicable(ruleId, events, Math.max(acCables.length, findings.length));
}

// ============================================================================
// PASS 5
// ============================================================================

/** Alle Prüfungen des Passes 5 in Prüfreihenfolge. */
export function runPass5(context: PassContext): CheckResult[] {
  return [
    checkChassisBond(context),
    checkRcdCoverage(context),
    checkRcdType(context),
    checkRcdPosition(context),
    checkTwoPoleSwitching(context),
    checkLoopImpedance(context),
    checkRcdSelectivity(context),
    checkPenForbidden(context),
    checkIslandFaultLoop(context),
    checkAcModelScope(context),
    checkAcBackfeed(context),
  ];
}
