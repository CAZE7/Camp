/**
 * lib/verify/topology.ts — PASS 1 (Syntax/Connectivity) und PASS 2
 * (Domänen-, Polaritäts- und Topologie-Invarianten).
 *
 * Kernidee: Die elektrische Analyse läuft auf einem **Port-Graphen** — nicht
 * auf dem Knoten-Graphen. Ein Knoten ist ein Bauteil mit mehreren Anschlüssen,
 * und die entscheidende Frage lautet: „Welche Anschlüsse sind INNERHALB des
 * Bauteils verbunden?“ Genau das trennt einen Kurzschluss von einem
 * Betriebsstrom:
 *
 *   - `PASSIVE` (Sammelschiene, Leerrohr): verbindet gleiche Polaritäten
 *     (Durchführung) — kein Übergang Plus↔Minus.
 *   - `PROTECTION` / `MEASUREMENT` (Sicherungsknoten, Shunt): ebenfalls
 *     Durchführung derselben Polarität.
 *   - `LOAD` / `CONVERTER`: Übergang Plus↔Minus **ist** der Verbraucher — wer
 *     ihn durchquert, hat eine definierte Last im Pfad und damit KEINEN
 *     Kurzschluss.
 *   - `SOURCE` (Batterie): verbindet ihre Pole — das ist die Gefahrenquelle;
 *     sie wird nie durchquert, sondern nur verlassen.
 *
 * Damit ist `TOPO-001` entscheidbar: Ein Kurzschlusspfad existiert genau dann,
 * wenn ein Pfad vom Pluspol einer Quelle zum Minuspol/Bezugspunkt führt, der
 * ausschließlich Leitungen und Durchführungen benutzt. Der Pfad ist das
 * Gegenbeispiel im Audit-Event — nicht ein „irgendwo stimmt etwas nicht“.
 */

import { canConnectBatteriesInSeries } from '../autoWire/primitives';
import { auditEvent, checkFromEvents, checkOrNotApplicable, passedCheck } from './events';
import { behaviorOf, cablesAt, labelOfNode, otherPort, SOLAR_PANEL_NODE_TYPES } from './graph';
import type {
  AuditEvent,
  CableModel,
  CheckResult,
  ComponentBehavior,
  ConductionGraph,
  Polarity,
  PortKey,
  PortRef,
} from './types';

// ============================================================================
// 0. HILFSSTRUKTUREN
// ============================================================================

/** Kante im Port-Graphen: Leitung (Kabel), bauteilinterne Durchführung oder Fahrzeug-Chassis. */
interface PortEdge {
  to: PortKey;
  kind: 'cable' | 'series' | 'chassis';
  cableId: string | null;
}

/** Port-Graph über allen elektrischen Leitungen (nicht Wasser). */
export interface PortGraph {
  ports: ReadonlyMap<PortKey, PortRef>;
  adjacency: ReadonlyMap<PortKey, readonly PortEdge[]>;
}

/** Durchführungspolarität: `none`-Handles (Leerrohr) werden gemeinsam geführt. */
function walkPolarity(port: PortRef): string {
  if (port.polarity === 'neutral' || port.polarity === 'protective-earth') return 'negative';
  if (port.polarity === 'line') return 'positive';
  return port.polarity;
}

/**
 * Baut den Port-Graphen.
 *
 * Interne Durchführungen entstehen nur für Verhaltensklassen, die elektrisch
 * wirklich durchverbinden. Für alles andere bleibt das Bauteil im Graphen eine
 * „Sackgasse“ — der Walk endet dort, und genau das ist die Aussage.
 */
export function buildPortGraph(graph: ConductionGraph): PortGraph {
  const ports = new Map<PortKey, PortRef>();
  const adjacency = new Map<PortKey, PortEdge[]>();
  const link = (from: PortKey, edge: PortEdge): void => {
    const list = adjacency.get(from);
    if (list) list.push(edge);
    else adjacency.set(from, [edge]);
  };

  const referenceRepresentatives: PortRef[] = [];

  for (const component of [...graph.components.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId))) {
    const behavior = component.behavior;
    for (const port of component.ports) ports.set(port.key, port);

    if (behavior.kind === 'REFERENCE') {
      const uniquePorts = [...new Map(component.ports.map((port) => [port.key, port])).values()].sort(
        (a, b) => a.key.localeCompare(b.key)
      );
      for (let i = 0; i < uniquePorts.length; i += 1) {
        for (let j = i + 1; j < uniquePorts.length; j += 1) {
          const a = uniquePorts[i];
          const b = uniquePorts[j];
          if (!a || !b) continue;
          link(a.key, { to: b.key, kind: 'series', cableId: null });
          link(b.key, { to: a.key, kind: 'series', cableId: null });
        }
      }
      if (uniquePorts[0]) referenceRepresentatives.push(uniquePorts[0]);
      continue;
    }

    const isDcPassThroughConverter = behavior.kind === 'CONVERTER' && behavior.dcPassThrough === true;
    if (
      behavior.kind !== 'PASSIVE' &&
      behavior.kind !== 'PROTECTION' &&
      behavior.kind !== 'MEASUREMENT' &&
      behavior.kind !== 'TRANSFER_SWITCH' &&
      !isDcPassThroughConverter
    ) {
      continue;
    }
    const isInterlockedTransferSwitch = behavior.kind === 'TRANSFER_SWITCH' && behavior.interlocked === true;
    const groups = new Map<string, Map<PortKey, PortRef>>();
    for (const port of component.ports) {
      if (isDcPassThroughConverter) {
        // Nur DC-Ports (`DC_ELV`, plus/minus) durchverbinden; `ac_in` (`AC_LV`)
        // bleibt galvanisch vollständig isoliert.
        if (port.domain !== 'DC_ELV' || (port.polarity !== 'positive' && port.polarity !== 'negative')) {
          continue;
        }
      }
      const key = walkPolarity(port);
      const group = groups.get(key);
      if (group) group.set(port.key, port);
      else groups.set(key, new Map([[port.key, port]]));
    }
    for (const group of [...groups.values()]) {
      const sorted = [...group.values()].sort((a, b) => a.key.localeCompare(b.key));
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          const a = sorted[i];
          const b = sorted[j];
          if (!a || !b) continue;
          if (isInterlockedTransferSwitch) {
            const pairAllowed =
              a.handleId === b.handleId ||
              (a.handleId === 'ac_shore_in' && b.handleId === 'ac_out') ||
              (a.handleId === 'ac_out' && b.handleId === 'ac_shore_in') ||
              (a.handleId === 'ac_inv_in' && b.handleId === 'ac_out') ||
              (a.handleId === 'ac_out' && b.handleId === 'ac_inv_in');
            if (!pairAllowed) continue;
          }
          link(a.key, { to: b.key, kind: 'series', cableId: null });
          link(b.key, { to: a.key, kind: 'series', cableId: null });
        }
      }
    }
  }

  // Im Fahrzeugkontext bilden alle Massepunkte (REFERENCE) über die leitende
  // Karosserie ein gemeinsames Äquipotential.
  if ((graph.context ?? 'VEHICLE') === 'VEHICLE' && referenceRepresentatives.length > 1) {
    for (let i = 0; i < referenceRepresentatives.length; i += 1) {
      for (let j = i + 1; j < referenceRepresentatives.length; j += 1) {
        const a = referenceRepresentatives[i];
        const b = referenceRepresentatives[j];
        if (!a || !b) continue;
        link(a.key, { to: b.key, kind: 'chassis', cableId: null });
        link(b.key, { to: a.key, kind: 'chassis', cableId: null });
      }
    }
  }

  for (const cable of [...graph.cables].sort((a, b) => a.edgeId.localeCompare(b.edgeId))) {
    ports.set(cable.from.key, cable.from);
    ports.set(cable.to.key, cable.to);
    link(cable.from.key, { to: cable.to.key, kind: 'cable', cableId: cable.edgeId });
    link(cable.to.key, { to: cable.from.key, kind: 'cable', cableId: cable.edgeId });
  }

  for (const edges of adjacency.values()) {
    edges.sort((a, b) => `${a.kind}:${a.to}`.localeCompare(`${b.kind}:${b.to}`));
  }

  return { ports, adjacency };
}

/** BFS-Ergebnis: Ziel-Port und Pfad (Ports + benutzte Leitungen). */
interface WalkResult {
  target: PortKey;
  ports: PortKey[];
  cableIds: string[];
}

/**
 * Breitensuche über den Port-Graphen.
 *
 * @param blocked Ports, die nicht betreten werden dürfen (z. B. Shunt-Terminals).
 * @param isGoal  Zielprädikat.
 * @param onCable optionale Kantenfilterung (z. B. „nur DC-Kanten“).
 */
export function walk(
  graph: PortGraph,
  starts: readonly PortRef[],
  isGoal: (port: PortRef) => boolean,
  options: {
    blocked?: ReadonlySet<PortKey>;
    acceptCable?: (cableId: string | null) => boolean;
    /**
     * Filter für Ports, die als ZWISCHENSCHRITT betreten werden dürfen.
     * Das Ziel wird immer akzeptiert (sonst könnte eine Prüfung nie treffen).
     */
    acceptIntermediate?: (port: PortRef) => boolean;
    maxVisited?: number;
  } = {}
): WalkResult | null {
  const blocked = options.blocked ?? new Set<PortKey>();
  const acceptCable = options.acceptCable ?? ((): boolean => true);
  const acceptIntermediate = options.acceptIntermediate ?? ((): boolean => true);
  const maxVisited = options.maxVisited ?? 10_000;
  const queue: PortKey[] = [];
  const parent = new Map<PortKey, { from: PortKey; cableId: string | null }>();
  const seen = new Set<PortKey>();

  for (const start of [...starts].sort((a, b) => a.key.localeCompare(b.key))) {
    if (blocked.has(start.key) || seen.has(start.key)) continue;
    const startPort = graph.ports.get(start.key) ?? start;
    if (isGoal(startPort)) {
      return { target: start.key, ports: [start.key], cableIds: [] };
    }
    seen.add(start.key);
    queue.push(start.key);
  }

  while (queue.length > 0) {
    const current = queue.shift() as PortKey;
    if (seen.size > maxVisited) break;
    for (const edge of graph.adjacency.get(current) ?? []) {
      if (blocked.has(edge.to) || seen.has(edge.to)) continue;
      if (edge.kind === 'cable' && !acceptCable(edge.cableId)) continue;
      const port = graph.ports.get(edge.to);
      if (!port) continue;
      if (!isGoal(port) && !acceptIntermediate(port)) continue;
      seen.add(edge.to);
      parent.set(edge.to, { from: current, cableId: edge.cableId });
      if (isGoal(port)) {
        const chain: PortKey[] = [edge.to];
        const cables: string[] = [];
        let cursor: PortKey | undefined = edge.to;
        while (cursor !== undefined) {
          const step: { from: PortKey; cableId: string | null } | undefined = parent.get(cursor);
          if (!step) break;
          if (step.cableId !== null) cables.push(step.cableId);
          chain.unshift(step.from);
          cursor = step.from;
        }
        return { target: edge.to, ports: chain, cableIds: cables.reverse() };
      }
      queue.push(edge.to);
    }
  }
  return null;
}

/** Knotenbeschriftungen eines Port-Pfads (für das Gegenbeispiel im Event). */
export function describePath(
  graph: ConductionGraph,
  ports: readonly PortKey[],
  portGraph?: PortGraph
): string[] {
  const labels: string[] = [];
  for (const key of ports) {
    const port = portGraph?.ports.get(key);
    const nodeId = port ? port.nodeId : (key.split('::')[0] ?? key);
    const handle = port?.handleId ?? '?';
    const label = `${labelOfNode(graph, nodeId)} [${handle}]`;
    if (labels[labels.length - 1] !== label) labels.push(label);
  }
  return labels;
}

/** Minuspol-Ports eines Knotens. */
function minusPortsOf(graph: ConductionGraph, nodeId: string): PortRef[] {
  const component = graph.components.get(nodeId);
  if (!component) return [];
  return component.ports.filter((port) => port.polarity === 'negative');
}

/** Ist der Knoten ein Verbraucher (Last oder Wandler)? */
function isConsuming(behavior: ComponentBehavior): boolean {
  return behavior.kind === 'LOAD' || behavior.kind === 'CONVERTER';
}

// ============================================================================
// 1. PASS 1 — SYNTAX & CONNECTIVITY
// ============================================================================

/** SYN-001: Kanten mit fehlendem Endknoten. */
function checkDanglingEndpoints(graph: ConductionGraph): CheckResult {
  const events = [...graph.danglingEdges]
    .sort((a, b) => `${a.edgeId}:${a.missingNodeId}`.localeCompare(`${b.edgeId}:${b.missingNodeId}`))
    .map((entry) =>
      auditEvent({
        ruleId: 'SYN-001-dangling-endpoint',
        entity: { kind: 'edge', id: entry.edgeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Leitung „${entry.edgeId}“ verweist auf den nicht vorhandenen Knoten „${entry.missingNodeId}“. Die Leitung ist damit nicht bewertbar.`,
        autoFixRemedy:
          'Kante löschen oder den fehlenden Knoten wiederherstellen (Import/Altplan prüfen). Ohne Endknoten ist keine Dimensionierung möglich.',
        counterexample: [`${entry.edgeId} → ${entry.missingNodeId} (nicht vorhanden)`],
      })
    );
  return checkFromEvents('SYN-001-dangling-endpoint', events, graph.cables.length + events.length);
}

/** SYN-002: Bauteile ohne Verhaltensklasse. */
function checkUnmodeledComponents(graph: ConductionGraph): CheckResult {
  const seen = new Set<string>();
  const events: AuditEvent[] = [];
  for (const entry of [...graph.unmodeledComponents].sort((a, b) =>
    `${a.nodeId}:${a.edgeId}`.localeCompare(`${b.nodeId}:${b.edgeId}`)
  )) {
    if (seen.has(entry.nodeId)) continue;
    seen.add(entry.nodeId);
    events.push(
      auditEvent({
        ruleId: 'SYN-002-unmodeled-component',
        entity: { kind: 'node', id: entry.nodeId },
        kind: 'UNVERIFIABLE',
        message: `Bauteil „${labelOfNode(graph, entry.nodeId)}“ (Typ „${entry.nodeType}“) hat keine Verhaltensklasse im Verifikationsmodell. Seine Wirkung auf den Stromkreis ist damit unbekannt — die Prüfung dieses Zweigs ist nicht möglich.`,
        autoFixRemedy:
          'Bauteiltyp in die Verhaltensmatrix aufnehmen (lib/verify/graph.ts) oder das Bauteil aus dem elektrischen Kreis entfernen.',
        counterexample: [`Kante ${entry.edgeId} berührt ${entry.nodeId}`],
      })
    );
  }
  return checkFromEvents('SYN-002-unmodeled-component', events, graph.components.size);
}

/** SYN-003: Handles außerhalb der Registry-Deklaration. */
function checkUnknownPorts(graph: ConductionGraph): CheckResult {
  const seen = new Set<string>();
  const events: AuditEvent[] = [];
  for (const entry of [...graph.unknownPorts].sort((a, b) =>
    `${a.nodeId}:${String(a.handleId)}`.localeCompare(`${b.nodeId}:${String(b.handleId)}`)
  )) {
    const key = `${entry.nodeId}:${String(entry.handleId)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(
      auditEvent({
        ruleId: 'SYN-003-unknown-port',
        entity: { kind: 'node', id: entry.nodeId },
        kind: 'UNVERIFIABLE',
        message: `Anschluss „${entry.handleId ?? '(ohne Handle)'}“ am Bauteil „${labelOfNode(graph, entry.nodeId)}“ ist nicht deklariert. Domäne und Polarität dieses Anschlusses sind damit nicht bestimmbar.`,
        autoFixRemedy:
          'Verbindung lösen und an einem deklarierten Anschluss neu ziehen, oder das Handle in der Bauteil-Registry ergänzen.',
        counterexample: [`Kante ${entry.edgeId} @ ${entry.nodeId}/${String(entry.handleId)}`],
      })
    );
  }
  return checkFromEvents('SYN-003-unknown-port', events, graph.components.size);
}

/** SYN-004: Leitungen über Domänengrenzen (DC-Kleinspannung ↔ 230 V AC). */
function checkDomainCrossings(graph: ConductionGraph): CheckResult {
  const events = graph.cables
    .filter((cable) => cable.from.domain !== cable.to.domain)
    .filter((cable) => cable.from.domain !== 'FLUID' && cable.to.domain !== 'FLUID')
    .sort((a, b) => a.edgeId.localeCompare(b.edgeId))
    .map((cable) =>
      auditEvent({
        ruleId: 'SYN-004-domain-crossing',
        entity: { kind: 'edge', id: cable.edgeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Leitung „${cable.edgeId}“ verbindet „${labelOfNode(graph, cable.from.nodeId)}“ (${cable.from.domain}) mit „${labelOfNode(graph, cable.to.nodeId)}“ (${cable.to.domain}). Eine Leitung über Domänengrenzen würde Netzspannung in den Kleinspannungskreis einkoppeln.`,
        autoFixRemedy:
          'Leitung trennen und in der richtigen Domäne neu verdrahten (12-V-Kreis bleibt 12 V, 230-V-Kreis bleibt 230 V); für den Übergang ein Bauteil mit getrennten Ein-/Ausgängen (Wechselrichter, Ladegerät) verwenden.',
        counterexample: [`${cable.from.nodeId} → ${cable.to.nodeId}`],
      })
    );
  return checkFromEvents('SYN-004-domain-crossing', events, graph.cables.length);
}

/** Pass 1 vollständig. */
export function runPass1(graph: ConductionGraph): CheckResult[] {
  return [
    checkDanglingEndpoints(graph),
    checkUnmodeledComponents(graph),
    checkUnknownPorts(graph),
    checkDomainCrossings(graph),
  ];
}

// ============================================================================
// 2. PASS 2 — POLARITÄT, KURZSCHLUSSFREIHEIT, SHUNT, MASSE
// ============================================================================

/**
 * Prüft, ob zwei unterschiedliche Batterieknoten eine zulässige
 * Reihenverbindung innerhalb derselben deklarierten `series`- oder
 * `series-parallel`-Bank bilden dürfen.
 */
function isValidSeriesBatteryPair(graph: ConductionGraph, nodeIdA: string, nodeIdB: string): boolean {
  if (nodeIdA === nodeIdB) return false;
  const nodeA = graph.batteryNodes.get(nodeIdA);
  const nodeB = graph.batteryNodes.get(nodeIdB);
  if (!nodeA || !nodeB) return false;
  if (!canConnectBatteriesInSeries(nodeA, nodeB)) return false;

  const bankIdA = graph.batteryBanks.bankOfBattery.get(nodeIdA);
  const bankIdB = graph.batteryBanks.bankOfBattery.get(nodeIdB);
  if (!bankIdA || bankIdA !== bankIdB) return false;

  const bank = graph.batteryBanks.banks.find((candidate) => candidate.id === bankIdA);
  if (!bank || !bank.declared) return false;
  return bank.topology === 'series' || bank.topology === 'series-parallel';
}

/** DOM-001: Kante Plus↔Minus im DC-Kreis. */
function checkPolarityCross(graph: ConductionGraph): CheckResult {
  const events = graph.cables
    .filter((cable) => cable.from.domain === 'DC_ELV' && cable.to.domain === 'DC_ELV')
    .filter((cable) => {
      const pair = [cable.from.polarity, cable.to.polarity];
      // Serienausnahmen der Domäne: Solar-Module in Reihe sowie Batterien
      // derselben deklarierten `series`- oder `series-parallel`-Bank (plus↔minus).
      const isSeriesSolar =
        cable.carrier === 'solar' &&
        cable.from.nodeId !== cable.to.nodeId &&
        SOLAR_PANEL_NODE_TYPES.includes(cable.from.nodeType) &&
        SOLAR_PANEL_NODE_TYPES.includes(cable.to.nodeType);
      const isSeriesBattery = isValidSeriesBatteryPair(graph, cable.from.nodeId, cable.to.nodeId);
      return !isSeriesSolar && !isSeriesBattery && pair.includes('positive') && pair.includes('negative');
    })
    .sort((a, b) => a.edgeId.localeCompare(b.edgeId))
    .map((cable) =>
      auditEvent({
        ruleId: 'DOM-001-polarity-cross',
        entity: { kind: 'edge', id: cable.edgeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Leitung „${cable.edgeId}“ verbindet Plus mit Minus (${labelOfNode(graph, cable.from.nodeId)} → ${labelOfNode(graph, cable.to.nodeId)}). Das ist ein satter Kurzschluss ohne Verbraucher.`,
        autoFixRemedy:
          'Leitung trennen. Plus und Minus dürfen sich nur über ein Verbraucher-Bauteil treffen — außer bei Solar-Modulen oder einer deklarierten Reihen-/Reihe-Parallel-Batteriebank.',
        counterexample: [`${cable.from.nodeId} (plus) → ${cable.to.nodeId} (minus)`],
      })
    );
  return checkFromEvents('DOM-001-polarity-cross', events, graph.cables.length);
}

/** DOM-002: Kante Plus↔Masse/PE. */
function checkPositiveToReference(graph: ConductionGraph): CheckResult {
  const isSolarPanelNode = (nodeId: string): boolean =>
    SOLAR_PANEL_NODE_TYPES.includes(graph.components.get(nodeId)?.nodeType ?? '');
  const events = graph.cables
    .filter((cable) => {
      const hasPositive = [cable.from.polarity, cable.to.polarity].includes('positive');
      const reachesReference = [cable.from.nodeId, cable.to.nodeId].some(
        (nodeId) => behaviorOf(graph, nodeId).kind === 'REFERENCE'
      );
      const hasMinus = [cable.from.polarity, cable.to.polarity].includes('negative');
      // Solar↔Solar (plus → minus) sowie deklarierte Serien-Batteriebrücken
      // sind LEGALE Reihenverbindungen, kein Pluspol auf Masse. Kanten zu
      // einem REFERENCE-Masseknoten werden niemals ausgenommen.
      const solarSeries =
        !reachesReference &&
        cable.from.nodeId !== cable.to.nodeId &&
        isSolarPanelNode(cable.from.nodeId) &&
        isSolarPanelNode(cable.to.nodeId);
      const batterySeries =
        !reachesReference && isValidSeriesBatteryPair(graph, cable.from.nodeId, cable.to.nodeId);
      return hasPositive && (reachesReference || hasMinus) && !solarSeries && !batterySeries;
    })
    .sort((a, b) => a.edgeId.localeCompare(b.edgeId))
    .map((cable) =>
      auditEvent({
        ruleId: 'DOM-002-positive-to-reference',
        entity: { kind: 'edge', id: cable.edgeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Leitung „${cable.edgeId}“ führt den Pluspol auf Masse/Schutzleiter (${labelOfNode(graph, cable.from.nodeId)} → ${labelOfNode(graph, cable.to.nodeId)}). Der Kurzschlussstrom fließt über Karosserie bzw. PE.`,
        autoFixRemedy:
          'Leitung trennen. Plus nur über das Verbraucher-Bauteil führen; Masse-/PE-Anbindung ausschließlich auf der Minusseite (Massepunkt-Knoten).',
        counterexample: [`${cable.from.nodeId} → ${cable.to.nodeId}`],
      })
    );
  return checkFromEvents('DOM-002-positive-to-reference', events, graph.cables.length);
}

/**
 * Findet gerichtete Reihenverbindungen (Batterie+ → Batterie−) zwischen
 * gültigen Serien-Partnerbatterien über DC_ELV-Leitungen (mit oder ohne
 * Sicherung) sowie beliebig viele Durchführungen (PASSIVE, PROTECTION,
 * MEASUREMENT).
 */
function findSeriesBatteryTargets(
  graph: ConductionGraph,
  portGraph: PortGraph,
  start: PortRef
): Array<{ toNodeId: string; ports: PortKey[] }> {
  const queue: PortKey[] = [start.key];
  const seen = new Set<PortKey>([start.key]);
  const parent = new Map<PortKey, PortKey>();
  const targets = new Map<string, PortKey[]>();

  while (queue.length > 0) {
    const current = queue.shift() as PortKey;
    for (const edge of portGraph.adjacency.get(current) ?? []) {
      if (seen.has(edge.to)) continue;
      if (edge.kind === 'cable') {
        const cable = edge.cableId === null ? null : graph.cableById.get(edge.cableId);
        if (!cable || cable.domain !== 'DC_ELV') continue;
      }
      const port = portGraph.ports.get(edge.to);
      if (!port) continue;
      if (port.polarity === 'negative' && isValidSeriesBatteryPair(graph, start.nodeId, port.nodeId)) {
        if (!targets.has(port.nodeId)) {
          const chain: PortKey[] = [edge.to];
          let cursor: PortKey | undefined = current;
          while (cursor !== undefined) {
            chain.unshift(cursor);
            cursor = parent.get(cursor);
          }
          targets.set(port.nodeId, chain);
        }
        continue;
      }
      const behaviorKind = behaviorOf(graph, port.nodeId).kind;
      if (behaviorKind !== 'PASSIVE' && behaviorKind !== 'PROTECTION' && behaviorKind !== 'MEASUREMENT') {
        continue;
      }
      seen.add(edge.to);
      parent.set(edge.to, current);
      queue.push(edge.to);
    }
  }

  return [...targets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([toNodeId, ports]) => ({ toNodeId, ports }));
}

/**
 * Sammelt gerichtete Batterie-Serienverbindungen (B_low+ → B_high−) über
 * alle Batterieknoten, deterministisch nach Quell- und Zielknoten geordnet.
 */
function collectSeriesBatteryLinks(
  graph: ConductionGraph,
  portGraph: PortGraph,
  sourcePlusPorts: readonly PortRef[]
): Map<string, Map<string, PortKey[]>> {
  const seriesLinks = new Map<string, Map<string, PortKey[]>>();
  for (const start of sourcePlusPorts) {
    if (!graph.batteryNodes.has(start.nodeId)) continue;
    const targets = findSeriesBatteryTargets(graph, portGraph, start);
    if (targets.length === 0) continue;
    let map = seriesLinks.get(start.nodeId);
    if (!map) {
      map = new Map<string, PortKey[]>();
      seriesLinks.set(start.nodeId, map);
    }
    for (const target of targets) {
      if (!map.has(target.toNodeId)) map.set(target.toNodeId, target.ports);
    }
  }
  return seriesLinks;
}

/**
 * Berechnet die Serienstufe (Tier 0 = Bank-Minus, Tier 1 = erster Mittelpunkt
 * usw.) jeder Batterie aus den gerichteten Serienverbindungen. Begrenzt gegen
 * Zyklen, damit geschlossene Schleifen terminieren.
 */
function computeSeriesBatteryTiers(
  seriesLinks: ReadonlyMap<string, ReadonlyMap<string, PortKey[]>>
): Map<string, number> {
  const nodes = new Set<string>();
  const inDegree = new Map<string, number>();

  for (const [fromId, targets] of seriesLinks.entries()) {
    nodes.add(fromId);
    if (!inDegree.has(fromId)) inDegree.set(fromId, 0);
    for (const toId of targets.keys()) {
      nodes.add(toId);
      inDegree.set(toId, (inDegree.get(toId) ?? 0) + 1);
    }
  }

  const tiers = new Map<string, number>();
  const queue: string[] = [...nodes].filter((nodeId) => (inDegree.get(nodeId) ?? 0) === 0).sort();
  for (const rootId of queue) {
    tiers.set(rootId, 0);
  }

  const maxTier = nodes.size;
  let head = 0;
  while (head < queue.length) {
    const current = queue[head] as string;
    head += 1;
    const currentTier = tiers.get(current) ?? 0;
    if (currentTier >= maxTier) continue;
    const nextIds = [...(seriesLinks.get(current)?.keys() ?? [])].sort();
    for (const nextId of nextIds) {
      const candidateTier = currentTier + 1;
      const existing = tiers.get(nextId);
      if (existing === undefined || candidateTier > existing) {
        tiers.set(nextId, candidateTier);
        queue.push(nextId);
      }
    }
  }

  return tiers;
}

/**
 * Erkennt geschlossene Reihenschleifen über Batterieknoten (z. B. B1+ → B2−
 * und B2+ → B1−): ein Kurzschluss über die gesamte Batteriebank.
 */
function findClosedSeriesBatteryLoops(
  seriesLinks: ReadonlyMap<string, ReadonlyMap<string, PortKey[]>>
): Array<{ startNodeId: string; endNodeId: string; ports: PortKey[] }> {
  const loops: Array<{ startNodeId: string; endNodeId: string; ports: PortKey[] }> = [];
  const seenCycles = new Set<string>();
  const batteryIds = [...seriesLinks.keys()].sort();

  for (const rootId of batteryIds) {
    const queue: string[] = [];
    const seen = new Set<string>();
    const parent = new Map<string, { from: string; ports: PortKey[] }>();

    for (const [nextId, ports] of [...(seriesLinks.get(rootId)?.entries() ?? [])].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (seen.has(nextId)) continue;
      seen.add(nextId);
      parent.set(nextId, { from: rootId, ports });
      queue.push(nextId);
    }

    while (queue.length > 0) {
      const current = queue.shift() as string;
      const outgoing = [...(seriesLinks.get(current)?.entries() ?? [])].sort(([a], [b]) =>
        a.localeCompare(b)
      );
      for (const [nextId, closingPorts] of outgoing) {
        if (nextId === rootId) {
          const cycleNodes: string[] = [current];
          const segments: PortKey[][] = [closingPorts];
          let cursor = current;
          while (cursor !== rootId) {
            const step = parent.get(cursor);
            if (!step) break;
            segments.unshift(step.ports);
            cycleNodes.unshift(step.from);
            cursor = step.from;
          }
          const key = [...cycleNodes].sort().join('|');
          if (!seenCycles.has(key)) {
            seenCycles.add(key);
            loops.push({
              startNodeId: rootId,
              endNodeId: current,
              ports: segments.flat(),
            });
          }
          continue;
        }
        if (seen.has(nextId)) continue;
        seen.add(nextId);
        parent.set(nextId, { from: current, ports: closingPorts });
        queue.push(nextId);
      }
    }
  }

  return loops;
}

/**
 * Erkennt leitende Rückwege von einem spannungsführenden Reihen-Mittelpunkt
 * (`B_high::minus`, gespeist von `B_low::plus`) zu einem Massepunkt (`REFERENCE`)
 * oder einem Quellen-Minuspol auf anderem Potentialniveau bzw. außerhalb der Bank.
 *
 * Zulässige Ausgleichsbrücken zwischen Mittelpunkten derselben Serienstufe
 * derselben `series-parallel`-Bank (z. B. B2− ↔ B4− in 2S2P) werden nicht
 * beanstandet, solange sie weder Masse noch eine andere Stufe erreichen.
 */
function findSeriesMidpointShorts(
  graph: ConductionGraph,
  portGraph: PortGraph,
  seriesLinks: ReadonlyMap<string, ReadonlyMap<string, PortKey[]>>
): Array<{ lowNodeId: string; midpointNodeId: string; targetNodeId: string; ports: PortKey[] }> {
  if (seriesLinks.size === 0) return [];

  const batteryTiers = computeSeriesBatteryTiers(seriesLinks);

  const midpointEntries = new Map<string, { lowNodeId: string; seriesPorts: PortKey[] }>();
  for (const lowNodeId of [...seriesLinks.keys()].sort()) {
    const targets = seriesLinks.get(lowNodeId);
    if (!targets) continue;
    for (const [midpointNodeId, seriesPorts] of [...targets.entries()].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (!midpointEntries.has(midpointNodeId)) {
        midpointEntries.set(midpointNodeId, { lowNodeId, seriesPorts });
      }
    }
  }

  const findings: Array<{
    lowNodeId: string;
    midpointNodeId: string;
    targetNodeId: string;
    ports: PortKey[];
  }> = [];
  const seenPairs = new Set<string>();

  for (const midpointNodeId of [...midpointEntries.keys()].sort()) {
    const entry = midpointEntries.get(midpointNodeId);
    if (!entry) continue;
    const midpointMinusPorts = minusPortsOf(graph, midpointNodeId).filter((port) => port.domain === 'DC_ELV');
    if (midpointMinusPorts.length === 0) continue;

    const midpointBankId = graph.batteryBanks.bankOfBattery.get(midpointNodeId);
    const midpointTier = batteryTiers.get(midpointNodeId);

    const isMidpointFaultGoal = (port: PortRef): boolean => {
      const behavior = behaviorOf(graph, port.nodeId);
      if (behavior.kind === 'REFERENCE') return true;
      if (behavior.kind !== 'SOURCE') return false;
      if (port.polarity !== 'negative' || port.domain !== 'DC_ELV') return false;
      if (port.nodeId === midpointNodeId) return false;

      const targetBankId = graph.batteryBanks.bankOfBattery.get(port.nodeId);
      const targetTier = batteryTiers.get(port.nodeId);
      const sameBank = midpointBankId !== undefined && targetBankId === midpointBankId;
      const sameTier =
        sameBank && midpointTier !== undefined && targetTier !== undefined && midpointTier === targetTier;
      return !sameTier;
    };

    const result = walk(portGraph, midpointMinusPorts, isMidpointFaultGoal, {
      acceptCable: (cableId) => {
        if (cableId === null) return true;
        const cable = graph.cableById.get(cableId);
        return cable !== undefined && cable.domain === 'DC_ELV';
      },
      acceptIntermediate: (port) => {
        const behavior = behaviorOf(graph, port.nodeId);
        if (
          behavior.kind === 'PASSIVE' ||
          behavior.kind === 'PROTECTION' ||
          behavior.kind === 'MEASUREMENT'
        ) {
          return true;
        }
        return behavior.kind === 'CONVERTER' && behavior.dcPassThrough === true && port.domain === 'DC_ELV';
      },
    });
    if (!result) continue;

    const targetPort = portGraph.ports.get(result.target);
    const targetNodeId = targetPort ? targetPort.nodeId : (result.target.split('::')[0] ?? result.target);
    const dedupKey = [midpointNodeId, targetNodeId].sort().join('|');
    if (seenPairs.has(dedupKey)) continue;
    seenPairs.add(dedupKey);

    findings.push({
      lowNodeId: entry.lowNodeId,
      midpointNodeId,
      targetNodeId,
      ports: [...entry.seriesPorts, ...result.ports],
    });
  }

  return findings;
}

/**
 * TOPO-001: Kurzschlusspfad ohne Last.
 *
 * Beweisform: Für jede Quelle wird ein Pfad vom Pluspol gesucht, der nur
 * Leitungen und Durchführungen benutzt und am Minuspol einer Quelle oder an
 * einem Bezugspunkt (Masse) endet. Ein solcher Pfad ist ein Gegenbeispiel zur
 * Invariante „kein unbelasteter Plus-Minus-Pfad“.
 */
function checkShortPathWithoutLoad(graph: ConductionGraph, portGraph: PortGraph): CheckResult {
  const sourcePlusPorts: PortRef[] = [];
  let evaluated = 0;
  for (const component of [...graph.components.values()].sort((a, b) => a.nodeId.localeCompare(b.nodeId))) {
    if (component.behavior.kind !== 'SOURCE') continue;
    evaluated += 1;
    for (const port of component.ports) {
      if (port.polarity === 'positive' && port.domain === 'DC_ELV') sourcePlusPorts.push(port);
    }
  }

  const events: AuditEvent[] = [];
  const isSolarPanelNode = (nodeId: string): boolean =>
    SOLAR_PANEL_NODE_TYPES.includes(graph.components.get(nodeId)?.nodeType ?? '');
  const isGoal = (port: PortRef, startNodeId: string): boolean => {
    if (port.polarity !== 'negative') return false;
    // Solar↔Solar in Reihe: Der Minuspol des NÄCHSTEN Panels ist das Ende
    // der legalen Reihenverbindung, nicht der Rückweg eines Kurzschlusses.
    // Nur ein anderer Solar-Knoten wird ausgenommen; derselbe Knoten
    // (Plus direkt auf eigenen Minus) bleibt ein Kurzschluss.
    if (port.nodeId !== startNodeId && isSolarPanelNode(startNodeId) && isSolarPanelNode(port.nodeId)) {
      return false;
    }
    // Deklarierte Batterie-Reihenbrücke: Plus von Batterie A auf Minus einer
    // anderen Batterie B derselben deklarierten Serien-/Reihe-Parallel-Bank.
    // Selbstkurzschluss (A+ → A−) und geschlossene Schleifen bleiben verboten.
    if (isValidSeriesBatteryPair(graph, startNodeId, port.nodeId)) {
      return false;
    }
    const behavior = behaviorOf(graph, port.nodeId);
    if (behavior.kind === 'REFERENCE' || behavior.kind === 'SOURCE') return true;
    // Der Minuspol eines Verbrauchers beendet den Fehlerpfad NICHT als
    // Kurzschluss — dort fließt der Strom durch die Last. Er zählt deshalb
    // nicht als Ziel; der restliche Rückweg läuft über die Minusleiter und
    // wird beim Batteriepol gefunden.
    return false;
  };

  for (const start of sourcePlusPorts) {
    const result = walk(portGraph, [start], (port) => isGoal(port, start.nodeId), {
      // Deklariertes Prädikat (TOPO-001): kein Schutzorgan auf irgendeiner
      // Leitung des Pfades …
      acceptCable: (cableId) => {
        const cable = cableId === null ? null : graph.cableById.get(cableId);
        if (!cable) return cableId === null;
        return cable.domain === 'DC_ELV' && cable.protections.length === 0;
      },
      // … und als Zwischenschritt ausschließlich PASSIVE Bauteile sowie
      // DC-Durchleitungs-Wandler (z. B. EBL) auf der DC-Seite (keine Last,
      // kein normaler Wandler, kein Schutzorgan, keine Messung).
      acceptIntermediate: (port) => {
        const behavior = behaviorOf(graph, port.nodeId);
        if (behavior.kind === 'PASSIVE') return true;
        return behavior.kind === 'CONVERTER' && behavior.dcPassThrough === true && port.domain === 'DC_ELV';
      },
    });
    if (!result) continue;
    const path = describePath(graph, result.ports, portGraph);
    events.push(
      auditEvent({
        ruleId: 'TOPO-001-short-path',
        entity: { kind: 'path', id: `${start.nodeId}${'→'}${result.target}` },
        calculatedValue: null,
        allowedLimit: null,
        message: `Unbelasteter Pfad vom Pluspol „${labelOfNode(graph, start.nodeId)}“ zum Minuspol/Masse: ${path.join(' → ')}. Dieser Pfad enthält weder eine Last noch ein Schutzorgan.`,
        autoFixRemedy:
          'Pfad auftrennen: Die Plusleitung muss über ein Verbraucher-Bauteil geführt werden. Wenn eine Masseverbindung auf der Plusseite entstanden ist, Leitung auf die Minusseite umklemmen. Zusätzlich ein Schutzorgan in diesem Abzweig vorsehen (200-mm-Regel).',
        counterexample: path,
      })
    );
  }

  const seriesLinks = collectSeriesBatteryLinks(graph, portGraph, sourcePlusPorts);

  for (const loop of findClosedSeriesBatteryLoops(seriesLinks)) {
    const path = describePath(graph, loop.ports, portGraph);
    events.push(
      auditEvent({
        ruleId: 'TOPO-001-short-path',
        entity: { kind: 'path', id: `series-loop:${loop.startNodeId}→${loop.endNodeId}` },
        calculatedValue: null,
        allowedLimit: null,
        message: `Geschlossene Batterie-Reihenschleife ohne Last (${path.join(' → ')}). Die Batterien schließen sich gegenseitig kurz.`,
        autoFixRemedy:
          'Schließende Serienbrücke entfernen: Eine Reihenschaltung bleibt an den beiden äußeren Bank-Polen (Gesamt-Plus und Gesamt-Minus) offen und führt nur über Sicherung und Verbraucher zusammen.',
        counterexample: path,
      })
    );
  }

  for (const midpointShort of findSeriesMidpointShorts(graph, portGraph, seriesLinks)) {
    const path = describePath(graph, midpointShort.ports, portGraph);
    events.push(
      auditEvent({
        ruleId: 'TOPO-001-short-path',
        entity: {
          kind: 'path',
          id: `series-midpoint:${midpointShort.midpointNodeId}→${midpointShort.targetNodeId}`,
        },
        calculatedValue: null,
        allowedLimit: null,
        message: `Spannungsführender Reihen-Mittelpunkt der Batteriebank ist mit Masse oder einem niedrigeren Minuspol verbunden (${path.join(' → ')}). Dadurch wird mindestens eine Batterie der Reihenschaltung direkt kurzgeschlossen.`,
        autoFixRemedy:
          'Verbindung vom Reihen-Mittelpunkt zu Masse bzw. Minus-Sammelschiene entfernen: Bei einer Reihenschaltung darf ausschließlich der Gesamt-Minuspol der gesamten Batteriebank an Masse oder die zentrale Minus-Sammelschiene angeschlossen werden.',
        counterexample: path,
      })
    );
  }

  return checkFromEvents('TOPO-001-short-path', events, evaluated);
}

/** Batterieknoten (DC-Quellen) eines Plans, deterministisch sortiert. */
function dcSourceNodeIds(graph: ConductionGraph): string[] {
  return [...graph.components.values()]
    .filter((component) => component.behavior.kind === 'SOURCE' && component.behavior.carrier === 'dc')
    .map((component) => component.nodeId)
    .sort();
}

/** TOPO-002: Direkte Kante Batterie-Minus ↔ Verbraucher. */
function checkShuntDirectBypass(graph: ConductionGraph): CheckResult {
  if (graph.shunts.length === 0) {
    // Kein Shunt im Plan ⇒ die Invariante ist leer erfüllt (kein stiller Pass:
    // die Regel erscheint als »nicht anwendbar« im Report).
    return passedCheck('TOPO-002-shunt-direct-bypass', 0);
  }
  const events: AuditEvent[] = [];
  let evaluated = 0;
  for (const shunt of graph.shunts) {
    // Nur die AUFBAU-Batterie: Das Minus einer Startbatterie läuft
    // fachgerecht direkt auf den Karosserie-Massepunkt und NICHT über den
    // Aufbau-Shunt — ein Booster-Strom auf der Starterseite ist kein
    // Aufbau-Verbrauch. Die Rollenlogik (`role`-Feld, sonst Label) ist
    // dieselbe wie in der App; ohne diese Ausnahme meldete die Regel genau
    // die Starterseite, die die App selbst so verdrahtet (Regel-Limitation
    // dieser Regel: „Startbatterien … sind ausgenommen“).
    const batteryIds = dcSourceNodeIds(graph).filter((nodeId) => {
      const behavior = behaviorOf(graph, nodeId);
      return behavior.kind === 'SOURCE' && behavior.role === 'house-battery';
    });
    for (const batteryId of batteryIds) {
      for (const cable of sortedCablesAt(graph, batteryId)) {
        const batteryPort = cable.from.nodeId === batteryId ? cable.from : cable.to;
        const other = otherPort(cable, batteryId);
        if (batteryPort.polarity !== 'negative') continue;
        evaluated += 1;
        if (other.nodeId === shunt.nodeId) continue;
        if (!isConsuming(behaviorOf(graph, other.nodeId))) continue;
        if (other.polarity !== 'negative') continue;
        events.push(
          auditEvent({
            ruleId: 'TOPO-002-shunt-direct-bypass',
            entity: { kind: 'edge', id: cable.edgeId },
            message: `Der Minuspol der Batterie „${labelOfNode(graph, batteryId)}“ ist direkt mit „${labelOfNode(graph, other.nodeId)}“ verbunden (Leitung „${cable.edgeId}“). Dieser Strom fließt am Messshunt vorbei und wird nie gemessen.`,
            autoFixRemedy:
              'Minusleitung am Shunt vorbei entfernen: Die Leitung von der Batterie-Minusseite zur Last-Messseite (LOAD−) des Shunts führen und die Last dort anschließen.',
            counterexample: [`${batteryId} (minus) → ${other.nodeId} (minus)`],
          })
        );
      }
    }
  }
  return checkFromEvents('TOPO-002-shunt-direct-bypass', events, evaluated);
}

/**
 * TOPO-003: Trennebene der Shunt-Messseite.
 *
 * Formal: Entfernt man alle Ports des Shunts aus dem Konduktionsgraphen, darf
 * kein Minuspol einer (Aufbau-)Batterie mehr einen Verbraucher-Minuspol
 * erreichen. Ein gefundener Pfad ist das Gegenbeispiel.
 */
function checkShuntCut(graph: ConductionGraph, portGraph: PortGraph): CheckResult {
  if (graph.shunts.length === 0) return passedCheck('TOPO-003-shunt-cut', 0);
  const events: AuditEvent[] = [];
  const evaluated = graph.shunts.length;

  for (const shunt of graph.shunts) {
    const blocked = new Set<PortKey>();
    const component = graph.components.get(shunt.nodeId);
    for (const port of component?.ports ?? []) blocked.add(port.key);

    const batteryNodes = [...graph.components.values()]
      .filter(
        (entry) =>
          entry.behavior.kind === 'SOURCE' &&
          entry.behavior.carrier === 'dc' &&
          entry.behavior.role === 'house-battery'
      )
      .map((entry) => entry.nodeId)
      .sort();
    const seek = (port: PortRef): boolean => consumeNodes.has(port.nodeId);

    const consumeNodes = new Set(
      [...graph.components.values()]
        .filter((entry) => isConsuming(entry.behavior))
        .map((entry) => entry.nodeId)
    );

    for (const batteryId of batteryNodes) {
      const starts = minusPortsOf(graph, batteryId);
      if (starts.length === 0) continue;
      const result = walk(portGraph, starts, seek, { blocked });
      if (!result) continue;
      const path = describePath(graph, result.ports, portGraph);
      events.push(
        auditEvent({
          ruleId: 'TOPO-003-shunt-cut',
          entity: { kind: 'path', id: `shunt:${shunt.nodeId}` },
          message: `Der Minusstrom von „${labelOfNode(graph, batteryId)}“ erreicht „${labelOfNode(graph, result.target.split('::')[0] ?? '')}“ ohne die Messseite des Shunts: ${path.join(' → ')}.`,
          autoFixRemedy:
            'Die Minusverbindung an der Last-Messseite (LOAD−) des Shunts zusammenführen: Alle Verbraucher-Minusleitungen an LOAD− anschließen, der Batteriepol bleibt ausschließlich an BAT−.',
          counterexample: path,
        })
      );
      break; // Ein Gegenbeispiel genügt für dieses Verdikt.
    }
  }
  return checkFromEvents('TOPO-003-shunt-cut', events, evaluated);
}

/**
 * TOPO-004: Masseschleife (geschlossener Referenzpfad).
 *
 * Eine Schleife liegt vor, wenn es im Minus-/Masse-System einen Zyklus gibt,
 * der mindestens einen Massepunkt berührt: Zwei Wege zwischen denselben
 * Potentialpunkten führen zu Ausgleichsströmen über Karosserie und PE.
 *
 * Präzisierung gegenüber dem reinen Kabelsgraph (deshalb zwei Zyklenbegriffe):
 *   - Betrachtet werden nur REFERENZLEITER (beide Enden im Minus-/PE-/N-Potential
 *     oder ein Ende an einem Massepunkt). Ein Plus↔Masse-Kabel ist ein
 *     Kurzschluss (DOM-002) und keine Masseschleife.
 *   - Parallel gebündelte Leitungen zwischen DEMSELBEN Knotenpaar gelten als ein
 *     Weg (gleiche Potentialpunkte, keine ausgleichsstromfähige Fläche); erst
 *     zwei unterschiedliche Knotenfolgen bilden eine Schleife.
 */
const VIRTUAL_CHASSIS_NODE_ID = '__virtual_vehicle_chassis__';
const VIRTUAL_CHASSIS_LABEL = 'Fahrzeugkarosserie (Masse)';

function isVehicleChassisActive(graph: ConductionGraph): boolean {
  return (graph.context ?? 'VEHICLE') === 'VEHICLE';
}

function referenceNodeIdsOf(graph: ConductionGraph): string[] {
  return [...graph.components.values()]
    .filter((component) => component.behavior.kind === 'REFERENCE')
    .map((component) => component.nodeId)
    .sort((a, b) => a.localeCompare(b));
}

function labelOfReferenceNode(graph: ConductionGraph, nodeId: string): string {
  if (nodeId === VIRTUAL_CHASSIS_NODE_ID) return VIRTUAL_CHASSIS_LABEL;
  return labelOfNode(graph, nodeId);
}

/**
 * Deterministische Nachbarn im Referenzgraphen (kollabierte Knotenpaare).
 * Im Fahrzeugkontext (`VEHICLE`) verbindet ein einzelner virtueller
 * Karosserie-Knoten alle `REFERENCE`-Knoten sternförmig, ohne einen
 * All-Pairs-Clique-Fehlalarm bei ≥ 3 gültigen Massepunkten zu erzeugen.
 */
function referenceNeighborsOf(
  graph: ConductionGraph,
  nodeId: string,
  referenceNodeIds: readonly string[],
  useChassisHub: boolean
): string[] {
  if (nodeId === VIRTUAL_CHASSIS_NODE_ID) {
    return useChassisHub ? [...referenceNodeIds] : [];
  }
  const neighbors: string[] = [];
  const seen = new Set<string>();
  const cables = [...cablesAt(graph, nodeId)]
    .filter((cable) => isReferenceConductor(graph, cable))
    .sort((a, b) => a.edgeId.localeCompare(b.edgeId));
  for (const cable of cables) {
    const neighbor = cable.from.nodeId === nodeId ? cable.to.nodeId : cable.from.nodeId;
    if (neighbor === nodeId || seen.has(neighbor)) continue;
    seen.add(neighbor);
    neighbors.push(neighbor);
  }
  if (useChassisHub && behaviorOf(graph, nodeId).kind === 'REFERENCE' && !seen.has(VIRTUAL_CHASSIS_NODE_ID)) {
    neighbors.push(VIRTUAL_CHASSIS_NODE_ID);
  }
  return neighbors;
}

function checkGroundLoops(graph: ConductionGraph): CheckResult {
  const referenceNodes = referenceNodeIdsOf(graph);
  if (referenceNodes.length === 0) {
    return passedCheck('TOPO-004-ground-loop', 0);
  }

  const events: AuditEvent[] = [];
  const seen = new Set<string>();
  for (const referenceId of referenceNodes) {
    const cycle = findReferenceLoop(graph, referenceId);
    if (!cycle) continue;
    const key = [...cycle].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const labels = cycle.map((nodeId) => labelOfReferenceNode(graph, nodeId));
    events.push(
      auditEvent({
        ruleId: 'TOPO-004-ground-loop',
        entity: { kind: 'node', id: referenceId },
        message: `Geschlossene Masse-/Minusschleife über „${labelOfNode(graph, referenceId)}“: ${labels.join(' → ')} → zurück zu ${labels[0]}. Zwei Wege zwischen denselben Potentialpunkten führen zu Ausgleichsströmen über Karosserie und Schutzleiter.`,
        autoFixRemedy:
          'Masse als Sternpunkt ausführen: zweiten Massepunkt (oder die doppelte Bondleitung) entfernen, sodass jeder Stromkreis genau eine Masseanbindung hat.',
        counterexample: [...labels, `${labels[0]} (zurück)`],
      })
    );
  }
  return checkFromEvents('TOPO-004-ground-loop', events, referenceNodes.length);
}

/**
 * Zyklus über Referenzleiter, der `startId` berührt — einfache Sicht
 * (parallele Leitungen zwischen demselben Knotenpaar zählen einmal),
 * Rückgabe OHNE wiederholten Startknoten.
 *
 * Verfahren: Für jeden inzidenten Referenz-Nachbarn (inkl. virtuellem
 * Fahrzeugkarosserie-Knoten im `VEHICLE`-Kontext) wird versucht, `startId`
 * über einen ANDEREN Referenzweg wieder zu erreichen. Da Knotenpaare
 * kollabiert werden, ist ein gefundener Weg immer eine echte Knotenfolge ≥ 3.
 * Deterministisch (sortierte Iteration).
 */
export function findReferenceLoop(graph: ConductionGraph, startId: string): string[] | null {
  const referenceNodes = referenceNodeIdsOf(graph);
  const useChassisHub = isVehicleChassisActive(graph) && referenceNodes.length > 1;
  const neighbors = referenceNeighborsOf(graph, startId, referenceNodes, useChassisHub);
  const pairs = new Set<string>();
  for (const neighbor of neighbors) {
    if (neighbor === startId) continue;
    const pairKey = [startId, neighbor].sort().join('|');
    if (pairs.has(pairKey)) continue; // Bündel zwischen denselben Punkten = ein Weg
    pairs.add(pairKey);
    const path = findReferencePath(graph, neighbor, startId, pairKey, referenceNodes, useChassisHub);
    if (path) return path;
  }
  return null;
}

/** Ist die Leitung ein Referenzleiter (Minus/PE/N oder an einem Massepunkt, nie Plus/L)? */
const REFERENCE_POLARITIES = new Set<Polarity>(['negative', 'protective-earth', 'neutral']);

function isReferenceConductor(graph: ConductionGraph, cable: CableModel): boolean {
  if (
    cable.from.polarity === 'positive' ||
    cable.to.polarity === 'positive' ||
    cable.from.polarity === 'line' ||
    cable.to.polarity === 'line'
  ) {
    return false;
  }
  if (REFERENCE_POLARITIES.has(cable.from.polarity) && REFERENCE_POLARITIES.has(cable.to.polarity)) {
    return true;
  }
  return (
    behaviorOf(graph, cable.from.nodeId).kind === 'REFERENCE' ||
    behaviorOf(graph, cable.to.nodeId).kind === 'REFERENCE'
  );
}

/**
 * BFS über Referenzleiter (und im `VEHICLE`-Kontext über den virtuellen
 * Karosserie-Knoten) von `from` nach `to`; das kollabierte Knotenpaar
 * `forbiddenPair` darf nicht erneut benutzt werden.
 */
function findReferencePath(
  graph: ConductionGraph,
  from: string,
  to: string,
  forbiddenPair: string,
  referenceNodes: readonly string[],
  useChassisHub: boolean
): string[] | null {
  const queue: string[] = [from];
  const parent = new Map<string, string>();
  const seen = new Set<string>([from]);
  while (queue.length > 0) {
    const current = queue.shift() as string;
    const neighbors = referenceNeighborsOf(graph, current, referenceNodes, useChassisHub);
    for (const neighbor of neighbors) {
      if (neighbor === current) continue;
      const pairKey = [current, neighbor].sort().join('|');
      if (pairKey === forbiddenPair) continue;
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      parent.set(neighbor, current);
      if (neighbor === to) {
        const chain = [to];
        let cursor = current;
        while (cursor !== undefined && cursor !== from) {
          chain.unshift(cursor);
          cursor = parent.get(cursor) as string;
        }
        // `from` ist der (nicht wiederholte) Anschlusspunkt der Schleife.
        chain.unshift(from);
        return chain;
      }
      queue.push(neighbor);
    }
  }
  return null;
}

/** TOPO-005: Leitung zwischen Fluidik/Dachfläche und Elektrik. */
function checkFluidBridges(graph: ConductionGraph): CheckResult {
  const events = graph.fluidBridges
    .slice()
    .sort((a, b) => a.edgeId.localeCompare(b.edgeId))
    .map((bridge) =>
      auditEvent({
        ruleId: 'TOPO-005-fluid-electrical-bridge',
        entity: { kind: 'edge', id: bridge.edgeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Fluidik-/Flächenknoten „${labelOfNode(graph, bridge.fluidNodeId)}“ ist über die Leitung „${bridge.edgeId}“ mit dem elektrischen Knoten „${labelOfNode(graph, bridge.otherNodeId)}“ verbunden.`,
        autoFixRemedy:
          'Verbindung löschen. Wasser/Gas und elektrische Leiter werden getrennt geführt; eine Leitung zwischen beiden Domänen ist im Modell nicht darstellbar.',
        counterexample: [`${bridge.fluidNodeId} → ${bridge.otherNodeId}`],
      })
    );
  return checkOrNotApplicable(
    'TOPO-005-fluid-electrical-bridge',
    events,
    graph.fluidBridges.length + graph.cables.length
  );
}

/**
 * Sammelt alle erreichbaren positiven DC-Quellenknoten ab `starts` (ohne nach
 * der ersten Quelle abzubrechen). Deterministisch nach Knoten-ID sortiert.
 */
function collectReachablePositiveSources(
  portGraph: PortGraph,
  starts: readonly PortRef[],
  isPositiveSource: (port: PortRef) => boolean,
  acceptCable: (cableId: string | null) => boolean,
  acceptIntermediate: (port: PortRef) => boolean,
  maxVisited = 10_000
): string[] {
  const queue: PortKey[] = [];
  const seen = new Set<PortKey>();
  const sources = new Set<string>();

  for (const start of [...starts].sort((a, b) => a.key.localeCompare(b.key))) {
    if (seen.has(start.key)) continue;
    const startPort = portGraph.ports.get(start.key) ?? start;
    if (isPositiveSource(startPort)) {
      sources.add(startPort.nodeId);
    }
    seen.add(start.key);
    queue.push(start.key);
  }

  while (queue.length > 0) {
    const current = queue.shift() as PortKey;
    if (seen.size > maxVisited) break;
    for (const edge of portGraph.adjacency.get(current) ?? []) {
      if (seen.has(edge.to)) continue;
      if (edge.kind === 'cable' && !acceptCable(edge.cableId)) continue;
      const port = portGraph.ports.get(edge.to);
      if (!port) continue;
      const isSource = isPositiveSource(port);
      if (!isSource && !acceptIntermediate(port)) continue;
      seen.add(edge.to);
      if (isSource) {
        sources.add(port.nodeId);
      }
      queue.push(edge.to);
    }
  }

  return [...sources].sort((a, b) => a.localeCompare(b));
}

/**
 * Löst versorgende DC-Quellenknoten in die zulässige Menge von Rückpfad-Quellen
 * auf: die Quelle selbst sowie alle Geschwisterbatterien derselben deklarierten
 * Batteriebank (`graph.batteryBanks.bankOfBattery`).
 */
function allowedReturnSourcesFor(
  graph: ConductionGraph,
  supplyingSourceIds: readonly string[],
  dcSourceIds: ReadonlySet<string>
): Set<string> {
  const bankById = new Map(graph.batteryBanks.banks.map((bank) => [bank.id, bank]));
  const allowed = new Set<string>();
  for (const sourceId of supplyingSourceIds) {
    allowed.add(sourceId);
    const bankId = graph.batteryBanks.bankOfBattery.get(sourceId);
    if (!bankId) continue;
    const bank = bankById.get(bankId);
    if (!bank || !bank.declared || bank.topology === 'unassigned') continue;
    for (const memberId of bank.batteryIds) {
      if (dcSourceIds.has(memberId)) allowed.add(memberId);
    }
  }
  return allowed;
}

/** Beschreibt die versorgende DC-Quelle bzw. deklarierte Batteriebank für Meldungen. */
function describeSupplyingSources(graph: ConductionGraph, supplyingSourceIds: readonly string[]): string {
  const bankById = new Map(graph.batteryBanks.banks.map((bank) => [bank.id, bank]));
  const entries: string[] = [];
  const seenBanks = new Set<string>();
  for (const sourceId of supplyingSourceIds) {
    const bankId = graph.batteryBanks.bankOfBattery.get(sourceId);
    const bank = bankId ? bankById.get(bankId) : undefined;
    if (bank && bank.declared && bank.topology !== 'unassigned' && bank.batteryIds.length > 1) {
      if (seenBanks.has(bank.id)) continue;
      seenBanks.add(bank.id);
      const memberLabels = bank.batteryIds.map((id) => labelOfNode(graph, id)).join(', ');
      entries.push(`Bank „${bank.id}“ (${memberLabels})`);
    } else {
      entries.push(`„${labelOfNode(graph, sourceId)}“`);
    }
  }
  return entries.join(', ');
}

/**
 * TOPO-006: Geschlossener DC-Rückpfad für positiv versorgte Verbraucher/Wandler
 * mit modelliertem Minusanschluss.
 *
 * Jeder DC-Verbraucher (`LOAD`) oder DC-Wandler (`CONVERTER`), der positiv von
 * einer DC-Quelle (`battery`) erreicht wird UND mindestens eine DC-Minusleitung
 * führt, muss über einen leitenden Rückpfad (Minusleitung, Shunt, Schiene oder
 * Fahrzeugmasse) den Minuspol der versorgenden DC-Quelle (oder einer
 * Geschwisterbatterie derselben deklarierten Batteriebank) erreichen. Zweige
 * ohne eigene Minusleitung folgen dem dokumentierten Einleiter-Modell
 * (`ENGINE_LIMITATIONS`) und werden nicht als Fehler gemeldet; Solar-Panels in
 * Reihe sind `SOURCE`.
 */
function checkDcReturnPath(graph: ConductionGraph, portGraph: PortGraph): CheckResult {
  const dcSourceIds = new Set(dcSourceNodeIds(graph));
  if (dcSourceIds.size === 0) {
    return passedCheck('TOPO-006-dc-return-path', 0);
  }

  const events: AuditEvent[] = [];
  let evaluated = 0;

  const isPositiveSource = (port: PortRef): boolean =>
    dcSourceIds.has(port.nodeId) && port.domain === 'DC_ELV' && port.polarity === 'positive';

  const acceptPositiveCable = (cableId: string | null): boolean => {
    const cable = cableId === null ? null : graph.cableById.get(cableId);
    if (!cable) return cableId === null;
    return (
      cable.domain === 'DC_ELV' && cable.from.polarity === 'positive' && cable.to.polarity === 'positive'
    );
  };
  const isDcPassThroughPort = (port: PortRef): boolean => {
    if (port.domain !== 'DC_ELV') return false;
    const behavior = behaviorOf(graph, port.nodeId);
    return behavior.kind === 'CONVERTER' && behavior.dcPassThrough === true;
  };
  const acceptPositiveIntermediate = (port: PortRef): boolean => {
    if (port.domain !== 'DC_ELV' || port.polarity !== 'positive') return false;
    const kind = behaviorOf(graph, port.nodeId).kind;
    return kind === 'PASSIVE' || kind === 'PROTECTION' || kind === 'MEASUREMENT' || isDcPassThroughPort(port);
  };

  const acceptNegativeCable = (cableId: string | null): boolean => {
    const cable = cableId === null ? null : graph.cableById.get(cableId);
    if (!cable) return cableId === null;
    return (
      cable.domain === 'DC_ELV' &&
      REFERENCE_POLARITIES.has(cable.from.polarity) &&
      REFERENCE_POLARITIES.has(cable.to.polarity)
    );
  };
  const acceptNegativeIntermediate = (port: PortRef): boolean => {
    if (!REFERENCE_POLARITIES.has(port.polarity)) return false;
    const kind = behaviorOf(graph, port.nodeId).kind;
    return (
      kind === 'PASSIVE' ||
      kind === 'PROTECTION' ||
      kind === 'MEASUREMENT' ||
      kind === 'REFERENCE' ||
      isDcPassThroughPort(port)
    );
  };

  const candidates = [...graph.components.values()]
    .filter((component) => isConsuming(component.behavior))
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));

  for (const component of candidates) {
    const plusPorts = component.ports.filter(
      (port) => port.domain === 'DC_ELV' && port.polarity === 'positive'
    );
    if (plusPorts.length === 0) continue;

    const minusPorts = component.ports.filter(
      (port) => port.domain === 'DC_ELV' && port.polarity === 'negative'
    );
    if (minusPorts.length === 0) continue;

    const supplyingSources = collectReachablePositiveSources(
      portGraph,
      plusPorts,
      isPositiveSource,
      acceptPositiveCable,
      acceptPositiveIntermediate
    );
    if (supplyingSources.length === 0) continue;

    evaluated += 1;
    const allowedReturnSources = allowedReturnSourcesFor(graph, supplyingSources, dcSourceIds);
    const isNegativeSource = (port: PortRef): boolean =>
      allowedReturnSources.has(port.nodeId) && port.domain === 'DC_ELV' && port.polarity === 'negative';

    const returnPath = walk(portGraph, minusPorts, isNegativeSource, {
      acceptCable: acceptNegativeCable,
      acceptIntermediate: acceptNegativeIntermediate,
    });
    if (returnPath) continue;

    const label = labelOfNode(graph, component.nodeId);
    const supplyTarget = describeSupplyingSources(graph, supplyingSources);
    events.push(
      auditEvent({
        ruleId: 'TOPO-006-dc-return-path',
        entity: { kind: 'node', id: component.nodeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `DC-Verbraucher „${label}“ ist positiv von ${supplyTarget} versorgt, aber sein Minusanschluss hat keinen geschlossenen Rückpfad zum Minuspol der versorgenden DC-Quelle (${supplyTarget}).`,
        autoFixRemedy:
          'Minusanschluss über die Minussammelschiene bzw. die Lastseite (LOAD−) des Shunts oder die Fahrzeugmasse mit dem Minuspol der versorgenden Batterie bzw. Batteriebank verbinden.',
        counterexample: [`${label} [minus] (kein Rückpfad zu ${supplyTarget})`],
      })
    );
  }

  return checkOrNotApplicable('TOPO-006-dc-return-path', events, evaluated);
}

/**
 * TOPO-007: Aktives internes EBL-Trennrelais parallel zum DC-DC-Ladebooster.
 *
 * Wenn ein Werks-Elektroblock ein aktives internes Trennrelais besitzt und
 * gleichzeitig ein Ladebooster im Plan vorhanden ist, entsteht bei laufendem
 * Motor eine Parallelschleife zwischen Starter- und LiFePO4-Aufbaubatterie
 * (Rückstrom / Überlastung der EBL-Klemmen).
 */
export function checkEblTrennrelaisLoop(graph: ConductionGraph): CheckResult {
  if (graph.electroblocks.length === 0) {
    return passedCheck('TOPO-007-ebl-trennrelais-loop', 0);
  }
  const boosters = [...graph.components.values()]
    .filter((component) => component.nodeType === 'dcdcCharger')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  if (boosters.length === 0) {
    return passedCheck('TOPO-007-ebl-trennrelais-loop', graph.electroblocks.length);
  }

  const events: AuditEvent[] = [];
  for (const ebl of graph.electroblocks) {
    if (!ebl.hasInternalTrennrelais || ebl.trennrelaisDisabled || ebl.trennrelaisMode !== 'active') {
      continue;
    }
    const boosterLabels = boosters.map((b) => labelOfNode(graph, b.nodeId)).join(', ');
    events.push(
      auditEvent({
        ruleId: 'TOPO-007-ebl-trennrelais-loop',
        entity: { kind: 'node', id: ebl.nodeId },
        calculatedValue: null,
        allowedLimit: null,
        message: `Internes Trennrelais im Elektroblock „${labelOfNode(graph, ebl.nodeId)}“ ist aktiv, während ein Ladebooster (${boosterLabels}) vorhanden ist. Das erzeugt eine Trennrelais-Parallelschleife mit Rückstrom zwischen Starter- und Aufbaubatterie.`,
        autoFixRemedy:
          'Internes Trennrelais laut Herstellerhandbuch stilllegen (oder den Ladebooster direkt in die Starter-Zuleitung einschleifen) und den Status im Inspektor auf „Stillgelegt“ bzw. „Eingeschleift“ setzen.',
        counterexample: [
          `${labelOfNode(graph, ebl.nodeId)} (internes Trennrelais aktiv)`,
          ...boosters.map((b) => `${labelOfNode(graph, b.nodeId)} (Ladebooster parallel)`),
        ],
      })
    );
  }
  return checkFromEvents('TOPO-007-ebl-trennrelais-loop', events, graph.electroblocks.length);
}

/**
 * TOPO-008: Konflikt mit internem EBL-Messshunt.
 *
 * Wenn der interne EBL-Shunt genutzt werden soll (`shuntRouting === 'internal'`),
 * aber gleichzeitig ein externer Shunt oder ein direkt an der Batterie hängender
 * Wechselrichter vorhanden ist, entstehen widersprüchliche oder ungemessene
 * Strompfade am Serien-Bedienpanel.
 */
function checkEblInternalShuntConflict(graph: ConductionGraph): CheckResult {
  const eblsWithShunt = graph.electroblocks.filter((ebl) => ebl.hasInternalShunt);
  if (eblsWithShunt.length === 0) {
    return passedCheck('TOPO-008-ebl-internal-shunt-conflict', 0);
  }

  const hasExternalShunt = graph.shunts.length > 0;
  const inverters = [...graph.components.values()]
    .filter((component) => component.nodeType === 'inverter')
    .sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  const events: AuditEvent[] = [];

  for (const ebl of eblsWithShunt) {
    if (ebl.shuntRouting !== 'internal') continue;
    if (hasExternalShunt) {
      events.push(
        auditEvent({
          ruleId: 'TOPO-008-ebl-internal-shunt-conflict',
          entity: { kind: 'node', id: ebl.nodeId },
          calculatedValue: null,
          allowedLimit: null,
          message: `Im Elektroblock „${labelOfNode(graph, ebl.nodeId)}“ ist der interne EBL-Shunt aktiv, obwohl ein externer Batteriemonitor (Shunt) im Plan verbaut ist. Zwei konkurrierende Shunt-Messgrenzen führen zu falschen Ladezustandsanzeigen.`,
          autoFixRemedy:
            'Externen Batteriemonitor als alleinige Messgrenze am Batterie-Minuspol nutzen (EBL-Shunt umgehen) und im EBL-Inspektor „Externer Batteriemonitor“ wählen.',
          counterexample: [
            `${labelOfNode(graph, ebl.nodeId)} (interner Shunt aktiv)`,
            ...graph.shunts.map((s) => `${labelOfNode(graph, s.nodeId)} (externer Shunt)`),
          ],
        })
      );
    } else if (inverters.length > 0) {
      const invLabels = inverters.map((inv) => labelOfNode(graph, inv.nodeId)).join(', ');
      events.push(
        auditEvent({
          ruleId: 'TOPO-008-ebl-internal-shunt-conflict',
          entity: { kind: 'node', id: ebl.nodeId },
          calculatedValue: null,
          allowedLimit: null,
          message: `Der interne Shunt von „${labelOfNode(graph, ebl.nodeId)}“ erfasst den direkt an der Batterie angeschlossenen Wechselrichter (${invLabels}) nicht — der Ladezustand am Serienpanel weicht ab.`,
          autoFixRemedy:
            'Für präzise Ladezustandserfassung aller Verbraucher einen externen Batteriemonitor (Shunt) direkt am Minuspol der Aufbaubatterie einsetzen und im EBL-Inspektor „Externer Batteriemonitor“ wählen.',
          counterexample: [
            `${labelOfNode(graph, ebl.nodeId)} (interner Shunt)`,
            ...inverters.map((inv) => `${labelOfNode(graph, inv.nodeId)} (umgeht EBL-Shunt)`),
          ],
        })
      );
    }
  }
  return checkFromEvents('TOPO-008-ebl-internal-shunt-conflict', events, eblsWithShunt.length);
}

/** Pass 2 vollständig. */
export function runPass2(
  graph: ConductionGraph,
  portGraph: PortGraph = buildPortGraph(graph)
): CheckResult[] {
  return [
    checkPolarityCross(graph),
    checkPositiveToReference(graph),
    checkShortPathWithoutLoad(graph, portGraph),
    checkShuntDirectBypass(graph),
    checkShuntCut(graph, portGraph),
    checkGroundLoops(graph),
    checkFluidBridges(graph),
    checkDcReturnPath(graph, portGraph),
    checkEblTrennrelaisLoop(graph),
    checkEblInternalShuntConflict(graph),
  ];
}

/** Alle Kabel eines Knotens, deterministisch sortiert (Hilfsfunktion). */
export function sortedCablesAt(graph: ConductionGraph, nodeId: string): CableModel[] {
  return [...cablesAt(graph, nodeId)].sort((a, b) => a.edgeId.localeCompare(b.edgeId));
}
