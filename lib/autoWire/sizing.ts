import type { Node } from '../domain/graph'; // ARCH-001
import { resolveFusedBusbarPlusSlotForEdge } from '../domain/fusedBusbar';
import { VDE_SIZES, calculateCrossSection, isFuseFeasible, crossSectionForFuse } from '../electrical';
import { getCableCurrents } from '../electricalGraph/currentFlow';
import {
  addVolts,
  amps,
  maxAmps,
  meters,
  mm2,
  scaleVolts,
  subtractVolts,
  volts,
  ZERO_AMPS,
  ZERO_VOLTS,
  type Amps,
  type Meters,
  type Mm2,
  type Volts,
} from '../units';
import {
  DEFAULT_EDGE_LENGTH,
  MAX_CROSS_SECTION,
  MIN_CROSS_SECTION,
  VDE_MAX_DC_DROP_FRACTION,
  VDE_MAX_DC_DROP_PER_EDGE_FRACTION,
  crossSectionForDrop,
  edgeCrossSection,
  edgeVoltageDrop,
  isAutoWiredEdge,
  nextStandardCrossSection,
  planningLength,
  type CableEdge,
} from './primitives';
import { isVoltageDropStopType } from './validation';
import { cableSizingFor, clearDatasheetOnCrossSectionChange } from '../cableConditions';
import {
  resolveSolarEdgeFuseContext,
  solarArrayTopologyOf,
  solarDropBasisVoltageOf,
  solarEdgeDesignCurrentOf,
  solarEdgeFuseFloorOf,
  solarPanelEndOf,
} from '../solar'; // ELE-007
import {
  breakingCapacityAOf,
  isFuseType,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  shortCircuitAtFuseA,
  type FuseType,
} from '../shortCircuit'; // DOM-002
import { resolveDcReturnPairs } from '../electricalGraph/dcReturnPairs';
import { resolveDcVoltageIslands } from '../electricalGraph/dcVoltageIslands';
import { loadClassOf } from '../verify/graph';
import {
  MAX_CONDUCTOR_TEMPERATURE_C,
  REFERENCE_TEMPERATURE_C,
  voltageDropBudgetPercent,
} from '../verify/physics';
import { COPPER_TEMPERATURE_COEFFICIENT_PER_K } from '../materials';

// lib/autoWire/sizing.ts — Spannungsfall, Querschnitt- und Sicherungsdimensionierung (M6-6).

export type PathDropResult = { supply: Volts; any: Volts; hasSupplyPath: boolean };

export const NO_DROP: PathDropResult = { supply: ZERO_VOLTS, any: ZERO_VOLTS, hasSupplyPath: false };

const SUPPLY_ZERO_DROP: PathDropResult = { supply: ZERO_VOLTS, any: ZERO_VOLTS, hasSupplyPath: true };

type CableCurrentByEdgeId = ReturnType<typeof getCableCurrents>['byEdgeId'];
type PointLookup = (id: string) => Node['position'] | undefined;
type IndexedDropResult = { result: PathDropResult; hitCycle: boolean };

function currentFromMap(currentsByEdgeId: CableCurrentByEdgeId, edgeId: string): Amps {
  const operating = currentsByEdgeId.get(edgeId)?.operatingCurrent;
  return amps(operating ?? 0);
}

/**
 * Gruppiert alle nicht-AC-Kanten nach `edge.target` in ursprünglicher Array-Reihenfolge,
 * damit `cumulativeDropAt` und `chainOf` keine linearen Vollscans über `edges` ausführen.
 */
function buildIncomingDcEdges(edges: readonly CableEdge[]): Map<string, CableEdge[]> {
  const byTarget = new Map<string, CableEdge[]>();
  for (const edge of edges) {
    if (edge.data?.edgeDomain === 'AC_230V') continue;
    const list = byTarget.get(edge.target);
    if (list) {
      list.push(edge);
    } else {
      byTarget.set(edge.target, [edge]);
    }
  }
  return byTarget;
}

function cumulativeDropAtIndexed(
  nodeId: string,
  nodeMap: Map<string, Node>,
  pointOf: PointLookup,
  incomingByTarget: Map<string, CableEdge[]>,
  currentsByEdgeId: CableCurrentByEdgeId,
  visited: Set<string>,
  memo?: Map<string, PathDropResult>
): IndexedDropResult {
  if (visited.has(nodeId)) return { result: NO_DROP, hitCycle: true };
  const cached = memo?.get(nodeId);
  if (cached !== undefined) return { result: cached, hitCycle: false };

  const node = nodeMap.get(nodeId);
  if (!node) return { result: NO_DROP, hitCycle: false };
  if (node.type === 'battery' || node.type === 'powerstation' || node.type === 'shorePower') {
    return { result: SUPPLY_ZERO_DROP, hitCycle: false };
  }
  if (isVoltageDropStopType(node.type)) {
    return { result: NO_DROP, hitCycle: false };
  }

  const incoming = incomingByTarget.get(nodeId);
  if (!incoming || incoming.length === 0) {
    return { result: NO_DROP, hitCycle: false };
  }

  visited.add(nodeId);
  let supplyMax: Volts = ZERO_VOLTS;
  let anyMax: Volts = ZERO_VOLTS;
  let hasSupply = false;
  let hitCycle = false;
  try {
    for (const edge of incoming) {
      const I = currentFromMap(currentsByEdgeId, edge.id);
      const ownDrop = edgeVoltageDrop(
        I,
        planningLength(edge, pointOf) ?? DEFAULT_EDGE_LENGTH,
        edgeCrossSection(edge)
      );
      const sub = cumulativeDropAtIndexed(
        edge.source,
        nodeMap,
        pointOf,
        incomingByTarget,
        currentsByEdgeId,
        visited,
        memo
      );
      if (sub.hitCycle) hitCycle = true;

      const cumAny = addVolts(ownDrop, sub.result.any);
      if (cumAny > anyMax) anyMax = cumAny;
      if (sub.result.hasSupplyPath) {
        hasSupply = true;
        const cumSupply = addVolts(ownDrop, sub.result.supply);
        if (cumSupply > supplyMax) supplyMax = cumSupply;
      }
    }
  } finally {
    visited.delete(nodeId);
  }

  const result: PathDropResult = { supply: supplyMax, any: anyMax, hasSupplyPath: hasSupply };
  if (memo && !hitCycle) {
    memo.set(nodeId, result);
  }
  return { result, hitCycle };
}

/**
 * EINE Stromquelle für die Dimensionierung (AUDIT §2/§13): dasselbe
 * Topologie-Strommodell, das die Verifikations-Engine und die Kanten-Anzeige
 * bewerten. Die frühere Endpunkt-Heuristik (`calculateEdgeCurrent`) maß die
 * Kabel an der Gesamtlast des Endpunkts — eine 12-A-Last hinter einer
 * Sammelschiene dimensionierte den Batteriehauptstrang trotzdem für 12 A.
 *
 * `null` (nicht bestimmbar, Datenlücke) wird mit 0 A dimensioniert und von
 * der Live-Validierung als Lücke ausgewiesen — es wird kein Strom erfunden,
 * der die Leitung später „fehldimensioniert“ aussehen ließe, ohne dass der
 * Nutzer eine Zahl sieht.
 *
 * Performance (AUDIT §19): `getCableCurrents` ist Referenz-gecacht — in einer
 * Dimensionierungsrunde (gleiche nodes/edges-Referenzen) wird das Modell
 * genau EINMAL berechnet und von allen Kanten geteilt.
 */
export function modelCurrentOf(nodes: Node[], edges: CableEdge[], edgeId: string): Amps {
  return currentFromMap(getCableCurrents(nodes, edges).byEdgeId, edgeId);
}

/**
 * Kumulierter Spannungsfall — Spiegelbild von calculatePathVoltageDrop.
 * Versorgungspfad (Batterie/Landstrom) bevorzugt, parallele Ladezweige
 * fließen nicht in die Last-Bilanz.
 *
 * `@internal` — für Unit-Tests in `autoWire.test.ts` exportiert, um die
 * Rekursion gezielt gegen einen kleinen Fixture-Graphen prüfen zu können.
 */

export function cumulativeDropAt(
  nodeId: string,
  nodeMap: Map<string, Node>,
  edges: CableEdge[],
  nodes: Node[],
  sysVoltage: Volts,
  visited: Set<string>
): PathDropResult {
  void sysVoltage;
  const pointOf = (id: string) => nodeMap.get(id)?.position;
  const incomingByTarget = buildIncomingDcEdges(edges);
  const currentsByEdgeId = getCableCurrents(nodes, edges).byEdgeId;
  const memo = visited.size === 0 ? new Map<string, PathDropResult>() : undefined;
  return cumulativeDropAtIndexed(nodeId, nodeMap, pointOf, incomingByTarget, currentsByEdgeId, visited, memo)
    .result;
}

export function relevantCumulativeDrop(
  nodeId: string,
  nodeMap: Map<string, Node>,
  edges: CableEdge[],
  nodes: Node[],
  sysVoltage: Volts
): Volts {
  const result = cumulativeDropAt(nodeId, nodeMap, edges, nodes, sysVoltage, new Set());
  return result.hasSupplyPath ? result.supply : result.any;
}

/** Lastknoten (Verbraucher / Wechselrichter) an einem Kantenende, falls vorhanden. */
function dcLoadEndOf(source: Node | undefined, target: Node | undefined): Node | undefined {
  if (target?.type === 'consumer' || target?.type === 'inverter') return target;
  if (source?.type === 'consumer' || source?.type === 'inverter') return source;
  return undefined;
}

/**
 * Synchronisiert gepaarte DC-Plus- und Minus-Leiter (Hauptstränge über Shunt/
 * Hauptschalter/Sammelschienen/fusedBusbar sowie Verbraucher-/Wandler-Zweige)
 * über den gemeinsamen Rückleiter-Resolver (`resolveDcReturnPairs`), damit
 * Rückleiter nach Spannungsfall-, Slot-, Sicherungs-, Selektivitäts- und
 * Hauptschalter-Anhebungen niemals unterdimensioniert bleiben.
 *
 * Bestehende Querschnitte werden dabei niemals verkleinert.
 */
function syncPairedDcBranchConductors(
  dcEdges: readonly CableEdge[],
  nodes: readonly Node[],
  allEdges: readonly CableEdge[] = dcEdges
): void {
  const graphEdges = allEdges.length > 0 ? allEdges : dcEdges;
  const edgeById = new Map<string, CableEdge>();
  for (const edge of dcEdges) {
    edgeById.set(edge.id, edge);
  }
  const nodeById = new Map<string, Node>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const returnPairs = resolveDcReturnPairs(nodes, graphEdges);

  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of returnPairs.byNegativeEdgeId.values()) {
      if (entry.positiveEdgeIds.length === 0 || entry.reason === 'ambiguous') continue;
      const negEdge = edgeById.get(entry.negativeEdgeId);
      if (!negEdge) continue;

      let maxPosCs: Mm2 = MIN_CROSS_SECTION;
      const posEdges: CableEdge[] = [];
      for (const posId of entry.positiveEdgeIds) {
        const posEdge = edgeById.get(posId);
        if (!posEdge) continue;
        posEdges.push(posEdge);
        const posCs = edgeCrossSection(posEdge, MIN_CROSS_SECTION);
        if (posCs > maxPosCs) maxPosCs = posCs;
      }
      if (posEdges.length === 0) continue;

      const negCs = edgeCrossSection(negEdge, MIN_CROSS_SECTION);
      if (negCs < maxPosCs) {
        if (!negEdge.data) negEdge.data = {};
        negEdge.data.crossSection = maxPosCs;
        changed = true;
      }

      // Bei 1:1-Verbraucher-/Wechselrichter-Zweigen auch Plus an einen längeren
      // (dickeren) Rückleiter angleichen — erhält symmetrische Zweigdimensionierung.
      if (posEdges.length === 1) {
        const posEdge = posEdges[0]!;
        const pairedNegs = returnPairs.negativeEdgeIdsByPositiveEdgeId.get(posEdge.id) ?? [];
        const isLoadBranch =
          dcLoadEndOf(nodeById.get(negEdge.source), nodeById.get(negEdge.target)) !== undefined;
        if (isLoadBranch && pairedNegs.length === 1) {
          const updatedNegCs = edgeCrossSection(negEdge, MIN_CROSS_SECTION);
          if (edgeCrossSection(posEdge, MIN_CROSS_SECTION) < updatedNegCs) {
            if (!posEdge.data) posEdge.data = {};
            posEdge.data.crossSection = updatedNegCs;
            changed = true;
          }
        }
      }
    }
  }
}

function capturePriorCrossSections(
  edges: readonly CableEdge[],
  previousCrossSectionsByEdgeId?: ReadonlyMap<string, number>
): Map<CableEdge, number | undefined> {
  const priorByEdge = new Map<CableEdge, number | undefined>();
  for (const edge of edges) {
    const restoredPrior = previousCrossSectionsByEdgeId?.get(edge.id);
    if (restoredPrior !== undefined) {
      priorByEdge.set(edge, restoredPrior);
      continue;
    }
    const existing = edge.data?.crossSection;
    priorByEdge.set(
      edge,
      typeof existing === 'number' && Number.isFinite(existing) && existing > 0 ? existing : undefined
    );
  }
  return priorByEdge;
}

function invalidateDatasheetIfCrossSectionChanged(
  edge: CableEdge,
  priorCrossSection: number | undefined
): boolean {
  // Nutzerkanten behalten ihre Datenblattfelder unverändert (D1, analog `i2A` in `applyFuseSizes`).
  if (!isAutoWiredEdge(edge) || !edge.data) return false;
  const invalidated = clearDatasheetOnCrossSectionChange(
    edge.data,
    priorCrossSection,
    edge.data.crossSection
  );
  if (!invalidated.cleared) return false;
  edge.data = invalidated.data;
  return true;
}

function sizingForUpsizedCandidate(
  data: NonNullable<CableEdge['data']>,
  currentCs: number
): ReturnType<typeof cableSizingFor> {
  const invalidated = clearDatasheetOnCrossSectionChange(data, currentCs, -1);
  return cableSizingFor(invalidated.data);
}

/** Solar-Zuleitung (Panel → Laderegler): eigene Domäne, kein 12-V-Kreis. */

export function sizeDcEdges(
  dcEdges: CableEdge[],
  nodes: Node[],
  allEdges: CableEdge[],
  sysVoltage: Volts,
  nodeMap: Map<string, Node> = new Map(nodes.map((n) => [n.id, n])),
  /** Vorherige Querschnitte regenerierter Auto-Kanten zur Datenblatt-Invalidierung. */
  previousCrossSectionsByEdgeId?: ReadonlyMap<string, number>
): void {
  const priorCrossSectionByEdge = capturePriorCrossSections(dcEdges, previousCrossSectionsByEdgeId);
  const pointOf = (id: string) => nodeMap.get(id)?.position;
  const incomingByTarget = buildIncomingDcEdges(allEdges);
  const currentsByEdgeId = getCableCurrents(nodes, allEdges).byEdgeId;
  const dropMemo = new Map<string, PathDropResult>();
  const dropVisited = new Set<string>();
  const dropAt = (nodeId: string): Volts => {
    const { result } = cumulativeDropAtIndexed(
      nodeId,
      nodeMap,
      pointOf,
      incomingByTarget,
      currentsByEdgeId,
      dropVisited,
      dropMemo
    );
    return result.hasSupplyPath ? result.supply : result.any;
  };
  const dcIslands = resolveDcVoltageIslands(nodes, allEdges, { fallbackVoltageV: sysVoltage });
  const edgeNominalVoltage = (edge: CableEdge): Volts => {
    const islandId = dcIslands.islandIdByEdgeId.get(edge.id);
    const island = islandId ? dcIslands.islandById.get(islandId) : undefined;
    return island?.nominalVoltageV !== null && island?.nominalVoltageV !== undefined
      ? volts(island.nominalVoltageV)
      : sysVoltage;
  };
  const nodeNominalVoltage = (nodeId: string): Volts => {
    const islandId = dcIslands.islandIdByNodeId.get(nodeId);
    const island = islandId ? dcIslands.islandById.get(islandId) : undefined;
    return island?.nominalVoltageV !== null && island?.nominalVoltageV !== undefined
      ? volts(island.nominalVoltageV)
      : sysVoltage;
  };
  const loadDropBudgetOf = (loadNode: Node, basisVoltage: Volts): { limit: Volts; edgeCap: Volts } => {
    const budgetFraction = voltageDropBudgetPercent(loadClassOf(loadNode)) / 100;
    const limit = scaleVolts(basisVoltage, budgetFraction);
    const baseEdgeCap = scaleVolts(basisVoltage, VDE_MAX_DC_DROP_PER_EDGE_FRACTION);
    const edgeCap = limit < baseEdgeCap ? limit : baseEdgeCap;
    return { limit, edgeCap };
  };
  // AUDIT ELE-007 / NsMp: Panel-Zuleitungen bekommen ihr Drop-Budget an der
  // aufgelösten String-Vmp (z. B. ~38,8 V bei 2s statt pauschal 18 V).
  const topologyEdges = allEdges.length > 0 ? allEdges : dcEdges;
  const solarTopology = solarArrayTopologyOf(nodes, topologyEdges);
  const solarDropBudgetOf = (edge: CableEdge): { limit: Volts; edgeCap: Volts } => {
    const basis = solarDropBasisVoltageOf({ nodes, edges: topologyEdges, edge, topology: solarTopology });
    return {
      limit: scaleVolts(basis, VDE_MAX_DC_DROP_FRACTION),
      edgeCap: scaleVolts(basis, VDE_MAX_DC_DROP_PER_EDGE_FRACTION),
    };
  };
  const dcEdgeDropBudgetOf = (edge: CableEdge): { limit: Volts; edgeCap: Volts } => {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (
      edge.data?.edgeDomain === 'Solar' ||
      solarPanelEndOf(sourceNode, targetNode) !== undefined ||
      solarEdgeDesignCurrentOf(nodes, edge, topologyEdges, solarTopology) > 0
    ) {
      return solarDropBudgetOf(edge);
    }
    const basisVoltage = edgeNominalVoltage(edge);
    const loadNode = dcLoadEndOf(sourceNode, targetNode);
    if (loadNode) return loadDropBudgetOf(loadNode, basisVoltage);
    return {
      limit: scaleVolts(basisVoltage, VDE_MAX_DC_DROP_FRACTION),
      edgeCap: scaleVolts(basisVoltage, VDE_MAX_DC_DROP_PER_EDGE_FRACTION),
    };
  };

  const sizeEdge = (edge: CableEdge, allowedOwn: Volts): Mm2 => {
    const I = currentFromMap(currentsByEdgeId, edge.id);
    // AUDIT ELE-007: Solar-Zuleitungen (inkl. paralleler Strings und
    // PV-Passthrough-Kanten über Sicherungen, Leerrohre oder Sammelschienen)
    // werden thermisch UND im Spannungsfall mit dem Maximum aus Betriebsstrom
    // I und aggregiertem PV-Auslegungsstrom (≥ 1,25 × Σ Isc, IEC-62548-Kontext)
    // dimensioniert — nicht mit einem Einzelpanel-Wert.
    const pvDesignI = solarEdgeDesignCurrentOf(nodes, edge, topologyEdges, solarTopology);
    const sizingI = maxAmps(I, pvDesignI);
    const length = planningLength(edge, pointOf) ?? DEFAULT_EDGE_LENGTH;
    const currentCs = edgeCrossSection(edge, MIN_CROSS_SECTION);

    let requiredCs: Mm2 = MAX_CROSS_SECTION;
    if (allowedOwn > 0) {
      const need = crossSectionForDrop(sizingI, length, allowedOwn);
      // Rechnerischer Bedarf über der Normreihe bleibt bei 70 mm² gedeckelt;
      // nur ein tatsächlich vorhandener Nutzer-/Importquerschnitt (>70 mm²)
      // wird erhalten statt verkleinert.
      requiredCs = need > MAX_CROSS_SECTION ? MAX_CROSS_SECTION : nextStandardCrossSection(need);
    }
    // P0-3: Verlegebedingungen DIESER Leitung bestimmen die thermische
    // Grenze. Ohne Angabe delegiert `cableSizingFor` an den unveränderten
    // `lookupThermalCrossSection` (Golden Master byte-stabil).
    const sizing = cableSizingFor(edge.data ?? {});
    const thermal = sizing.thermalCrossSection(maxAmps(sizingI, ZERO_AMPS));
    const thermalCs = mm2(thermal.crossSectionMm2);
    const raw = mm2(Math.max(requiredCs, thermalCs, currentCs, MIN_CROSS_SECTION));
    if (raw <= MAX_CROSS_SECTION) return nextStandardCrossSection(raw);
    return currentCs > MAX_CROSS_SECTION ? currentCs : MAX_CROSS_SECTION;
  };

  // Direkte Aufrufe dieser Funktion (Unit-Tests, Validierung) dürfen Kanten
  // ohne `data` nicht mit `edge.data!` crashen lassen.
  // dropWarning wird zurückgesetzt: ein geänderter Plan kann eine früher
  // unrealisierbare Kette wieder lösbar machen; der Marker darf nicht
  // veralten.
  for (const edge of dcEdges) {
    if (!edge.data) edge.data = {};
    // ELE-007: Panel-Kanten an der aufgelösten String-Vmp, Lastkanten nach
    // Lastklasse (1 % für sensitive/charging/safety, 3 % für standard).
    const initialCap = dcEdgeDropBudgetOf(edge).edgeCap;
    edge.data.crossSection = sizeEdge(edge, initialCap);
    edge.data.dropWarning = false;
  }

  for (let iteration = 0; iteration < 20; iteration++) {
    let changed = false;
    for (const edge of dcEdges) {
      const I = currentFromMap(currentsByEdgeId, edge.id);
      const currentCs = edgeCrossSection(edge, MIN_CROSS_SECTION);
      const cumAtSource = dropAt(edge.source);
      const ownDrop = edgeVoltageDrop(I, planningLength(edge, pointOf) ?? DEFAULT_EDGE_LENGTH, currentCs);

      const { limit, edgeCap } = dcEdgeDropBudgetOf(edge);
      if (addVolts(cumAtSource, ownDrop) <= limit) continue;

      const remaining = cumAtSource >= limit ? ZERO_VOLTS : subtractVolts(limit, cumAtSource);
      const allowedOwn = remaining < edgeCap ? remaining : edgeCap;
      const finalCs = sizeEdge(edge, allowedOwn);
      if (finalCs > currentCs) {
        edge.data!.crossSection = finalCs;
        dropMemo.clear();
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Nacherschleife (AUDIT Issue 3): Das lokale Gate oben verdickt nur die
  // Kante selbst — Vorgelagertes bleibt dünn, und auf tiefen Ketten kann die
  // 3-%-Budgetverletzung bestehen bleiben, obwohl eine konforme Dimensionierung
  // existiert. Deshalb: Verletzung am Lastknoten auflösen, indem auf dessen
  // Versorgungspfad jeweils die Kante mit dem größten Eigenanteil um einen
  // Normschritt dicker wird. Ist jede Pfadkante bei MAX_CROSS_SECTION und das
  // Budget bleibt gerissen, markiert `dropWarning` den Pfad als fachlich
  // unrealisierbar, statt stillschweigend zu violating weiterzumachen.
  const chainOf = (nodeId: string, visited: Set<string>): CableEdge[] => {
    const node = nodeMap.get(nodeId);
    if (!node || visited.has(nodeId)) return [];
    if (node.type === 'battery' || node.type === 'shorePower' || isVoltageDropStopType(node.type)) {
      return [];
    }
    visited.add(nodeId);
    const chain: CableEdge[] = [];
    const incoming = incomingByTarget.get(nodeId);
    if (incoming) {
      for (const edge of incoming) {
        chain.push(edge);
        chain.push(...chainOf(edge.source, visited));
      }
    }
    return chain;
  };

  // Temperaturfaktor für die Verifikation bei 70 °C PVC-Leitertemperatur
  // gegenüber der 20-°C-Referenz (`edgeVoltageDrop`):
  //   ρ(70 °C) / ρ(20 °C) = 1 + α₂₀ · (70 − 20) ≈ 1,1965.
  // Damit hält jede durch AutoWire dimensionierte DC-Lastkette auch unter dem
  // konservativen Betriebspunkt von `verifyPlan` (VDR-002) das 3-%-Budget ein.
  const thermalDropFactor =
    1 + COPPER_TEMPERATURE_COEFFICIENT_PER_K * (MAX_CONDUCTOR_TEMPERATURE_C.PVC - REFERENCE_TEMPERATURE_C);

  for (const loadNode of nodes) {
    if (loadNode.type !== 'consumer' && loadNode.type !== 'inverter') continue;
    const loadDropLimit = loadDropBudgetOf(loadNode, nodeNominalVoltage(loadNode.id)).limit;
    const effectiveLimit = volts(loadDropLimit / thermalDropFactor);
    if (dropAt(loadNode.id) <= effectiveLimit) continue;
    const chain = chainOf(loadNode.id, new Set<string>());
    if (chain.length === 0) continue;
    // Termination: jede Iteration hebt genau eine Kante um einen Normschritt;
    // mehr als Kanten × Stufen ist unmöglich.
    const guardMax = dcEdges.length * VDE_SIZES.length + 1;
    for (let guard = 0; guard < guardMax; guard++) {
      if (dropAt(loadNode.id) <= effectiveLimit) break;
      let victim: CableEdge | undefined;
      let victimDrop: Volts = ZERO_VOLTS;
      for (const edge of chain) {
        if (!edge.data) edge.data = {};
        const cs = edgeCrossSection(edge, MIN_CROSS_SECTION);
        if (cs >= MAX_CROSS_SECTION) continue;
        const own = edgeVoltageDrop(
          currentFromMap(currentsByEdgeId, edge.id),
          planningLength(edge, pointOf) ?? DEFAULT_EDGE_LENGTH,
          cs
        );
        if (!victim || own > victimDrop) {
          victim = edge;
          victimDrop = own;
        }
      }
      if (!victim) {
        for (const edge of chain) {
          if (!edge.data) edge.data = {};
          edge.data.dropWarning = true;
        }
        break;
      }
      victim.data!.crossSection = nextStandardCrossSection(
        mm2(edgeCrossSection(victim, MIN_CROSS_SECTION) + 0.1)
      );
      dropMemo.clear();
    }
  }

  syncPairedDcBranchConductors(dcEdges, nodes, allEdges);

  // Veraltete Datenblatt-Strombelastbarkeit direkt nach der Querschnittsbestimmung
  // und VOR `applyFuseSizes` entfernen, damit `maxFuseForConditions` nicht gegen
  // den alten Querschnitt absichert.
  for (const edge of dcEdges) {
    invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSectionByEdge.get(edge));
  }
}

function isFusedBusbarSlotUnsafe(
  slotRating: number,
  fuseCurrent: number,
  cs: Mm2,
  sizing: ReturnType<typeof cableSizingFor>
): boolean {
  if (!sizing.valid) return true;
  if (fuseCurrent > 0 && slotRating < fuseCurrent) return true;
  const boundedCs = cs > MAX_CROSS_SECTION ? MAX_CROSS_SECTION : cs;
  return slotRating > sizing.maxFuse(boundedCs);
}

/** @internal für Unit-Tests exportiert. */

export function applyFuseSizes(
  dcEdges: CableEdge[],
  nodes: Node[],
  sysVoltage: Volts,
  nodeMap: Map<string, Node> = new Map(nodes.map((n) => [n.id, n])),

  /** ELE-005: volle Kantenliste für die Insel-BFS der Wechselrichter-Last. */
  allEdges: CableEdge[] = [],

  /** Vorherige Nennströme regenerierter Auto-Kanten zur Erkennung von Sicherungswechseln. */
  previousFuseSizesByEdgeId?: ReadonlyMap<string, number>,

  /** Vorherige Querschnitte regenerierter Auto-Kanten zur Datenblatt-Invalidierung. */
  previousCrossSectionsByEdgeId?: ReadonlyMap<string, number>
): void {
  const priorCrossSectionByEdge = capturePriorCrossSections(dcEdges, previousCrossSectionsByEdgeId);
  const priorFuseSizeByEdge = new Map<CableEdge, number | undefined>();
  for (const edge of dcEdges) {
    const restoredPrior = previousFuseSizesByEdgeId?.get(edge.id);
    if (restoredPrior !== undefined) {
      priorFuseSizeByEdge.set(edge, restoredPrior);
      continue;
    }
    const existing = edge.data?.fuseSize;
    priorFuseSizeByEdge.set(
      edge,
      typeof existing === 'number' && Number.isFinite(existing) && existing > 0 ? existing : undefined
    );
  }

  const topologyEdges = allEdges.length > 0 ? allEdges : dcEdges;
  const solarTopology = solarArrayTopologyOf(nodes, topologyEdges);
  const currentsByEdgeId = getCableCurrents(nodes, allEdges).byEdgeId;
  for (const edge of dcEdges) {
    if (!edge.sourceHandle?.includes('plus')) continue;
    if (!edge.data) edge.data = {};
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    // Der Abgang Batterie-Hauptschalter → Sammelschiene wird durch die
    // vorgelagerte Hauptsicherung (Batterie → Hauptschalter) geschützt. Eine
    // zweite identische Sicherung direkt hinter dem Schalter wäre doppelt und
    // würde eine falsche AMP-005-Selektivitätsverletzung erzeugen.
    if (
      sourceNode?.type === 'mainSwitch' &&
      (targetNode?.type === 'busbar' || targetNode?.type === 'fusedBusbar')
    ) {
      delete edge.data.fuseSize;
      delete edge.data.fuseType;
      delete edge.data.fuseMaxVoltageV;
      delete edge.data.fuseBreakingCapacity;
      delete edge.data.i2A;
      continue;
    }
    const I = currentFromMap(currentsByEdgeId, edge.id);
    // AUDIT ELE-007: Solar-Zuleitungen brauchen eine Sicherung ≥ 1,5625 × Σ Isc
    // über alle speisenden parallelen Strings (NEC 690.8 × 690.9 als
    // Modellannahme, Quellendoku in lib/solar.ts). Der höhere Wert steuert
    // Bump-Logik und selectFuseSize — der Querschnitt wächst bei Bedarf mit.
    const solarFloor = solarEdgeFuseFloorOf(nodes, edge, topologyEdges, solarTopology);
    const fuseCurrent = maxAmps(I, solarFloor);
    // P0-3: Querschnitt UND Sicherung derselben Leitung teilen EINE
    // Bedingungsableitung — sonst sicherte der Plan nach 0,7 ab, während
    // der Querschnitt bereits für 60 °C berechnet wurde.
    let sizing = cableSizingFor(edge.data ?? {});
    let cs: Mm2 = edgeCrossSection(edge, MIN_CROSS_SECTION);

    // Altpläne/Importe können Nicht-Normquerschnitte (z. B. 3 mm² oder 95 mm²)
    // enthalten. 95 mm² würde in FUSE_MAP einen RangeError auslösen; solche
    // Kabel werden auf die sichere Normbestung bei 70 mm² abgesichert und
    // als Warnung markiert. Querschnitte <70 mm² werden auf die Normreihe
    // angehoben (nie verkleinert).
    if (!VDE_SIZES.includes(cs)) {
      cs = nextStandardCrossSection(cs);
      edge.data.crossSection = cs;
      if (invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSectionByEdge.get(edge))) {
        sizing = cableSizingFor(edge.data);
      }
    }

    const resolvedBusbarSlot = resolveFusedBusbarPlusSlotForEdge(edge, sourceNode, targetNode);
    if (resolvedBusbarSlot) {
      // Die Sicherung sitzt physisch im `fusedBusbar`-Slot (Single Source of Truth):
      // keine Spiegelung auf Kantenfelder, und veraltete Spiegelwerte entfernen.
      delete edge.data.fuseSize;
      delete edge.data.fuseType;
      delete edge.data.fuseMaxVoltageV;
      delete edge.data.fuseBreakingCapacity;
      delete edge.data.fuseOffset;
      delete edge.data.i2A;
      const slotRating = resolvedBusbarSlot.slot.rating;
      if (sizing.valid && cs <= MAX_CROSS_SECTION && slotRating > sizing.maxFuse(cs)) {
        const candidateSizing =
          isAutoWiredEdge(edge) &&
          (edge.data.manufacturerIzA !== undefined || edge.data.installationCondition === 'datasheet')
            ? sizingForUpsizedCandidate(edge.data, cs)
            : sizing;
        const larger = VDE_SIZES.find(
          (s) => s > cs && s <= MAX_CROSS_SECTION && slotRating <= candidateSizing.maxFuse(s)
        );
        if (larger !== undefined) {
          cs = mm2(larger);
          edge.data.crossSection = cs;
          if (invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSectionByEdge.get(edge))) {
            sizing = cableSizingFor(edge.data);
          }
        }
      }
      edge.data.fuseWarning = isFusedBusbarSlotUnsafe(slotRating, fuseCurrent, cs, sizing);
      continue;
    }

    if (cs > MAX_CROSS_SECTION) {
      // Kein Norm-Fuse-Map-Eintrag für >70 mm². Größte bekannte Normstufe ist
      // konservativ (kleiner als die tatsächliche Belastbarkeit des Leiters).
      edge.data.fuseSize = sizing.selectFuse(fuseCurrent, MAX_CROSS_SECTION);
      edge.data.fuseWarning = !sizing.isFuseFeasible(fuseCurrent, MAX_CROSS_SECTION);
      continue;
    }

    // Wenn der Nennstrom die zulässige Sicherung für den Querschnitt
    // übersteigt, muss das Kabel hochdimensioniert werden (thermisch).
    // Eine Sicherung über dem Kabel-Maximalwert wäre Brandgefahr.
    if (!sizing.isFuseFeasible(fuseCurrent, cs)) {
      const candidateSizing =
        isAutoWiredEdge(edge) &&
        (edge.data.manufacturerIzA !== undefined || edge.data.installationCondition === 'datasheet')
          ? sizingForUpsizedCandidate(edge.data, cs)
          : sizing;
      const larger = VDE_SIZES.find((s) => s > cs && candidateSizing.isFuseFeasible(fuseCurrent, s));
      if (larger !== undefined) {
        cs = mm2(larger);
        edge.data.crossSection = cs;
        if (invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSectionByEdge.get(edge))) {
          sizing = cableSizingFor(edge.data);
        }
      } else {
        edge.data.fuseWarning = true;
      }
    }
    edge.data.fuseSize = sizing.selectFuse(fuseCurrent, cs);
  }

  // Nach Slot-Sizing und Sicherungs-Machbarkeits-Bumps gepaarte Rückleiter nachziehen.
  syncPairedDcBranchConductors(dcEdges, nodes, allEdges);

  // Selektivitäts-Koordination über passive Verteiler (AMP-005: I_n,upstream ≥ 1,6 × I_n,downstream):
  // Ohne diesen Lauf drückte AutoWire z. B. den 70-mm²-Batteriehauptstrang von
  // 100 A auf 60/80 A herunter und erzeugte gegen den nachgelagerten 50-/60-A-
  // Wechselrichterzweig erst selbst einen Selektivitätsverstoß (NON_COMPLIANT).
  // Nur machbare Anhebungen innerhalb der 70-mm²-/100-A-Modellgrenze werden
  // ausgeführt; Ladezweige (MPPT, Booster, AC-Lader → Sammelschiene) sind keine
  // vorgelagerte Hauptsicherung und bleiben unberührt.
  const plusOutgoingBySource = new Map<string, CableEdge[]>();
  const plusIncomingByTarget = new Map<string, CableEdge[]>();
  for (const edge of dcEdges) {
    if (!edge.sourceHandle?.includes('plus')) continue;
    const outgoing = plusOutgoingBySource.get(edge.source);
    if (outgoing) {
      outgoing.push(edge);
    } else {
      plusOutgoingBySource.set(edge.source, [edge]);
    }
    const incoming = plusIncomingByTarget.get(edge.target);
    if (incoming) {
      incoming.push(edge);
    } else {
      plusIncomingByTarget.set(edge.target, [edge]);
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    let raised = false;
    for (const node of nodes) {
      if (node.type !== 'busbar' && node.type !== 'fusedBusbar' && node.type !== 'fuse') continue;
      const downstreamEdges = plusOutgoingBySource.get(node.id);
      if (!downstreamEdges) continue;
      let maxDownstreamFuse = 0;
      for (const edge of downstreamEdges) {
        const slot = resolveFusedBusbarPlusSlotForEdge(
          edge,
          nodeMap.get(edge.source),
          nodeMap.get(edge.target)
        );
        const fuse = slot ? slot.slot.rating : Number(edge.data?.fuseSize ?? 0);
        if (Number.isFinite(fuse) && fuse > maxDownstreamFuse) maxDownstreamFuse = fuse;
      }
      if (maxDownstreamFuse <= 0) continue;
      const selectivityFloor = amps(maxDownstreamFuse * 1.6);
      if (!isFuseFeasible(selectivityFloor, MAX_CROSS_SECTION)) continue;

      const rawUpstreamEdges = plusIncomingByTarget.get(node.id);
      if (!rawUpstreamEdges) continue;
      // Pass-through-Hauptschalter ohne eigene Ausgangssicherung bis zur
      // vorgelagerten Batterie-Hauptsicherung durchlaufen.
      const upstreamEdges: CableEdge[] = [];
      for (const edge of rawUpstreamEdges) {
        const srcNode = nodeMap.get(edge.source);
        if (srcNode?.type === 'mainSwitch' && !(Number(edge.data?.fuseSize ?? 0) > 0)) {
          const beforeSwitch = plusIncomingByTarget.get(srcNode.id);
          if (beforeSwitch) upstreamEdges.push(...beforeSwitch);
        } else {
          upstreamEdges.push(edge);
        }
      }
      for (const upstream of upstreamEdges) {
        const srcNode = nodeMap.get(upstream.source);
        if (
          srcNode?.type !== 'battery' &&
          srcNode?.type !== 'powerstation' &&
          srcNode?.type !== 'busbar' &&
          srcNode?.type !== 'fusedBusbar' &&
          srcNode?.type !== 'fuse'
        ) {
          continue;
        }
        // Slot-geschützte `fusedBusbar`-Abgänge tragen ihre Sicherung im Knoten-Slot,
        // nicht auf `edge.data.fuseSize`.
        if (resolveFusedBusbarPlusSlotForEdge(upstream, srcNode, nodeMap.get(upstream.target))) {
          continue;
        }
        if (!upstream.data) upstream.data = {};
        let upstreamSizing = cableSizingFor(upstream.data);
        const currentFuse = Number(upstream.data.fuseSize ?? 0);
        // AMP-005 prüft das Verhältnis 1,6:1 erst ab 16 A vorgelagertem Nennstrom
        // (darunter ist nur upstream < downstream ein harter Fehler).
        const failsSelectivity =
          (currentFuse >= 16 && currentFuse < selectivityFloor) ||
          (currentFuse > 0 && currentFuse < maxDownstreamFuse);
        if (!failsSelectivity) continue;
        const requiredFloor =
          currentFuse >= 16 || maxDownstreamFuse >= 10 ? selectivityFloor : amps(maxDownstreamFuse);
        let cs = edgeCrossSection(upstream, MIN_CROSS_SECTION);
        if (cs > MAX_CROSS_SECTION) continue;
        if (!upstreamSizing.isFuseFeasible(requiredFloor, cs)) {
          const candidateSizing =
            isAutoWiredEdge(upstream) &&
            (upstream.data.manufacturerIzA !== undefined ||
              upstream.data.installationCondition === 'datasheet')
              ? sizingForUpsizedCandidate(upstream.data, cs)
              : upstreamSizing;
          const larger = VDE_SIZES.find((s) => s > cs && candidateSizing.isFuseFeasible(requiredFloor, s));
          if (larger === undefined) continue;
          cs = mm2(larger);
          upstream.data.crossSection = cs;
          if (invalidateDatasheetIfCrossSectionChanged(upstream, priorCrossSectionByEdge.get(upstream))) {
            upstreamSizing = cableSizingFor(upstream.data);
          }
        }
        const nextFuse = upstreamSizing.selectFuse(requiredFloor, cs);
        if (nextFuse > currentFuse) {
          upstream.data.fuseSize = nextFuse;
          raised = true;
        }
      }
    }
    if (!raised) break;
  }

  // Nach Selektivitäts-Anhebungen gepaarte Rückleiter (inkl. Shunt-/Busbar-Hauptstrang) nachziehen.
  syncPairedDcBranchConductors(dcEdges, nodes, allEdges);

  // Produktwechsel auf Auto-Kanten (analog store/slices/graphSlice.ts): sobald
  // sich `fuseSize` gegenüber dem vorherigen Lauf geändert hat (einschließlich
  // Selektivitäts-Anhebung), darf ein von `restorePreviousAutoEdgeData`
  // übernommener Datenblatt-Prüfstrom `i2A` nicht weiter gelten. Nutzerkanten
  // behalten ihre Datenblattfelder unverändert (D1).
  for (const edge of dcEdges) {
    if (!isAutoWiredEdge(edge) || !edge.data || edge.data.i2A === undefined) continue;
    const priorFuseSize = priorFuseSizeByEdge.get(edge);
    if (edge.data.fuseSize !== priorFuseSize) {
      delete edge.data.i2A;
    }
  }

  // Querschnitts-Synchronisierung über Batterie-Hauptschalter: der Abgang
  // (mainSwitch → busbar) trägt dieselbe vorgelagerte Hauptsicherung und muss
  // mindestens denselben Querschnitt führen (AMP-001).
  for (const edge of dcEdges) {
    if (!edge.sourceHandle?.includes('plus')) continue;
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (
      sourceNode?.type !== 'mainSwitch' ||
      (targetNode?.type !== 'busbar' && targetNode?.type !== 'fusedBusbar')
    )
      continue;
    const incoming = plusIncomingByTarget.get(sourceNode.id);
    if (!incoming || incoming.length === 0) continue;
    let maxUpstreamCs = edgeCrossSection(edge, MIN_CROSS_SECTION);
    for (const up of incoming) {
      const upCs = edgeCrossSection(up, MIN_CROSS_SECTION);
      if (upCs > maxUpstreamCs) maxUpstreamCs = upCs;
    }
    if (!edge.data) edge.data = {};
    edge.data.crossSection = maxUpstreamCs;
  }

  // Nach Hauptschalter-Sync gepaarte Rückleiter erneut synchronisieren.
  syncPairedDcBranchConductors(dcEdges, nodes, allEdges);

  // Nach allen Sicherungs-, Selektivitäts-, Hauptschalter- und Rückleiter-Anhebungen
  // veraltete Datenblatt-Strombelastbarkeiten auf geänderten Querschnitten entfernen.
  for (const edge of dcEdges) {
    invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSectionByEdge.get(edge));
  }
}

/** Standardlänge einer AC-Leitung ohne gespeicherte Länge. */

export const DEFAULT_AC_LENGTH: Meters = meters(2);

/**
 * EHEMALIGE AC-Endpunkt-Heuristik `acCurrentA` (2026-10 entfernt,
 * AUDIT §13 „eine Stromquelle"): sie maß 230-V-Leitungen an der
 * Insel-Gesamtlast des Endpunkts statt am tatsächlichen Durchfluss —
 * dieselbe Fehlerkategorie wie auf der DC-Seite (siehe
 * `docs/AUDIT-STROMBERECHNUNG-2026-10.md`). Alle AC- und DC-Stromwerte
 * kommen jetzt aus EINEM Topologie-Strommodell — `getCableCurrents`
 * (`lib/electricalGraph/currentFlow.ts`), hier über `modelCurrentOf`.
 * Die historische Implementation steht im Git-History dieses Files.
 */

/**
 * Modellierter Absicherungswert einer Landstromdose in A (ELEC-003).
 * `rating` ist bewusst als Absicherung/Anschlusswert definiert; fehlt er,
 * liefert die Funktion undefined und der Aufrufer entscheidet über Defaults.
 */
function shoreSupplyRating(node: Node | undefined): Amps | undefined {
  if (!node || node.type !== 'shorePower') return undefined;
  const rating = Number(node.data?.rating);
  if (!Number.isFinite(rating) || rating <= 0) return undefined;
  return amps(rating);
}

export function sizeAcEdges(
  edges: CableEdge[],
  nodes: Node[],
  /** Vorherige Querschnitte regenerierter Auto-Kanten zur Datenblatt-Invalidierung. */
  previousCrossSectionsByEdgeId?: ReadonlyMap<string, number>
): void {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const pointOf = (id: string) => nodeMap.get(id)?.position;
  for (const edge of edges) {
    if (edge.data?.edgeDomain !== 'AC_230V') continue;
    if (!edge.data) edge.data = {};
    const restoredPrior = previousCrossSectionsByEdgeId?.get(edge.id);
    const priorCrossSection =
      restoredPrior !== undefined
        ? restoredPrior
        : typeof edge.data.crossSection === 'number' &&
            Number.isFinite(edge.data.crossSection) &&
            edge.data.crossSection > 0
          ? edge.data.crossSection
          : undefined;
    // AUDIT ELE-004: Hier wurde bisher ein Datenblatt ERFUNDEN —
    // `acProtection ?? { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 }`
    // auf jede AC-Kante. Damit war der ehrliche `not-modeled`-Zweig der
    // Abschaltbedingung (lib/acProtection.ts) aus dem Produktpfad
    // unerreichbar: Die Prüfung lief gegen geratene Werte und meldete
    // „ok-with-assumption“. Mit geratener B-Charakteristik ist Zs,max =
    // 1,92 Ω (C: 0,96 Ω) — dieselbe Leitung hätte mit einem real verbauten
    // C16 versagt, ohne dass der Plan das gezeigt hätte (AUDIT §5: keine
    // erfundenen VDE-Aussagen).
    //
    // Nutzer-/Import-Angaben bleiben unangetastet; fehlen sie, sagt die
    // Live-Validierung ausdrücklich „Abschaltbedingung unbekannt“ und fragt
    // Bauform, Charakteristik und Icn im Inspektor ab.
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    const I = modelCurrentOf(nodes, edges, edge.id);
    const length = planningLength(edge, pointOf) ?? DEFAULT_AC_LENGTH;

    // AUDIT CRASH-001: calculateCrossSection gibt Nutzer-/Import-Querschnitte
    // > 70 mm² bewusst unverändert durch — der DC-Pfad (applyFuseSizes)
    // fängt das, der AC-Pfad reichte sie an calculateMaxFuse weiter und riss
    // mit RangeError den GESAMTEN AutoWire-Lauf. Symmetrisch zum DC-Pfad:
    // unbekannte Querschnitte auf die Normreihe anheben (nie verkleinern),
    // > 70 mm² auf die 70-mm²-Normbestung absichern + Warnmarke.
    let cs: Mm2 = edgeCrossSection(edge, MIN_CROSS_SECTION);
    if (!VDE_SIZES.includes(cs)) {
      cs = nextStandardCrossSection(cs);
      edge.data.crossSection = cs;
      invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSection);
    }
    // P0-3: EINE Bedingungsableitung für den gesamten AC-Pfad — auch für den
    // >70-mm²-Zweig. Vorher rechnete dieser Zweig mit FUSE_MAP/selectFuseSize
    // (Referenz), während der Normalzweig bereits die eigene I_z nutzte.
    let acSizing = cableSizingFor(edge.data ?? {});
    const rating = shoreSupplyRating(sourceNode) ?? shoreSupplyRating(targetNode);
    if (cs > MAX_CROSS_SECTION) {
      // Querschnitt bleibt unverändert (95 mm² niemals auf 70 schwächen);
      // gesichert wird auf die größte bekannte Normstufe (konservativ).
      // B3: Eine deklarierte Anschluss-Absicherung ist das reale Organ —
      // sie gewinnt, solange sie innerhalb der Normbestung liegt.
      const maxFuse = acSizing.maxFuse(MAX_CROSS_SECTION);
      edge.data.fuseSize =
        rating !== undefined && rating <= maxFuse ? rating : acSizing.selectFuse(I, MAX_CROSS_SECTION);
      edge.data.fuseWarning = !acSizing.valid || maxFuse === 0 || I > maxFuse;
      continue;
    }
    const candidateAcSizing =
      isAutoWiredEdge(edge) &&
      (edge.data.manufacturerIzA !== undefined || edge.data.installationCondition === 'datasheet')
        ? sizingForUpsizedCandidate(edge.data, cs)
        : acSizing;
    // ELEC-003 (B3): Eine deklarierte Anschluss-Absicherung ist das REALE
    // Schutzorgan der Leitung — dann muss der Querschnitt sie auch tragen
    // (I_B ≤ I_n ≤ I_z, DIN VDE 0100-430). Ohne diese Koordination stünde
    // z. B. 1,5 mm² (max. 10 A) unter einer 16-A-CEE: die Sicherung schützte
    // das Kabel nicht. Die Leitung wird deshalb auf den Querschnitt angehoben,
    // den die Absicherung verlangt (nie verkleinert — Nutzerwert bleibt Boden).
    let crossSection = calculateCrossSection(I, length, cs, 'AC_230V');
    const acThermal = acSizing.isReference ? null : acSizing.thermalCrossSection(I);
    if (acThermal && acThermal.crossSectionMm2 > crossSection) {
      crossSection = acThermal.crossSectionMm2;
    }
    if (rating !== undefined) {
      const protectionCs = acSizing.isReference
        ? crossSectionForFuse(rating)
        : VDE_SIZES.find((s) => (s === cs ? acSizing.maxFuse(s) : candidateAcSizing.maxFuse(s)) >= rating);
      if (protectionCs !== undefined && protectionCs > crossSection) {
        crossSection = protectionCs;
      }
    }
    // Sicherungs-Koordination I_b ≤ I_n ≤ I_z auch auf AC-Leitungen:
    // Reicht der thermische Querschnitt für keine Normsicherung ≥ I (z. B.
    // 2500 W = 10,87 A auf 1,5 mm² mit max. 10 A), auf die kleinste
    // realisierbare Normstufe anheben; außerhalb der Normreihe warnen.
    let fuseInfeasible = false;
    const currentAcSizing = crossSection === cs ? acSizing : candidateAcSizing;
    if (I > 0 && !currentAcSizing.isFuseFeasible(I, crossSection)) {
      const feasibleCs = VDE_SIZES.find((s) => s > crossSection && candidateAcSizing.isFuseFeasible(I, s));
      if (feasibleCs !== undefined) {
        crossSection = feasibleCs;
      } else {
        fuseInfeasible = true;
      }
    }
    edge.data.crossSection = crossSection;
    if (invalidateDatasheetIfCrossSectionChanged(edge, priorCrossSection)) {
      acSizing = cableSizingFor(edge.data);
    }
    // Die Sicherung ist die modellierte Anschluss-Absicherung, wenn der
    // Querschnitt sie trägt; sonst der Normwert ≥ Astlast ≤ Kabelträgigkeit
    // (selectFuseSize kapselt beides).
    edge.data.fuseSize =
      rating !== undefined && rating <= acSizing.maxFuse(crossSection)
        ? rating
        : acSizing.selectFuse(I, crossSection);
    // Nur Leitungen mit eigener Bedingung bekommen hier eine Warnmarke; der
    // Referenzpfad bleibt byte-stabil (Golden Master), solange die Leitung
    // realisierbar ist. Oberhalb der Modellgrenze wird auf beiden Pfaden
    // `fuseWarning = true` gesetzt.
    if (!acSizing.isReference || !acSizing.valid) {
      edge.data.fuseWarning =
        !acSizing.valid ||
        acSizing.maxFuse(crossSection) === 0 ||
        acThermal?.status === 'outside-model' ||
        I > acSizing.iz(crossSection) ||
        fuseInfeasible;
    } else if (fuseInfeasible) {
      edge.data.fuseWarning = true;
    }
  }
}

/**
 * AUDIT DOM-002: Auto-Wire vergibt die Sicherungs-BAUFORM mit. Bisher wurde
 * nur der Nennstrom (`fuseSize`) gewählt — der Kurzschluss-Check (Ik der
 * Batteriebank vs. Abschaltvermögen, useLiveValidation Rule A7) läge ohne
 * Bauform in JEDEM Auto-Plan als ungelöster Hinweis. Politik: die kleinste
 * Bauform, deren typisches Abschaltvermögen den Ik am Einbauort (Pol →
 * Sicherung, gedämpft über fuseOffset/Querschnitt) trägt. ATO nur bis 30 A
 * Nennstrom (Baugröße), darüber MEGA/ANL/MRBF, Spitzenbank (> MRBF-Deckel)
 * → Class T. Nutzer-Einträge und explizite Datenblatt-Werte gewinnen und
 * bleiben unangetastet. AC-Kanten: LS-Schalter/RCD-Modell, keine DC-Bauform.
 */
/**
 * Markiert **nicht ausführbare** DC-Dimensionierungen (AUDIT ELE-002/009).
 *
 * `applyFuseSizes` setzt den Marker bisher nur auf Plus-Kanten — die
 * Minus-Rückleitung führt aber denselben Strom. Im Referenzplan `acdc`
 * standen dadurch 7 von 14 Kanten mit 152,06 A auf 70 mm² (Iz_design =
 * 120,4 A, FUSE_MAP[70] = 100 A) da, davon 4 ganz ohne Marker: Ein Plan, der
 * so nicht ausführbar ist, sah im Datenbild vollständig unauffällig aus.
 *
 * Der Marker ist bewusst eine EIGENSCHAFT DER KANTE (nicht des Vorzeichens):
 * „für diesen Leiter existiert bei diesem Strom keine zulässige
 * Normsicherung“ gilt für Hin- und Rückweg. Die Live-Validierung liest ihn
 * und meldet ihn als kritisch — vorher schrieb AutoWire ihn an vier Stellen
 * und niemand las ihn (AUDIT ELE-009).
 *
 * Idempotent und rücksetzend: jeder Aufruf berechnet den Marker für jede
 * Kante neu, ein geänderter Plan kann eine früher unrealisierbare
 * Dimensionierung wieder lösbar machen.
 */
export function markInfeasibleSizing(
  dcEdges: CableEdge[],
  nodes: Node[],
  sysVoltage: Volts,
  allEdges: CableEdge[] = []
): void {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const topologyEdges = allEdges.length > 0 ? allEdges : dcEdges;
  const solarTopology = solarArrayTopologyOf(nodes, topologyEdges);
  for (const edge of dcEdges) {
    if (!edge.data) edge.data = {};
    const I = modelCurrentOf(nodes, allEdges, edge.id);
    const cs = edgeCrossSection(edge, MIN_CROSS_SECTION);
    const lookupCs = cs > MAX_CROSS_SECTION ? MAX_CROSS_SECTION : cs;
    // Plus-Leiter: schutzbezogen — keine Normsicherung trägt den Strom bei
    // diesem Querschnitt (I_B ≤ I_n ≤ I_z, isFuseFeasible kapselt das).
    // Solar-Plus-Leiter tragen den 1,5625×ΣIsc-Sicherungsboden (ELE-007).
    // Minus-Leiter: rein thermisch — eine Rückleitung wird nicht abgesichert,
    // maßgeblich ist Iz = Tabellenwert × 0,7. Beide Fälle sind für den Nutzer
    // derselbe Befund: „diese Leitung ist bei diesem Strom nicht ausführbar“.
    const isPlusConductor = edge.sourceHandle?.includes('plus') ?? false;
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    const solarFloor = isPlusConductor
      ? solarEdgeFuseFloorOf(nodes, edge, topologyEdges, solarTopology)
      : ZERO_AMPS;
    const checkCurrent = maxAmps(I, solarFloor);
    const sizing = cableSizingFor(edge.data ?? {});
    const noStandardFuse = isPlusConductor && sizing.maxFuse(lookupCs) === 0;
    const infeasible = isPlusConductor
      ? !sizing.isFuseFeasible(checkCurrent, lookupCs)
      : checkCurrent > sizing.iz(lookupCs);
    const fusedBusbarSlot = isPlusConductor
      ? resolveFusedBusbarPlusSlotForEdge(edge, sourceNode, targetNode)
      : null;
    const slotUnsafe =
      fusedBusbarSlot !== null
        ? isFusedBusbarSlotUnsafe(fusedBusbarSlot.slot.rating, checkCurrent, cs, sizing)
        : false;
    // Ungültige Verlegebedingungen sind eine DATENLÜCKE, kein Rechenfehler:
    // die Leitung wird als nicht ausführbar markiert, statt still mit der
    // 30-°C-Referenz weiterzurechnen (Regel M).
    edge.data.fuseWarning = !sizing.valid || noStandardFuse || (checkCurrent > 0 && infeasible) || slotUnsafe;
  }
}

const FUSE_TYPE_CANDIDATES: readonly FuseType[] = ['ato', 'mega', 'midi', 'anl', 'mrbf', 'classT'];

function clearAutoEdgeFuseMetadata(data: NonNullable<CableEdge['data']>): void {
  delete data.fuseType;
  delete data.fuseMaxVoltageV;
  delete data.fuseBreakingCapacity;
  delete data.i2A;
}

export function applyFuseTypes(
  dcEdges: CableEdge[],
  nodes: Node[],
  sysVoltage: number,
  allEdges: readonly CableEdge[] = dcEdges
): void {
  const batteries = nodes.filter((n) => n.type === 'battery');
  const dcIslands = resolveDcVoltageIslands(nodes, allEdges, { fallbackVoltageV: sysVoltage });
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  let solarTopology: ReturnType<typeof solarArrayTopologyOf> | undefined;

  // Batterie-nahe Hauptkanten zuerst bewerten, damit nachgelagerte Abzweige
  // anschließend einen vorhandenen vorgelagerten Back-up-Schutz (z. B. Class T /
  // MRBF an der Batterie, IEC 60364-4-43 §434.5.1) erkennen können.
  const orderedEdges = [...dcEdges].sort((a, b) => {
    const aAtBattery =
      nodeMap.get(a.source)?.type === 'battery' || nodeMap.get(a.target)?.type === 'battery' ? 0 : 1;
    const bAtBattery =
      nodeMap.get(b.source)?.type === 'battery' || nodeMap.get(b.target)?.type === 'battery' ? 0 : 1;
    return aAtBattery - bAtBattery;
  });

  const hasUpstreamBackupForIsland = (
    edge: CableEdge,
    islandId: string | undefined,
    evalVoltage: number,
    requiredIkA: number
  ): boolean => {
    const isAtBattery =
      nodeMap.get(edge.source)?.type === 'battery' || nodeMap.get(edge.target)?.type === 'battery';
    if (isAtBattery) return false;
    for (const candidate of allEdges) {
      if (candidate.id === edge.id) continue;
      const candData = candidate.data;
      const candFuseA = Number(candData?.fuseSize);
      if (!candData || !(candFuseA > 0)) continue;
      if (candData.edgeDomain === 'AC_230V' || candData.edgeDomain === 'Solar') continue;
      if (islandId !== undefined && dcIslands.islandIdByEdgeId.get(candidate.id) !== islandId) continue;
      const candAtBattery =
        nodeMap.get(candidate.source)?.type === 'battery' ||
        nodeMap.get(candidate.target)?.type === 'battery';
      if (!candAtBattery) continue;
      const candType = candData.fuseType;
      const candExplicitBreaking =
        typeof candData.fuseBreakingCapacity === 'number' &&
        Number.isFinite(candData.fuseBreakingCapacity) &&
        candData.fuseBreakingCapacity > 0
          ? candData.fuseBreakingCapacity
          : undefined;
      if (isFuseType(candType) && !isFuseTypeRatedForCurrent(candType, candFuseA)) continue;
      const candBreaking = breakingCapacityAOf(candType, candExplicitBreaking, evalVoltage);
      if (candBreaking !== null && candBreaking >= requiredIkA) {
        return true;
      }
    }
    return false;
  };

  for (const edge of orderedEdges) {
    const data = edge.data;
    const fuseSizeA = Number(data?.fuseSize);
    if (!data || !(fuseSizeA > 0)) continue;
    if (data.edgeDomain === 'AC_230V') continue;
    const isAutoEdge = isAutoWiredEdge(edge);
    const hasFuseType = isFuseType(data.fuseType);
    const explicitBreakingCapacityA =
      typeof data.fuseBreakingCapacity === 'number' &&
      Number.isFinite(data.fuseBreakingCapacity) &&
      data.fuseBreakingCapacity > 0
        ? data.fuseBreakingCapacity
        : null;
    const explicitMaxVoltageV =
      typeof data.fuseMaxVoltageV === 'number' &&
      Number.isFinite(data.fuseMaxVoltageV) &&
      data.fuseMaxVoltageV > 0
        ? data.fuseMaxVoltageV
        : null;

    // Nutzerkanten behalten gültige eingetragene Bauform / Abschaltvermögen unverändert (D1).
    // Liegt der (ggf. durch AutoWire neu berechnete) Nennstrom jedoch außerhalb des
    // Katalogbereichs der gespeicherten Bauform (z. B. 20 A bei MIDI 30–200 A) und
    // existiert kein expliziter Datenblattwert, MUSS eine katalogkonforme Bauform
    // neu gewählt werden (Bug 2).
    const fuseTypeOutOfCatalog = hasFuseType && !isFuseTypeRatedForCurrent(data.fuseType, fuseSizeA);
    if (!isAutoEdge && (explicitBreakingCapacityA !== null || (hasFuseType && !fuseTypeOutOfCatalog))) {
      continue;
    }

    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    const isSolar = data.edgeDomain === 'Solar' || solarPanelEndOf(sourceNode, targetNode) !== undefined;

    let evalVoltage: number;
    let ik: number | null;
    let edgeIslandId: string | undefined;
    if (isSolar) {
      solarTopology ??= solarArrayTopologyOf(nodes, allEdges);
      const pvContext = resolveSolarEdgeFuseContext(edge, sourceNode, targetNode, solarTopology);
      if (pvContext.status !== 'resolved') {
        if (isAutoEdge) clearAutoEdgeFuseMetadata(data);
        continue; // Fehlende/unberechenbare Kalt-Voc oder Isc → ehrlich nichts erfinden
      }
      evalVoltage = pvContext.coldVocV;
      ik = pvContext.faultCurrentA;
    } else {
      edgeIslandId = dcIslands.islandIdByEdgeId.get(edge.id);
      const island = edgeIslandId ? dcIslands.islandById.get(edgeIslandId) : undefined;
      if (
        island &&
        (island.status === 'voltage-conflict' ||
          island.status === 'unassigned-bank-topology' ||
          island.nominalVoltageV === null)
      ) {
        if (isAutoEdge) clearAutoEdgeFuseMetadata(data);
        continue; // Inselspannung / Banktopologie nicht eindeutig → ehrlich nichts erfinden
      }
      evalVoltage = island?.nominalVoltageV ?? sysVoltage;
      const bankId = island?.supplyingBank?.id;
      ik = shortCircuitAtFuseA(
        batteries,
        data.fuseOffset,
        data.crossSection,
        evalVoltage,
        dcIslands.batteryBanks,
        bankId
      );
      if (ik === null) {
        if (isAutoEdge) clearAutoEdgeFuseMetadata(data);
        continue; // Bank nicht schätzbar → ehrlich nichts erfinden
      }
    }

    // Übernommene Bauform verwerfen, wenn der Nennstrom außerhalb ihres
    // Katalogbereichs liegt (z. B. 10-A-MRBF oder 20-A-MIDI). Erst nach
    // gesicherter Spannungs-/Inselauflösung ausführen, damit Nutzerkanten auf
    // ungeklärten Inseln (z. B. unassigned-bank-topology) unangetastet bleiben (D1).
    let currentFuseTypeValid = hasFuseType;
    let currentBreakingCapacityA = explicitBreakingCapacityA;
    let currentMaxVoltageV = explicitMaxVoltageV;
    if (fuseTypeOutOfCatalog) {
      clearAutoEdgeFuseMetadata(data);
      currentFuseTypeValid = false;
      currentBreakingCapacityA = null;
      currentMaxVoltageV = null;
    }

    if (isAutoEdge) {
      if (currentFuseTypeValid) {
        const voltageValid =
          currentMaxVoltageV !== null
            ? evalVoltage <= currentMaxVoltageV
            : isFuseTypeRatedForVoltage(data.fuseType, evalVoltage);
        const effectiveBreakingCapacityA = breakingCapacityAOf(
          data.fuseType,
          currentBreakingCapacityA ?? undefined,
          evalVoltage
        );
        const breakingCapacityValid =
          effectiveBreakingCapacityA !== null &&
          (effectiveBreakingCapacityA >= ik ||
            (!isSolar && hasUpstreamBackupForIsland(edge, edgeIslandId, evalVoltage, ik)));
        if (voltageValid && breakingCapacityValid) {
          continue;
        }
        clearAutoEdgeFuseMetadata(data);
      } else if (currentBreakingCapacityA !== null) {
        const voltageValid = currentMaxVoltageV === null || evalVoltage <= currentMaxVoltageV;
        const breakingCapacityValid = currentBreakingCapacityA >= ik;
        if (voltageValid && breakingCapacityValid) {
          continue;
        }
        delete data.fuseMaxVoltageV;
        delete data.fuseBreakingCapacity;
        delete data.i2A;
      } else if (currentMaxVoltageV !== null && evalVoltage > currentMaxVoltageV) {
        delete data.fuseMaxVoltageV;
        delete data.i2A;
      }
    }

    // Kandidaten nach Spannungsfestigkeit UND realem Katalog-Nennstrombereich
    // filtern, aufsteigend nach wirksamem Abschaltvermögen sortieren und die
    // kleinste tragende Bauform stempeln. Reicht bei einem nachgelagerten
    // Abzweig (z. B. 5–25 A ATO) das eigene Abschaltvermögen nicht aus, deckt
    // aber eine vorgeschaltete Batterie-Hauptsicherung (Class T / MRBF) I_k ab
    // (Back-up-Schutz nach IEC 60364-4-43 §434.5.1), wird die kleinste
    // katalogkonforme Bauform (z. B. ATO) gestempelt. Passt keine Bauform,
    // bleibt `fuseType` ehrlich ungesetzt (Regel M — kein stiller Fallback).
    const nominees = FUSE_TYPE_CANDIDATES.filter(
      (t) => isFuseTypeRatedForVoltage(t, evalVoltage) && isFuseTypeRatedForCurrent(t, fuseSizeA)
    ).sort(
      (a, b) =>
        (breakingCapacityAOf(a, undefined, evalVoltage) ?? 0) -
        (breakingCapacityAOf(b, undefined, evalVoltage) ?? 0)
    );
    const chosen =
      nominees.find((t) => (breakingCapacityAOf(t, undefined, evalVoltage) ?? 0) >= ik) ??
      (!isSolar && nominees.length > 0 && hasUpstreamBackupForIsland(edge, edgeIslandId, evalVoltage, ik)
        ? nominees[0]
        : undefined);
    if (chosen !== undefined) {
      data.fuseType = chosen;
    }
  }
}
