/**
 * lib/verify/pathSearch.ts — Schutzsuche »flussaufwärts« auf dem Port-Graphen.
 *
 * Für die Ampazitäts- und Selektivitätsregeln (AMP-001/002/003/005) muss die
 * Engine wissen: **Welches Schutzorgan liegt zwischen dieser Leitung und der
 * Energiequelle — und in welcher Entfernung?** Genau das liefert diese Datei.
 *
 * Die Suche läuft auf dem Port-Graphen (`topology.ts`) und benutzt damit
 * dieselbe Durchführungsdefinition wie die Kurzschlussprüfung: Ein Verbraucher
 * leitet NICHT intern weiter (sein Plus↔Minus-Übergang ist die Last), ein
 * Schalter/Sicherungsknoten/Sammelschiene schon. Eine Suche über den
 * Knoten-Graphen würde an jeder Last vorbeilaufen und jedes Schutzorgan hinter
 * ihr »finden« — genau der Fehler, den die Port-Sicht ausschließt.
 *
 * Richtungsunabhängige, quellensuchende Traversierung:
 *   - Die Suche startet ungerichtet an beiden Endpunkten (`cable.from.key` und
 *     `cable.to.key`), schließt `cable.edgeId` selbst aus und ignoriert
 *     `chassis`-Kanten.
 *   - Sowohl interne Durchführungen (`series`) als auch andere Leitungen
 *     (`cable`) werden in beide Richtungen begangen, unabhängig von der
 *     visuellen Zeichenrichtung (`port.role === 'source' | 'target'`).
 *   - Der erkundete Teilgraph wird auf Ports und Leitungen beschnitten, die auf
 *     einem Vorwärtspfad zu einer erreichten elektrischen Versorgung liegen
 *     (`SOURCE`-Komponenten sowie `AC_LV`-Ausgangsports von `CONVERTER`-Knoten
 *     bei `AC_LV`-Leitungen). Geschwisterabzweige und nachgelagerte Leitungen
 *     werden dadurch niemals als vorgelagert gemeldet.
 *   - Ist keine Versorgung erreichbar (z. B. isoliertes Sicherung→Last-Paar),
 *     greift ein Fallback, das `PROTECTION`-Knoten am Nicht-`LOAD`-Endpunkt
 *     meldet, ohne in `LOAD`-Knoten einzutauchen.
 *
 * Kein stiller Ersatz: Fehlt eine Kabellänge auf dem Weg, ist `lengthToSourceM`
 * `null` und `lengthUnknown` `true` (die AMP-003-Regel meldet dann UNPROVABLE,
 * statt mit 0 m eine »geschützte« Leitung zu behaupten).
 */

import type { PassContext } from './context';
import { isOvercurrentProtection, type OvercurrentProtectionDevice } from './deviceClasses';
import { behaviorOf, labelOfNode } from './graph';
import type {
  CableModel,
  CircuitComponent,
  ConductionGraph,
  DomainClass,
  PortKey,
  PortRef,
  ProtectionPlacement,
} from './types';
import { buildPortGraph, type PortGraph } from './topology';

/**
 * Ein Schutzorgan MIT Einbauort, das wirklich gegen Überstrom schützt.
 * Der RCD fällt hier bewusst heraus (kein Bemessungsstrom, §433.1 nicht
 * anwendbar) — die Typprüfung macht das unmöglich zu übersehen.
 */
export type OvercurrentPlacement = ProtectionPlacement & { device: OvercurrentProtectionDevice };

/** Ein Schutzorgan auf dem Weg zur Quelle. */
export interface UpstreamDevice {
  placement: ProtectionPlacement;
  /** Kante oder Knoten, in/auf dem das Organ sitzt. */
  hostId: string;
  /** Abstand von der betrachteten Leitung in Richtung Quelle (m); null = unbekannt. */
  distanceFromStartM: number | null;
  label: string;
}

/** Erreichte elektrische Versorgung auf dem Aufwärtspfad (Quelle oder Wandler-Ausgang). */
export interface ReachedSupply {
  nodeId: string;
  /** Abstand von der betrachteten Leitung zur Versorgung (m); null = unbekannt. */
  distanceFromStartM: number | null;
}

/** Ergebnis der Aufwärtssuche. */
export interface UpstreamChain {
  /** Gefundene Schutzorgane, deterministisch sortiert (Nähe zur Leitung zuerst). */
  devices: readonly UpstreamDevice[];
  /**
   * Unmittelbare vorgelagerte FI-Front über alle erreichbaren Versorgungszweige:
   * pro Zweig der jeweils erste angetroffene Knoten- oder Kanten-FI, deterministisch
   * nach Host-Identität sortiert (unabhängig von Kabellängen).
   */
  immediateUpstreamRcdDevices?: readonly UpstreamDevice[];
  /** Erreichte Quellen (Batterie, Landstrom, Solar, …). */
  sourceNodeIds: readonly string[];
  /** Erreichte Versorgungen inkl. Wandler-Ausgänge mit kürzestem Abstand (deterministisch sortiert). */
  reachedSupplies?: readonly ReachedSupply[];
  /**
   * Versorgungen (Quellen oder Wandler-Ausgänge), die auf mindestens einem
   * Aufwärtszweig ohne dazwischenliegenden FI erreicht werden (lexikografisch sortiert).
   */
  unshieldedSupplyNodeIds?: readonly string[];
  /** Weglänge zur ersten erreichten Quelle (m); null, wenn (irgendwo) unbekannt. */
  lengthToSourceM: number | null;
  /** true = auf dem Weg fehlte mindestens eine Kabellänge. */
  lengthUnknown: boolean;
  /** Ports, an denen die Suche endete (Diagnose/Report). */
  reachedPorts: readonly PortKey[];
  /** Endpunkte von `cable`, die auf dem beschnittenen Aufwärtspfad zur Versorgung liegen. */
  upstreamEndpointKeys?: readonly PortKey[];
}

const portSortKey = (port: { key: string }): string => port.key;

type SupplyGoalKind = 'source' | 'converter-ac-output' | 'converter-dc-output';

function supplyGoalKindOf(
  component: CircuitComponent,
  port: PortRef,
  domain: DomainClass
): SupplyGoalKind | null {
  if (component.behavior.kind === 'SOURCE') return 'source';
  if (
    domain === 'AC_LV' &&
    component.behavior.kind === 'CONVERTER' &&
    component.behavior.outputDomain === 'AC_LV' &&
    port.handleId !== 'ac_in' &&
    (port.domain === 'AC_LV' || port.handleId === 'ac_out')
  ) {
    return 'converter-ac-output';
  }
  if (
    domain === 'DC_ELV' &&
    component.behavior.kind === 'CONVERTER' &&
    component.behavior.dcOutputSource === true &&
    (port.handleId === 'dc_out_plus' || port.handleId === 'dc_out_minus')
  ) {
    return 'converter-dc-output';
  }
  return null;
}

/**
 * Domänenspezifischer Versorgungskern-Index für `(PortGraph, ConductionGraph)`:
 *
 * Zerlegt den gültigen ungerichteten Port-Graphen (ohne `chassis` und ungültige
 * Leitungen) per iterativem Tarjan-Algorithmus in zweifach zusammenhängende
 * Blöcke (Block-Cut-Baum) und schält iterativ alle Blattblöcke ohne
 * Versorgungsziel ab.
 *
 * Jeder abgeschälte Port speichert genau eine `peeledBlockId` (`>= 0`), und
 * jeder abgeschälte Block speichert einen `parentBlock`-Zeiger Richtung Kern
 * (`-1`, sobald der Kern oder die Wurzel einer quellfreien Komponente erreicht
 * ist). Pro `upstreamChain`-Aufruf werden ab `seedKeys` nur die Vorfahrenblöcke
 * bis zum Kern freigeschaltet — Geschwisterabzweige und nachgelagerte Last-
 * Teilbäume werden niemals betreten.
 */
interface UpstreamDomainIndex {
  goalKindByPort: ReadonlyMap<PortKey, SupplyGoalKind>;
  peeledBlockByPort: ReadonlyMap<PortKey, number>;
  parentBlockByBlock: Int32Array;
}

const EMPTY_PEELED_BLOCKS: ReadonlyMap<PortKey, number> = new Map<PortKey, number>();
const EMPTY_INT32_ARRAY = new Int32Array(0);

const upstreamDomainIndexCache = new WeakMap<
  PortGraph,
  WeakMap<ConductionGraph, Map<DomainClass, UpstreamDomainIndex>>
>();

function buildUpstreamDomainIndex(
  graph: ConductionGraph,
  portGraph: PortGraph,
  domain: DomainClass
): UpstreamDomainIndex {
  const goalKindByPort = new Map<PortKey, SupplyGoalKind>();
  const portKeys: PortKey[] = [];
  const portIndexByKey = new Map<PortKey, number>();
  const isGoalFlags: number[] = [];

  for (const [portKey, port] of portGraph.ports.entries()) {
    const component = graph.components.get(port.nodeId);
    if (!component) continue;
    const idx = portKeys.length;
    portKeys.push(portKey);
    portIndexByKey.set(portKey, idx);
    const goalKind = supplyGoalKindOf(component, port, domain);
    if (goalKind !== null) {
      goalKindByPort.set(portKey, goalKind);
      isGoalFlags.push(1);
    } else {
      isGoalFlags.push(0);
    }
  }

  const n = portKeys.length;
  if (goalKindByPort.size === 0 || n === 0) {
    return {
      goalKindByPort,
      peeledBlockByPort: EMPTY_PEELED_BLOCKS,
      parentBlockByBlock: EMPTY_INT32_ARRAY,
    };
  }

  // 1. Ungerichtete, einfache Adjazenzliste (ohne `chassis`, ungültige Kabel
  // und Selbstschleifen; Mehrfachkanten werden zu einer Kante zusammengefasst,
  // da sie den Block-Cut-Baum nicht verändern).
  const rawAdj: number[][] = Array.from({ length: n }, () => []);
  for (const [u, portKey] of portKeys.entries()) {
    const edges = portGraph.adjacency.get(portKey);
    if (!edges) continue;
    const rawU = rawAdj[u] as number[];
    for (const edge of edges) {
      if (edge.kind === 'chassis') continue;
      if (edge.kind === 'cable') {
        if (!edge.cableId || !graph.cableById.has(edge.cableId)) continue;
      }
      const v = portIndexByKey.get(edge.to);
      if (v === undefined || v === u) continue;
      rawU.push(v);
      (rawAdj[v] as number[]).push(u);
    }
  }

  const adj: number[][] = Array.from({ length: n }, () => []);
  const dedupStamp = new Int32Array(n);
  for (const [u, neighbors] of rawAdj.entries()) {
    const stamp = u + 1;
    const target = adj[u] as number[];
    for (const v of neighbors) {
      if (dedupStamp[v] !== stamp) {
        dedupStamp[v] = stamp;
        target.push(v);
      }
    }
  }

  // 2. Iterativer Tarjan-Algorithmus für zweifach zusammenhängende Blöcke (O(V + E)).
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const parent = new Int32Array(n).fill(-1);
  const edgeStackU: number[] = [];
  const edgeStackV: number[] = [];
  const blocks: number[][] = [];
  const vertexStamp = new Int32Array(n);
  let currentStamp = 0;
  let timer = 0;

  const stackU: number[] = [];
  const stackIdx: number[] = [];

  for (let root = 0; root < n; root += 1) {
    if (disc[root] !== -1) continue;
    if ((adj[root] as number[]).length === 0) continue;

    disc[root] = timer;
    low[root] = timer;
    timer += 1;
    stackU.push(root);
    stackIdx.push(0);

    while (stackU.length > 0) {
      const top = stackU.length - 1;
      const u = stackU[top] as number;
      const idx = stackIdx[top] as number;
      const neighbors = adj[u] as number[];

      if (idx < neighbors.length) {
        stackIdx[top] = idx + 1;
        const v = neighbors[idx] as number;
        const discV = disc[v] as number;
        const discU = disc[u] as number;
        if (discV === -1) {
          parent[v] = u;
          disc[v] = timer;
          low[v] = timer;
          timer += 1;
          edgeStackU.push(u);
          edgeStackV.push(v);
          stackU.push(v);
          stackIdx.push(0);
        } else if (v !== parent[u] && discV < discU) {
          edgeStackU.push(u);
          edgeStackV.push(v);
          if (discV < (low[u] as number)) {
            low[u] = discV;
          }
        }
      } else {
        stackU.pop();
        stackIdx.pop();
        const p = parent[u] as number;
        if (p !== -1) {
          const lowU = low[u] as number;
          if (lowU < (low[p] as number)) {
            low[p] = lowU;
          }
          if (lowU >= (disc[p] as number)) {
            currentStamp += 1;
            const block: number[] = [];
            while (edgeStackU.length > 0) {
              const eu = edgeStackU.pop() as number;
              const ev = edgeStackV.pop() as number;
              if (vertexStamp[eu] !== currentStamp) {
                vertexStamp[eu] = currentStamp;
                block.push(eu);
              }
              if (vertexStamp[ev] !== currentStamp) {
                vertexStamp[ev] = currentStamp;
                block.push(ev);
              }
              if (eu === p && ev === u) break;
            }
            blocks.push(block);
          }
        }
      }
    }
  }

  const blockCount = blocks.length;
  if (blockCount === 0) {
    return {
      goalKindByPort,
      peeledBlockByPort: EMPTY_PEELED_BLOCKS,
      parentBlockByBlock: EMPTY_INT32_ARRAY,
    };
  }

  // 3. Block-Cut-Baum aufbauen und quellfreie Blattblöcke iterativ abschälen.
  const remainingBlocksOfPort = new Int32Array(n);
  const blocksByPort: number[][] = Array.from({ length: n }, () => []);
  const goalCountByBlock = new Int32Array(blockCount);

  for (const [b, block] of blocks.entries()) {
    let goals = 0;
    for (const u of block) {
      remainingBlocksOfPort[u] = (remainingBlocksOfPort[u] as number) + 1;
      (blocksByPort[u] as number[]).push(b);
      if (isGoalFlags[u] === 1) goals += 1;
    }
    goalCountByBlock[b] = goals;
  }

  const activeCutVerticesInBlock = new Int32Array(blockCount);
  const enqueued = new Uint8Array(blockCount);
  const peelQueue: number[] = [];

  for (const [b, block] of blocks.entries()) {
    let activeCuts = 0;
    for (const u of block) {
      if ((remainingBlocksOfPort[u] as number) >= 2) {
        activeCuts += 1;
      }
    }
    activeCutVerticesInBlock[b] = activeCuts;
    if (activeCuts <= 1) {
      enqueued[b] = 1;
      peelQueue.push(b);
    }
  }

  const peeled = new Uint8Array(blockCount);
  const attachPortByBlock = new Int32Array(blockCount).fill(-1);
  const peeledBlockByPortIdx = new Int32Array(n).fill(-1);

  for (let head = 0; head < peelQueue.length; head += 1) {
    const b = peelQueue[head] as number;
    if (peeled[b] === 1) continue;
    const block = blocks[b] as number[];
    const activeCuts = activeCutVerticesInBlock[b] as number;

    if (activeCuts === 1) {
      let attachPort = -1;
      for (const u of block) {
        if ((remainingBlocksOfPort[u] as number) >= 2) {
          attachPort = u;
          break;
        }
      }
      const allowedGoalCount = isGoalFlags[attachPort] === 1 ? 1 : 0;
      if (goalCountByBlock[b] !== allowedGoalCount) continue;

      peeled[b] = 1;
      attachPortByBlock[b] = attachPort;
      for (const u of block) {
        if (u === attachPort) continue;
        peeledBlockByPortIdx[u] = b;
        remainingBlocksOfPort[u] = 0;
      }

      const nextRem = (remainingBlocksOfPort[attachPort] as number) - 1;
      remainingBlocksOfPort[attachPort] = nextRem;
      if (nextRem === 1) {
        for (const parentB of blocksByPort[attachPort] as number[]) {
          if (peeled[parentB] === 1) continue;
          const nextCuts = (activeCutVerticesInBlock[parentB] as number) - 1;
          activeCutVerticesInBlock[parentB] = nextCuts;
          if (nextCuts <= 1 && enqueued[parentB] === 0) {
            enqueued[parentB] = 1;
            peelQueue.push(parentB);
          }
          break;
        }
      }
    } else if (activeCuts === 0) {
      if (goalCountByBlock[b] !== 0) continue;
      peeled[b] = 1;
      attachPortByBlock[b] = -1;
      for (const u of block) {
        peeledBlockByPortIdx[u] = b;
        remainingBlocksOfPort[u] = 0;
      }
    }
  }

  const parentBlockByBlock = new Int32Array(blockCount).fill(-1);
  for (let b = 0; b < blockCount; b += 1) {
    if (peeled[b] !== 1) continue;
    const attachPort = attachPortByBlock[b] as number;
    if (attachPort !== -1) {
      parentBlockByBlock[b] = peeledBlockByPortIdx[attachPort] as number;
    }
  }

  const peeledBlockByPort = new Map<PortKey, number>();
  for (const [u, portKey] of portKeys.entries()) {
    const blockId = peeledBlockByPortIdx[u] as number;
    if (blockId !== -1) {
      peeledBlockByPort.set(portKey, blockId);
    }
  }

  return {
    goalKindByPort,
    peeledBlockByPort,
    parentBlockByBlock,
  };
}

function getUpstreamDomainIndex(
  graph: ConductionGraph,
  portGraph: PortGraph,
  domain: DomainClass
): UpstreamDomainIndex {
  let byGraph = upstreamDomainIndexCache.get(portGraph);
  if (!byGraph) {
    byGraph = new WeakMap<ConductionGraph, Map<DomainClass, UpstreamDomainIndex>>();
    upstreamDomainIndexCache.set(portGraph, byGraph);
  }
  let byDomain = byGraph.get(graph);
  if (!byDomain) {
    byDomain = new Map<DomainClass, UpstreamDomainIndex>();
    byGraph.set(graph, byDomain);
  }
  let index = byDomain.get(domain);
  if (!index) {
    index = buildUpstreamDomainIndex(graph, portGraph, domain);
    byDomain.set(domain, index);
  }
  return index;
}

function noSupplyGoalFallback(graph: ConductionGraph, cable: CableModel): UpstreamChain {
  const fallbackByNode = new Map<string, UpstreamDevice>();
  for (const endpoint of [cable.from, cable.to]) {
    const component = graph.components.get(endpoint.nodeId);
    if (!component || component.behavior.kind === 'LOAD') continue;
    const entry = nodeProtectionDevice(graph, component, 0);
    if (entry && !fallbackByNode.has(component.nodeId)) {
      fallbackByNode.set(component.nodeId, entry);
    }
  }
  const fallbackDevices = sortUpstreamDevices([...fallbackByNode.values()]);
  return {
    devices: fallbackDevices,
    immediateUpstreamRcdDevices: sortUpstreamDevicesByHost(
      fallbackDevices.filter((entry) => entry.placement.device.type === 'rcd')
    ),
    sourceNodeIds: [],
    reachedSupplies: [],
    unshieldedSupplyNodeIds: [],
    lengthToSourceM: 0,
    lengthUnknown: false,
    reachedPorts: [],
    upstreamEndpointKeys: [],
  };
}

function sortUpstreamDevices(devices: readonly UpstreamDevice[]): UpstreamDevice[] {
  return [...devices].sort((a, b) => {
    const byDistance =
      (a.distanceFromStartM ?? Number.POSITIVE_INFINITY) - (b.distanceFromStartM ?? Number.POSITIVE_INFINITY);
    if (byDistance !== 0) return byDistance;
    return `${a.hostId}:${a.label}`.localeCompare(`${b.hostId}:${b.label}`);
  });
}

function sortUpstreamDevicesByHost(devices: readonly UpstreamDevice[]): UpstreamDevice[] {
  return [...devices].sort((a, b) =>
    `${a.placement.host}:${a.hostId}:${a.label}`.localeCompare(`${b.placement.host}:${b.hostId}:${b.label}`)
  );
}

function nodeProtectionDevice(
  graph: ConductionGraph,
  component: CircuitComponent,
  distanceFromStartM: number | null
): UpstreamDevice | null {
  if (component.behavior.kind !== 'PROTECTION') return null;
  return {
    placement: {
      device: component.behavior.device,
      host: 'node',
      hostId: component.nodeId,
      positionFromSourceM: null,
      assumedAtSource: false,
    },
    hostId: component.nodeId,
    distanceFromStartM,
    label: labelOfNode(graph, component.nodeId),
  };
}

/**
 * Sucht alle Schutzorgane zwischen einer Leitung und der nächsten Quelle.
 *
 * @param graph     Konduktionsgraph (für Kabellängen und Bauteilverhalten).
 * @param portGraph Port-Graph (Durchführungen) — vom Aufrufer einmal gebaut.
 * @param cable     Die betrachtete Leitung.
 */
export function upstreamChain(
  graph: ConductionGraph,
  portGraph: PortGraph,
  cable: CableModel
): UpstreamChain {
  const index = getUpstreamDomainIndex(graph, portGraph, cable.domain);
  if (index.goalKindByPort.size === 0) {
    return noSupplyGoalFallback(graph, cable);
  }

  const rawSeedKeys = [...new Set<PortKey>([cable.from.key, cable.to.key])]
    .filter((key) => {
      const port = portGraph.ports.get(key);
      return Boolean(port && graph.components.has(port.nodeId));
    })
    .sort();
  // Liegt die Leitung unmittelbar an mindestens einer Quelle (`SOURCE`), startet
  // die Aufwärtssuche ausschließlich an diesem Quellen-Endpunkt. Andernfalls
  // liefe die ungerichtete BFS bei parallelen Batteriebänken über Hauptschalter
  // oder Sammelschiene in Geschwister-Batteriezweige zurück und meldete deren
  // Zweigsicherungen fälschlich als vorgelagerte Reihenorgane (AMP-005).
  const directSourceSeedKeys = rawSeedKeys.filter((key) => {
    const port = portGraph.ports.get(key);
    return port ? graph.components.get(port.nodeId)?.behavior.kind === 'SOURCE' : false;
  });
  const seedKeys = directSourceSeedKeys.length > 0 ? directSourceSeedKeys : rawSeedKeys;

  const allowedBlocks = new Set<number>();
  for (const key of seedKeys) {
    let blockId = index.peeledBlockByPort.get(key) ?? -1;
    while (blockId !== -1 && !allowedBlocks.has(blockId)) {
      allowedBlocks.add(blockId);
      blockId = index.parentBlockByBlock[blockId] ?? -1;
    }
  }

  interface ForwardEdge {
    from: PortKey;
    to: PortKey;
    kind: 'series' | 'cable';
    cableId: string | null;
  }

  const seedSet = new Set<PortKey>(seedKeys);
  const hops = new Map<PortKey, number>();
  const goalKindByPort = new Map<PortKey, SupplyGoalKind>();
  const incomingForward = new Map<PortKey, ForwardEdge[]>();
  const queue: PortKey[] = [];

  const addForwardEdge = (edge: ForwardEdge): void => {
    const list = incomingForward.get(edge.to);
    if (list) list.push(edge);
    else incomingForward.set(edge.to, [edge]);
  };

  for (const key of seedKeys) {
    hops.set(key, 0);
    queue.push(key);
  }

  // 1. Ungerichtete Vorwärts-BFS ab beiden Endpunkten (ohne `cable.edgeId`,
  // `chassis` und abgeschälte Geschwister-/Last-Teilbäume).
  for (const currentKey of queue) {
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;
    if (!currentPort || !currentComponent) continue;

    const currentGoal = index.goalKindByPort.get(currentKey) ?? null;
    if (currentGoal !== null) {
      goalKindByPort.set(currentKey, currentGoal);
      // An einer Versorgung endet die Suche — niemals durch eine Quelle in
      // andere Abzweige weiterlaufen.
      continue;
    }

    const currentHop = hops.get(currentKey) ?? 0;
    // Niemals zwei aufeinanderfolgende bauteilinterne `series`-Kanten begehen:
    // reguläre Bauteile sind im Port-Graphen bereits als Clique modelliert (max.
    // 1 `series`-Schritt), und ein verriegelter Umschalter (`TRANSFER_SWITCH` /
    // NVS) darf niemals transitiv über `ac_shore_in → ac_out → ac_inv_in`
    // überbrückt werden.
    const currentCanTakeSeries =
      seedSet.has(currentKey) ||
      (incomingForward.get(currentKey)?.some((edge) => edge.kind === 'cable') ?? false);
    const outgoing = portGraph.adjacency.get(currentKey) ?? [];
    for (const edge of outgoing) {
      if (edge.kind === 'chassis') continue;
      if (edge.kind === 'series' && !currentCanTakeSeries) continue;
      if (edge.kind === 'cable') {
        if (!edge.cableId || edge.cableId === cable.edgeId || !graph.cableById.has(edge.cableId)) continue;
      }
      const nextPeeledBlock = index.peeledBlockByPort.get(edge.to) ?? -1;
      if (nextPeeledBlock !== -1 && !allowedBlocks.has(nextPeeledBlock)) continue;

      const nextPort = portGraph.ports.get(edge.to);
      const nextComponent = nextPort ? graph.components.get(nextPort.nodeId) : undefined;
      if (!nextPort || !nextComponent) continue;

      const nextGoal = index.goalKindByPort.get(edge.to) ?? null;
      const knownHop = hops.get(edge.to);
      if (knownHop === undefined) {
        hops.set(edge.to, currentHop + 1);
        queue.push(edge.to);
        addForwardEdge({ from: currentKey, to: edge.to, kind: edge.kind, cableId: edge.cableId });
      } else if (nextGoal !== null || currentHop < knownHop) {
        addForwardEdge({ from: currentKey, to: edge.to, kind: edge.kind, cableId: edge.cableId });
      }
    }
  }

  // 2. Fallback, wenn keine elektrische Versorgung erreichbar ist (z. B. isoliertes
  // Sicherung→Last-Paar ohne Batterie): melde `PROTECTION`-Knoten am Nicht-`LOAD`-Endpunkt,
  // ohne in `LOAD`-Knoten einzutauchen.
  if (goalKindByPort.size === 0) {
    return noSupplyGoalFallback(graph, cable);
  }

  // 3. Rückwärts-Beschneidung ab allen erreichten Versorgungszielen: behält genau
  // jene Ports und Vorwärtskanten, die auf einem Pfad zu einer Versorgung liegen.
  const keptPorts = new Set<PortKey>();
  const backQueue: PortKey[] = [...goalKindByPort.keys()].sort();
  for (const goalKey of backQueue) keptPorts.add(goalKey);

  for (const targetKey of backQueue) {
    for (const edge of incomingForward.get(targetKey) ?? []) {
      if (!keptPorts.has(edge.from)) {
        keptPorts.add(edge.from);
        backQueue.push(edge.from);
      }
    }
  }

  const keptOutgoing = new Map<PortKey, ForwardEdge[]>();
  for (const targetKey of keptPorts) {
    for (const edge of incomingForward.get(targetKey) ?? []) {
      const list = keptOutgoing.get(edge.from);
      if (list) list.push(edge);
      else keptOutgoing.set(edge.from, [edge]);
    }
  }

  // 4. Strenge topologische Reihenfolge auf dem beschnittenen DAG:
  // Nicht-Ziele nach steigender Hop-Tiefe, Versorgungsziele am Schluss.
  const topoOrder = [...keptPorts].sort((a, b) => {
    const aGoal = goalKindByPort.has(a) ? 1 : 0;
    const bGoal = goalKindByPort.has(b) ? 1 : 0;
    if (aGoal !== bGoal) return aGoal - bGoal;
    const hopDiff = (hops.get(a) ?? 0) - (hops.get(b) ?? 0);
    if (hopDiff !== 0) return hopDiff;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  const minDistM = new Map<PortKey, number>();
  const hasUnknown = new Map<PortKey, boolean>();

  for (const key of seedKeys) {
    if (!keptPorts.has(key)) continue;
    minDistM.set(key, 0);
    hasUnknown.set(key, false);
  }

  const protectionByNodeId = new Map<
    string,
    { component: CircuitComponent; distM: number; unknown: boolean }
  >();
  const cableProtectionByEdgeId = new Map<
    string,
    { traversed: CableModel; distM: number; unknown: boolean }
  >();

  for (const currentKey of topoOrder) {
    const currentDist = minDistM.get(currentKey);
    if (currentDist === undefined) continue;
    const currentUnknown = hasUnknown.get(currentKey) ?? false;
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;

    if (currentComponent?.behavior.kind === 'PROTECTION') {
      const existing = protectionByNodeId.get(currentComponent.nodeId);
      if (!existing || (!currentUnknown && (existing.unknown || currentDist < existing.distM))) {
        protectionByNodeId.set(currentComponent.nodeId, {
          component: currentComponent,
          distM: currentDist,
          unknown: currentUnknown,
        });
      }
    }

    for (const edge of keptOutgoing.get(currentKey) ?? []) {
      let nextDist = currentDist;
      let nextUnknown = currentUnknown;
      if (edge.kind === 'cable' && edge.cableId) {
        const traversed = graph.cableById.get(edge.cableId);
        if (!traversed) continue;
        const step = traversed.lengthM === null ? 0 : traversed.lengthM;
        nextDist = currentDist + step;
        nextUnknown = currentUnknown || traversed.lengthM === null;

        if (traversed.protections.length > 0 && !cableProtectionByEdgeId.has(traversed.edgeId)) {
          cableProtectionByEdgeId.set(traversed.edgeId, {
            traversed,
            distM: nextDist,
            unknown: nextUnknown,
          });
        }
      }

      const prevDist = minDistM.get(edge.to);
      if (prevDist === undefined || nextDist < prevDist) {
        minDistM.set(edge.to, nextDist);
      }
      hasUnknown.set(edge.to, (hasUnknown.get(edge.to) ?? false) || nextUnknown);
    }
  }

  const devices: UpstreamDevice[] = [];
  for (const { component, distM, unknown } of protectionByNodeId.values()) {
    const entry = nodeProtectionDevice(graph, component, unknown ? null : distM);
    if (entry) devices.push(entry);
  }
  for (const { traversed, distM, unknown } of cableProtectionByEdgeId.values()) {
    const label = `${labelOfNode(graph, traversed.from.nodeId)} → ${labelOfNode(graph, traversed.to.nodeId)}`;
    for (const placement of traversed.protections) {
      devices.push({
        placement,
        hostId: traversed.edgeId,
        distanceFromStartM: unknown ? null : distM,
        label,
      });
    }
  }

  const sourceNodeIds = new Set<string>();
  const reachedPorts: PortKey[] = [];
  const supplyDistByNodeId = new Map<string, number>();
  const supplyUnknownByNodeId = new Map<string, boolean>();
  let lengthUnknown = false;

  for (const [goalKey, kind] of goalKindByPort.entries()) {
    const dist = minDistM.get(goalKey);
    const port = portGraph.ports.get(goalKey);
    if (dist === undefined || !port) continue;
    const goalUnknown = hasUnknown.get(goalKey) === true;
    if (goalUnknown) lengthUnknown = true;
    if (kind === 'source') {
      sourceNodeIds.add(port.nodeId);
      reachedPorts.push(goalKey);
    }
    const prevSupplyDist = supplyDistByNodeId.get(port.nodeId);
    if (prevSupplyDist === undefined || dist < prevSupplyDist) {
      supplyDistByNodeId.set(port.nodeId, dist);
    }
    supplyUnknownByNodeId.set(port.nodeId, (supplyUnknownByNodeId.get(port.nodeId) ?? false) || goalUnknown);
  }

  const reachedSupplies: ReachedSupply[] = [...supplyDistByNodeId.entries()]
    .map(([nodeId, dist]) => ({
      nodeId,
      distanceFromStartM: supplyUnknownByNodeId.get(nodeId) ? null : dist,
    }))
    .sort((a, b) => {
      const byDistance =
        (a.distanceFromStartM ?? Number.POSITIVE_INFINITY) -
        (b.distanceFromStartM ?? Number.POSITIVE_INFINITY);
      if (byDistance !== 0) return byDistance;
      return a.nodeId.localeCompare(b.nodeId);
    });

  let lengthToSourceM: number | null = 0;
  if (lengthUnknown) {
    lengthToSourceM = null;
  } else {
    for (const dist of supplyDistByNodeId.values()) {
      lengthToSourceM = Math.max(lengthToSourceM, dist);
    }
  }

  const upstreamEndpointKeys = seedKeys.filter((key) => keptPorts.has(key));

  // 5. Topologische FI-Front auf dem beschnittenen DAG: jeder Zweig stoppt am
  // ersten angetroffenen Knoten- oder Kanten-FI; nur Versorgungen, die ohne FI
  // dazwischen erreichbar sind, landen in `unshieldedSupplyNodeIds`.
  const immediateRcdNodeIds = new Set<string>();
  const immediateRcdCableIds = new Set<string>();
  const unshieldedSupplyNodeIds = new Set<string>();
  const frontierVisited = new Set<PortKey>(upstreamEndpointKeys);
  const frontierQueue: PortKey[] = [...upstreamEndpointKeys];

  for (const currentKey of frontierQueue) {
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;
    if (!currentPort || !currentComponent) continue;

    if (currentComponent.behavior.kind === 'PROTECTION' && currentComponent.behavior.device.type === 'rcd') {
      immediateRcdNodeIds.add(currentComponent.nodeId);
      continue;
    }

    if (goalKindByPort.has(currentKey)) {
      unshieldedSupplyNodeIds.add(currentPort.nodeId);
      continue;
    }

    for (const edge of keptOutgoing.get(currentKey) ?? []) {
      if (edge.kind === 'cable' && edge.cableId) {
        const traversed = graph.cableById.get(edge.cableId);
        if (!traversed) continue;
        if (traversed.protections.some((placement) => placement.device.type === 'rcd')) {
          immediateRcdCableIds.add(traversed.edgeId);
          continue;
        }
      }

      if (!frontierVisited.has(edge.to)) {
        frontierVisited.add(edge.to);
        frontierQueue.push(edge.to);
      }
    }
  }

  const immediateUpstreamRcdDevices = sortUpstreamDevicesByHost(
    devices.filter(
      (entry) =>
        entry.placement.device.type === 'rcd' &&
        ((entry.placement.host === 'node' && immediateRcdNodeIds.has(entry.hostId)) ||
          (entry.placement.host === 'edge-data' && immediateRcdCableIds.has(entry.hostId)))
    )
  );

  return {
    devices: sortUpstreamDevices(devices),
    immediateUpstreamRcdDevices,
    sourceNodeIds: [...sourceNodeIds].sort(),
    reachedSupplies,
    unshieldedSupplyNodeIds: [...unshieldedSupplyNodeIds].sort(),
    lengthToSourceM,
    lengthUnknown,
    reachedPorts: [...reachedPorts].sort(),
    upstreamEndpointKeys,
  };
}

/**
 * Prüft, ob ein dem Aufwärtspfad zugewandter Endpunkt von `cable` den
 * angegebenen Bauteiltyp besitzt (richtungsunabhängig für z. B. `mainSwitch`).
 */
export function isAdjacentUpstreamNodeType(
  graph: ConductionGraph,
  cable: CableModel,
  chain: UpstreamChain,
  nodeType: string
): boolean {
  const upstreamKeys = chain.upstreamEndpointKeys;
  if (upstreamKeys && upstreamKeys.length > 0) {
    return upstreamKeys.some((key) => {
      const endpoint = key === cable.from.key ? cable.from : key === cable.to.key ? cable.to : null;
      return endpoint !== null && graph.components.get(endpoint.nodeId)?.nodeType === nodeType;
    });
  }
  return graph.components.get(cable.from.nodeId)?.nodeType === nodeType;
}

/**
 * Liefert den gemeinsamen Port-Graphen des aktuellen `PassContext` und baut
 * ihn bei Bedarf einmalig lazy auf.
 */
export function portGraphFor(context: PassContext): PortGraph {
  if (!context.portGraph) {
    context.portGraph = buildPortGraph(context.graph);
  }
  return context.portGraph;
}

/**
 * Memoisierte `upstreamChain`-Suche pro `PassContext` und `cable.edgeId`.
 * Der Cache lebt nur für einen unveränderlichen Lauf (`PassContext`).
 */
export function cachedUpstreamChain(context: PassContext, cable: CableModel): UpstreamChain {
  let cache = context.upstreamChainCache;
  if (!cache) {
    cache = new Map<string, UpstreamChain>();
    context.upstreamChainCache = cache;
  }
  const cached = cache.get(cable.edgeId);
  if (cached !== undefined) return cached;
  const chain = upstreamChain(context.graph, portGraphFor(context), cable);
  cache.set(cable.edgeId, chain);
  return chain;
}

/**
 * Schutzorgane, die UNMITTELBAR auf einer Leitung sitzen (Kantendaten oder ein
 * Schutz-Knoten, der die Leitung speist). Ergebnis ist nach Nennstrom
 * aufsteigend sortiert — das erste Organ löst im Fehlerfall zuerst aus.
 */
export function protectionsOnCable(cable: CableModel, chain?: UpstreamChain): OvercurrentPlacement[] {
  const placements = [...cable.protections];
  if (chain) for (const entry of chain.devices) placements.push(entry.placement);
  return placements
    .filter((placement): placement is OvercurrentPlacement => isOvercurrentProtection(placement.device))
    .sort((a, b) => {
      const byRating = a.device.ratedCurrentA - b.device.ratedCurrentA;
      if (byRating !== 0) return byRating;
      return `${a.host}:${a.hostId}`.localeCompare(`${b.host}:${b.hostId}`);
    });
}

/**
 * Das wirksame Überstrom-Schutzorgan EINES Leiterabschnitts (§433.1):
 *
 *   1. Sitzt auf der Leitung selbst ein Organ, schützt DIESES den Abschnitt —
 *      bei mehreren das mit dem kleinsten Nennstrom (es löst zuerst aus).
 *   2. Sonst schützt das NÄCHSTGELEGENE aufwärts gelegene Organ (Knoten in
 *      Reihe) die Leitung bis zum nächsten Organ.
 *
 * Aufwärts gelegene Organe werden NICHT zusätzlich gegen die Belastbarkeit
 * dieser Leitung gerechnet: Sie schützen ihren eigenen Abschnitt (und werden
 * dort geprüft); ein weiteres Organ am Leitungsanfang würde die nachgelagerte
 * Leitung doppelt bewerten und einen Fehlalarm erzeugen.
 */
export function effectiveOvercurrentDevice(
  cable: CableModel,
  chain?: UpstreamChain,
  allowUpstreamCable = false
): OvercurrentPlacement | null {
  const own = protectionsOnCable(cable)
    .filter((placement) => placement.device.ratedCurrentA > 0)
    .sort((a, b) => {
      const byRating = a.device.ratedCurrentA - b.device.ratedCurrentA;
      if (byRating !== 0) return byRating;
      return `${a.host}:${a.hostId}`.localeCompare(`${b.host}:${b.hostId}`);
    });
  const ownFirst = own[0];
  if (ownFirst) return ownFirst;
  if (!chain) return null;
  for (const entry of chain.devices) {
    if (!allowUpstreamCable && entry.placement.host !== 'node') continue;
    const device = entry.placement.device;
    if (!isOvercurrentProtection(device)) continue;
    if (!(device.ratedCurrentA > 0)) continue;
    return { ...entry.placement, device };
  }
  return null;
}

/** Ist der Knoten am Leitungsende eine elektrische Quelle? */
export function isSourceNode(graph: ConductionGraph, nodeId: string): boolean {
  return behaviorOf(graph, nodeId).kind === 'SOURCE';
}

/** Deterministisch sortierte Kantenliste eines Graphen. */
export function sortedCables(graph: ConductionGraph): CableModel[] {
  return [...graph.cables].sort((a, b) => a.edgeId.localeCompare(b.edgeId));
}

/** Deterministisch sortierte Portliste (Hilfsfunktion für Walker). */
export function sortedPorts(ports: Iterable<{ key: string }>): string[] {
  return [...ports].map(portSortKey).sort();
}
