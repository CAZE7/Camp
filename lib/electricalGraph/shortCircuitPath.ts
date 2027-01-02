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
 *   2. Parallele Pfade und parallele Batteriestränge derselben Bank werden exakt
 *      über eine deterministische Knotenleitwertmatrix (Thevenin-Ersatzwiderstand
 *      R_th am Einbauort) kombiniert — kein einzelpfadiges Dijkstra.
 *   3. Regel M (kein stiller Fallback): Fehlt bei einer vorgelagerten oder lokalen
 *      Leitung `length` oder `crossSection`, geht sie konservativ mit `0 Ω` ein
 *      (Kantenkontraktion vor Lösung der Leitwertmatrix), damit fehlende Daten
 *      `I_k` niemals künstlich senken.
 *   4. Back-up-Schutz (IEC 60364-4-43 §434.5.1): Ein vorgelagertes DC-Schutzorgan
 *      qualifiziert sich nur, wenn es:
 *        - spannungsfest ist (`evalVoltageV ≤ maxVoltageV`),
 *        - im Katalog-Nennstrombereich liegt (`isFuseTypeRatedForCurrent`),
 *        - ein belegtes Abschaltvermögen `I_cn,up` besitzt,
 *        - sowohl `I_cn,up ≥ I_k(up)` als auch `I_cn,up ≥ I_k(down)` erfüllt,
 *        - und die Menge aller qualifizierten vorgelagerten Organe (inkl.
 *          kantenbezogener `fusedBusbar`-Slot-Sicherungen) alle Batterie-Seeds
 *          vollständig vom Versorgungsknoten trennt (kein ungeschützter Bypass).
 *
 * Schicht (ADR 0008): reine Domäne, keine Importe aus `lib/verify/`,
 * `components/`, `store/`, `app/` oder `benchmarks/`.
 */

import { ELECTRIC_NODE_TYPES, handlePolarity } from '../domain/connectionPolicy';
import { resolveFusedBusbarPlusSlotsForEdge } from '../domain/fusedBusbar';
import type { Edge, Node } from '../domain/graph';
import { edgeDomainOf } from '../domain/handleDomains';
import {
  FUSE_SPECS,
  bankEquivalentRiMilliOhm,
  bankNominalVoltageV,
  breakingCapacityAOf,
  cableLoopResistanceOhm,
  cableSingleConductorResistanceOhm,
  internalResistanceMilliOhmOf,
  isFuseType,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../shortCircuit';
import { compareIds } from '../sortOrder';
import type { BatteryBank, BatteryBankModel } from './batteryBank';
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

interface SolvedNodeThevenin {
  readonly nodeId: string;
  readonly totalTheveninOhm: number;
  readonly bankRiOhm: number;
  readonly upstreamPlusOhm: number;
  readonly upstreamMinusOhm: number;
  readonly contactAndFuseOhm: number;
  readonly edgeIds: readonly string[];
  readonly nodeIds: readonly string[];
  readonly activeEdgeIds: readonly string[];
  readonly activeNodeIds: readonly string[];
  readonly hopCount: number;
  readonly hasMissingDimensions: boolean;
}

interface NetworkResistor {
  readonly a: string;
  readonly b: string;
  readonly rBank: number;
  readonly rPlus: number;
  readonly rMinus: number;
  readonly rCf: number;
  readonly totalR: number;
  readonly hasMissing: boolean;
  readonly edgeId?: string;
}

const VIRTUAL_SOURCE_ID = '__SOURCE__';
const VIRTUAL_BANK_BUS_ID = '__BANK_BUS__';
const CURRENT_EPSILON = 1e-12;
const PIVOT_EPSILON = 1e-18;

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

function extractFusedBusbarSlotCandidates(
  edge: Edge,
  nodeById: ReadonlyMap<string, Node>
): UpstreamFuseCandidate[] {
  const sourceNode = nodeById.get(edge.source);
  const targetNode = nodeById.get(edge.target);
  const resolvedSlots = resolveFusedBusbarPlusSlotsForEdge(edge, sourceNode, targetNode);
  if (resolvedSlots.length === 0) return [];
  const edgeData = edge.data as { crossSection?: unknown; fuseOffset?: unknown } | undefined;
  const fuseOffsetM = finitePositive(edgeData?.fuseOffset) ?? undefined;
  const crossSectionMm2 = finitePositive(edgeData?.crossSection) ?? undefined;

  const candidates: UpstreamFuseCandidate[] = [];
  for (const resolved of resolvedSlots) {
    const ratedCurrentA = finitePositive(resolved.slot.rating);
    if (ratedCurrentA === null) continue;
    const fuseType = isFuseType(resolved.slot.fuseType) ? resolved.slot.fuseType : null;
    candidates.push({
      // Kantenbezogen statt knotenweit: blockiert beim Bypass-Check nur diese
      // gespeiste Slot-Kante, nicht die gesamte `fusedBusbar`-Sammelschiene.
      host: 'edge',
      hostId: edge.id,
      label: `${nodeLabelOf(resolved.node, resolved.node.id)} (Slot ${resolved.slot.slot})`,
      ratedCurrentA,
      fuseType,
      explicitBreakingA: finitePositive(resolved.slot.breakingCapacityA),
      explicitMaxVoltageV: finitePositive(resolved.slot.maxVoltageV),
      fuseOffsetM,
      crossSectionMm2,
    });
  }
  return candidates;
}

function nodeInternalResistanceOhm(node: Node | undefined): number {
  if (!node || node.type === 'battery') return 0;
  let ohm = UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM;
  if (node.type === 'fuse') {
    const data = node.data as { rating?: unknown; fuseSize?: unknown } | undefined;
    if (finitePositive(data?.rating) !== null || finitePositive(data?.fuseSize) !== null) {
      ohm += UPSTREAM_FUSE_RESISTANCE_OHM;
    }
  }
  return ohm;
}

function unorderedEndpointKey(a: string, b: string): string {
  return compareIds(a, b) <= 0 ? `${a}\0${b}` : `${b}\0${a}`;
}

function combineParallelOhms(ohms: readonly number[]): number {
  if (ohms.length === 0) return 0;
  if (ohms.some((r) => r <= 0)) return 0;
  let conductance = 0;
  for (const r of ohms) conductance += 1 / r;
  return 1 / conductance;
}

/** Deterministische Union-Find-Struktur zur Kontraktion von 0-Ω-Kanten. */
class DeterministicUnionFind {
  private readonly parent = new Map<string, string>();

  find(id: string): string {
    let root = id;
    while (true) {
      const p = this.parent.get(root);
      if (p === undefined || p === root) break;
      root = p;
    }
    let cur = id;
    while (cur !== root) {
      const next = this.parent.get(cur);
      this.parent.set(cur, root);
      if (next === undefined) break;
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (compareIds(ra, rb) <= 0) {
      this.parent.set(rb, ra);
    } else {
      this.parent.set(ra, rb);
    }
  }
}

/**
 * Deterministische Gauß-Elimination mit Teilpivotisierung (reines TypeScript,
 * ohne externe Mathematik-Bibliotheken; typische Camper-DC-Graphen haben < 50 Knoten).
 */
function solveLinearSystem(matrix: readonly (readonly number[])[], rhs: readonly number[]): number[] | null {
  const n = rhs.length;
  if (n === 0) return [];

  const a: number[][] = matrix.map((row) => [...row]);
  const b: number[] = [...rhs];

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col]![col]!);
    for (let row = col + 1; row < n; row += 1) {
      const candidateAbs = Math.abs(a[row]![col]!);
      if (candidateAbs > pivotAbs) {
        pivotAbs = candidateAbs;
        pivotRow = row;
      }
    }
    if (!(pivotAbs > PIVOT_EPSILON)) return null;

    if (pivotRow !== col) {
      const tmpRow = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmpRow;
      const tmpVal = b[col]!;
      b[col] = b[pivotRow]!;
      b[pivotRow] = tmpVal;
    }

    const pivot = a[col]![col]!;
    const pivotRowArr = a[col]!;
    for (let row = col + 1; row < n; row += 1) {
      const rowArr = a[row]!;
      const factor = rowArr[col]! / pivot;
      if (factor === 0) continue;
      rowArr[col] = 0;
      for (let k = col + 1; k < n; k += 1) {
        rowArr[k] = rowArr[k]! - factor * pivotRowArr[k]!;
      }
      b[row] = b[row]! - factor * b[col]!;
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const rowArr = a[row]!;
    let sum = b[row]!;
    for (let k = row + 1; k < n; k += 1) {
      sum -= rowArr[k]! * x[k]!;
    }
    x[row] = sum / rowArr[row]!;
  }
  return x;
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

  interface ResolvedBankContext {
    readonly bank: BatteryBank;
    readonly seedIds: readonly string[];
    readonly bankRiOhm: number;
    readonly bankVoltageV: number;
    readonly blockRiByBatteryId: ReadonlyMap<string, number>;
  }

  const bankContextCache = new Map<string, ResolvedBankContext | null>();

  /** Löst die Ziel-Batteriebank inkl. Einzelblock-Innenwiderständen auf (null bei Regel-M-Lücke). */
  const resolveBankContext = (bankId?: string): ResolvedBankContext | null => {
    const cacheKey = bankId ?? '__house__';
    if (bankContextCache.has(cacheKey)) return bankContextCache.get(cacheKey) ?? null;

    if (batteries.length === 0) {
      bankContextCache.set(cacheKey, null);
      return null;
    }

    let bank: BatteryBank | undefined;
    if (bankId !== undefined) {
      bank = batteryBanks.banks.find((b) => b.id === bankId);
    } else {
      const houseBanks = batteryBanks.banks.filter((b) => b.role === 'house');
      if (houseBanks.length === 1) bank = houseBanks[0];
    }
    if (!bank || bank.topology === 'unassigned' || bank.batteryIds.length === 0) {
      bankContextCache.set(cacheKey, null);
      return null;
    }

    const riMilliOhm = bankEquivalentRiMilliOhm(batteries, batteryBanks, bankId);
    if (riMilliOhm === null || !(riMilliOhm > 0)) {
      bankContextCache.set(cacheKey, null);
      return null;
    }
    const voltageV = bankNominalVoltageV(batteries, batteryBanks, bankId);
    if (voltageV === null || !(voltageV > 0)) {
      bankContextCache.set(cacheKey, null);
      return null;
    }

    const seedIds = [...bank.batteryIds].sort(compareIds);
    const blockRiByBatteryId = new Map<string, number>();
    if (bank.topology === 'parallel') {
      for (const id of seedIds) {
        const blockRiMilliOhm = internalResistanceMilliOhmOf(nodeById.get(id));
        if (blockRiMilliOhm === null || !(blockRiMilliOhm > 0)) {
          bankContextCache.set(cacheKey, null);
          return null;
        }
        blockRiByBatteryId.set(id, blockRiMilliOhm / 1000);
      }
    }

    const ctx: ResolvedBankContext = {
      bank,
      seedIds,
      bankRiOhm: riMilliOhm / 1000,
      bankVoltageV: voltageV,
      blockRiByBatteryId,
    };
    bankContextCache.set(cacheKey, ctx);
    return ctx;
  };

  const isPassthroughNode = (nodeId: string): boolean => {
    const t = nodeById.get(nodeId)?.type ?? '';
    return POSITIVE_DC_PASSTHROUGH_TYPES.has(t) && !DC_ISOLATING_CONVERTER_TYPES.has(t);
  };

  /**
   * Ermittelt den aktiven Versorgungs-Teilgraphen von `seedIds` zu `targetNodeId`
   * (ohne `excludedEdgeId` und ohne tote Stichleitungen).
   */
  const collectActiveSupplySubgraph = (
    seedIds: readonly string[],
    targetNodeId: string,
    excludedEdgeId: string | null
  ): {
    readonly activeNodeIds: ReadonlySet<string>;
    readonly activeEdges: readonly PositiveDcEdgeInfo[];
  } | null => {
    const seedSet = new Set(seedIds);
    const forwardVisited = new Set<string>();
    const queue: string[] = [];

    for (const seed of [...seedIds].sort(compareIds)) {
      forwardVisited.add(seed);
      queue.push(seed);
    }

    let head = 0;
    while (head < queue.length) {
      const current = queue[head++]!;
      // Nicht hinter dem Zielknoten weiterlaufen (nachgelagerte Abzweige ausschließen)
      if (current === targetNodeId) continue;
      const canExpand = seedSet.has(current) || isPassthroughNode(current);
      if (!canExpand) continue;

      const incident = positiveAdj.get(current) ?? [];
      for (const edgeInfo of incident) {
        if (edgeInfo.id === excludedEdgeId) continue;
        const next = edgeInfo.source === current ? edgeInfo.target : edgeInfo.source;
        if (forwardVisited.has(next)) continue;
        const nextType = nodeById.get(next)?.type ?? '';
        if (nextType === 'battery' && next !== targetNodeId) continue;
        forwardVisited.add(next);
        queue.push(next);
      }
    }

    if (!forwardVisited.has(targetNodeId)) return null;

    // Alle Kanten im vorwärts erreichbaren Teilgraphen sammeln (ohne `excludedEdgeId`)
    const candidateEdges: PositiveDcEdgeInfo[] = [];
    const seenEdgeIds = new Set<string>();
    for (const nodeId of forwardVisited) {
      for (const edgeInfo of positiveAdj.get(nodeId) ?? []) {
        if (edgeInfo.id === excludedEdgeId || seenEdgeIds.has(edgeInfo.id)) continue;
        if (!forwardVisited.has(edgeInfo.source) || !forwardVisited.has(edgeInfo.target)) continue;
        // Kanten zwischen zwei Batterien nur zulassen, wenn eine davon Zielknoten ist
        const srcType = nodeById.get(edgeInfo.source)?.type ?? '';
        const tgtType = nodeById.get(edgeInfo.target)?.type ?? '';
        if (srcType === 'battery' && tgtType === 'battery') continue;
        seenEdgeIds.add(edgeInfo.id);
        candidateEdges.push(edgeInfo);
      }
    }
    candidateEdges.sort((a, b) => compareIds(a.id, b.id));

    // Tote Stichleitungen iterativ entfernen (Blätter entfernen, Seeds & Ziel behalten)
    const activeNodes = new Set<string>(forwardVisited);
    const activeEdgeMap = new Map<string, PositiveDcEdgeInfo>();
    const degreeByNode = new Map<string, number>();
    const localAdj = new Map<string, PositiveDcEdgeInfo[]>();

    for (const edgeInfo of candidateEdges) {
      activeEdgeMap.set(edgeInfo.id, edgeInfo);
      degreeByNode.set(edgeInfo.source, (degreeByNode.get(edgeInfo.source) ?? 0) + 1);
      degreeByNode.set(edgeInfo.target, (degreeByNode.get(edgeInfo.target) ?? 0) + 1);
      for (const ep of [edgeInfo.source, edgeInfo.target]) {
        const list = localAdj.get(ep);
        if (list) list.push(edgeInfo);
        else localAdj.set(ep, [edgeInfo]);
      }
    }

    const leafQueue: string[] = [];
    for (const nodeId of activeNodes) {
      if (nodeId === targetNodeId || seedSet.has(nodeId)) continue;
      if ((degreeByNode.get(nodeId) ?? 0) <= 1) {
        leafQueue.push(nodeId);
      }
    }

    let leafHead = 0;
    while (leafHead < leafQueue.length) {
      const leaf = leafQueue[leafHead++]!;
      if (!activeNodes.has(leaf)) continue;
      activeNodes.delete(leaf);
      for (const edgeInfo of localAdj.get(leaf) ?? []) {
        if (!activeEdgeMap.has(edgeInfo.id)) continue;
        activeEdgeMap.delete(edgeInfo.id);
        const other = edgeInfo.source === leaf ? edgeInfo.target : edgeInfo.source;
        const nextDeg = (degreeByNode.get(other) ?? 1) - 1;
        degreeByNode.set(other, nextDeg);
        if (other !== targetNodeId && !seedSet.has(other) && nextDeg <= 1 && activeNodes.has(other)) {
          leafQueue.push(other);
        }
      }
    }

    // Rückwärts-BFS ab `targetNodeId` im bereinigten Teilgraphen (trennt unverbundene Seeds ab)
    const prunedAdj = new Map<string, PositiveDcEdgeInfo[]>();
    for (const edgeInfo of activeEdgeMap.values()) {
      for (const ep of [edgeInfo.source, edgeInfo.target]) {
        const list = prunedAdj.get(ep);
        if (list) list.push(edgeInfo);
        else prunedAdj.set(ep, [edgeInfo]);
      }
    }

    const backwardVisited = new Set<string>([targetNodeId]);
    const bQueue: string[] = [targetNodeId];
    let bHead = 0;
    while (bHead < bQueue.length) {
      const current = bQueue[bHead++]!;
      // Wenn ein Seed erreicht wurde (und nicht selbst das Ziel ist), nicht dahinter weiterlaufen
      if (seedSet.has(current) && current !== targetNodeId) continue;
      for (const edgeInfo of prunedAdj.get(current) ?? []) {
        const next = edgeInfo.source === current ? edgeInfo.target : edgeInfo.source;
        if (backwardVisited.has(next)) continue;
        if (!seedSet.has(next) && !isPassthroughNode(next)) continue;
        backwardVisited.add(next);
        bQueue.push(next);
      }
    }

    const finalEdges: PositiveDcEdgeInfo[] = [];
    for (const edgeInfo of activeEdgeMap.values()) {
      if (backwardVisited.has(edgeInfo.source) && backwardVisited.has(edgeInfo.target)) {
        finalEdges.push(edgeInfo);
      }
    }
    finalEdges.sort((a, b) => compareIds(a.id, b.id));

    return { activeNodeIds: backwardVisited, activeEdges: finalEdges };
  };

  /** Minimal-impedanter Leitpfad im aktiven Teilgraphen (Metadaten für Kompatibilität & Ranking). */
  const computeShortestPathMeta = (
    seedIds: readonly string[],
    targetNodeId: string,
    activeNodeIds: ReadonlySet<string>,
    activeEdges: readonly PositiveDcEdgeInfo[],
    edgeWeightById: ReadonlyMap<string, number>
  ): {
    readonly edgeIds: readonly string[];
    readonly nodeIds: readonly string[];
    readonly hopCount: number;
  } => {
    const seedSet = new Set(seedIds);
    if (seedSet.has(targetNodeId)) {
      return { edgeIds: [], nodeIds: [], hopCount: 0 };
    }

    const adj = new Map<string, PositiveDcEdgeInfo[]>();
    for (const edgeInfo of activeEdges) {
      for (const ep of [edgeInfo.source, edgeInfo.target]) {
        const list = adj.get(ep);
        if (list) list.push(edgeInfo);
        else adj.set(ep, [edgeInfo]);
      }
    }
    for (const list of adj.values()) {
      list.sort((a, b) => compareIds(a.id, b.id));
    }

    interface PathEntry {
      readonly nodeId: string;
      readonly cost: number;
      readonly hopCount: number;
      readonly edgeIds: readonly string[];
      readonly nodeIds: readonly string[];
    }

    const best = new Map<string, PathEntry>();
    const queue: PathEntry[] = [];
    for (const seed of [...seedIds].sort(compareIds)) {
      if (!activeNodeIds.has(seed)) continue;
      const entry: PathEntry = { nodeId: seed, cost: 0, hopCount: 0, edgeIds: [], nodeIds: [] };
      best.set(seed, entry);
      queue.push(entry);
    }

    const isBetter = (a: PathEntry, b: PathEntry): boolean => {
      if (Math.abs(a.cost - b.cost) > 1e-12) return a.cost < b.cost;
      if (a.hopCount !== b.hopCount) return a.hopCount < b.hopCount;
      return compareIds(a.edgeIds.join(','), b.edgeIds.join(',')) < 0;
    };

    const settled = new Set<string>();
    while (queue.length > 0) {
      let bestIdx = 0;
      for (let i = 1; i < queue.length; i += 1) {
        if (isBetter(queue[i]!, queue[bestIdx]!)) bestIdx = i;
      }
      const current = queue.splice(bestIdx, 1)[0]!;
      if (settled.has(current.nodeId)) continue;
      settled.add(current.nodeId);
      if (current.nodeId === targetNodeId) {
        return {
          edgeIds: current.edgeIds,
          nodeIds: current.nodeIds,
          hopCount: current.hopCount,
        };
      }
      if (current.hopCount > 0 && !isPassthroughNode(current.nodeId)) continue;

      for (const edgeInfo of adj.get(current.nodeId) ?? []) {
        const next = edgeInfo.source === current.nodeId ? edgeInfo.target : edgeInfo.source;
        if (settled.has(next)) continue;
        if (seedSet.has(next)) continue;
        const weight = edgeWeightById.get(edgeInfo.id) ?? edgeInfo.plusResistanceOhm;
        const candidate: PathEntry = {
          nodeId: next,
          cost: current.cost + weight,
          hopCount: current.hopCount + 1,
          edgeIds: [...current.edgeIds, edgeInfo.id],
          nodeIds: [...current.nodeIds, next],
        };
        const existing = best.get(next);
        if (!existing || isBetter(candidate, existing)) {
          best.set(next, candidate);
          queue.push(candidate);
        }
      }
    }

    return { edgeIds: [], nodeIds: [], hopCount: 0 };
  };

  /** Cache: `${bankKey}|${targetNodeId}|${effectiveExcludedEdgeId}` → Thevenin-Lösung. */
  const theveninCache = new Map<string, SolvedNodeThevenin | null>();

  /**
   * Löst den exakten Thevenin-Ersatzwiderstand am Knoten `targetNodeId` über
   * die deterministische Knotenleitwertmatrix (mit Kontraktion von 0-Ω-Kanten
   * unter Regel M und Tellegen-Leistungszerlegung).
   */
  const solveNodeThevenin = (
    targetNodeId: string,
    bankId: string | undefined,
    excludedEdgeId: string | null
  ): SolvedNodeThevenin | null => {
    const bankCtx = resolveBankContext(bankId);
    if (!bankCtx) return null;

    // Blattkanten ohne Einfluss auf den Durchgangsgraphen auf denselben Cache-Schlüssel abbilden
    let effectiveExcluded = excludedEdgeId;
    if (effectiveExcluded !== null) {
      const exEdge = positiveEdgeById.get(effectiveExcluded);
      if (!exEdge) {
        effectiveExcluded = null;
      } else if (exEdge.source !== targetNodeId && exEdge.target !== targetNodeId) {
        const seedSet = new Set(bankCtx.seedIds);
        const srcActive = seedSet.has(exEdge.source) || isPassthroughNode(exEdge.source);
        const tgtActive = seedSet.has(exEdge.target) || isPassthroughNode(exEdge.target);
        if (!srcActive || !tgtActive) {
          effectiveExcluded = null;
        }
      }
    }

    const cacheKey = `${bankId ?? '__house__'}|${targetNodeId}|${effectiveExcluded ?? ''}`;
    if (theveninCache.has(cacheKey)) return theveninCache.get(cacheKey) ?? null;

    const subgraph = collectActiveSupplySubgraph(bankCtx.seedIds, targetNodeId, effectiveExcluded);
    if (!subgraph) {
      theveninCache.set(cacheKey, null);
      return null;
    }

    const { activeNodeIds, activeEdges } = subgraph;
    const activeEdgeIdSet = new Set(activeEdges.map((e) => e.id));
    const resistors: NetworkResistor[] = [];

    // 1. Batterie-Innenwiderstände am virtuellen idealen Quellknoten `__SOURCE__`
    // Nur wenn alle Mitglieder einer `parallel`-Bank eigene positive DC-Verdrahtung
    // besitzen, werden sie als getrennte Block-Quellen mit eigenem `R_i,block` und
    // eigenen Zuleitungen modelliert. Sind einzelne Parallel-Blöcke im Plan nicht
    // separat verdrahtet (implizite Bank-Sammelschiene), gilt konservativ `bankRiOhm`,
    // damit kein deklarierter Parallelblock still verloren geht (Regel M).
    const allParallelSeedsWired =
      bankCtx.bank.topology === 'parallel' &&
      bankCtx.seedIds.every((id) => (positiveAdj.get(id)?.length ?? 0) > 0);

    if (allParallelSeedsWired) {
      for (const seedId of bankCtx.seedIds) {
        if (!activeNodeIds.has(seedId)) continue;
        const riOhm = bankCtx.blockRiByBatteryId.get(seedId)!;
        resistors.push({
          a: VIRTUAL_SOURCE_ID,
          b: seedId,
          rBank: riOhm,
          rPlus: 0,
          rMinus: 0,
          rCf: 0,
          totalR: riOhm,
          hasMissing: false,
        });
      }
    } else {
      // `single`, `series`, `series-parallel` sowie teilweise unverdrahtete Parallelbank:
      // Ersatz-Innenwiderstand aus `lib/shortCircuit.ts`
      resistors.push({
        a: VIRTUAL_SOURCE_ID,
        b: VIRTUAL_BANK_BUS_ID,
        rBank: bankCtx.bankRiOhm,
        rPlus: 0,
        rMinus: 0,
        rCf: 0,
        totalR: bankCtx.bankRiOhm,
        hasMissing: false,
      });
      for (const seedId of bankCtx.seedIds) {
        if (!activeNodeIds.has(seedId)) continue;
        resistors.push({
          a: VIRTUAL_BANK_BUS_ID,
          b: seedId,
          rBank: 0,
          rPlus: 0,
          rMinus: 0,
          rCf: 0,
          totalR: 0,
          hasMissing: false,
        });
      }
    }

    // 2. Geteilte Minus-Rückleiter (`entry.positiveEdgeIds.length > 1`) gruppieren,
    //    sobald alle zugeordneten Plus-Kanten im aktiven Teilgraphen liegen.
    interface SharedNegGroup {
      readonly positiveEdgeIds: readonly string[];
      readonly negIds: string[];
    }
    const sharedNegGroups = new Map<string, SharedNegGroup>();
    const seenSharedNegIds = new Set<string>();

    for (const edgeInfo of activeEdges) {
      const pairedNegIds = dcReturnPairs.negativeEdgeIdsByPositiveEdgeId.get(edgeInfo.id);
      if (!pairedNegIds) continue;
      for (const negId of pairedNegIds) {
        if (seenSharedNegIds.has(negId)) continue;
        const entry = dcReturnPairs.byNegativeEdgeId.get(negId);
        if (!entry || entry.positiveEdgeIds.length <= 1) continue;
        seenSharedNegIds.add(negId);
        if (!entry.positiveEdgeIds.every((pid) => activeEdgeIdSet.has(pid))) continue;
        const groupKey = entry.positiveEdgeIds.join('\0');
        const existing = sharedNegGroups.get(groupKey);
        if (existing) existing.negIds.push(negId);
        else sharedNegGroups.set(groupKey, { positiveEdgeIds: entry.positiveEdgeIds, negIds: [negId] });
      }
    }

    // Verteilte geteilte Minus-Widerstände (für Serienketten wie bat -> mainSwitch -> busP)
    const distributedSharedMinusOhm = new Map<string, number>();
    const distributedSharedMissing = new Set<string>();
    // Parallele Plus-Kanten mit gemeinsamem Rückleiter (u --(e1,e2)--> mid --(R_m)--> v)
    const parallelMidpointByPosEdgeId = new Map<
      string,
      { readonly u: string; readonly mid: string; readonly v: string }
    >();

    let sharedGroupIdx = 0;
    for (const groupKey of [...sharedNegGroups.keys()].sort(compareIds)) {
      const group = sharedNegGroups.get(groupKey)!;
      // Parallele negative Kanten zwischen demselben Knotenpaar parallel schalten,
      // verschiedene Abschnitte (z. B. bat-shunt + shunt-busM) in Reihe summieren.
      const negOhmsByPair = new Map<string, number[]>();
      let groupMissing = false;
      for (const negId of [...group.negIds].sort(compareIds)) {
        const negEdge = edgeById.get(negId);
        if (!negEdge) continue;
        const { ohm, missing } = edgeSingleConductorOhm(negEdge);
        if (missing) groupMissing = true;
        const pairKey = unorderedEndpointKey(negEdge.source, negEdge.target);
        const list = negOhmsByPair.get(pairKey);
        if (list) list.push(ohm);
        else negOhmsByPair.set(pairKey, [ohm]);
      }

      let groupOhm = 0;
      for (const pairKey of [...negOhmsByPair.keys()].sort(compareIds)) {
        groupOhm += combineParallelOhms(negOhmsByPair.get(pairKey)!);
      }

      // Prüfen, ob alle `positiveEdgeIds` parallele Kanten zwischen demselben Endpunktpaar sind
      const firstPos = positiveEdgeById.get(group.positiveEdgeIds[0]!)!;
      const firstPairKey = unorderedEndpointKey(firstPos.source, firstPos.target);
      const allSameEndpoints = group.positiveEdgeIds.every((pid) => {
        const pos = positiveEdgeById.get(pid);
        return pos !== undefined && unorderedEndpointKey(pos.source, pos.target) === firstPairKey;
      });

      if (allSameEndpoints) {
        const [u, v] =
          compareIds(firstPos.source, firstPos.target) <= 0
            ? [firstPos.source, firstPos.target]
            : [firstPos.target, firstPos.source];
        const mid = `__SHARED_NEG_MID_${sharedGroupIdx++}__`;
        for (const pid of group.positiveEdgeIds) {
          parallelMidpointByPosEdgeId.set(pid, { u, mid, v });
        }
        resistors.push({
          a: mid,
          b: v,
          rBank: 0,
          rPlus: 0,
          rMinus: groupOhm,
          rCf: 0,
          totalR: groupOhm,
          hasMissing: groupMissing,
        });
      } else {
        const share = groupOhm / group.positiveEdgeIds.length;
        for (const pid of group.positiveEdgeIds) {
          distributedSharedMinusOhm.set(pid, (distributedSharedMinusOhm.get(pid) ?? 0) + share);
          if (groupMissing) distributedSharedMissing.add(pid);
        }
      }
    }

    // 3. Aktive positive DC-Kanten in Widerstands-Elemente übersetzen
    const edgeWeightById = new Map<string, number>();

    for (const edgeInfo of activeEdges) {
      let rMinus = 0;
      let missing = edgeInfo.hasMissingDimensions || distributedSharedMissing.has(edgeInfo.id);

      const pairedNegIds = dcReturnPairs.negativeEdgeIdsByPositiveEdgeId.get(edgeInfo.id);
      if (!pairedNegIds || pairedNegIds.length === 0) {
        // Kein getrennter Minus-Rückleiter modelliert → konservativer Fallback 2 · R_plus
        rMinus = edgeInfo.plusResistanceOhm;
      } else {
        const exclusiveNegOhms: number[] = [];
        for (const negId of pairedNegIds) {
          const entry = dcReturnPairs.byNegativeEdgeId.get(negId);
          const negEdge = edgeById.get(negId);
          if (!entry || !negEdge) continue;
          if (entry.positiveEdgeIds.length <= 1) {
            const { ohm, missing: negMissing } = edgeSingleConductorOhm(negEdge);
            if (negMissing) missing = true;
            exclusiveNegOhms.push(ohm);
          }
        }
        if (exclusiveNegOhms.length > 0) {
          rMinus += combineParallelOhms(exclusiveNegOhms);
        }
      }

      rMinus += distributedSharedMinusOhm.get(edgeInfo.id) ?? 0;

      // Kanten-Sicherung + je halber Übergangs-/Knotenwiderstand an Zwischenknoten (`u !== targetNodeId`)
      let rCf = edgeInfo.hasEdgeFuse ? UPSTREAM_FUSE_RESISTANCE_OHM : 0;
      if (edgeInfo.source !== targetNodeId) {
        rCf += nodeInternalResistanceOhm(nodeById.get(edgeInfo.source)) / 2;
      }
      if (edgeInfo.target !== targetNodeId) {
        rCf += nodeInternalResistanceOhm(nodeById.get(edgeInfo.target)) / 2;
      }

      const totalR = edgeInfo.plusResistanceOhm + rMinus + rCf;
      edgeWeightById.set(edgeInfo.id, totalR);

      const redirect = parallelMidpointByPosEdgeId.get(edgeInfo.id);
      const nodeA = redirect ? redirect.u : edgeInfo.source;
      const nodeB = redirect ? redirect.mid : edgeInfo.target;

      resistors.push({
        a: nodeA,
        b: nodeB,
        rBank: 0,
        rPlus: edgeInfo.plusResistanceOhm,
        rMinus,
        rCf,
        totalR,
        hasMissing: missing,
        edgeId: edgeInfo.id,
      });
    }

    // 4. Null-Ohm-Kanten (Regel M bei fehlenden Kabelmaßen oder Serien-Bank-Bus) kontrahieren
    const uf = new DeterministicUnionFind();
    for (const res of resistors) {
      if (res.totalR <= 0) {
        uf.union(res.a, res.b);
      }
    }

    const sourceRep = uf.find(VIRTUAL_SOURCE_ID);
    const targetRep = uf.find(targetNodeId);

    // Erreichbare Superknoten ab `__SOURCE__` über positive Leitwerte bestimmen
    const repAdj = new Map<string, Set<string>>();
    for (const res of resistors) {
      if (!(res.totalR > 0)) continue;
      const ra = uf.find(res.a);
      const rb = uf.find(res.b);
      if (ra === rb) continue;
      let setA = repAdj.get(ra);
      if (!setA) {
        setA = new Set<string>();
        repAdj.set(ra, setA);
      }
      setA.add(rb);
      let setB = repAdj.get(rb);
      if (!setB) {
        setB = new Set<string>();
        repAdj.set(rb, setB);
      }
      setB.add(ra);
    }

    const reachableReps = new Set<string>([sourceRep]);
    const rQueue: string[] = [sourceRep];
    let rHead = 0;
    while (rHead < rQueue.length) {
      const cur = rQueue[rHead++]!;
      for (const next of repAdj.get(cur) ?? []) {
        if (!reachableReps.has(next)) {
          reachableReps.add(next);
          rQueue.push(next);
        }
      }
    }

    if (!reachableReps.has(targetRep)) {
      theveninCache.set(cacheKey, null);
      return null;
    }

    const unknownReps = [...reachableReps].filter((rep) => rep !== sourceRep).sort(compareIds);
    const indexByRep = new Map<string, number>();
    unknownReps.forEach((rep, idx) => indexByRep.set(rep, idx));

    const n = unknownReps.length;
    const conductanceMatrix: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const rhs = new Array<number>(n).fill(0);

    for (const res of resistors) {
      if (!(res.totalR > 0)) continue;
      const ra = uf.find(res.a);
      const rb = uf.find(res.b);
      if (ra === rb) continue;
      if (!reachableReps.has(ra) || !reachableReps.has(rb)) continue;
      const g = 1 / res.totalR;
      const ia = indexByRep.get(ra);
      const ib = indexByRep.get(rb);
      if (ia !== undefined) {
        conductanceMatrix[ia]![ia] = conductanceMatrix[ia]![ia]! + g;
      }
      if (ib !== undefined) {
        conductanceMatrix[ib]![ib] = conductanceMatrix[ib]![ib]! + g;
      }
      if (ia !== undefined && ib !== undefined) {
        conductanceMatrix[ia]![ib] = conductanceMatrix[ia]![ib]! - g;
        conductanceMatrix[ib]![ia] = conductanceMatrix[ib]![ia]! - g;
      }
    }

    // 5. Einheitsstrom I = 1 A am Zielknoten einprägen → v[target] = R_th
    const targetIdx = indexByRep.get(targetRep);
    let potentials: number[] = [];
    if (targetIdx !== undefined) {
      rhs[targetIdx] = 1;
      const solved = solveLinearSystem(conductanceMatrix, rhs);
      if (!solved) {
        theveninCache.set(cacheKey, null);
        return null;
      }
      potentials = solved;
    }

    const potentialOf = (nodeId: string): number => {
      const rep = uf.find(nodeId);
      if (rep === sourceRep) return 0;
      const idx = indexByRep.get(rep);
      return idx === undefined ? 0 : potentials[idx]!;
    };

    // 6. Exakte Tellegen-Zerlegung der Widerstandsanteile (Σ i_k² · R_k = R_th)
    let bankRiOhm = 0;
    let upstreamPlusOhm = 0;
    let upstreamMinusOhm = 0;
    let contactAndFuseOhm = 0;
    let hasMissingDimensions = false;
    const carryingEdgeIds = new Set<string>();

    for (const res of resistors) {
      const ra = uf.find(res.a);
      const rb = uf.find(res.b);
      if (res.totalR <= 0) {
        if (res.hasMissing && reachableReps.has(ra)) {
          hasMissingDimensions = true;
        }
        if (res.edgeId !== undefined && reachableReps.has(ra)) {
          carryingEdgeIds.add(res.edgeId);
        }
        continue;
      }
      if (ra === rb) {
        // Durch parallele 0-Ω-Kante kurzgeschlossene Kante trägt keinen Strom
        continue;
      }
      if (!reachableReps.has(ra) || !reachableReps.has(rb)) continue;
      const dv = potentialOf(res.a) - potentialOf(res.b);
      const current = dv / res.totalR;
      const i2 = current * current;
      bankRiOhm += i2 * res.rBank;
      upstreamPlusOhm += i2 * res.rPlus;
      upstreamMinusOhm += i2 * res.rMinus;
      contactAndFuseOhm += i2 * res.rCf;
      if (Math.abs(current) > CURRENT_EPSILON) {
        if (res.hasMissing) hasMissingDimensions = true;
        if (res.edgeId !== undefined) carryingEdgeIds.add(res.edgeId);
      }
    }

    const targetNodeOhm = nodeInternalResistanceOhm(nodeById.get(targetNodeId));
    contactAndFuseOhm += targetNodeOhm;
    const totalTheveninOhm = potentialOf(targetNodeId) + targetNodeOhm;

    // Aktive Kanten- und Knotenlisten für Back-up-Prüfung deterministisch sortieren
    const activeEdgeIdsList = [...carryingEdgeIds].sort(compareIds);
    const activeNodeIdSet = new Set<string>();
    for (const eid of activeEdgeIdsList) {
      const info = positiveEdgeById.get(eid);
      if (!info) continue;
      if (nodeById.get(info.source)?.type !== 'battery') activeNodeIdSet.add(info.source);
      if (nodeById.get(info.target)?.type !== 'battery') activeNodeIdSet.add(info.target);
    }
    if (nodeById.get(targetNodeId)?.type !== 'battery') {
      activeNodeIdSet.add(targetNodeId);
    }
    const activeNodeIdsList = [...activeNodeIdSet].sort(compareIds);

    const shortest = computeShortestPathMeta(
      bankCtx.seedIds,
      targetNodeId,
      activeNodeIds,
      activeEdges,
      edgeWeightById
    );

    const result: SolvedNodeThevenin = {
      nodeId: targetNodeId,
      totalTheveninOhm,
      bankRiOhm,
      upstreamPlusOhm,
      upstreamMinusOhm,
      contactAndFuseOhm,
      edgeIds: shortest.edgeIds,
      nodeIds: shortest.nodeIds,
      activeEdgeIds: activeEdgeIdsList,
      activeNodeIds: activeNodeIdsList,
      hopCount: shortest.hopCount,
      hasMissingDimensions,
    };
    theveninCache.set(cacheKey, result);
    return result;
  };

  const buildResult = (
    bankCtx: ResolvedBankContext,
    solved: SolvedNodeThevenin | null,
    localLoopOhm: number,
    localMissing: boolean
  ): DcShortCircuitLocationResult => {
    const bankRiOhm = solved ? solved.bankRiOhm : bankCtx.bankRiOhm;
    const upstreamPlusResistanceOhm = solved?.upstreamPlusOhm ?? 0;
    const upstreamMinusResistanceOhm = solved?.upstreamMinusOhm ?? 0;
    const contactAndFuseResistanceOhm = solved?.contactAndFuseOhm ?? 0;
    const totalResistanceOhm = (solved ? solved.totalTheveninOhm : bankCtx.bankRiOhm) + localLoopOhm;
    return {
      ikA: bankCtx.bankVoltageV / totalResistanceOhm,
      totalResistanceOhm,
      bankRiOhm,
      upstreamPlusResistanceOhm,
      upstreamMinusResistanceOhm,
      localLoopResistanceOhm: localLoopOhm,
      contactAndFuseResistanceOhm,
      bankVoltageV: bankCtx.bankVoltageV,
      upstreamEdgeIds: solved?.edgeIds ?? [],
      upstreamNodeIds: solved?.nodeIds ?? [],
      hopCount: solved?.hopCount ?? 0,
      supplyNodeId: solved?.nodeId ?? null,
      hasMissingUpstreamDimensions: (solved?.hasMissingDimensions ?? false) || localMissing,
    };
  };

  const isBetterSupplyEndpoint = (a: SolvedNodeThevenin, b: SolvedNodeThevenin): boolean => {
    if (Math.abs(a.totalTheveninOhm - b.totalTheveninOhm) > 1e-12) {
      return a.totalTheveninOhm < b.totalTheveninOhm;
    }
    if (a.hopCount !== b.hopCount) return a.hopCount < b.hopCount;
    return compareIds(a.nodeId, b.nodeId) < 0;
  };

  const ikAtNodeLocation = (nodeId: string, bankId?: string): DcShortCircuitLocationResult | null => {
    const bankCtx = resolveBankContext(bankId);
    if (!bankCtx) return null;
    const solved = solveNodeThevenin(nodeId, bankId, null);
    return buildResult(bankCtx, solved, 0, false);
  };

  const ikAtEdgeLocation = (
    edgeId: string,
    fuseOffsetM: number | undefined,
    crossSectionMm2: number | undefined,
    bankId?: string
  ): DcShortCircuitLocationResult | null => {
    const bankCtx = resolveBankContext(bankId);
    if (!bankCtx) return null;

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
      return buildResult(bankCtx, null, localLoopOhm, localMissing);
    }

    // Quellseitigen Endpunkt mit kleinster Thevenin-Impedanz bestimmen (ohne `edgeId` selbst)
    const solvedSrc = solveNodeThevenin(edge.source, bankId, edgeId);
    const solvedTgt = solveNodeThevenin(edge.target, bankId, edgeId);

    const chosenSolved: SolvedNodeThevenin | null =
      solvedSrc && solvedTgt
        ? isBetterSupplyEndpoint(solvedSrc, solvedTgt)
          ? solvedSrc
          : solvedTgt
        : (solvedSrc ?? solvedTgt);

    return buildResult(bankCtx, chosenSolved, localLoopOhm, localMissing);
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
    const seedIds = resolveBankContext(bankId)?.seedIds ?? null;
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
      const key = `${candidate.host}:${candidate.hostId}:${candidate.label}:${candidate.ratedCurrentA}:${candidate.fuseType ?? ''}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push(candidate);
    };

    const excludedEdgeId = selfHost === 'edge' ? selfHostId : null;

    // Alle aktiven vorgelagerten Versorgungs-Kanten und -Knoten bis `location.supplyNodeId`
    // einbeziehen (nicht nur den einzelnen kürzesten Pfad), damit parallele geschützte
    // Einspeisungen (z. B. zwei Class-T-Slots oder Dual-Battery-Feeder) vollständig
    // als Schnittmenge geprüft werden.
    let candidateEdgeIds: readonly string[] = location.upstreamEdgeIds;
    let candidateNodeIds: readonly string[] = location.upstreamNodeIds;
    if (location.supplyNodeId !== null) {
      const solved = solveNodeThevenin(location.supplyNodeId, bankId, excludedEdgeId);
      if (solved) {
        candidateEdgeIds = solved.activeEdgeIds;
        candidateNodeIds = solved.activeNodeIds;
      }
    }

    // Vorgelagerte Kanten- und kantenbezogene FusedBusbar-Slot-Sicherungen
    for (const upEdgeId of candidateEdgeIds) {
      const upEdge = edgeById.get(upEdgeId);
      if (!upEdge) continue;
      pushCandidate(extractEdgeFuseCandidate(upEdge, nodeById));
      for (const slotCandidate of extractFusedBusbarSlotCandidates(upEdge, nodeById)) {
        pushCandidate(slotCandidate);
      }
    }

    // Vorgelagerte Sicherungsknoten (`fuse`)
    for (const upNodeId of candidateNodeIds) {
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

    // Sicherheitsprüfung: Trennt das Entfernen aller qualifizierten kanten- und
    // knotenbezogenen Organe JEDEN Batterie-Seed vollständig vom Versorgungsknoten?
    if (location.supplyNodeId !== null) {
      const blockedEdgeIds = new Set(qualified.filter((q) => q.host === 'edge').map((q) => q.hostId));
      const blockedNodeIds = new Set(qualified.filter((q) => q.host === 'node').map((q) => q.hostId));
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

    // Deterministisch das stärkste (höchstes Abschaltvermögen, sonst kleinste ID) wählen
    qualified.sort((a, b) => {
      if (b.breakingCapacityA !== a.breakingCapacityA) {
        return b.breakingCapacityA - a.breakingCapacityA;
      }
      return compareIds(`${a.host}:${a.hostId}:${a.label}`, `${b.host}:${b.hostId}:${b.label}`);
    });
    return qualified[0]!;
  };

  const topologicalRankOfEdge = (
    edgeId: string,
    bankId?: string
  ): { hopCount: number; upstreamResistanceOhm: number } => {
    const edge = edgeById.get(edgeId);
    if (!edge) return { hopCount: Number.POSITIVE_INFINITY, upstreamResistanceOhm: Number.POSITIVE_INFINITY };
    const solvedSrc = solveNodeThevenin(edge.source, bankId, edgeId);
    const solvedTgt = solveNodeThevenin(edge.target, bankId, edgeId);
    const chosen =
      solvedSrc && solvedTgt
        ? isBetterSupplyEndpoint(solvedSrc, solvedTgt)
          ? solvedSrc
          : solvedTgt
        : (solvedSrc ?? solvedTgt);
    if (!chosen) {
      return { hopCount: Number.POSITIVE_INFINITY, upstreamResistanceOhm: Number.POSITIVE_INFINITY };
    }
    return {
      hopCount: chosen.hopCount,
      upstreamResistanceOhm: Math.max(0, chosen.totalTheveninOhm - chosen.bankRiOhm),
    };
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
