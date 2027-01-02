/**
 * lib/electricalGraph/acSystem.ts — AC-QUELLEN, STROMKREISE, VERBRAUCHER.
 *
 * Befund V2-AC-001: Die AC-Seite kannte genau eine Entscheidung, und die war
 * eine Zeile lang:
 *
 * ```ts
 * const mainInverter = inverters.at(0);   // lib/autoWire.ts (vorher)
 * ```
 *
 * Mit zwei Wechselrichtern hing damit die gesamte 230-V-Seite am
 * erstbesten — ohne Anzeige, ohne Wahlmöglichkeit, und abhängig von der
 * Reihenfolge im Knoten-Array. Für ein Fahrzeug mit getrennten Kreisen
 * (Küche/Technik) oder Landstrom + Wechselrichter ist das kein Modell.
 *
 * Dieses Modul bildet die reale Struktur ab:
 *
 * ```text
 * AC-Quelle   Landstrom | Wechselrichter-Ausgang
 *    ↓
 * Verteilung  FI/LS, Sicherungen, Verteilerpunkte      (Durchleitung)
 *    ↓
 * Stromkreis  alles, was EINE Quelle speist
 *    ↓
 * Verbraucher 230-V-Gerät, AC-Ladegerät, WR-Eingang
 * ```
 *
 * Entscheidend ist die RICHTUNG: Ein Wechselrichter ist an seinem
 * Landstrom-Eingang (`ac_in`) ein VERBRAUCHER und an seinem Ausgang eine
 * QUELLE. Ohne diese Unterscheidung verschmilzt „Landstrom → WR → Steckdose"
 * zu einer einzigen Insel mit zwei Quellen, und jede Zuordnung wäre geraten.
 *
 * Mehrdeutigkeiten werden GEMELDET, nicht entschieden: Erreichen zwei Quellen
 * denselben Verbraucher, ist das ein Konflikt für den Nutzer
 * (`AcAssignmentConflict`), kein Anlass für eine Reihenfolge-Heuristik.
 */

import type { Edge, Node } from '../domain/graph';
import { compareIds } from '../sortOrder';
import { safeText } from '../safeText';
import {
  AC_BATTERY_CHARGER_AC_TARGET_HANDLES,
  ELECTROBLOCK_AC_TARGET_HANDLES,
  INVERTER_AC_SOURCE_HANDLES,
  INVERTER_AC_TARGET_HANDLES,
  POWERSTATION_AC_SOURCE_HANDLES,
  POWERSTATION_AC_TARGET_HANDLES,
  TRANSFER_SWITCH_AC_SOURCE_HANDLES,
  TRANSFER_SWITCH_AC_TARGET_HANDLES,
  handleDomain,
} from '../domain/handleDomains';

/** Art einer 230-V-Quelle. */
export type AcSourceKind = 'shore' | 'inverter' | 'transfer-switch';

export interface AcSource {
  id: string;
  kind: AcSourceKind;
  label: string;
}

export interface AcLoad {
  id: string;
  label: string;
  /** Bauteiltyp — `consumer230v`, `acBatteryCharger` oder `inverter` (Eingang). */
  type: string;
}

/** Ein Stromkreis: genau EINE Quelle plus alles, was sie speist. */
export interface AcCircuit {
  /** `ac:<Quell-ID>` — stabil über Läufe hinweg. */
  id: string;
  sourceId: string;
  /** Durchleitende Bauteile (FI, Sicherung, Verteiler), aufsteigend sortiert. */
  distributionIds: readonly string[];
  /** Verbraucher dieses Kreises, aufsteigend sortiert. */
  loadIds: readonly string[];
}

export type AcAssignmentConflict = {
  kind: 'multiple-sources' | 'no-source' | 'unknown-source-reference';
  loadId: string;
  sourceIds: readonly string[];
  message: string;
};

export interface AcSystemModel {
  sources: readonly AcSource[];
  loads: readonly AcLoad[];
  circuits: readonly AcCircuit[];
  conflicts: readonly AcAssignmentConflict[];
  /** Verbraucher → Quelle. `null` = nicht eindeutig oder keine Quelle. */
  sourceOfLoad: ReadonlyMap<string, string | null>;
}

export interface AcBackfeedFinding {
  nodeId: string;
  nodeLabel: string;
  kind: 'load' | 'distribution' | 'source';
  /** IDs der nicht verriegelten AC-Quellen, die diesen Knoten speisen (sortiert). */
  sourceIds: readonly string[];
}

/** Rolle eines Kantenendes im 230-V-Kreis. */
type AcRole = 'emit' | 'consume' | 'pass';

const labelOfNode = (node: Node): string => safeText(node.data?.label) || node.id;

/**
 * Welche Rolle hat dieses Bauteil AN DIESEM Anschluss?
 *
 * Die Handle-Tabellen stammen aus `lib/domain/handleDomains.ts` — eine
 * Quelle, kein zweiter Satz Handle-Namen (AUDIT ELE-007).
 */
export function acEndpointRole(
  nodeType: string | undefined,
  handleId: string | null | undefined,
  handleType: 'source' | 'target'
): AcRole {
  if (!nodeType) return 'pass';
  if (nodeType === 'shorePower') return 'emit';
  if (nodeType === 'consumer230v') return 'consume';
  if (nodeType === 'inverter') {
    if (handleType === 'target' && INVERTER_AC_TARGET_HANDLES.includes(handleId ?? '')) return 'consume';
    if (INVERTER_AC_SOURCE_HANDLES.includes(handleId ?? '')) return 'emit';
    return 'pass';
  }
  if (nodeType === 'powerstation') {
    if (handleType === 'target' && POWERSTATION_AC_TARGET_HANDLES.includes(handleId ?? '')) return 'consume';
    if (handleType === 'source' && POWERSTATION_AC_SOURCE_HANDLES.includes(handleId ?? '')) return 'emit';
    return 'pass';
  }
  if (nodeType === 'acBatteryCharger') {
    return handleType === 'target' && AC_BATTERY_CHARGER_AC_TARGET_HANDLES.includes(handleId ?? '')
      ? 'consume'
      : 'pass';
  }
  if (nodeType === 'electroblock') {
    return handleType === 'target' && ELECTROBLOCK_AC_TARGET_HANDLES.includes(handleId ?? '')
      ? 'consume'
      : 'pass';
  }
  if (nodeType === 'transferSwitch') {
    if (handleType === 'target' && TRANSFER_SWITCH_AC_TARGET_HANDLES.includes(handleId ?? '')) {
      return 'consume';
    }
    if (TRANSFER_SWITCH_AC_SOURCE_HANDLES.includes(handleId ?? '')) {
      return 'emit';
    }
    return 'pass';
  }
  return 'pass';
}

/** Ist der Knoten eine verriegelte Netzvorrangschaltung (ATS)? */
export function isInterlockedTransferSwitch(node: Node | undefined): boolean {
  if (!node || node.type !== 'transferSwitch') return false;
  return (node.data as { interlocked?: unknown } | undefined)?.interlocked === true;
}

/** Ist der Knoten ein Kombi-Wechselrichter (oder eine Powerstation) mit integriertem Transferschalter? */
export function isCombiTransferInverter(node: Node | undefined): boolean {
  if (!node || (node.type !== 'inverter' && node.type !== 'powerstation')) return false;
  return (node.data as { hasTransferSwitch?: unknown } | undefined)?.hasTransferSwitch === true;
}

/** Führt diese Kante 230 V? Gespeicherte Domäne schlägt die Rekonstruktion. */
function isAcConnection(edge: Edge, nodes: ReadonlyMap<string, Node>): boolean {
  const domain = (edge.data as { edgeDomain?: unknown } | undefined)?.edgeDomain;
  if (domain === 'AC_230V') return true;
  if (domain === 'DC_12V' || domain === 'Solar') return false;
  const sourceDomain = handleDomain(nodes.get(edge.source)?.type, edge.sourceHandle, 'source');
  const targetDomain = handleDomain(nodes.get(edge.target)?.type, edge.targetHandle, 'target');
  return sourceDomain === 'AC_230V' && targetDomain === 'AC_230V';
}

type DirectedAcEdge = { from: string; to: string; targetHandle: string | null };

/** Gemeinsamer Fail-Closed-Bucket für fehlende oder unbekannte ATS-Zielhandles. */
const UNKNOWN_ATS_TERMINAL = '__unknown__';

function transferSwitchTerminalBucket(handleId: string | null): string {
  if (handleId && TRANSFER_SWITCH_AC_TARGET_HANDLES.includes(handleId)) {
    return handleId;
  }
  return UNKNOWN_ATS_TERMINAL;
}

interface AcSystemAnalysis {
  model: AcSystemModel;
  /** Interlocked ATS nodeId → terminal bucket (`ac_shore_in` | `ac_inv_in` | `__unknown__`) → upstream sourceIds. */
  transferSwitchTerminalSources: Map<string, Map<string, Set<string>>>;
}

function analyzeAcSystem(nodes: readonly Node[], edges: readonly Edge[]): AcSystemAnalysis {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sortedNodes = [...nodes].sort((left, right) => compareIds(left.id, right.id));

  const sources: AcSource[] = [];
  const loads: AcLoad[] = [];
  const changeoverBoundaryIds = new Set<string>();
  for (const node of sortedNodes) {
    if (node.type === 'shorePower') sources.push({ id: node.id, kind: 'shore', label: labelOfNode(node) });
    if (node.type === 'inverter' || node.type === 'powerstation') {
      sources.push({ id: node.id, kind: 'inverter', label: labelOfNode(node) });
      if (isCombiTransferInverter(node)) changeoverBoundaryIds.add(node.id);
    }
    if (isInterlockedTransferSwitch(node)) {
      sources.push({ id: node.id, kind: 'transfer-switch', label: labelOfNode(node) });
      changeoverBoundaryIds.add(node.id);
    }
    if (node.type === 'consumer230v' || node.type === 'acBatteryCharger' || node.type === 'electroblock') {
      loads.push({ id: node.id, label: labelOfNode(node), type: node.type });
    }
    // Wechselrichter und Powerstations zählen zusätzlich als Verbraucher IHRES Eingangs —
    // der Landstromkreis speist sie. Sie stehen deshalb in beiden Listen.
    if (node.type === 'inverter' || node.type === 'powerstation') {
      loads.push({ id: node.id, label: labelOfNode(node), type: node.type });
    }
  }
  loads.sort((left, right) => compareIds(left.id, right.id) || compareIds(left.type, right.type));

  // ── Gerichteter AC-Graph: emit → (pass …) → consume ──────────────────────
  const directed: DirectedAcEdge[] = [];
  const sortedEdges = [...edges].sort((left, right) => compareIds(left.id, right.id));
  for (const edge of sortedEdges) {
    if (!isAcConnection(edge, byId)) continue;
    const sourceRole = acEndpointRole(byId.get(edge.source)?.type, edge.sourceHandle, 'source');
    const targetRole = acEndpointRole(byId.get(edge.target)?.type, edge.targetHandle, 'target');
    if (sourceRole === 'emit' || targetRole === 'consume') {
      directed.push({ from: edge.source, to: edge.target, targetHandle: edge.targetHandle ?? null });
    }
    if (targetRole === 'emit' || sourceRole === 'consume') {
      directed.push({ from: edge.target, to: edge.source, targetHandle: edge.sourceHandle ?? null });
    }
    if (sourceRole === 'pass' && targetRole === 'pass') {
      // Reine Durchleitung (Sicherung ↔ Verteiler): in beide Richtungen.
      directed.push({ from: edge.source, to: edge.target, targetHandle: edge.targetHandle ?? null });
      directed.push({ from: edge.target, to: edge.source, targetHandle: edge.sourceHandle ?? null });
    }
  }

  const outgoing = new Map<string, DirectedAcEdge[]>();
  for (const link of directed) {
    const list = outgoing.get(link.from);
    if (list) list.push(link);
    else outgoing.set(link.from, [link]);
  }
  for (const list of outgoing.values()) {
    list.sort(
      (left, right) =>
        compareIds(left.to, right.to) || compareIds(left.targetHandle ?? '', right.targetHandle ?? '')
    );
  }

  const loadTypes = new Set(['consumer230v', 'acBatteryCharger', 'electroblock']);
  const reachedBy = new Map<string, Set<string>>();
  const circuitMembers = new Map<string, { loads: Set<string>; distribution: Set<string> }>();
  const transferSwitchTerminalSources = new Map<string, Map<string, Set<string>>>();

  for (const source of sources) {
    const members = { loads: new Set<string>(), distribution: new Set<string>() };
    circuitMembers.set(source.id, members);

    const visited = new Set<string>([source.id]);
    const queue: string[] = [source.id];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      for (const link of outgoing.get(currentId) ?? []) {
        const nextId = link.to;
        const nextNode = byId.get(nextId);
        const nextType = nextNode?.type;
        const isLoad =
          nextType !== undefined &&
          (loadTypes.has(nextType) || nextType === 'inverter' || nextType === 'powerstation');
        if (!isLoad && changeoverBoundaryIds.has(nextId)) {
          // Eine verriegelte Netzvorrangschaltung (ATS) trennt die speisenden
          // Quellen (Landstrom / WR) vom gemeinsamen Ausgangskreis. Sie ist
          // selbst eine eigene Quelle für die nachgelagerten 230-V-Lasten.
          // Jeder eingehende Pfad wird pro Eingangsklemme erfasst (ohne
          // Enqueueing), damit auch mehrere Pfade derselben Quelle zu
          // verschiedenen Klemmen der ATS sichtbar bleiben.
          if (nextId === source.id) continue;
          members.distribution.add(nextId);
          if (isInterlockedTransferSwitch(nextNode)) {
            const bucket = transferSwitchTerminalBucket(link.targetHandle);
            let byTerminal = transferSwitchTerminalSources.get(nextId);
            if (!byTerminal) {
              byTerminal = new Map<string, Set<string>>();
              transferSwitchTerminalSources.set(nextId, byTerminal);
            }
            const sourceSet = byTerminal.get(bucket) ?? new Set<string>();
            sourceSet.add(source.id);
            byTerminal.set(bucket, sourceSet);
          }
          continue;
        }
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        if (isLoad) {
          members.loads.add(nextId);
          const set = reachedBy.get(nextId) ?? new Set<string>();
          set.add(source.id);
          reachedBy.set(nextId, set);
          // Hinter einem Verbraucher endet der Kreis. Ein Wechselrichter
          // leitet seinen Eingang NICHT an seinen Ausgang weiter — sein
          // Ausgang ist eine eigene Quelle mit eigenem Kreis.
          continue;
        }
        members.distribution.add(nextId);
        queue.push(nextId);
      }
    }
  }

  // ── Zuordnung Verbraucher → Quelle ───────────────────────────────────────
  const sourceIds = new Set(sources.map((source) => source.id));
  const sourceOfLoad = new Map<string, string | null>();
  const conflicts: AcAssignmentConflict[] = [];

  for (const load of loads) {
    if (sourceIds.has(load.id) && load.type !== 'inverter' && load.type !== 'powerstation') continue;
    const node = byId.get(load.id);
    const declared = safeText((node?.data as { acSourceId?: unknown } | undefined)?.acSourceId).trim();
    const reached = [...(reachedBy.get(load.id) ?? new Set<string>())].sort(compareIds);
    const hasPhysicalDualFeed = reached.length > 1;

    // Physische Paralleleinspeisung aus ≥ 2 nicht verriegelten AC-Quellen darf
    // nicht durch eine logische `acSourceId`-Auswahl überdeckt werden.
    if (hasPhysicalDualFeed) {
      conflicts.push({
        kind: 'multiple-sources',
        loadId: load.id,
        sourceIds: reached,
        message: `„${load.label}" wird physisch von ${reached.length} nicht verriegelten 230-V-Quellen parallel gespeist (Rückspeisungsgefahr). Eine verriegelte Netzvorrangschaltung (ATS) oder getrennte Stromkreise sind erforderlich.`,
      });
    }

    if (declared !== '') {
      if (sourceIds.has(declared) && declared !== load.id) {
        sourceOfLoad.set(load.id, hasPhysicalDualFeed ? null : declared);
        continue;
      }
      conflicts.push({
        kind: 'unknown-source-reference',
        loadId: load.id,
        sourceIds: [declared],
        message: `„${load.label}" verweist auf die AC-Quelle „${declared}", die es im Plan nicht gibt.`,
      });
      sourceOfLoad.set(load.id, null);
      continue;
    }

    if (hasPhysicalDualFeed) {
      sourceOfLoad.set(load.id, null);
      continue;
    }
    if (reached.length === 1) {
      sourceOfLoad.set(load.id, reached[0]!);
      continue;
    }
    // Ein Wechselrichter / eine Powerstation ohne Landstrom-Einspeisung ist der Normalfall —
    // das ist kein Konflikt, sondern „kein Netzeingang".
    if (load.type !== 'inverter' && load.type !== 'powerstation') {
      sourceOfLoad.set(load.id, null);
      conflicts.push({
        kind: 'no-source',
        loadId: load.id,
        sourceIds: [],
        message: `„${load.label}" ist mit keiner 230-V-Quelle verbunden.`,
      });
    }
  }

  const circuits: AcCircuit[] = sources
    .map((source) => {
      const members = circuitMembers.get(source.id);
      return {
        id: `ac:${source.id}`,
        sourceId: source.id,
        distributionIds: [...(members?.distribution ?? [])].sort(compareIds),
        loadIds: [...(members?.loads ?? [])].sort(compareIds),
      };
    })
    .sort((left, right) => compareIds(left.id, right.id));

  conflicts.sort((left, right) => compareIds(left.loadId, right.loadId) || compareIds(left.kind, right.kind));

  return {
    model: { sources, loads, circuits, conflicts, sourceOfLoad },
    transferSwitchTerminalSources,
  };
}

/**
 * Baut das AC-Modell eines Plans.
 *
 * Deterministisch: Knoten und Kanten werden vor jeder Traversierung nach ID
 * sortiert; alle Ergebnislisten sind sortiert.
 */
export function buildAcSystem(nodes: readonly Node[], edges: readonly Edge[]): AcSystemModel {
  return analyzeAcSystem(nodes, edges).model;
}

/**
 * Vorberechneter AC-Kontext für wiederholte Landstrom-Abfragen (`isShoreOnlyConsumer230v`)
 * über alle `consumer230v`-Knoten eines Plans.
 */
export interface ShoreOnlyAcContext {
  model: AcSystemModel;
  transferSwitchInputs: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
}

function toSortedTransferSwitchInputs(
  transferSwitchTerminalSources: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>
): ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> {
  const result = new Map<string, ReadonlyMap<string, readonly string[]>>();
  const sortedAtsIds = [...transferSwitchTerminalSources.keys()].sort(compareIds);
  for (const atsId of sortedAtsIds) {
    const byTerminal = transferSwitchTerminalSources.get(atsId)!;
    const sortedTerminals = new Map<string, readonly string[]>();
    for (const terminal of [...byTerminal.keys()].sort(compareIds)) {
      sortedTerminals.set(terminal, [...byTerminal.get(terminal)!].sort(compareIds));
    }
    result.set(atsId, sortedTerminals);
  }
  return result;
}

/**
 * Erzeugt einen wiederverwendbaren AC-Kontext für `isShoreOnlyConsumer230v`.
 * Wird ein vorhandenes `AcSystemModel` übergeben (z. B. `context.graph.ac`),
 * wird nur bei vorhandenen verriegelten Netzvorrangschaltungen (`transfer-switch`)
 * die Eingangs-Zuordnung ermittelt.
 */
export function createShoreOnlyAcContext(
  nodes: readonly Node[],
  edges: readonly Edge[],
  precomputedModel?: AcSystemModel
): ShoreOnlyAcContext {
  if (precomputedModel) {
    const hasTransferSwitch = precomputedModel.sources.some((source) => source.kind === 'transfer-switch');
    return {
      model: precomputedModel,
      transferSwitchInputs: hasTransferSwitch ? getTransferSwitchInputSources(nodes, edges) : new Map(),
    };
  }
  const { model, transferSwitchTerminalSources } = analyzeAcSystem(nodes, edges);
  return {
    model,
    transferSwitchInputs: toSortedTransferSwitchInputs(transferSwitchTerminalSources),
  };
}

function isSourceExclusivelyShore(
  sourceId: string,
  sourceById: ReadonlyMap<string, AcSource>,
  transferSwitchInputs: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>,
  visited: ReadonlySet<string>
): boolean {
  const source = sourceById.get(sourceId);
  if (!source) return false;
  if (source.kind === 'shore') return true;
  if (source.kind === 'inverter') return false;
  if (visited.has(sourceId)) return false;

  const byTerminal = transferSwitchInputs.get(sourceId);
  if (!byTerminal) return false;

  const upstreamIds = new Set<string>();
  for (const sourcesOnTerminal of byTerminal.values()) {
    for (const upstreamId of sourcesOnTerminal) {
      if (upstreamId !== sourceId) {
        upstreamIds.add(upstreamId);
      }
    }
  }
  if (upstreamIds.size === 0) return false;

  const nextVisited = new Set(visited);
  nextVisited.add(sourceId);
  for (const upstreamId of [...upstreamIds].sort(compareIds)) {
    if (!isSourceExclusivelyShore(upstreamId, sourceById, transferSwitchInputs, nextVisited)) {
      return false;
    }
  }
  return true;
}

/**
 * Prüft deterministisch, ob ein `consumer230v`-Knoten ausschließlich über
 * Landstrom (`shorePower`) gespeist wird — ohne Pfad von einem Wechselrichter
 * (`inverter`) oder einer Powerstation (`powerstation`).
 *
 * Konservativ (Regel M): Mehrdeutige, doppelt gespeiste, nicht zuordenbare
 * oder über einen Wechselrichter bzw. eine ATS mit Wechselrichter-Eingang
 * gespeiste 230-V-Verbraucher liefern `false` und verbleiben im DC-Batteriebedarf.
 */
export function isShoreOnlyConsumer230v(
  loadId: string,
  nodes: readonly Node[],
  edges: readonly Edge[] = [],
  acContext?: ShoreOnlyAcContext
): boolean {
  const node = nodes.find((entry) => entry.id === loadId);
  if (!node || node.type !== 'consumer230v') return false;

  const ctx = acContext ?? createShoreOnlyAcContext(nodes, edges);
  const resolvedSourceId = resolveAcSourceForLoad(loadId, ctx.model);
  if (!resolvedSourceId) return false;

  const sourceById = new Map(ctx.model.sources.map((source) => [source.id, source]));

  // Physischer Pfad von einem Wechselrichter, einer Powerstation oder einer
  // nicht rein landstromgespeisten ATS darf nicht durch eine logische `acSourceId`
  // auf `shorePower` maskiert werden.
  for (const circuit of ctx.model.circuits) {
    if (!circuit.loadIds.includes(loadId)) continue;
    if (!isSourceExclusivelyShore(circuit.sourceId, sourceById, ctx.transferSwitchInputs, new Set())) {
      return false;
    }
  }

  return isSourceExclusivelyShore(resolvedSourceId, sourceById, ctx.transferSwitchInputs, new Set());
}

/**
 * Liefert für jede verriegelte Netzvorrangschaltung (ATS) die speisenden
 * AC-Quellen je Ziel-Klemmenbucket (`ac_shore_in`, `ac_inv_in` oder `__unknown__`).
 */
export function getTransferSwitchInputSources(
  nodes: readonly Node[],
  edges: readonly Edge[]
): ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> {
  const { transferSwitchTerminalSources } = analyzeAcSystem(nodes, edges);
  return toSortedTransferSwitchInputs(transferSwitchTerminalSources);
}

/**
 * Quelle eines Verbrauchers — die EINE Zuordnungsfrage für AutoWire.
 *
 * `undefined` heißt ausdrücklich „nicht entschieden": AutoWire verdrahtet
 * dann NICHT (statt die erste Quelle zu nehmen) und meldet den Konflikt.
 */
export function resolveAcSourceForLoad(loadId: string, model: AcSystemModel): string | undefined {
  const assigned = model.sourceOfLoad.get(loadId);
  if (assigned) return assigned;
  // Ein echter Zuordnungskonflikt (zwei Quellen, unbekannter Verweis) bleibt
  // unentschieden. „Noch nicht verdrahtet" ist dagegen KEIN Konflikt: Bei
  // genau einer Quelle im Plan ist die Zuordnung eindeutig und keine Annahme.
  const blocking = model.conflicts.some(
    (conflict) => conflict.loadId === loadId && conflict.kind !== 'no-source'
  );
  if (blocking) return undefined;
  return model.sources.length === 1 ? model.sources[0]!.id : undefined;
}

/**
 * Findet alle 230-V-Verbraucher, nicht verriegelten Verteilerknoten oder
 * direkt gekoppelten AC-Quellen, die von zwei oder mehr nicht verriegelten
 * 230-V-Quellen gespeist werden (Rückspeisungs-/Paralleleinspeisungsgefahr).
 *
 * Eine verriegelte Netzvorrangschaltung (`transferSwitch` mit `interlocked === true`)
 * trennt ihre Eingänge vom Ausgangskreis und wird nicht als Konfliktknoten gemeldet.
 */
export function findAcBackfeedFindings(nodes: readonly Node[], edges: readonly Edge[]): AcBackfeedFinding[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const { model, transferSwitchTerminalSources } = analyzeAcSystem(nodes, edges);
  const changeoverBoundaryIds = new Set<string>();
  for (const node of nodes) {
    if (isInterlockedTransferSwitch(node) || isCombiTransferInverter(node)) {
      changeoverBoundaryIds.add(node.id);
    }
  }

  const loadSources = new Map<string, Set<string>>();
  const distributionSources = new Map<string, Set<string>>();
  const directSourceFeed = new Map<string, Set<string>>();

  for (const circuit of model.circuits) {
    for (const loadId of circuit.loadIds) {
      const set = loadSources.get(loadId) ?? new Set<string>();
      set.add(circuit.sourceId);
      loadSources.set(loadId, set);
    }
    for (const distId of circuit.distributionIds) {
      if (changeoverBoundaryIds.has(distId)) continue;
      const distNode = byId.get(distId);
      if (distNode?.type === 'shorePower') {
        const set = directSourceFeed.get(distId) ?? new Set<string>();
        set.add(distId);
        set.add(circuit.sourceId);
        directSourceFeed.set(distId, set);
        continue;
      }
      const set = distributionSources.get(distId) ?? new Set<string>();
      set.add(circuit.sourceId);
      distributionSources.set(distId, set);
    }
  }

  // Direkte AC-Quelle ↔ AC-Quelle Kopplung (zwei `emit`-Endpunkte direkt verbunden).
  const sortedEdges = [...edges].sort((left, right) => compareIds(left.id, right.id));
  for (const edge of sortedEdges) {
    if (!isAcConnection(edge, byId)) continue;
    const sourceRole = acEndpointRole(byId.get(edge.source)?.type, edge.sourceHandle, 'source');
    const targetRole = acEndpointRole(byId.get(edge.target)?.type, edge.targetHandle, 'target');
    if (sourceRole === 'emit' && targetRole === 'emit' && edge.source !== edge.target) {
      const set = directSourceFeed.get(edge.target) ?? new Set<string>();
      set.add(edge.source);
      set.add(edge.target);
      directSourceFeed.set(edge.target, set);
    }
  }

  const findingsByNode = new Map<string, AcBackfeedFinding>();
  const record = (nodeId: string, kind: AcBackfeedFinding['kind'], sources: ReadonlySet<string>): void => {
    if (sources.size < 2) return;
    const existing = findingsByNode.get(nodeId);
    const mergedSources = new Set<string>(existing?.sourceIds ?? []);
    for (const id of sources) mergedSources.add(id);
    const node = byId.get(nodeId);
    findingsByNode.set(nodeId, {
      nodeId,
      nodeLabel: node ? labelOfNode(node) : nodeId,
      kind: existing?.kind ?? kind,
      sourceIds: [...mergedSources].sort(compareIds),
    });
  };

  for (const [loadId, sources] of loadSources.entries()) {
    record(loadId, 'load', sources);
  }
  for (const [distId, sources] of distributionSources.entries()) {
    record(distId, 'distribution', sources);
  }
  // Verriegelte ATS: getrennte Eingänge (`ac_shore_in`, `ac_inv_in`) sind erlaubt,
  // aber ≥ 2 verschiedene Quellen auf derselben Eingangsklemme (oder im
  // gemeinsamen Fail-Closed-Bucket für fehlende/unbekannte Handles) sind ein
  // Kurzschluss-/Rückspeisefehler.
  for (const atsId of [...transferSwitchTerminalSources.keys()].sort(compareIds)) {
    const byTerminal = transferSwitchTerminalSources.get(atsId)!;
    for (const terminal of [...byTerminal.keys()].sort(compareIds)) {
      record(atsId, 'distribution', byTerminal.get(terminal)!);
    }
  }
  for (const [sourceNodeId, sources] of directSourceFeed.entries()) {
    record(sourceNodeId, 'source', sources);
  }

  return [...findingsByNode.values()].sort((left, right) => compareIds(left.nodeId, right.nodeId));
}
