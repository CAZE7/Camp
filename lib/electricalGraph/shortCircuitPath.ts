/**
 * lib/electricalGraph/shortCircuitPath.ts — GEMEINSAMER SCHLEIFENIMPEDANZ-SOLVER
 * FÜR PROSPEKTIVEN DC-KURZSCHLUSSSTROM (I_k) UND BACK-UP-SCHUTZ (IEC 60364-4-43).
 *
 * Warum dieses Modul existiert:
 * Sowohl die Verifikation (`lib/verify/ampacity.ts`, AMP-004) als auch AutoWire
 * (`lib/autoWire/sizing.ts`, `applyFuseTypes`) benötigen dieselbe, konservative
 * Berechnung des prospektiven Kurzschlussstroms `I_k` am konkreten Einbauort
 * einer DC-Sicherung sowie dieselbe Bewertung vorgelagerter Back-up-Sicherungen
 * nach IEC 60364-4-43 / DIN VDE 0100-430 Abschnitt 434.5.1.
 *
 * Physik- und Sicherheitsvertrag:
 *   1. Gesamtschleifenwiderstand am Einbauort:
 *        R_total = R_i,bank
 *                + R_plus,upstream
 *                + R_minus,upstream (über `resolveDcReturnPairs`; Fallback 2·R_plus ohne Minus-Kante)
 *                + R_local(fuseOffset)
 *                + R_contact+fuse (MODEL_ASSUMPTION, nur für durchlaufene vorgelagerte Übergänge)
 *   2. Parallele Pfade zur selben Batteriebank: es gilt immer der Pfad mit der
 *      KLEINSTEN Schleifenimpedanz (konservativ höchstes `I_k`).
 *   3. Regel M (kein stiller Fallback): Fehlt bei einer vorgelagerten oder lokalen
 *      Leitung `length` oder `crossSection`, geht sie konservativ mit `0 Ω` ein,
 *      damit fehlende Daten `I_k` niemals künstlich senken.
 *   4. Back-up-Schutz (IEC 60364-4-43 §434.5.1): Ein vorgelagertes DC-Schutzorgan
 *      qualifiziert sich nur, wenn es:
 *        - spannungsfest ist (`evalVoltageV ≤ maxVoltageV`),
 *        - im Katalog-Nennstrombereich liegt (`isFuseTypeRatedForCurrent`),
 *        - ein belegtes Abschaltvermögen `I_cn,up` besitzt,
 *        - sowohl `I_cn,up ≥ I_k(up)` als auch `I_cn,up ≥ I_k(down)` erfüllt,
 *        - und kein ungeschützter Parallelpfad von der Batteriebank das
 *          vorgelagerte Organ umgeht.
 *
 * Schicht (ADR 0008): reine Domäne, keine Importe aus `lib/verify/`,
 * `components/`, `store/`, `app/` oder `benchmarks/`.
 */

import { ELECTRIC_NODE_TYPES, handlePolarity } from '../domain/connectionPolicy';
import { resolveFusedBusbarPlusSlotForEdge } from '../domain/fusedBusbar';
import type { Edge, Node } from '../domain/graph';
import { edgeDomainOf } from '../domain/handleDomains';
import {
  FUSE_SPECS,
  bankEquivalentRiMilliOhm,
  bankNominalVoltageV,
  breakingCapacityAOf,
  cableLoopResistanceOhm,
  cableSingleConductorResistanceOhm,
  isFuseType,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../shortCircuit';
import { compareIds } from '../sortOrder';
import type { BatteryBankModel } from './batteryBank';
import { resolveDcReturnPairs, type DcReturnPairModel } from './dcReturnPairs';
import {
  DC_ISOLATING_CONVERTER_TYPES,
  resolveDcVoltageIslands,
  type DcVoltageIslandModel,
} from './dcVoltageIslands';

/**
 * Konservative Übergangswiderstand-Pauschale je durchlaufener vorgelagerter
 * Klemm-/Verteilerstelle (Hauptschalter, Sammelschiene, Sicherungshalter, EBL).
 * MODEL_ASSUMPTION: real verschraubte Kabelschuhe/Schalter liegen typisch bei
 * 0,5–2 mΩ pro Übergang; 0,5 mΩ ist ein konservativer unterer Ansatz.
 */
export const UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM = 0.0005;

/**
 * Konservative Kaltwiderstands-Pauschale je in Reihe vorgelagerter DC-Sicherung
 * (Schmelzleiter + Halterung). MODEL_ASSUMPTION.
 */
export const UPSTREAM_FUSE_RESISTANCE_OHM = 0.0005;

const ELECTRIC_TYPE_SET: ReadonlySet<string> = new Set(ELECTRIC_NODE_TYPES);

/** Knotentypen, durch die ein positiver DC-Fehlerstrom weitergeführt wird. */
const POSITIVE_DC_PASSTHROUGH_TYPES: ReadonlySet<string> = new Set([
  'mainSwitch',
  'fuse',
  'busbar',
  'fusedBusbar',
  'electroblock',
]);

/** Ergebnis einer standortbezogenen DC-Kurzschlussstrom-Berechnung. */
export interface DcShortCircuitLocationResult {
  /** Prospektiver Kurzschlussstrom am Einbauort (A). */
  readonly ikA: number;
  /** Gesamter Schleifenwiderstand (Ω). */
  readonly totalResistanceOhm: number;
  /** Ersatz-Innenwiderstand der Batteriebank (Ω). */
  readonly bankRiOhm: number;
  /** Vorgelagerter Plus-Leitungswiderstand (Ω). */
  readonly upstreamPlusResistanceOhm: number;
  /** Vorgelagerter Minus-Rückleiterwiderstand (Ω, oder Plus-Fallback ohne Minus-Kante). */
  readonly upstreamMinusResistanceOhm: number;
  /** Lokaler Schleifenwiderstand bis `fuseOffset` (Ω). */
  readonly localLoopResistanceOhm: number;
  /** Übergangs- und vorgelagerter Sicherungswiderstand (Ω, MODEL_ASSUMPTION). */
  readonly contactAndFuseResistanceOhm: number;
  /** Aufgelöste Nennspannung der Batteriebank (V). */
  readonly bankVoltageV: number;
  /** Vorgelagerte positive DC-Kanten-IDs auf dem minimal-impedanten Pfad (Quelle → Ziel). */
  readonly upstreamEdgeIds: readonly string[];
  /** Vorgelagerte Knoten-IDs auf dem Pfad (inkl. Eintrittsknoten, ohne Batterie). */
  readonly upstreamNodeIds: readonly string[];
  /** Anzahl vorgelagerter Leitungshübe von der Batteriebank bis zum Einbauort. */
  readonly hopCount: number;
  /** ID des Eintrittsknotens am Einbauort (bei Kanten: quellseitiger Endpunkt; bei Knoten: Knoten selbst). */
  readonly supplyNodeId: string | null;
  /** True, wenn mindestens eine vorgelagerte oder lokale Leitung fehlende Länge/Querschnitt hatte. */
  readonly hasMissingUpstreamDimensions: boolean;
}

/** Beschreibt ein qualifiziertes vorgelagertes DC-Schutzorgan für Back-up-Schutz. */
export interface QualifiedUpstreamBackupDevice {
  readonly host: 'edge' | 'node';
  readonly hostId: string;
  readonly label: string;
  readonly ratedCurrentA: number;
  readonly fuseType: FuseType | null;
  readonly breakingCapacityA: number;
  readonly ikAtUpstreamA: number;
}

/** Optionen zum Aufbau eines `DcShortCircuitSolver`. */
export interface DcShortCircuitSolverOptions {
  readonly dcReturnPairs?: DcReturnPairModel;
  readonly dcIslands?: DcVoltageIslandModel;
  readonly batteryBanks?: BatteryBankModel;
  readonly fallbackVoltageV?: number;
}

interface PositiveDcEdgeInfo {
  readonly edge: Edge;
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly plusResistanceOhm: number;
  readonly hasMissingDimensions: boolean;
  readonly hasEdgeFuse: boolean;
}

interface NodeUpstreamPath {
  readonly nodeId: string;
  readonly totalUpstreamOhm: number;
  readonly upstreamPlusOhm: number;
  readonly upstreamMinusOhm: number;
  readonly contactAndFuseOhm: number;
  readonly edgeIds: readonly string[];
  readonly nodeIds: readonly string[];
  readonly hopCount: number;
  readonly hasMissingDimensions: boolean;
}

interface UpstreamFuseCandidate {
  readonly host: 'edge' | 'node';
  readonly hostId: string;
  readonly label: string;
  readonly ratedCurrentA: number;
  readonly fuseType: FuseType | null;
  readonly explicitBreakingA: number | null;
  readonly explicitMaxVoltageV: number | null;
  readonly fuseOffsetM: number | undefined;
  readonly crossSectionMm2: number | undefined;
}

const finitePositive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

function edgeDomainFor(edge: Edge, nodeById: ReadonlyMap<string, Node>): string {
  const stored = (edge.data as { edgeDomain?: unknown } | undefined)?.edgeDomain;
  if (stored === 'DC_12V' || stored === 'AC_230V' || stored === 'Solar') return stored;
  return edgeDomainOf(
    nodeById.get(edge.source)?.type,
    nodeById.get(edge.target)?.type,
    edge.sourceHandle,
    edge.targetHandle
  );
}

function edgeSingleConductorOhm(edge: Edge): { ohm: number; missing: boolean } {
  const data = edge.data as { length?: unknown; crossSection?: unknown } | undefined;
  const lengthM = finitePositive(data?.length);
  const crossSectionMm2 = finitePositive(data?.crossSection);
  if (lengthM === null || crossSectionMm2 === null) {
    return { ohm: 0, missing: true };
  }
  return { ohm: cableSingleConductorResistanceOhm(lengthM, crossSectionMm2), missing: false };
}

function nodeLabelOf(node: Node | undefined, fallbackId: string): string {
  const raw = (node?.data as { label?: unknown } | undefined)?.label;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : fallbackId;
}

function edgeLabelOf(edge: Edge, nodeById: ReadonlyMap<string, Node>): string {
  return `${nodeLabelOf(nodeById.get(edge.source), edge.source)} → ${nodeLabelOf(nodeById.get(edge.target), edge.target)}`;
}

function extractEdgeFuseCandidate(
  edge: Edge,
  nodeById: ReadonlyMap<string, Node>
): UpstreamFuseCandidate | null {
  const data = edge.data as
    | {
        fuseSize?: unknown;
        fuseType?: unknown;
        fuseBreakingCapacity?: unknown;
        fuseMaxVoltageV?: unknown;
        fuseOffset?: unknown;
        crossSection?: unknown;
      }
    | undefined;
  const ratedCurrentA = finitePositive(data?.fuseSize);
  if (ratedCurrentA === null) return null;
  const fuseType = isFuseType(data?.fuseType) ? data.fuseType : null;
  return {
    host: 'edge',
    hostId: edge.id,
    label: edgeLabelOf(edge, nodeById),
    ratedCurrentA,
    fuseType,
    explicitBreakingA: finitePositive(data?.fuseBreakingCapacity),
    explicitMaxVoltageV: finitePositive(data?.fuseMaxVoltageV),
    fuseOffsetM: finitePositive(data?.fuseOffset) ?? undefined,
    crossSectionMm2: finitePositive(data?.crossSection) ?? undefined,
  };
}

function extractNodeFuseCandidate(node: Node): UpstreamFuseCandidate | null {
  if (node.type !== 'fuse') return null;
  const data = node.data as
    | {
        rating?: unknown;
        fuseSize?: unknown;
        fuseType?: unknown;
        fuseBreakingCapacity?: unknown;
        fuseMaxVoltageV?: unknown;
      }
    | undefined;
  const ratedCurrentA = finitePositive(data?.rating) ?? finitePositive(data?.fuseSize);
  if (ratedCurrentA === null) return null;
  const fuseType = isFuseType(data?.fuseType) ? data.fuseType : null;
  return {
    host: 'node',
    hostId: node.id,
    label: nodeLabelOf(node, node.id),
    ratedCurrentA,
    fuseType,
    explicitBreakingA: finitePositive(data?.fuseBreakingCapacity),
    explicitMaxVoltageV: finitePositive(data?.fuseMaxVoltageV),
    fuseOffsetM: undefined,
    crossSectionMm2: undefined,
  };
}

function extractFusedBusbarSlotCandidate(
  edge: Edge,
  nodeById: ReadonlyMap<string, Node>
): UpstreamFuseCandidate | null {
  const sourceNode = nodeById.get(edge.source);
  const targetNode = nodeById.get(edge.target);
  const resolved = resolveFusedBusbarPlusSlotForEdge(edge, sourceNode, targetNode);
  if (!resolved) return null;
  const ratedCurrentA = finitePositive(resolved.slot.rating);
  if (ratedCurrentA === null) return null;
  const fuseType = isFuseType(resolved.slot.fuseType) ? resolved.slot.fuseType : null;
  const edgeData = edge.data as { crossSection?: unknown; fuseOffset?: unknown } | undefined;
  return {
    host: 'node',
    hostId: resolved.node.id,
    label: `${nodeLabelOf(resolved.node, resolved.node.id)} (Slot ${resolved.slot.slot})`,
    ratedCurrentA,
    fuseType,
    explicitBreakingA: finitePositive(resolved.slot.breakingCapacityA),
    explicitMaxVoltageV: finitePositive(resolved.slot.maxVoltageV),
    fuseOffsetM: finitePositive(edgeData?.fuseOffset) ?? undefined,
    crossSectionMm2: finitePositive(edgeData?.crossSection) ?? undefined,
  };
}

/**
 * Gemeinsamer Schleifenimpedanz- und Back-up-Schutz-Solver für einen Plan.
 *
 * Hinweis zu AutoWire (`applyFuseTypes`): Da AutoWire `edge.data.fuseType` in
 * topologischer Reihenfolge auf den Kantenobjekten ergänzt, liest
 * `findQualifiedUpstreamBackup` die Sicherungsmetadaten der vorgelagerten Kanten
 * und Knoten stets live aus den aktuellen Objekten.
 */
export interface DcShortCircuitSolver {
  /** Berechnet `I_k` an einem Knoten-Einbauort (z. B. `fuse`-Knoten oder Sammelschiene). */
  ikAtNodeLocation(nodeId: string, bankId?: string): DcShortCircuitLocationResult | null;
  /** Berechnet `I_k` an einer positiven DC-Kante inkl. lokalem `fuseOffset`. */
  ikAtEdgeLocation(
    edgeId: string,
    fuseOffsetM: number | undefined,
    crossSectionMm2: number | undefined,
    bankId?: string
  ): DcShortCircuitLocationResult | null;
  /**
   * Prüft, ob ein qualifiziertes vorgelagertes DC-Schutzorgan auf demselben
   * Versorgungspfad Back-up-Schutz nach IEC 60364-4-43 §434.5.1 leisten kann.
   */
  findQualifiedUpstreamBackup(params: {
    location: DcShortCircuitLocationResult;
    evalVoltageV: number;
    ikAtDeviceA: number;
    selfHost: 'edge' | 'node';
    selfHostId: string;
    bankId?: string;
  }): QualifiedUpstreamBackupDevice | null;
  /** Topologischer Rang einer DC-Kante ab der versorgenden Batteriebank (für AutoWire-Sortierung). */
  topologicalRankOfEdge(edgeId: string, bankId?: string): { hopCount: number; upstreamResistanceOhm: number };
}

/**
 * Erzeugt einen deterministischen, rein funktionalen DC-Kurzschluss-Solver für
 * einen Plan.
 */
export function createDcShortCircuitSolver(
  nodes: readonly Node[],
  edges: readonly Edge[],
  options: DcShortCircuitSolverOptions = {}
): DcShortCircuitSolver {
  const nodeById = new Map<string, Node>();
  const batteries: Node[] = [];
  for (const node of nodes) {
    nodeById.set(node.id, node);
    if (node.type === 'battery') batteries.push(node);
  }

  const edgeById = new Map<string, Edge>();
  for (const edge of edges) {
    edgeById.set(edge.id, edge);
  }

  const dcReturnPairs = options.dcReturnPairs ?? resolveDcReturnPairs(nodes, edges);
  const dcIslands =
    options.dcIslands ??
    resolveDcVoltageIslands(nodes, edges, {
      batteryBanks: options.batteryBanks,
      fallbackVoltageV: options.fallbackVoltageV,
    });
  const batteryBanks = options.batteryBanks ?? dcIslands.batteryBanks;

  // Positive DC-Kanten und Adjazenzliste aufbauen (ungerichtet, deterministisch sortiert)
  const positiveEdgeById = new Map<string, PositiveDcEdgeInfo>();
  const positiveAdj = new Map<string, PositiveDcEdgeInfo[]>();

  for (const edge of edges) {
    const srcNode = nodeById.get(edge.source);
    const tgtNode = nodeById.get(edge.target);
    if (!srcNode || !tgtNode) continue;
    if (!ELECTRIC_TYPE_SET.has(srcNode.type ?? '') || !ELECTRIC_TYPE_SET.has(tgtNode.type ?? '')) continue;
    if (srcNode.type === 'ground' || tgtNode.type === 'ground') continue;
    if (edgeDomainFor(edge, nodeById) !== 'DC_12V') continue;
    if (handlePolarity(edge.sourceHandle) !== 'plus' || handlePolarity(edge.targetHandle) !== 'plus')
      continue;

    const { ohm, missing } = edgeSingleConductorOhm(edge);
    const fuseSize = finitePositive((edge.data as { fuseSize?: unknown } | undefined)?.fuseSize);
    const info: PositiveDcEdgeInfo = {
      edge,
      id: edge.id,
      source: edge.source,
      target: edge.target,
      plusResistanceOhm: ohm,
      hasMissingDimensions: missing,
      hasEdgeFuse: fuseSize !== null,
    };
    positiveEdgeById.set(edge.id, info);

    for (const endpoint of [edge.source, edge.target]) {
      const list = positiveAdj.get(endpoint);
      if (list) list.push(info);
      else positiveAdj.set(endpoint, [info]);
    }
  }

  for (const list of positiveAdj.values()) {
    list.sort((a, b) => compareIds(a.id, b.id));
  }

  const computePathResistances = (
    pathEdgeIds: readonly string[],
    pathNodeIds: readonly string[]
  ): {
    upstreamPlusOhm: number;
    upstreamMinusOhm: number;
    contactAndFuseOhm: number;
    totalUpstreamOhm: number;
    hasMissingDimensions: boolean;
  } => {
    let upstreamPlusOhm = 0;
    let upstreamMinusOhm = 0;
    let hasMissingDimensions = false;
    let upstreamFuseCount = 0;
    const pathEdgeSet = new Set(pathEdgeIds);
    const countedSharedNegativeIds = new Set<string>();

    for (const edgeId of pathEdgeIds) {
      const info = positiveEdgeById.get(edgeId);
      if (!info) continue;
      upstreamPlusOhm += info.plusResistanceOhm;
      if (info.hasMissingDimensions) hasMissingDimensions = true;
      if (info.hasEdgeFuse) upstreamFuseCount += 1;

      const pairedNegIds = dcReturnPairs.negativeEdgeIdsByPositiveEdgeId.get(edgeId);
      if (!pairedNegIds || pairedNegIds.length === 0) {
        // Kein getrennter Minus-Rückleiter modelliert → Fallback 2 · R_plus
        upstreamMinusOhm += info.plusResistanceOhm;
        continue;
      }

      const exclusiveNegOhms: number[] = [];
      for (const negId of pairedNegIds) {
        const entry = dcReturnPairs.byNegativeEdgeId.get(negId);
        const negEdge = edgeById.get(negId);
        if (!entry || !negEdge) continue;
        const { ohm, missing } = edgeSingleConductorOhm(negEdge);
        if (missing) hasMissingDimensions = true;

        if (entry.positiveEdgeIds.length <= 1) {
          exclusiveNegOhms.push(ohm);
        } else if (!countedSharedNegativeIds.has(negId)) {
          // Geteilte Rückleiterkette (z. B. Shunt-Hauptstrang): genau einmal
          // zählen, sobald alle zugeordneten Plus-Kanten auf dem Pfad liegen
          // (vorher konservativ 0 Ω — kein Doppelzählen und kein Überschätzen).
          const allPositiveCovered = entry.positiveEdgeIds.every((pid) => pathEdgeSet.has(pid));
          if (allPositiveCovered) {
            countedSharedNegativeIds.add(negId);
            upstreamMinusOhm += ohm;
          }
        }
      }

      if (exclusiveNegOhms.length === 1) {
        upstreamMinusOhm += exclusiveNegOhms[0]!;
      } else if (exclusiveNegOhms.length > 1) {
        // Parallele Rückleiter für dieselbe Plus-Kante → konservative Parallelschaltung
        if (exclusiveNegOhms.some((r) => r <= 0)) {
          upstreamMinusOhm += 0;
        } else {
          let conductance = 0;
          for (const r of exclusiveNegOhms) conductance += 1 / r;
          upstreamMinusOhm += 1 / conductance;
        }
      }
    }

    // Vorgelagerte Sicherungsknoten und Klemm-/Verteilerstellen zählen
    let junctionCount = 0;
    for (const nodeId of pathNodeIds) {
      const node = nodeById.get(nodeId);
      if (!node || node.type === 'battery') continue;
      junctionCount += 1;
      if (node.type === 'fuse') {
        const rating = finitePositive(
          (node.data as { rating?: unknown; fuseSize?: unknown } | undefined)?.rating
        );
        const altRating = finitePositive((node.data as { fuseSize?: unknown } | undefined)?.fuseSize);
        if (rating !== null || altRating !== null) {
          upstreamFuseCount += 1;
        }
      }
    }

    const contactAndFuseOhm =
      junctionCount * UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM +
      upstreamFuseCount * UPSTREAM_FUSE_RESISTANCE_OHM;

    return {
      upstreamPlusOhm,
      upstreamMinusOhm,
      contactAndFuseOhm,
      totalUpstreamOhm: upstreamPlusOhm + upstreamMinusOhm + contactAndFuseOhm,
      hasMissingDimensions,
    };
  };

  /** Löst die Batterie-Knoten-IDs der Zielbank auf (null, wenn Bank unbestimmbar). */
  const resolveBankSeedIds = (bankId?: string): readonly string[] | null => {
    if (batteries.length === 0) return null;
    if (bankId !== undefined) {
      const bank = batteryBanks.banks.find((b) => b.id === bankId);
      if (!bank || bank.topology === 'unassigned') return null;
      return bank.batteryIds;
    }
    const houseBanks = batteryBanks.banks.filter((b) => b.role === 'house');
    if (houseBanks.length !== 1) return null;
    const bank = houseBanks[0]!;
    if (bank.topology === 'unassigned') return null;
    return bank.batteryIds;
  };

  /** Cache: bankKey → (nodeId → minimal-impedanter Aufwärtspfad ab Batteriebank). */
  const pathCacheByBank = new Map<string, ReadonlyMap<string, NodeUpstreamPath>>();

  const getUpstreamPathsForBank = (bankId?: string): ReadonlyMap<string, NodeUpstreamPath> => {
    const cacheKey = bankId ?? '__house__';
    const cached = pathCacheByBank.get(cacheKey);
    if (cached) return cached;

    const seedIds = resolveBankSeedIds(bankId);
    const best = new Map<string, NodeUpstreamPath>();
    if (!seedIds || seedIds.length === 0) {
      pathCacheByBank.set(cacheKey, best);
      return best;
    }

    const queue: NodeUpstreamPath[] = [];
    for (const id of [...seedIds].sort(compareIds)) {
      const init: NodeUpstreamPath = {
        nodeId: id,
        totalUpstreamOhm: 0,
        upstreamPlusOhm: 0,
        upstreamMinusOhm: 0,
        contactAndFuseOhm: 0,
        edgeIds: [],
        nodeIds: [],
        hopCount: 0,
        hasMissingDimensions: false,
      };
      best.set(id, init);
      queue.push(init);
    }

    const settled = new Set<string>();
    const isBetter = (a: NodeUpstreamPath, b: NodeUpstreamPath): boolean => {
      if (Math.abs(a.totalUpstreamOhm - b.totalUpstreamOhm) > 1e-12) {
        return a.totalUpstreamOhm < b.totalUpstreamOhm;
      }
      if (a.hopCount !== b.hopCount) return a.hopCount < b.hopCount;
      return a.edgeIds.join(',').localeCompare(b.edgeIds.join(',')) < 0;
    };

    while (queue.length > 0) {
      // Kleinsten Eintrag wählen (kleine Graphen: lineare Auswahl ist deterministisch & schnell)
      let bestIdx = 0;
      for (let i = 1; i < queue.length; i += 1) {
        if (isBetter(queue[i]!, queue[bestIdx]!)) bestIdx = i;
      }
      const current = queue.splice(bestIdx, 1)[0]!;
      if (settled.has(current.nodeId)) continue;
      settled.add(current.nodeId);

      const currentNode = nodeById.get(current.nodeId);
      const currentType = currentNode?.type ?? '';
      // Nur von Batterien der Zielbank oder positiven DC-Durchgangsknoten weiterlaufen
      const canExpand =
        current.hopCount === 0 ||
        (POSITIVE_DC_PASSTHROUGH_TYPES.has(currentType) && !DC_ISOLATING_CONVERTER_TYPES.has(currentType));
      if (!canExpand) continue;

      const incident = positiveAdj.get(current.nodeId) ?? [];
      for (const edgeInfo of incident) {
        const nextNodeId = edgeInfo.source === current.nodeId ? edgeInfo.target : edgeInfo.source;
        if (settled.has(nextNodeId)) continue;
        // Nicht durch eine andere Batterie laufen
        const nextType = nodeById.get(nextNodeId)?.type ?? '';
        if (nextType === 'battery') continue;

        const nextEdgeIds = [...current.edgeIds, edgeInfo.id];
        const nextNodeIds = [...current.nodeIds, nextNodeId];
        const res = computePathResistances(nextEdgeIds, nextNodeIds);

        const candidate: NodeUpstreamPath = {
          nodeId: nextNodeId,
          totalUpstreamOhm: res.totalUpstreamOhm,
          upstreamPlusOhm: res.upstreamPlusOhm,
          upstreamMinusOhm: res.upstreamMinusOhm,
          contactAndFuseOhm: res.contactAndFuseOhm,
          edgeIds: nextEdgeIds,
          nodeIds: nextNodeIds,
          hopCount: current.hopCount + 1,
          hasMissingDimensions: res.hasMissingDimensions,
        };

        const existing = best.get(nextNodeId);
        if (!existing || isBetter(candidate, existing)) {
          best.set(nextNodeId, candidate);
          queue.push(candidate);
        }
      }
    }

    pathCacheByBank.set(cacheKey, best);
    return best;
  };

  const resolveBankParams = (bankId?: string): { bankRiOhm: number; bankVoltageV: number } | null => {
    const riMilliOhm = bankEquivalentRiMilliOhm(batteries, batteryBanks, bankId);
    if (riMilliOhm === null || !(riMilliOhm > 0)) return null;
    const voltageV = bankNominalVoltageV(batteries, batteryBanks, bankId);
    if (voltageV === null || !(voltageV > 0)) return null;
    return { bankRiOhm: riMilliOhm / 1000, bankVoltageV: voltageV };
  };

  const buildResult = (
    bankParams: { bankRiOhm: number; bankVoltageV: number },
    upstream: NodeUpstreamPath | null,
    localLoopOhm: number,
    localMissing: boolean
  ): DcShortCircuitLocationResult => {
    const upstreamPlusResistanceOhm = upstream?.upstreamPlusOhm ?? 0;
    const upstreamMinusResistanceOhm = upstream?.upstreamMinusOhm ?? 0;
    const contactAndFuseResistanceOhm = upstream?.contactAndFuseOhm ?? 0;
    const totalResistanceOhm =
      bankParams.bankRiOhm +
      upstreamPlusResistanceOhm +
      upstreamMinusResistanceOhm +
      localLoopOhm +
      contactAndFuseResistanceOhm;
    return {
      ikA: bankParams.bankVoltageV / totalResistanceOhm,
      totalResistanceOhm,
      bankRiOhm: bankParams.bankRiOhm,
      upstreamPlusResistanceOhm,
      upstreamMinusResistanceOhm,
      localLoopResistanceOhm: localLoopOhm,
      contactAndFuseResistanceOhm,
      bankVoltageV: bankParams.bankVoltageV,
      upstreamEdgeIds: upstream?.edgeIds ?? [],
      upstreamNodeIds: upstream?.nodeIds ?? [],
      hopCount: upstream?.hopCount ?? 0,
      supplyNodeId: upstream?.nodeId ?? null,
      hasMissingUpstreamDimensions: (upstream?.hasMissingDimensions ?? false) || localMissing,
    };
  };

  const ikAtNodeLocation = (nodeId: string, bankId?: string): DcShortCircuitLocationResult | null => {
    const bankParams = resolveBankParams(bankId);
    if (!bankParams) return null;
    const paths = getUpstreamPathsForBank(bankId);
    const upstream = paths.get(nodeId) ?? null;
    return buildResult(bankParams, upstream, 0, false);
  };

  const ikAtEdgeLocation = (
    edgeId: string,
    fuseOffsetM: number | undefined,
    crossSectionMm2: number | undefined,
    bankId?: string
  ): DcShortCircuitLocationResult | null => {
    const bankParams = resolveBankParams(bankId);
    if (!bankParams) return null;

    const validOffset =
      typeof fuseOffsetM === 'number' && Number.isFinite(fuseOffsetM) && fuseOffsetM > 0 ? fuseOffsetM : 0;
    const validCs =
      typeof crossSectionMm2 === 'number' && Number.isFinite(crossSectionMm2) && crossSectionMm2 > 0
        ? crossSectionMm2
        : null;
    const localLoopOhm =
      validOffset > 0 && validCs !== null ? cableLoopResistanceOhm(validOffset, validCs) : 0;
    const localMissing = validOffset > 0 && validCs === null;

    const edge = edgeById.get(edgeId);
    if (!edge) {
      return buildResult(bankParams, null, localLoopOhm, localMissing);
    }

    const paths = getUpstreamPathsForBank(bankId);
    const pathSrc = paths.get(edge.source);
    const pathTgt = paths.get(edge.target);

    // Wähle den quellseitigen Endpunkt mit der kleinsten vorgelagerten Impedanz
    // (schließe Pfade aus, die `edgeId` selbst bereits durchlaufen haben).
    const validSrc = pathSrc && !pathSrc.edgeIds.includes(edgeId) ? pathSrc : null;
    const validTgt = pathTgt && !pathTgt.edgeIds.includes(edgeId) ? pathTgt : null;

    const chosenUpstream: NodeUpstreamPath | null =
      validSrc && validTgt
        ? validSrc.totalUpstreamOhm <= validTgt.totalUpstreamOhm
          ? validSrc
          : validTgt
        : (validSrc ?? validTgt);

    return buildResult(bankParams, chosenUpstream, localLoopOhm, localMissing);
  };

  /**
   * Prüft, ob von der Batteriebank ein ungeschützter Parallelpfad zum Zielknoten
   * existiert, der ALLE qualifizierten Back-up-Organe umgeht (konservative
   * Sicherheitsprüfung bei parallelen Einspeisungen).
   */
  const hasUnprotectedBypassPath = (
    targetNodeId: string,
    blockedEdgeIds: ReadonlySet<string>,
    blockedNodeIds: ReadonlySet<string>,
    excludedEdgeId: string | null,
    bankId?: string
  ): boolean => {
    const seedIds = resolveBankSeedIds(bankId);
    if (!seedIds || seedIds.length === 0) return false;
    const visited = new Set<string>();
    const queue: string[] = [];
    for (const seed of seedIds) {
      if (blockedNodeIds.has(seed)) continue;
      if (seed === targetNodeId) return true;
      visited.add(seed);
      queue.push(seed);
    }
    let head = 0;
    while (head < queue.length) {
      const current = queue[head++]!;
      const currentType = nodeById.get(current)?.type ?? '';
      const canExpand =
        seedIds.includes(current) ||
        (POSITIVE_DC_PASSTHROUGH_TYPES.has(currentType) && !DC_ISOLATING_CONVERTER_TYPES.has(currentType));
      if (!canExpand) continue;
      const incident = positiveAdj.get(current) ?? [];
      for (const edgeInfo of incident) {
        if (edgeInfo.id === excludedEdgeId || blockedEdgeIds.has(edgeInfo.id)) continue;
        const next = edgeInfo.source === current ? edgeInfo.target : edgeInfo.source;
        if (blockedNodeIds.has(next) || visited.has(next)) continue;
        if (next === targetNodeId) return true;
        const nextType = nodeById.get(next)?.type ?? '';
        if (nextType === 'battery') continue;
        visited.add(next);
        queue.push(next);
      }
    }
    return false;
  };

  const evaluateBackupCandidate = (
    candidate: UpstreamFuseCandidate,
    evalVoltageV: number,
    ikAtDeviceA: number,
    bankId?: string
  ): QualifiedUpstreamBackupDevice | null => {
    // 1. DC-Spannungsfestigkeit prüfen
    const maxV =
      candidate.explicitMaxVoltageV ??
      (candidate.fuseType !== null ? maxVoltageVOfFuseType(candidate.fuseType) : null);
    if (maxV !== null && evalVoltageV > maxV) return null;
    if (
      candidate.explicitMaxVoltageV === null &&
      candidate.fuseType !== null &&
      !isFuseTypeRatedForVoltage(candidate.fuseType, evalVoltageV)
    ) {
      return null;
    }

    // 2. Katalog-Nennstrombereich prüfen
    if (
      candidate.fuseType !== null &&
      !isFuseTypeRatedForCurrent(candidate.fuseType, candidate.ratedCurrentA)
    ) {
      return null;
    }

    // 3. Wirksames Abschaltvermögen am eigenen Einbauort prüfen
    const breakingUpstream = breakingCapacityAOf(
      candidate.fuseType ?? undefined,
      candidate.explicitBreakingA ?? undefined,
      evalVoltageV
    );
    if (breakingUpstream === null) return null;

    // 4. Prospektiver I_k am eigenen Einbauort des vorgelagerten Organs
    const upstreamLocation =
      candidate.host === 'edge'
        ? ikAtEdgeLocation(candidate.hostId, candidate.fuseOffsetM, candidate.crossSectionMm2, bankId)
        : ikAtNodeLocation(candidate.hostId, bankId);
    if (!upstreamLocation) return null;

    if (breakingUpstream < upstreamLocation.ikA || breakingUpstream < ikAtDeviceA) {
      return null;
    }

    return {
      host: candidate.host,
      hostId: candidate.hostId,
      label: candidate.label,
      ratedCurrentA: candidate.ratedCurrentA,
      fuseType: candidate.fuseType,
      breakingCapacityA: breakingUpstream,
      ikAtUpstreamA: upstreamLocation.ikA,
    };
  };

  const findQualifiedUpstreamBackup: DcShortCircuitSolver['findQualifiedUpstreamBackup'] = ({
    location,
    evalVoltageV,
    ikAtDeviceA,
    selfHost,
    selfHostId,
    bankId,
  }) => {
    const candidates: UpstreamFuseCandidate[] = [];
    const seenKeys = new Set<string>();

    const pushCandidate = (candidate: UpstreamFuseCandidate | null): void => {
      if (!candidate) return;
      if (candidate.host === selfHost && candidate.hostId === selfHostId) return;
      const key = `${candidate.host}:${candidate.hostId}:${candidate.ratedCurrentA}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push(candidate);
    };

    // Vorgelagerte Kanten- und FusedBusbar-Slot-Sicherungen (in Pfadreihenfolge)
    for (const upEdgeId of location.upstreamEdgeIds) {
      const upEdge = edgeById.get(upEdgeId);
      if (!upEdge) continue;
      pushCandidate(extractEdgeFuseCandidate(upEdge, nodeById));
      pushCandidate(extractFusedBusbarSlotCandidate(upEdge, nodeById));
    }

    // Vorgelagerte Sicherungsknoten (`fuse`)
    for (const upNodeId of location.upstreamNodeIds) {
      const upNode = nodeById.get(upNodeId);
      if (!upNode) continue;
      pushCandidate(extractNodeFuseCandidate(upNode));
    }

    const qualified: QualifiedUpstreamBackupDevice[] = [];
    for (const candidate of candidates) {
      const evaluated = evaluateBackupCandidate(candidate, evalVoltageV, ikAtDeviceA, bankId);
      if (evaluated) qualified.push(evaluated);
    }

    if (qualified.length === 0) return null;

    // Sicherheitsprüfung: Umgeht ein ungeschützter Parallelpfad alle qualifizierten Organe?
    if (location.supplyNodeId !== null) {
      const blockedEdgeIds = new Set(qualified.filter((q) => q.host === 'edge').map((q) => q.hostId));
      const blockedNodeIds = new Set(qualified.filter((q) => q.host === 'node').map((q) => q.hostId));
      const excludedEdgeId = selfHost === 'edge' ? selfHostId : null;
      if (
        hasUnprotectedBypassPath(
          location.supplyNodeId,
          blockedEdgeIds,
          blockedNodeIds,
          excludedEdgeId,
          bankId
        )
      ) {
        return null;
      }
    }

    // Deterministisch das stärkste (höchstes Abschaltvermögen, sonst nächstes zur Quelle) wählen
    qualified.sort((a, b) => {
      if (b.breakingCapacityA !== a.breakingCapacityA) {
        return b.breakingCapacityA - a.breakingCapacityA;
      }
      return compareIds(`${a.host}:${a.hostId}`, `${b.host}:${b.hostId}`);
    });
    return qualified[0]!;
  };

  const topologicalRankOfEdge = (
    edgeId: string,
    bankId?: string
  ): { hopCount: number; upstreamResistanceOhm: number } => {
    const edge = edgeById.get(edgeId);
    if (!edge) return { hopCount: Number.POSITIVE_INFINITY, upstreamResistanceOhm: Number.POSITIVE_INFINITY };
    const paths = getUpstreamPathsForBank(bankId);
    const pathSrc = paths.get(edge.source);
    const pathTgt = paths.get(edge.target);
    const validSrc = pathSrc && !pathSrc.edgeIds.includes(edgeId) ? pathSrc : null;
    const validTgt = pathTgt && !pathTgt.edgeIds.includes(edgeId) ? pathTgt : null;
    const chosen =
      validSrc && validTgt
        ? validSrc.totalUpstreamOhm <= validTgt.totalUpstreamOhm
          ? validSrc
          : validTgt
        : (validSrc ?? validTgt);
    if (!chosen) {
      return { hopCount: Number.POSITIVE_INFINITY, upstreamResistanceOhm: Number.POSITIVE_INFINITY };
    }
    return { hopCount: chosen.hopCount, upstreamResistanceOhm: chosen.totalUpstreamOhm };
  };

  return {
    ikAtNodeLocation,
    ikAtEdgeLocation,
    findQualifiedUpstreamBackup,
    topologicalRankOfEdge,
  };
}

/** Hilfsfunktion für formatierte Bauform-Anzeige ohne interne Feldnamen. */
export function fuseTypeCatalogRangeLabel(fuseType: FuseType): string {
  const spec = FUSE_SPECS[fuseType];
  return `${spec.minCurrentA}–${spec.maxCurrentA} A`;
}
