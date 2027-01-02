/**
 * lib/autoWire.ts — Fassade des Auto-Wiring-Systems.
 *
 * Modularisiert (M6-6) in:
 *
 *   lib/autoWire/primitives.ts  Konstanten, Kantenzugriff, Spannungsfall-Formeln
 *   lib/autoWire/validation.ts  Klassifikation (Starter, Busbar, AC/Solar/DC)
 *   lib/autoWire/sizing.ts      Querschnitt, Sicherungen, Spannungsfall-Caches
 *   lib/autoWire/routing.ts     Rails, Node-/Edge-Erzeugung, Nutzerkanten-Heilung
 *
 * Diese Datei hält die Orchestrierung (performAutoWiring) und definiert die
 * öffentliche API. Anrufer (Store-Slice, Tests) importieren unverändert
 * 'lib/autoWire'.
 *
 * Topologie (Best Practice, DIN VDE 0100-721 / 0298-4):
 *
 *   Batterie+  --(≤20 cm, abgesichert)-->  Plus-Busbar  --> Sicherungskasten --> 12V-Verbraucher
 *                                             |-- Wechselrichter (eigene Leitungssicherung)
 *                                             |-- Ladequellen (MPPT, Booster, Ladegerät)
 *
 *   Batterie-  --(≤20 cm)-->  Smart Shunt  --> Minus-Busbar --> Rückleiter / Masse
 *
 * Der Shunt sitzt ausschließlich in der Minus-Leitung. Plus/Minus-Busbars
 * werden wiederverwendet, wenn der Plan sie bereits enthält. Vorhandene
 * Nutzer-Kanten bleiben erhalten, unsichere Pfade (Shunt-Bypass,
 * Direktverbindung Batterie→Verbraucher, Laderegler direkt auf die Batterie)
 * werden in die Ziel-Topologie eingefädelt statt parallel verdoppelt.
 *
 * Einheiten (seit K1c)
 * ====================
 * Ströme, Spannungen, Längen und Querschnitte sind Branded Types aus
 * `lib/units.ts`. Vertauschte Argumente (`sizeDcEdges(…, length, current)`)
 * sind damit Compilezeit-Fehler. Die Kanten-Daten selbst (`edge.data.length`,
 * `edge.data.crossSection`) bleiben primitive Zahlen, weil sie serialisiert
 * und von React Flow durchgereicht werden; gelesen wird an genau einer Stelle
 * geprüft (`edgeLength`, `edgeCrossSection`).
 */

import type { Node } from './domain/graph'; // ARCH-001: Domäne statt React-Flow-Typen
import { resolveFusedBusbarPlusSlotForEdge } from './domain/fusedBusbar';
import { pruneConduitNodes } from './conduitAssignments';
import { getBaseBatteryVoltage, getSystemVoltage, isStarterBatteryLabel } from './vde-standards';
import {
  addWatts,
  currentFromPower,
  meters,
  mm2,
  parseQuantity,
  quantityOr,
  watts,
  ZERO_WATTS,
} from './units';
import {
  AUTO_EDGE_PREFIX,
  isAutoWiredEdge,
  connectionKey,
  edgeCrossSection,
  batteryVoltagesCompatible,
  chemistriesParallelSafe,
  planningLength,
  type CableEdge,
} from './autoWire/primitives';
import { isAcEdge, isSolarEdge, isStarterBattery } from './autoWire/validation';
import { isFuseType } from './shortCircuit'; // DOM-002: Datenblattwerte der Sicherung
import type { CableEdgeData } from './domain/cableEdgeData';
import { applyFlowLayout } from './autoWire/placement';
import {
  sizeDcEdges,
  applyFuseSizes,
  applyFuseTypes,
  markInfeasibleSizing,
  sizeAcEdges,
} from './autoWire/sizing';
import { BUILTIN_COMPONENT_DEFAULTS } from './domain/componentDefaults';
import { handlePolarity } from './domain/connectionPolicy';
import { handleDomain } from './domain/handleDomains';
import { fusedBusbarSlotHandleId, type FusedBusbarSlotNumber } from './domain/fusedBusbar';
import {
  acSourceHandleFor,
  buildDictionaries,
  ensureNode,
  addDcEdge,
  addDcSeriesEdge,
  addAcEdge,
  FusedBusbarSlotAllocator,
  resolvePowerstationDcDistribution,
  resolveRails,
  findOrCreate,
  healUserEdges,
  pickHouseBattery,
  pickExistingStarter,
  type FusedBusbarBranchRole,
} from './autoWire/routing';
import { createConflictCollector, type AutoWireReport, type ConflictCollector } from './autoWire/conflicts';
import { addDesignBudgetConflicts } from './autoWire/designBudget';
import { deriveBatteryBanks, primaryHouseBank, type BatteryBank } from './electricalGraph/batteryBank';
import {
  buildAcSystem,
  isCombiTransferInverter,
  isInterlockedTransferSwitch,
  resolveAcSourceForLoad,
} from './electricalGraph/acSystem';
import { compareIds } from './sortOrder';
import { safeText } from './safeText';
import { estimateVehicleCableRuns, findVehicleTemplate } from './onboardingPlan';

export { isStarterBatteryLabel };
export {
  cumulativeDropAt,
  relevantCumulativeDrop,
  sizeDcEdges,
  applyFuseSizes,
  sizeAcEdges,
  type VoltageDropDomain,
} from './autoWire/sizing';
export {
  resolvePowerstationDcDistribution,
  resolveRails,
  healUserEdges,
  pickHouseBattery,
} from './autoWire/routing';
export type { AutoWireReport } from './autoWire/conflicts';

/** Stable identity for one generated cable, including parallel AC/DC domains. */
function autoEdgeIdentityKey(edge: CableEdge): string {
  return JSON.stringify([
    edge.source,
    edge.target,
    edge.sourceHandle ?? '',
    edge.targetHandle ?? '',
    edge.data?.edgeDomain ?? '',
  ]);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Canonical top-to-bottom, left-to-right order for node-category traversals. */
function stableNodeOrder(nodes: readonly Node[]): Node[] {
  return [...nodes].sort((left, right) => {
    const leftY = Number.isFinite(left.position?.y) ? left.position.y : 0;
    const rightY = Number.isFinite(right.position?.y) ? right.position.y : 0;
    const leftX = Number.isFinite(left.position?.x) ? left.position.x : 0;
    const rightX = Number.isFinite(right.position?.x) ? right.position.x : 0;
    return leftY - rightY || leftX - rightX || compareStrings(left.id, right.id);
  });
}

/**
 * Ergebnis eines AutoWire-Laufs.
 *
 * `report` (V2) ist NEU und bewusst Teil des Rückgabewerts, nicht eines
 * Seitenkanals: Ein Lauf, der Nutzerkanten umlegt oder eine Frage offen
 * lässt, muss das dem Aufrufer mitteilen können. Bestehende Aufrufer, die
 * `{ nodes, edges }` destrukturieren, bleiben unverändert gültig.
 */
export type AutoWireResult = { nodes: Node[]; edges: CableEdge[]; report: AutoWireReport };

export interface AutoWireOptions {
  /** Optionales Fahrzeugprofil aus dem Onboarding — bestimmt Standard-Leitungslängen. */
  vehicleTemplateId?: string | null;
  /** Optionale geroutete Kabellängen in Canvas-Pixeln (`edgeId` → px) zur Spannungsfall-Dimensionierung. */
  routeLengthPxByEdgeId?: Readonly<Record<string, number>>;
}

/**
 * Weist allen erzeugten Auto-Kanten stabile, deterministische IDs zu und
 * erhält frühere Auto-IDs anhand der Verbindungsidentität.
 */
function assignStableAutoEdgeIds(
  newEdges: CableEdge[],
  userEdges: readonly CableEdge[],
  previousAutoEdgeIdsByConnection: ReadonlyMap<string, string[]>
): void {
  const orderedAutoEdges = [...newEdges];
  const assignedIds = new Set(userEdges.map((edge) => edge.id));
  const reservedIds = new Set(assignedIds);
  for (const ids of previousAutoEdgeIdsByConnection.values()) {
    for (const id of ids) reservedIds.add(id);
  }
  const preservedAutoEdges = new Set<CableEdge>();
  for (const edge of orderedAutoEdges) {
    const previousIds = previousAutoEdgeIdsByConnection.get(autoEdgeIdentityKey(edge));
    const previousId = previousIds?.find((id) => !assignedIds.has(id));
    if (previousId === undefined) continue;
    edge.id = previousId;
    assignedIds.add(previousId);
    preservedAutoEdges.add(edge);
  }

  let nextEdgeNumber = 1;
  for (const edge of orderedAutoEdges) {
    if (preservedAutoEdges.has(edge)) continue;
    const prefix = edge.data?.edgeDomain === 'AC_230V' ? 'e-auto-ac-' : AUTO_EDGE_PREFIX;
    let id = `${prefix}${nextEdgeNumber++}`;
    while (reservedIds.has(id)) id = `${prefix}${nextEdgeNumber++}`;
    edge.id = id;
    reservedIds.add(id);
  }
}

interface RestoredAutoEdgeMetadata {
  previousFuseSizesByEdgeId: Map<string, number>;
  previousCrossSectionsByEdgeId: Map<string, number>;
}

/**
 * Überträgt Nutzerangaben (Länge inkl. `lengthIsAssumption`, Verlegebedingungen,
 * Schutzorgan-Datenblattwerte) von Auto-Kanten früherer Läufe auf neu erzeugte
 * Auto-Kanten derselben Verbindung (AUDIT D3).
 */
function restorePreviousAutoEdgeData(
  newEdges: readonly CableEdge[],
  existingEdges: readonly CableEdge[]
): RestoredAutoEdgeMetadata {
  const previousAutoEdgeData = new Map<string, CableEdgeData>();
  for (const e of existingEdges) {
    if (isAutoWiredEdge(e)) previousAutoEdgeData.set(autoEdgeIdentityKey(e), e.data ?? {});
  }
  const previousFuseSizesByEdgeId = new Map<string, number>();
  const previousCrossSectionsByEdgeId = new Map<string, number>();
  for (const edge of newEdges) {
    const previous = previousAutoEdgeData.get(autoEdgeIdentityKey(edge));
    if (!previous || !edge.data) continue;
    if (
      typeof previous.fuseSize === 'number' &&
      Number.isFinite(previous.fuseSize) &&
      previous.fuseSize > 0
    ) {
      previousFuseSizesByEdgeId.set(edge.id, previous.fuseSize);
    }
    if (
      typeof previous.crossSection === 'number' &&
      Number.isFinite(previous.crossSection) &&
      previous.crossSection > 0
    ) {
      previousCrossSectionsByEdgeId.set(edge.id, previous.crossSection);
    }
    const previousLength = parseQuantity(previous.length, meters);
    if (previousLength !== null) {
      edge.data.length = previousLength;
      edge.data.lengthIsAssumption = previous.lengthIsAssumption === true;
    }
    if (previous.fuseOffset !== undefined) edge.data.fuseOffset = previous.fuseOffset;
    if (isFuseType(previous.fuseType)) edge.data.fuseType = previous.fuseType;
    if (typeof previous.i2A === 'number' && Number.isFinite(previous.i2A) && previous.i2A > 0) {
      edge.data.i2A = previous.i2A;
    }
    if (Number(previous.fuseBreakingCapacity) > 0)
      edge.data.fuseBreakingCapacity = previous.fuseBreakingCapacity;
    if (Number(previous.fuseMaxVoltageV) > 0) edge.data.fuseMaxVoltageV = previous.fuseMaxVoltageV;
    if (previous.acProtection !== undefined) edge.data.acProtection = previous.acProtection;
    if (typeof previous.installationCondition === 'string' && previous.installationCondition.length > 0) {
      edge.data.installationCondition = previous.installationCondition;
    }
    if (typeof previous.ambientC === 'number' && Number.isFinite(previous.ambientC)) {
      edge.data.ambientC = previous.ambientC;
    }
    if (
      typeof previous.bundledCircuits === 'number' &&
      Number.isFinite(previous.bundledCircuits) &&
      previous.bundledCircuits > 0
    ) {
      edge.data.bundledCircuits = previous.bundledCircuits;
    }
    if (typeof previous.cableInsulation === 'string' && previous.cableInsulation.length > 0) {
      edge.data.cableInsulation = previous.cableInsulation;
    }
    if (
      typeof previous.manufacturerIzA === 'number' &&
      Number.isFinite(previous.manufacturerIzA) &&
      previous.manufacturerIzA > 0
    ) {
      edge.data.manufacturerIzA = previous.manufacturerIzA;
    }
  }
  return { previousFuseSizesByEdgeId, previousCrossSectionsByEdgeId };
}

/** Stempelt fehlende `edgeDomain` auf Nutzerkanten anhand der Endpunkte. */
function stampUserEdgeDomains(userEdges: readonly CableEdge[], nodeMap: Map<string, Node>): void {
  for (const edge of userEdges) {
    if (edge.data && edge.data.edgeDomain === undefined) {
      edge.data.edgeDomain = isAcEdge(edge, nodeMap)
        ? 'AC_230V'
        : isSolarEdge(edge, nodeMap)
          ? 'Solar'
          : 'DC_12V';
    }
  }
}

const isRcdProtectedAcEdge = (edge: CableEdge): boolean => {
  const kind = safeText(edge.data?.acProtection?.kind).toLowerCase();
  return kind === 'rcd' || kind === 'rcbo';
};

const isTransferSwitchUpstreamRcdProtected = (
  transferSwitch: Node,
  userEdges: readonly CableEdge[],
  nodeMap: ReadonlyMap<string, Node>
): boolean => {
  if (transferSwitch.type !== 'transferSwitch') return false;
  const incoming = userEdges.filter(
    (edge) =>
      (edge.target === transferSwitch.id &&
        (edge.targetHandle === 'ac_shore_in' || edge.targetHandle === 'ac_inv_in')) ||
      (edge.source === transferSwitch.id &&
        (edge.sourceHandle === 'ac_shore_in' || edge.sourceHandle === 'ac_inv_in'))
  );
  if (incoming.length === 0) return false;
  return incoming.every((edge) => {
    if (isRcdProtectedAcEdge(edge)) return true;
    const upstreamId = edge.target === transferSwitch.id ? edge.source : edge.target;
    return nodeMap.get(upstreamId)?.data?.hasRcd === true;
  });
};

interface ReportMissingAcRcdParams {
  source: Node;
  consumer: Node;
  createdEdge: CableEdge | undefined;
  userEdges: readonly CableEdge[];
  nodeMap: ReadonlyMap<string, Node>;
  conflicts: ConflictCollector;
}

/**
 * Meldet fehlenden 30-mA-FI/LS-Schutz, wenn ein 230-V-Verbraucher an eine
 * AC-Quelle ohne integrierten FI (`hasRcd: true`) und ohne bereits vorhandene
 * Nutzer-Kante mit RCD/RCBO-Metadaten verdrahtet wird.
 *
 * Bewusst als Warnung (`warning`), damit der Vorschlag übernommen und im
 * Anschluss im Leitungs-Inspektor ein externer 30-mA-FI/LS nachgetragen werden
 * kann — `sizeAcEdges` erfindet gemäß AUDIT ELE-004 keine Datenblätter.
 */
function reportMissingAcRcdIfNeeded({
  source,
  consumer,
  createdEdge,
  userEdges,
  nodeMap,
  conflicts,
}: ReportMissingAcRcdParams): void {
  if (source.data?.hasRcd === true) return;
  if (isTransferSwitchUpstreamRcdProtected(source, userEdges, nodeMap)) return;

  const matchingUserEdges = userEdges
    .filter(
      (edge) =>
        (edge.source === source.id && edge.target === consumer.id) ||
        (edge.source === consumer.id && edge.target === source.id)
    )
    .sort((a, b) => compareIds(a.id, b.id));
  if (matchingUserEdges.some(isRcdProtectedAcEdge)) return;

  const affectedEdgeId = createdEdge?.id ?? matchingUserEdges[0]?.id;
  const sourceLabel = safeText(source.data?.label) || source.id;
  const consumerLabel = safeText(consumer.data?.label) || consumer.id;

  conflicts.add({
    kind: 'missing-ac-rcd',
    severity: 'warning',
    ruleId: 'AUTO-AC-RCD-001',
    message: `Die 230-V-Leitung von „${sourceLabel}“ zu „${consumerLabel}“ hat keinen deklarierten 30-mA-FI-Schutz. Die automatische Verkabelung setzt keinen FI/LS pauschal voraus; bitte im Inspektor einen externen 30-mA-FI/LS an der Leitung eintragen oder einen integrierten FI an der Quelle bestätigen.`,
    edgeIds: affectedEdgeId ? [affectedEdgeId] : [],
    nodeIds: [source.id, consumer.id].sort(compareIds),
  });
  conflicts.ask(
    `Ist auf der 230-V-Leitung von „${sourceLabel}“ zu „${consumerLabel}“ ein externer 30-mA-FI/LS verbaut (oder besitzt „${sourceLabel}“ einen integrierten 30-mA-FI)? Bitte nach dem Übernehmen im Inspektor eintragen.`
  );
}

interface WireTransferSwitchInputsParams {
  transferSwitches: readonly Node[];
  shorePowers: readonly Node[];
  inverterSources: readonly Node[];
  newEdges: CableEdge[];
  edgeIdRef: { counter: number; usedIds: Set<string> };
  existingConnections: Set<string>;
  conflicts: ConflictCollector;
}

/**
 * Verdrahtet die Eingänge einer einzelnen, verriegelten Netzvorrangschaltung (ATS):
 * Landstrom → `ac_shore_in` und Wechselrichter-Quelle (reiner Wechselrichter oder
 * Powerstation) → `ac_inv_in`. Bei mehreren ATS oder mehreren Quellen derselben Art
 * wird nicht geraten (Regel M), sondern `AUTO-AC-001` inkl. offener Frage gemeldet.
 */
function wireTransferSwitchInputs({
  transferSwitches,
  shorePowers,
  inverterSources,
  newEdges,
  edgeIdRef,
  existingConnections,
  conflicts,
}: WireTransferSwitchInputsParams): void {
  const interlockedTransferSwitches = transferSwitches.filter(isInterlockedTransferSwitch);
  const singleTransferSwitch =
    transferSwitches.length === 1 && interlockedTransferSwitches.length === 1
      ? interlockedTransferSwitches[0]
      : undefined;

  if (transferSwitches.length > 1) {
    if (shorePowers.length > 0 || inverterSources.length > 0) {
      const involved = [...transferSwitches, ...shorePowers, ...inverterSources];
      conflicts.add({
        kind: 'ambiguous-ac-source',
        severity: 'warning',
        ruleId: 'AUTO-AC-001',
        message:
          'Mehrere Netzvorrangschaltungen (ATS) im Plan — AutoWire ordnet Landstrom und Wechselrichter nicht automatisch zu. Bitte die Eingänge manuell verdrahten.',
        edgeIds: [],
        nodeIds: involved.map((node) => node.id).sort(compareIds),
      });
      conflicts.ask(
        `Welche Netzvorrangschaltung soll gespeist werden — ${transferSwitches
          .map((node) => `„${safeText(node.data?.label) || node.id}"`)
          .join(' oder ')}?`
      );
    }
    return;
  }

  if (!singleTransferSwitch) return;

  if (shorePowers.length === 1) {
    const shore = shorePowers[0]!;
    addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      shore.id,
      singleTransferSwitch.id,
      acSourceHandleFor(shore.type),
      'ac_shore_in',
      meters(2),
      mm2(2.5)
    );
  } else if (shorePowers.length > 1) {
    conflicts.add({
      kind: 'ambiguous-ac-source',
      severity: 'warning',
      ruleId: 'AUTO-AC-001',
      message: `„${safeText(singleTransferSwitch.data?.label) || singleTransferSwitch.id}" hat mehrere Landstrom-Quellen im Plan — AutoWire wählt keine davon automatisch aus.`,
      edgeIds: [],
      nodeIds: [singleTransferSwitch.id, ...shorePowers.map((node) => node.id)].sort(compareIds),
    });
    conflicts.ask(
      `Welche Landstrom-Quelle speist „${safeText(singleTransferSwitch.data?.label) || singleTransferSwitch.id}" — ${shorePowers
        .map((node) => `„${safeText(node.data?.label) || node.id}"`)
        .join(' oder ')}?`
    );
  }

  if (inverterSources.length === 1) {
    const source = inverterSources[0]!;
    addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      source.id,
      singleTransferSwitch.id,
      acSourceHandleFor(source.type),
      'ac_inv_in',
      meters(2),
      mm2(2.5)
    );
  } else if (inverterSources.length > 1) {
    conflicts.add({
      kind: 'ambiguous-ac-source',
      severity: 'warning',
      ruleId: 'AUTO-AC-001',
      message: `„${safeText(singleTransferSwitch.data?.label) || singleTransferSwitch.id}" hat mehrere Wechselrichter im Plan — AutoWire wählt keinen davon automatisch aus.`,
      edgeIds: [],
      nodeIds: [singleTransferSwitch.id, ...inverterSources.map((node) => node.id)].sort(compareIds),
    });
    conflicts.ask(
      `Welcher Wechselrichter speist „${safeText(singleTransferSwitch.data?.label) || singleTransferSwitch.id}" — ${inverterSources
        .map((node) => `„${safeText(node.data?.label) || node.id}"`)
        .join(' oder ')}?`
    );
  }
}

interface PowerstationAutoWireContext {
  currentNodes: Node[];
  existingEdges: readonly CableEdge[];
  userEdges: CableEdge[];
  newEdges: CableEdge[];
  dcEdges: CableEdge[];
  edgeIdRef: { counter: number; usedIds: Set<string> };
  existingConnections: Set<string>;
  previousAutoEdgeIdsByConnection: ReadonlyMap<string, string[]>;
  nodesByType: Record<string, Node[]>;
  nodesByLabel: Map<string, Node>;
  powerstations: readonly Node[];
  batteries: readonly Node[];
  cableRuns: ReturnType<typeof estimateVehicleCableRuns>;
  conflicts: ConflictCollector;
}

/**
 * Dedizierter AutoWire-Pfad für Powerstation-Pläne (ohne separate Aufbaubatterie).
 *
 * Verdrahtet:
 *  - Solar (`solar` / `roofSolar`) direkt auf `pv_plus` / `pv_minus` (Domäne `Solar`, ohne externes MPPT)
 *  - Ladebooster (`dcdcCharger`) inkl. Starterbatterie auf `dc_in_plus` / `dc_in_minus` (`DC_12V`)
 *  - Landstrom (`shorePower`) auf `ac_in` (`AC_230V`, ohne `hasRcd` automatisch zu setzen)
 *  - 12-V-Verbraucher sowie vorhandene `fuse`/`busbar`-Verteilung an `dc_out_plus` / `dc_out_minus`
 *  - 230-V-Verbraucher an `ac_out`, sofern die Powerstation die eindeutige AC-Quelle ist
 *
 * Bei mehreren Powerstations oder mehrdeutigen AC-Quellen wird nicht geraten,
 * sondern ein expliziter Konflikt + offene Frage im `AutoWireReport` erzeugt.
 */
function performPowerstationAutoWiring(ctx: PowerstationAutoWireContext): AutoWireResult {
  const {
    currentNodes,
    existingEdges,
    userEdges,
    newEdges,
    dcEdges,
    edgeIdRef,
    existingConnections,
    previousAutoEdgeIdsByConnection,
    nodesByType,
    nodesByLabel,
    powerstations,
    batteries,
    cableRuns,
    conflicts,
  } = ctx;

  const autoCreatedNodeIds = new Set<string>();
  const sysVoltage = getSystemVoltage(currentNodes);

  if (powerstations.length > 1) {
    conflicts.add({
      kind: 'ambiguous-battery-topology',
      severity: 'warning',
      ruleId: 'AUTO-PS-001',
      message:
        'Mehrere Powerstations im Plan — AutoWire wählt keine davon automatisch als Hauptquelle aus. Bitte den Plan auf eine Powerstation reduzieren oder manuell verdrahten.',
      edgeIds: [],
      nodeIds: powerstations.map((node) => node.id).sort(compareIds),
    });
    conflicts.ask(
      `Welche Powerstation soll die Hauptversorgung übernehmen — ${powerstations
        .map((node) => `„${safeText(node.data?.label) || node.id}"`)
        .join(' oder ')}?`
    );

    const nodeMap = new Map(currentNodes.map((n) => [n.id, n]));
    stampUserEdgeDomains(userEdges, nodeMap);
    const allEdges = [...userEdges];
    const allDcEdges = userEdges.filter((e) => !isAcEdge(e, nodeMap));
    sizeDcEdges(allDcEdges, currentNodes, allEdges, sysVoltage, nodeMap);
    applyFuseSizes(allDcEdges, currentNodes, sysVoltage, nodeMap, allEdges);
    markInfeasibleSizing(allDcEdges, currentNodes, sysVoltage, allEdges);
    applyFuseTypes(allDcEdges, currentNodes, sysVoltage, allEdges);
    sizeAcEdges(allEdges, currentNodes);
    const prunedNodes = pruneConduitNodes(currentNodes, allEdges);
    return { nodes: prunedNodes, edges: allEdges, report: conflicts.report() };
  }

  const powerstation = powerstations[0]!;
  const orderedDcdcChargers = stableNodeOrder(nodesByType['dcdcCharger'] || []);
  let starterBatteryNode = batteries.find(isStarterBattery);
  if (orderedDcdcChargers.length > 0 && !starterBatteryNode) {
    starterBatteryNode = ensureNode(
      currentNodes,
      nodesByType,
      nodesByLabel,
      powerstation,
      'battery',
      'Starterbatterie',
      -280,
      160,
      { capacity: 80, chemistry: 'AGM', role: 'starter' }
    );
    autoCreatedNodeIds.add(starterBatteryNode.id);
  }

  const nodeMap = new Map(currentNodes.map((n) => [n.id, n]));

  // 1. Solar direkt auf Powerstation PV-Eingang (`pv_plus` / `pv_minus`), kein externes MPPT.
  const solars = stableNodeOrder([...(nodesByType['solar'] || []), ...(nodesByType['roofSolar'] || [])]);
  const solarIds = new Set(solars.map((s) => s.id));
  for (const solar of solars) {
    const plusWiredToSeriesSolar = userEdges.some(
      (e) => e.source === solar.id && solarIds.has(e.target) && handlePolarity(e.sourceHandle) === 'plus'
    );
    const minusWiredToSeriesSolar = userEdges.some(
      (e) => e.target === solar.id && solarIds.has(e.source) && handlePolarity(e.targetHandle) === 'minus'
    );
    if (!plusWiredToSeriesSolar) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        solar.id,
        powerstation.id,
        { sourceHandle: 'plus', targetHandle: 'pv_plus' },
        meters(cableRuns.roofToMpptM),
        'Solar'
      );
    }
    if (!minusWiredToSeriesSolar) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        solar.id,
        powerstation.id,
        { sourceHandle: 'minus', targetHandle: 'pv_minus' },
        meters(cableRuns.roofToMpptM),
        'Solar'
      );
    }
  }

  // 2. Ladebooster (`dcdcCharger`) und Starterbatterie auf `dc_in_plus` / `dc_in_minus`.
  for (const booster of orderedDcdcChargers) {
    if (starterBatteryNode) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        starterBatteryNode.id,
        booster.id,
        'plus',
        meters(cableRuns.starterToHouseM)
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        starterBatteryNode.id,
        booster.id,
        'minus',
        meters(cableRuns.starterToHouseM)
      );
    }
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      booster.id,
      powerstation.id,
      { sourceHandle: 'plus', targetHandle: 'dc_in_plus' },
      meters(cableRuns.chargerToBusbarM)
    );
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      booster.id,
      powerstation.id,
      { sourceHandle: 'minus', targetHandle: 'dc_in_minus' },
      meters(cableRuns.chargerToBusbarM)
    );
  }

  // 3. Landstrom (`shorePower`) auf `powerstation:ac_in` (nie `hasRcd` automatisch setzen).
  const shorePowers = stableNodeOrder(nodesByType['shorePower'] || []);
  const declaredPsAcSourceId = safeText(powerstation.data?.acSourceId);
  if (declaredPsAcSourceId) {
    const declaredShore = shorePowers.find((s) => s.id === declaredPsAcSourceId);
    if (declaredShore) {
      addAcEdge(
        newEdges,
        edgeIdRef,
        existingConnections,
        declaredShore.id,
        powerstation.id,
        acSourceHandleFor(declaredShore.type),
        'ac_in',
        meters(2),
        mm2(2.5)
      );
    } else {
      conflicts.add({
        kind: 'ambiguous-ac-source',
        severity: 'warning',
        ruleId: 'AUTO-AC-002',
        message: `„${safeText(powerstation.data?.label) || powerstation.id}" verweist auf eine 230-V-Eingangsquelle, die im Plan nicht vorhanden ist.`,
        edgeIds: [],
        nodeIds: [powerstation.id],
      });
    }
  } else if (shorePowers.length === 1) {
    const shore = shorePowers[0]!;
    addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      shore.id,
      powerstation.id,
      acSourceHandleFor(shore.type),
      'ac_in',
      meters(2),
      mm2(2.5)
    );
  } else if (shorePowers.length > 1) {
    conflicts.add({
      kind: 'ambiguous-ac-source',
      severity: 'warning',
      ruleId: 'AUTO-AC-001',
      message: `„${safeText(powerstation.data?.label) || powerstation.id}" hat mehrere Landstrom-Quellen im Plan — AutoWire wählt keine davon automatisch aus. Bitte die gewünschte 230-V-Quelle im Inspektor auswählen oder manuell verbinden.`,
      edgeIds: [],
      nodeIds: [powerstation.id, ...shorePowers.map((s) => s.id)].sort(compareIds),
    });
    conflicts.ask(
      `Welche Landstrom-Quelle speist „${safeText(powerstation.data?.label) || powerstation.id}" — ${shorePowers
        .map((s) => `„${safeText(s.data?.label) || s.id}"`)
        .join(' oder ')}?`
    );
  }

  // 4. 12-V-Verteilung (vorhandene `fusedBusbar` / `fuse` / DC-`busbar`) und 12-V-Verbraucher an `dc_out_plus` / `dc_out_minus`.
  const existingFuses = stableNodeOrder(nodesByType['fuse'] || []);
  const existingBusbars = stableNodeOrder(nodesByType['busbar'] || []);
  const existingFusedBusbars = stableNodeOrder(nodesByType['fusedBusbar'] || []);
  const dcBusbars = existingBusbars.filter(
    (b) =>
      !/\bac\b|230\s*v/i.test(safeText(b.data?.label)) &&
      !userEdges.some((e) => (e.source === b.id || e.target === b.id) && isAcEdge(e, nodeMap))
  );
  const fuseBoxNode = existingFuses[0];
  const dcDistribution = resolvePowerstationDcDistribution({
    powerstation,
    dcBusbars,
    fusedBusbars: existingFusedBusbars,
    fuseBox: fuseBoxNode,
  });
  const fusedBusbarSlotAllocator = dcDistribution.fusedBusbar
    ? new FusedBusbarSlotAllocator(dcDistribution.fusedBusbar, userEdges)
    : undefined;

  if (dcDistribution.plusBusbar) {
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      powerstation.id,
      dcDistribution.plusBusbar.id,
      { sourceHandle: 'dc_out_plus', targetHandle: 'plus' },
      meters(1)
    );
    if (fuseBoxNode) {
      if (
        dcDistribution.fusedBusbar &&
        dcDistribution.plusBusbar.id === dcDistribution.fusedBusbar.id &&
        fusedBusbarSlotAllocator
      ) {
        const fuseBoxSlot = fusedBusbarSlotAllocator.allocate(fuseBoxNode.id, 'fuse');
        if (fuseBoxSlot !== null) {
          const slotHandle = fusedBusbarSlotHandleId(fuseBoxSlot, 'plus');
          if (
            !existingConnections.has(`${fuseBoxNode.id}|${dcDistribution.fusedBusbar.id}|plus|${slotHandle}`)
          ) {
            addDcEdge(
              newEdges,
              dcEdges,
              edgeIdRef,
              existingConnections,
              dcDistribution.fusedBusbar.id,
              fuseBoxNode.id,
              { sourceHandle: slotHandle, targetHandle: 'plus' },
              meters(1)
            );
          }
        } else {
          conflicts.add({
            kind: 'fused-busbar-slot-overflow',
            severity: 'warning',
            ruleId: 'AUTO-FUSED-BUSBAR-OVERFLOW',
            message: `Alle 4 Sicherungsplätze am Sicherungsverteiler „${safeText(dcDistribution.fusedBusbar.data?.label) || dcDistribution.fusedBusbar.id}“ sind belegt — „${safeText(fuseBoxNode.data?.label) || fuseBoxNode.id}“ wurde auf die ungesicherte Durchgangsklemme (plus/minus) mit eigener Leitungssicherung gelegt.`,
            edgeIds: [],
            nodeIds: [dcDistribution.fusedBusbar.id, fuseBoxNode.id],
          });
          addDcEdge(
            newEdges,
            dcEdges,
            edgeIdRef,
            existingConnections,
            dcDistribution.fusedBusbar.id,
            fuseBoxNode.id,
            'plus',
            meters(1)
          );
        }
      } else {
        addDcEdge(
          newEdges,
          dcEdges,
          edgeIdRef,
          existingConnections,
          dcDistribution.plusBusbar.id,
          fuseBoxNode.id,
          'plus',
          meters(1)
        );
      }
    }
  } else if (fuseBoxNode) {
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      powerstation.id,
      fuseBoxNode.id,
      { sourceHandle: 'dc_out_plus', targetHandle: 'plus' },
      meters(1)
    );
  }

  if (dcDistribution.minusBusbar) {
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      powerstation.id,
      dcDistribution.minusBusbar.id,
      { sourceHandle: 'dc_out_minus', targetHandle: 'minus' },
      meters(1)
    );
  }

  const dcPlusDistId = dcDistribution.plusDist.nodeId;
  const dcPlusDistHandle = dcDistribution.plusDist.handle;
  const dcMinusDistId = dcDistribution.minusDist.nodeId;
  const dcMinusDistHandle = dcDistribution.minusDist.handle;

  const hasIncomingDcPolarity = (nodeId: string, polarity: 'plus' | 'minus'): boolean =>
    userEdges.some(
      (e) => !isAcEdge(e, nodeMap) && e.target === nodeId && handlePolarity(e.targetHandle) === polarity
    );

  for (const consumer of stableNodeOrder(nodesByType['consumer'] || [])) {
    const needsPlus = !hasIncomingDcPolarity(consumer.id, 'plus');
    const needsMinus = !hasIncomingDcPolarity(consumer.id, 'minus');
    if (!needsPlus && !needsMinus) continue;

    if (dcDistribution.fusedBusbar && !fuseBoxNode && fusedBusbarSlotAllocator) {
      const consumerSlot = fusedBusbarSlotAllocator.allocate(consumer.id, 'consumer');
      if (consumerSlot !== null) {
        if (needsPlus) {
          const plusSlotHandle = fusedBusbarSlotHandleId(consumerSlot, 'plus');
          if (
            !existingConnections.has(`${consumer.id}|${dcDistribution.fusedBusbar.id}|plus|${plusSlotHandle}`)
          ) {
            addDcEdge(
              newEdges,
              dcEdges,
              edgeIdRef,
              existingConnections,
              dcDistribution.fusedBusbar.id,
              consumer.id,
              { sourceHandle: plusSlotHandle, targetHandle: 'plus' },
              meters(cableRuns.consumerBranchM)
            );
          }
        }
        if (needsMinus) {
          const minusSlotHandle = fusedBusbarSlotHandleId(consumerSlot, 'minus');
          if (
            !existingConnections.has(
              `${consumer.id}|${dcDistribution.fusedBusbar.id}|minus|${minusSlotHandle}`
            )
          ) {
            addDcEdge(
              newEdges,
              dcEdges,
              edgeIdRef,
              existingConnections,
              dcDistribution.fusedBusbar.id,
              consumer.id,
              { sourceHandle: minusSlotHandle, targetHandle: 'minus' },
              meters(cableRuns.consumerBranchM)
            );
          }
        }
        continue;
      }

      conflicts.add({
        kind: 'fused-busbar-slot-overflow',
        severity: 'warning',
        ruleId: 'AUTO-FUSED-BUSBAR-OVERFLOW',
        message: `Alle 4 Sicherungsplätze am Sicherungsverteiler „${safeText(dcDistribution.fusedBusbar.data?.label) || dcDistribution.fusedBusbar.id}“ sind belegt — „${safeText(consumer.data?.label) || consumer.id}“ wurde auf die ungesicherte Durchgangsklemme (plus/minus) mit eigener Leitungssicherung gelegt.`,
        edgeIds: [],
        nodeIds: [dcDistribution.fusedBusbar.id, consumer.id],
      });
    }

    if (needsPlus) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        dcPlusDistId,
        consumer.id,
        { sourceHandle: dcPlusDistHandle, targetHandle: 'plus' },
        meters(cableRuns.consumerBranchM)
      );
    }
    if (needsMinus) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        dcMinusDistId,
        consumer.id,
        { sourceHandle: dcMinusDistHandle, targetHandle: 'minus' },
        meters(cableRuns.consumerBranchM)
      );
    }
  }

  // 5. 230-V-Verbraucher an `powerstation:ac_out`, sofern AC-Quelle eindeutig ist.
  const transferSwitches = stableNodeOrder(nodesByType['transferSwitch'] || []);
  const interlockedTransferSwitches = transferSwitches.filter(isInterlockedTransferSwitch);
  const singleTransferSwitch =
    transferSwitches.length === 1 && interlockedTransferSwitches.length === 1
      ? interlockedTransferSwitches[0]
      : undefined;
  const orderedInverters = stableNodeOrder(nodesByType['inverter'] || []);
  const consumers230v = stableNodeOrder(nodesByType['consumer230v'] || []);
  const acModel = buildAcSystem(currentNodes, userEdges);
  const acSourceNodes = new Map<string, Node>();
  for (const source of acModel.sources) {
    const node = nodeMap.get(source.id);
    if (node) acSourceNodes.set(source.id, node);
  }

  const resolvePsAcSource = (load: Node): Node | undefined => {
    const declared = safeText(load.data?.acSourceId);
    if (declared) {
      const node = acSourceNodes.get(declared) ?? nodeMap.get(declared);
      if (node) return node;
      conflicts.add({
        kind: 'ambiguous-ac-source',
        severity: 'warning',
        ruleId: 'AUTO-AC-002',
        message: `„${safeText(load.data?.label) || load.id}" verweist auf eine 230-V-Quelle, die es im Plan nicht gibt.`,
        edgeIds: [],
        nodeIds: [load.id],
      });
      return undefined;
    }
    const wired = resolveAcSourceForLoad(load.id, acModel);
    if (wired) {
      const node = acSourceNodes.get(wired);
      if (node) return node;
    }
    if (singleTransferSwitch) return singleTransferSwitch;
    if (transferSwitches.length === 0 && orderedInverters.length === 0 && shorePowers.length <= 1) {
      return powerstation;
    }

    const candidates = [powerstation, ...interlockedTransferSwitches, ...orderedInverters, ...shorePowers];
    conflicts.add({
      kind: 'ambiguous-ac-source',
      severity: 'warning',
      ruleId: 'AUTO-AC-001',
      message: `„${safeText(load.data?.label) || load.id}" könnte von mehreren 230-V-Quellen gespeist werden. AutoWire wählt keine davon automatisch aus; bitte die 230-V-Quelle am Gerät im Inspektor auswählen.`,
      edgeIds: [],
      nodeIds: [load.id, ...candidates.map((node) => node.id)].sort(compareIds),
    });
    conflicts.ask(
      `Welche 230-V-Quelle speist „${safeText(load.data?.label) || load.id}" — ${candidates
        .map((node) => `„${safeText(node.data?.label) || node.id}"`)
        .join(' oder ')}?`
    );
    return undefined;
  };

  for (const consumer of consumers230v) {
    const source = resolvePsAcSource(consumer);
    if (!source) continue;
    const createdEdge = addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      source.id,
      consumer.id,
      acSourceHandleFor(source.type),
      'plus',
      meters(2),
      mm2(1.5)
    );
    reportMissingAcRcdIfNeeded({
      source,
      consumer,
      createdEdge,
      userEdges,
      nodeMap,
      conflicts,
    });
  }

  // Eigenständige Netzvorrangschaltung (ATS): Landstrom → `ac_shore_in` und
  // Powerstation (bzw. reiner Wechselrichter) → `ac_inv_in`.
  const nonCombiInverters = orderedInverters.filter((inverter) => !isCombiTransferInverter(inverter));
  wireTransferSwitchInputs({
    transferSwitches,
    shorePowers,
    inverterSources: [powerstation, ...nonCombiInverters],
    newEdges,
    edgeIdRef,
    existingConnections,
    conflicts,
  });

  const grounds = stableNodeOrder(nodesByType['ground'] || []);
  for (const ground of grounds) {
    const groundId = ground.id;
    const connectsToMinus = (e: CableEdge): boolean =>
      (!e.sourceHandle || e.sourceHandle.includes('minus')) &&
      ((e.source === dcMinusDistId && e.target === groundId) ||
        (e.target === dcMinusDistId && e.source === groundId) ||
        (e.source === powerstation.id && e.target === groundId) ||
        (e.target === powerstation.id && e.source === groundId));
    const hasDirectGroundBond = [...userEdges, ...newEdges].some(connectsToMinus);
    if (!hasDirectGroundBond) {
      const groundEdge = addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        dcMinusDistId,
        groundId,
        { sourceHandle: dcMinusDistHandle, targetHandle: 'minus' },
        meters(1)
      );
      if (groundEdge) {
        groundEdge.data!.crossSection = mm2(16);
      }
    }
    for (const edge of [...userEdges, ...newEdges]) {
      if (!connectsToMinus(edge) || !edge.data) continue;
      const current = edgeCrossSection(edge);
      edge.data.crossSection = current > mm2(16) ? current : mm2(16);
      edge.data.edgeDomain = 'DC_12V';
    }
  }

  assignStableAutoEdgeIds(newEdges, userEdges, previousAutoEdgeIdsByConnection);
  const { previousFuseSizesByEdgeId, previousCrossSectionsByEdgeId } = restorePreviousAutoEdgeData(
    newEdges,
    existingEdges
  );

  const allEdges = [...userEdges, ...newEdges];
  const userDcEdges = userEdges.filter((e) => !isAcEdge(e, nodeMap));
  const allDcEdges = [...userDcEdges, ...dcEdges];
  stampUserEdgeDomains(userEdges, nodeMap);

  sizeDcEdges(allDcEdges, currentNodes, allEdges, sysVoltage, nodeMap, previousCrossSectionsByEdgeId);
  applyFuseSizes(
    allDcEdges,
    currentNodes,
    sysVoltage,
    nodeMap,
    allEdges,
    previousFuseSizesByEdgeId,
    previousCrossSectionsByEdgeId
  );
  markInfeasibleSizing(allDcEdges, currentNodes, sysVoltage, allEdges);
  applyFuseTypes(allDcEdges, currentNodes, sysVoltage, allEdges);
  sizeAcEdges(allEdges, currentNodes, previousCrossSectionsByEdgeId);

  if (fuseBoxNode) {
    const fuseBoxFeed = allDcEdges.find(
      (e) => e.target === fuseBoxNode.id && handlePolarity(e.sourceHandle) === 'plus'
    );
    const fuseBoxFeedRating = fuseBoxFeed?.data?.fuseSize;
    if (fuseBoxFeedRating && fuseBoxFeedRating > 0) {
      const currentRating = Number(fuseBoxNode.data.rating) || 0;
      if (currentRating < fuseBoxFeedRating) {
        fuseBoxNode.data.rating = fuseBoxFeedRating;
      }
    }
  }

  applyFlowLayout(
    currentNodes,
    allEdges.map((e) => ({ source: e.source, target: e.target })),
    autoCreatedNodeIds
  );

  const prunedNodes = pruneConduitNodes(currentNodes, allEdges);
  return { nodes: prunedNodes, edges: allEdges, report: conflicts.report() };
}

export function performAutoWiring(
  initialNodes: Node[],
  existingEdges: CableEdge[] = [],
  options?: AutoWireOptions
): AutoWireResult | null {
  const cableRuns = estimateVehicleCableRuns(findVehicleTemplate(options?.vehicleTemplateId));
  const conflicts = createConflictCollector();
  const currentNodes = initialNodes.map((n) => ({ ...n, data: { ...(n.data || {}) } }));
  // Keep prior IDs attached to their generated connection across recalculation.
  // Sorting each bucket makes even malformed duplicate historical IDs independent
  // of the incoming edge-array order.
  const previousAutoEdgeIdsByConnection = new Map<string, string[]>();
  for (const edge of existingEdges) {
    if (!isAutoWiredEdge(edge)) continue;
    const identity = autoEdgeIdentityKey(edge);
    const ids = previousAutoEdgeIdsByConnection.get(identity) ?? [];
    ids.push(edge.id);
    previousAutoEdgeIdsByConnection.set(identity, ids);
  }
  for (const ids of previousAutoEdgeIdsByConnection.values()) ids.sort(compareStrings);

  // Issue 6: Eine fehlende Nutzerkanten-Länge wurde pauschal als 1 m
  // festgeschrieben — bei Importen mit langer realer Strecke zu dünn
  // dimensioniert und auf dem Canvas unsichtbar (der Renderer-Fallback auf
  // die Geometrie wurde durch den gespeicherten Wert abgeschaltet). Neu:
  // Schätzung aus der Knotengeometrie (PX_PER_METER, konsistent mit der
  // Anzeigeebene); ohne Positionen bleibt der Wert undefined und jeder
  // Lesezugriff nutzt seinen definierten Fallback.
  // Eine gemeinsame Regel statt einer zweiten Kopie: `planningLength`
  // (lib/autoWire/primitives.ts) liefert eingetragene Länge → Luftlinie →
  // undefined. Dieselbe Regel benutzt die Dimensionierung.
  const nodePositions = new Map(initialNodes.map((nd) => [nd.id, nd.position]));
  const pointOf = (nodeId: string) => nodePositions.get(nodeId);
  let userEdges: CableEdge[] = existingEdges
    .filter((e) => !isAutoWiredEdge(e))
    .map((e) => ({
      ...e,
      // AUDIT D1: `...e.data` statt einer Feld-Whitelist. Die Whitelist
      // (length, crossSection, fuseSize, edgeDomain) warf bei JEDEM
      // AutoWire-Klick alles andere still weg — darunter die vom Nutzer
      // eingetragenen Datenblattwerte `fuseType`, `fuseOffset`,
      // `fuseBreakingCapacity` und `acProtection` sowie die Warnmarker
      // `dropWarning`/`fuseWarning`. Ein Datenverlust im Schreibpfad, den
      // kein Test sah: keiner verglich die Key-Menge einer Nutzerkante
      // vor/nach performAutoWiring (Regressionstest jetzt in autoWire.test.ts).
      data: {
        ...(e.data ?? {}),
        // Kanten ohne gespeicherte Länge bekommen weiterhin die
        // Geometrie-Schätzung (Issue 6) — sonst unverändert.
        length: planningLength(e, pointOf),
        // AUDIT D2: Herkunft als Datenfeld festschreiben. Ab hier entscheidet
        // nie wieder eine ID über „Auto" oder „Nutzer".
        autoWired: false,
      },
    }));
  const newEdges: CableEdge[] = [];
  const dcEdges: CableEdge[] = [];
  // AutoWire IDs share the imported/user edge namespace. Reserving every
  // preserved ID before generation prevents React Flow Map-key collisions,
  // including a user edge whose ID happens to use an AutoWire prefix.
  const edgeIdRef = { counter: 1, usedIds: new Set(userEdges.map((edge) => edge.id)) };

  const existingConnections = new Set<string>();
  for (const e of userEdges) {
    existingConnections.add(connectionKey(e));
  }

  const { nodesByType, nodesByLabel } = buildDictionaries(currentNodes);
  const batteries = nodesByType['battery'] || [];
  const powerstations = stableNodeOrder(nodesByType['powerstation'] || []);
  const hasSeparateHouseBattery = batteries.some((b) => !isStarterBattery(b));
  if (powerstations.length > 0 && !hasSeparateHouseBattery) {
    return performPowerstationAutoWiring({
      currentNodes,
      existingEdges,
      userEdges,
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      previousAutoEdgeIdsByConnection,
      nodesByType,
      nodesByLabel,
      powerstations,
      batteries,
      cableRuns,
      conflicts,
    });
  }

  const orderedBatteries = stableNodeOrder(batteries);
  let batteryNode = pickHouseBattery(batteries);
  if (!batteryNode) return null;
  const autoCreatedNodeIds = new Set<string>();

  const dcdcChargers = nodesByType['dcdcCharger'] || [];
  const orderedDcdcChargers = stableNodeOrder(dcdcChargers);
  // Ein Booster braucht eine getrennte Aufbaubatterie und eine Starterseite.
  // Liegt nur eine Starterbatterie vor, würde der Booster sonst auf dieselbe
  // Schiene wie die Batterie verdrahtet (Bezug auf sich selbst). Stattdessen
  // wird eine Aufbaubatterie als Hausbatterie angelegt.
  if (dcdcChargers.length > 0 && isStarterBattery(batteryNode)) {
    batteryNode = ensureNode(
      currentNodes,
      nodesByType,
      nodesByLabel,
      batteryNode,
      'battery',
      'Aufbaubatterie',
      0,
      -200,
      { capacity: 100, chemistry: 'LiFePO4' }
    );
    autoCreatedNodeIds.add(batteryNode.id);
  }

  // ── Batteriebänke: ERKLÄRTE Verschaltung schlägt Einzelbatterie ──────────
  // `getSystemVoltage` kennt nur einzelne Akkus. Eine erklärte Reihenschaltung
  // (2 × 12 V = 24 V) wäre damit unsichtbar geblieben und die gesamte
  // Dimensionierung hätte mit der halben Spannung gerechnet — doppelter Strom,
  // doppelter Querschnitt, falsche Sicherungen. Die Bank gewinnt, sobald sie
  // im Plan steht; ohne Erklärung bleibt alles wie bisher.
  // Starter-Seite zuerst auflösen (vor der Bank-Ableitung), damit eine
  // erkannte AGM als Starter bereits `role='starter'` trägt, wenn
  // `deriveBatteryBanks` die Bänke einteilt. Sonst wird bei „Lithium + AGM +
  // Booster“ eine irrelevante Frage „Wie sollen diese Batterien verwendet
  // werden?" gestellt, obwohl die Chemie-Heuristik die Starterseite eindeutig
  // bestimmt (pickExistingStarter mit AGM-Fallback).
  let starterBatteryNode = pickExistingStarter(batteries, batteryNode, dcdcChargers.length > 0);
  if (starterBatteryNode && !isStarterBattery(starterBatteryNode)) {
    starterBatteryNode.data = { ...starterBatteryNode.data, role: 'starter' };
  }

  const baseBatteryVoltage = getBaseBatteryVoltage(currentNodes, batteryNode.id);
  const bankModel = deriveBatteryBanks(currentNodes, baseBatteryVoltage);
  const houseBank = primaryHouseBank(bankModel);
  const sysVoltage =
    houseBank &&
    houseBank.declared &&
    houseBank.nominalVoltage !== null &&
    houseBank.batteryIds.includes(batteryNode.id)
      ? houseBank.nominalVoltage
      : getSystemVoltage(currentNodes, batteryNode.id);
  for (const question of bankModel.questions) {
    conflicts.ask(question.question);
  }

  const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, batteryNode, autoCreatedNodeIds);
  const fuseBoxNode = findOrCreate(
    currentNodes,
    nodesByType,
    nodesByLabel,
    batteryNode,
    autoCreatedNodeIds,
    'fuse',
    '12V Sicherungskasten',
    560,
    -120,
    { rating: 100 },
    /sicherung/i
  );
  const shuntNode = findOrCreate(
    currentNodes,
    nodesByType,
    nodesByLabel,
    batteryNode,
    autoCreatedNodeIds,
    'shunt',
    'Smart Shunt',
    280,
    80,
    { rating: BUILTIN_COMPONENT_DEFAULTS.shunt.rating }
  );
  const mainSwitchNode = findOrCreate(
    currentNodes,
    nodesByType,
    nodesByLabel,
    batteryNode,
    autoCreatedNodeIds,
    'mainSwitch',
    'Batterie-Hauptschalter',
    280,
    -120,
    { rating: 250 },
    /hauptschalter|trennschalter|main.?switch/i
  );

  const solars = stableNodeOrder([...(nodesByType['solar'] || []), ...(nodesByType['roofSolar'] || [])]);
  const solarIds = new Set(solars.map((s) => s.id));
  const powerstationIds = new Set(powerstations.map((p) => p.id));
  const powerstationSolarIds = new Set<string>();
  if (solarIds.size > 0 && powerstationIds.size > 0) {
    const solarAdjacency = new Map<string, string[]>();
    const queue: string[] = [];
    for (const edge of userEdges) {
      if (
        solarIds.has(edge.source) &&
        powerstationIds.has(edge.target) &&
        handleDomain('powerstation', edge.targetHandle, 'target') === 'Solar'
      ) {
        if (!powerstationSolarIds.has(edge.source)) {
          powerstationSolarIds.add(edge.source);
          queue.push(edge.source);
        }
      } else if (solarIds.has(edge.source) && solarIds.has(edge.target)) {
        const fromSource = solarAdjacency.get(edge.source) ?? [];
        fromSource.push(edge.target);
        solarAdjacency.set(edge.source, fromSource);
        const fromTarget = solarAdjacency.get(edge.target) ?? [];
        fromTarget.push(edge.source);
        solarAdjacency.set(edge.target, fromTarget);
      }
    }
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const neighbor of solarAdjacency.get(current) ?? []) {
        if (!powerstationSolarIds.has(neighbor)) {
          powerstationSolarIds.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
  }
  const houseSolars = solars.filter((s) => !powerstationSolarIds.has(s.id));

  let mpptNode: Node | undefined;
  if (houseSolars.length > 0) {
    mpptNode = (nodesByType['mpptController'] || [])[0] || (nodesByType['charger'] || [])[0];
    if (!mpptNode) {
      mpptNode = findOrCreate(
        currentNodes,
        nodesByType,
        nodesByLabel,
        batteryNode,
        autoCreatedNodeIds,
        'mpptController',
        'MPPT Laderegler',
        280,
        -280,
        { amps: 30 }
      );
    }
    const totalSolarWatts = houseSolars.reduce(
      (sum, n) => addWatts(sum, quantityOr(n.data?.watts, watts, ZERO_WATTS)),
      ZERO_WATTS
    );
    const requiredAmps = Math.ceil(currentFromPower(totalSolarWatts, sysVoltage));
    if ((Number(mpptNode.data.amps) || 0) < requiredAmps) {
      mpptNode.data.amps = requiredAmps;
    }
  }

  // Keine zweite Starterbatterie anlegen, wenn die einzige Batterie schon die Starterseite ist.
  if (dcdcChargers.length > 0 && !starterBatteryNode && !isStarterBattery(batteryNode)) {
    starterBatteryNode = ensureNode(
      currentNodes,
      nodesByType,
      nodesByLabel,
      batteryNode,
      'battery',
      'Starterbatterie',
      -280,
      160,
      { capacity: 80, chemistry: 'AGM' }
    );
    autoCreatedNodeIds.add(starterBatteryNode.id);
  }

  const nodeMap = new Map(currentNodes.map((n) => [n.id, n]));
  userEdges = healUserEdges(userEdges, {
    nodeMap,
    houseBatteryId: batteryNode.id,
    shuntId: shuntNode.id,
    mainSwitchId: mainSwitchNode.id,
    plusRailId: rails.plus.id,
    minusRailId: rails.minus.id,
    fuseBoxId: fuseBoxNode.id,
    existingConnections,
    report: conflicts,
  });

  // ── Sicherungsverteiler (`fusedBusbar`): deterministische Slot-Vergabe ──
  // Zweige (Wechselrichter, Ladebooster, MPPT/Ladegerät, 12-V-Sicherungskasten)
  // werden in fester Rollen- und ID-Reihenfolge auf die 4 zweipoligen Plätze
  // (`slot-1`..`slot-4`) verteilt. Lastabgänge gehen über Quell-Slots ab,
  // Ladegeräte speisen über Ziel-Slots ein. Batterie-Hauptstrang, Shunt, Masse
  // und Überlauf >4 bleiben auf `plus`/`minus`; `acBatteryCharger` nutzt bei
  // Bedarf einen noch freien Platz und bleibt sonst ohne Überlauf-Warnung auf
  // der Durchgangsklemme.
  const fusedBusbarNode =
    rails.plus.type === 'fusedBusbar' && rails.plus.id === rails.minus.id ? rails.plus : undefined;
  const allocatedSlotByNodeId = new Map<string, FusedBusbarSlotNumber>();
  if (fusedBusbarNode) {
    const slotAllocator = new FusedBusbarSlotAllocator(fusedBusbarNode, userEdges);
    const branchCandidates: Array<{ node: Node; role: FusedBusbarBranchRole }> = [
      ...[...(nodesByType['inverter'] || [])]
        .sort((left, right) => compareIds(left.id, right.id))
        .map((node) => ({ node, role: 'inverter' as const })),
      ...[...dcdcChargers]
        .sort((left, right) => compareIds(left.id, right.id))
        .map((node) => ({ node, role: 'dcdcCharger' as const })),
      ...[
        ...(nodesByType['mpptController'] || []),
        ...(nodesByType['charger'] || []),
        ...(nodesByType['electroblock'] || []),
      ]
        .sort((left, right) => compareIds(left.id, right.id))
        .map((node) => ({
          node,
          role: (node.type === 'mpptController' ? 'mpptController' : 'charger') as FusedBusbarBranchRole,
        })),
      { node: fuseBoxNode, role: 'fuse' as const },
    ];
    for (const { node: branchNode, role } of branchCandidates) {
      const slot = slotAllocator.allocate(branchNode.id, role);
      if (slot !== null) {
        allocatedSlotByNodeId.set(branchNode.id, slot);
      } else {
        conflicts.add({
          kind: 'fused-busbar-slot-overflow',
          severity: 'warning',
          ruleId: 'AUTO-FUSED-BUSBAR-OVERFLOW',
          message: `Alle 4 Sicherungsplätze am Sicherungsverteiler „${safeText(fusedBusbarNode.data?.label) || fusedBusbarNode.id}“ sind belegt — „${safeText(branchNode.data?.label) || branchNode.id}“ wurde auf die ungesicherte Durchgangsklemme (plus/minus) mit eigener Leitungssicherung gelegt.`,
          edgeIds: [],
          nodeIds: [fusedBusbarNode.id, branchNode.id],
        });
      }
    }
    for (const acCharger of stableNodeOrder(nodesByType['acBatteryCharger'] || [])) {
      const slot = slotAllocator.allocate(acCharger.id, 'charger');
      if (slot !== null) {
        allocatedSlotByNodeId.set(acCharger.id, slot);
      }
    }
  }

  const wireFusedBusbarSlotEdge = (
    peerId: string,
    slot: FusedBusbarSlotNumber,
    polarity: 'plus' | 'minus',
    length: ReturnType<typeof meters>,
    direction: 'fromBusbar' | 'toBusbar'
  ): void => {
    if (!fusedBusbarNode) return;
    const slotHandle = fusedBusbarSlotHandleId(slot, polarity);
    const sourceId = direction === 'fromBusbar' ? fusedBusbarNode.id : peerId;
    const targetId = direction === 'fromBusbar' ? peerId : fusedBusbarNode.id;
    const sourceHandle = direction === 'fromBusbar' ? slotHandle : polarity;
    const targetHandle = direction === 'fromBusbar' ? polarity : slotHandle;
    // Vermeide doppelte Rückrichtung, falls eine Nutzerkante bereits in Gegenrichtung auf diesem Slot liegt.
    if (existingConnections.has(`${targetId}|${sourceId}|${targetHandle}|${sourceHandle}`)) {
      return;
    }
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      sourceId,
      targetId,
      { sourceHandle, targetHandle },
      length
    );
  };

  // ── Backbone: Batteriebank → Plus-Schiene & Shunt → Minus-Schiene ──
  // AUDIT AUTO-003: chemiegenau + nennspannungsgleich (±0,01 V) — AGM ‖ Gel
  // und 12 V ‖ 24 V werden gleichermaßen blockiert.
  const safeToParallel = (a: Node, b: Node): boolean =>
    chemistriesParallelSafe(a, b) && batteryVoltagesCompatible(a, b);

  const houseBankOfBattery = new Map<string, BatteryBank>();
  for (const bank of bankModel.banks) {
    for (const memberId of bank.batteryIds) houseBankOfBattery.set(memberId, bank);
  }
  const homeBank = houseBankOfBattery.get(batteryNode.id);

  const seriesMembers =
    homeBank &&
    homeBank.declared &&
    (homeBank.topology === 'series' || homeBank.topology === 'series-parallel') &&
    homeBank.seriesCount >= 1 &&
    homeBank.parallelCount >= 1 &&
    homeBank.seriesCount * homeBank.parallelCount === homeBank.batteryIds.length
      ? homeBank.batteryIds
          .map((id) => nodeMap.get(id))
          .filter((member): member is Node => !!member && member.id !== starterBatteryNode?.id)
      : [];
  const canWireSeriesBank =
    homeBank !== undefined &&
    seriesMembers.length === homeBank.batteryIds.length &&
    seriesMembers.length > 0 &&
    seriesMembers.every((member) => safeToParallel(seriesMembers[0]!, member));

  const wiredSeriesMemberIds = new Set<string>();
  let unswitchedPlusSourceId = batteryNode.id;
  if (canWireSeriesBank && homeBank) {
    const seriesCount = homeBank.seriesCount;
    const parallelCount = homeBank.parallelCount;
    for (let p = 0; p < parallelCount; p += 1) {
      const stringMembers = seriesMembers.slice(p * seriesCount, (p + 1) * seriesCount);
      const negativeTerminal = stringMembers[0]!;
      const positiveTerminal = stringMembers[stringMembers.length - 1]!;
      if (p === 0) unswitchedPlusSourceId = positiveTerminal.id;
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        negativeTerminal.id,
        shuntNode.id,
        'minus',
        meters(0.2)
      );
      for (let s = 0; s < stringMembers.length - 1; s += 1) {
        addDcSeriesEdge(
          newEdges,
          dcEdges,
          edgeIdRef,
          existingConnections,
          stringMembers[s]!.id,
          stringMembers[s + 1]!.id,
          meters(0.2)
        );
      }
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        positiveTerminal.id,
        mainSwitchNode.id,
        'plus',
        meters(0.2)
      );
      for (const member of stringMembers) wiredSeriesMemberIds.add(member.id);
    }
  } else {
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      batteryNode.id,
      mainSwitchNode.id,
      'plus',
      meters(0.2)
    );
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      batteryNode.id,
      shuntNode.id,
      'minus',
      meters(0.2)
    );
  }
  addDcEdge(
    newEdges,
    dcEdges,
    edgeIdRef,
    existingConnections,
    mainSwitchNode.id,
    rails.plus.id,
    'plus',
    meters(0.2)
  );
  addDcEdge(
    newEdges,
    dcEdges,
    edgeIdRef,
    existingConnections,
    shuntNode.id,
    rails.minus.id,
    'minus',
    meters(0.5)
  );
  const fuseBoxSlot = allocatedSlotByNodeId.get(fuseBoxNode.id);
  if (fuseBoxSlot !== undefined) {
    wireFusedBusbarSlotEdge(fuseBoxNode.id, fuseBoxSlot, 'plus', meters(1), 'fromBusbar');
  } else {
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      rails.plus.id,
      fuseBoxNode.id,
      'plus',
      meters(1)
    );
  }

  // ── Weitere Aufbaubatterien: ERKLÄRTE Bank statt geratener Parallelschaltung ──
  const acceptedParallel: Node[] = [batteryNode];
  for (const extra of orderedBatteries) {
    if (extra.id === batteryNode.id || wiredSeriesMemberIds.has(extra.id)) continue;
    if (starterBatteryNode && extra.id === starterBatteryNode.id) continue;
    if (!acceptedParallel.every((a) => safeToParallel(a, extra))) continue;

    const bank = houseBankOfBattery.get(extra.id);
    const sameDeclaredBank = !!bank && !!homeBank && bank.id === homeBank.id;
    const declaredParallel = sameDeclaredBank && bank.topology === 'parallel';

    if (!declaredParallel) {
      // Keine Verdrahtung ohne Erklärung. Die Batterie bleibt im Plan und
      // sichtbar unverbunden — das ist der ehrliche Zustand: Der Planer weiß
      // nicht, wie sie verschaltet ist.
      conflicts.add({
        kind: 'ambiguous-battery-topology',
        severity: 'warning',
        ruleId: 'AUTO-BANK-001',
        message:
          sameDeclaredBank && bank
            ? `Batterie „${safeText(extra.data?.label) || extra.id}" gehört zur Bank „${bank.id}", deren Deklaration unvollständig oder widersprüchlich ist. Prüfe im Inspektor unter „Batteriebank" Verschaltung sowie Reihen-/Parallelzahl.`
            : `Verschaltung von „${safeText(extra.data?.label) || extra.id}" ist nicht erklärt — AutoWire nimmt NICHT an, dass sie parallel zur Aufbaubatterie liegt. Wähle an der Batterie im Inspektor unter „Batteriebank" die Verschaltung (Parallel, Reihe oder Reihe-Parallel) und gib den Akkus denselben Bank-Namen.`,
        edgeIds: [],
        nodeIds: [extra.id, batteryNode.id],
      });
      continue;
    }

    acceptedParallel.push(extra);
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      extra.id,
      mainSwitchNode.id,
      'plus',
      meters(0.2)
    );
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      extra.id,
      shuntNode.id,
      'minus',
      meters(0.2)
    );
  }

  for (const consumer of stableNodeOrder(nodesByType['consumer'] || [])) {
    if (consumer.data?.unswitched === true) {
      // Dauerplus vor Hauptschalter: Plus-Abgang batterieseitig (vor dem
      // Hauptschalter) mit eigener Zweigsicherung; Minus-Rückleitung über die
      // Minus-Schiene auf der Lastseite des Shunts, damit der Batteriecomputer
      // auch Dauerplus-Verbraucher erfasst.
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        unswitchedPlusSourceId,
        consumer.id,
        'plus',
        meters(3)
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        rails.minus.id,
        consumer.id,
        'minus',
        meters(3)
      );
      continue;
    }
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      fuseBoxNode.id,
      consumer.id,
      'plus',
      meters(cableRuns.consumerBranchM)
    );
    addDcEdge(
      newEdges,
      dcEdges,
      edgeIdRef,
      existingConnections,
      rails.minus.id,
      consumer.id,
      'minus',
      meters(cableRuns.consumerBranchM)
    );
  }

  const inverters = nodesByType['inverter'] || [];
  const orderedInverters = stableNodeOrder(inverters);
  for (const inverter of orderedInverters) {
    if (!inverter.data.continuousPower && inverter.data.watts) {
      inverter.data.continuousPower = inverter.data.watts;
    }
    const inverterSlot = allocatedSlotByNodeId.get(inverter.id);
    if (inverterSlot !== undefined) {
      wireFusedBusbarSlotEdge(
        inverter.id,
        inverterSlot,
        'plus',
        meters(cableRuns.inverterToBusbarM),
        'fromBusbar'
      );
      wireFusedBusbarSlotEdge(
        inverter.id,
        inverterSlot,
        'minus',
        meters(cableRuns.inverterToBusbarM),
        'fromBusbar'
      );
    } else {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        rails.plus.id,
        inverter.id,
        'plus',
        meters(cableRuns.inverterToBusbarM)
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        rails.minus.id,
        inverter.id,
        'minus',
        meters(cableRuns.inverterToBusbarM)
      );
    }
  }

  if (houseSolars.length > 0 && mpptNode) {
    for (const solar of houseSolars) {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        solar.id,
        mpptNode.id,
        'plus',
        meters(cableRuns.roofToMpptM),
        'Solar'
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        solar.id,
        mpptNode.id,
        'minus',
        meters(cableRuns.roofToMpptM),
        'Solar'
      );
    }
    const mpptSlot = allocatedSlotByNodeId.get(mpptNode.id);
    if (mpptSlot !== undefined) {
      wireFusedBusbarSlotEdge(mpptNode.id, mpptSlot, 'plus', meters(cableRuns.chargerToBusbarM), 'toBusbar');
      wireFusedBusbarSlotEdge(mpptNode.id, mpptSlot, 'minus', meters(cableRuns.chargerToBusbarM), 'toBusbar');
    } else {
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        mpptNode.id,
        rails.plus.id,
        'plus',
        meters(cableRuns.chargerToBusbarM)
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        mpptNode.id,
        rails.minus.id,
        'minus',
        meters(cableRuns.chargerToBusbarM)
      );
    }
  }

  const allChargers = [
    ...stableNodeOrder(nodesByType['charger'] || []),
    ...stableNodeOrder(nodesByType['mpptController'] || []),
    ...orderedDcdcChargers,
    ...stableNodeOrder(nodesByType['acBatteryCharger'] || []),
    ...stableNodeOrder(nodesByType['electroblock'] || []),
  ];
  for (const charger of allChargers) {
    if (mpptNode && charger.id === mpptNode.id) continue;
    const chargerLength = meters(options?.vehicleTemplateId ? cableRuns.chargerToBusbarM : 3);
    const chargerSlot = allocatedSlotByNodeId.get(charger.id);
    if (chargerSlot !== undefined) {
      wireFusedBusbarSlotEdge(charger.id, chargerSlot, 'plus', chargerLength, 'toBusbar');
      wireFusedBusbarSlotEdge(charger.id, chargerSlot, 'minus', chargerLength, 'toBusbar');
    } else {
      if (!existingConnections.has(`${rails.plus.id}|${charger.id}|plus|plus`)) {
        addDcEdge(
          newEdges,
          dcEdges,
          edgeIdRef,
          existingConnections,
          charger.id,
          rails.plus.id,
          'plus',
          chargerLength
        );
      }
      if (!existingConnections.has(`${rails.minus.id}|${charger.id}|minus|minus`)) {
        addDcEdge(
          newEdges,
          dcEdges,
          edgeIdRef,
          existingConnections,
          charger.id,
          rails.minus.id,
          'minus',
          chargerLength
        );
      }
    }
  }

  if (starterBatteryNode) {
    for (const booster of orderedDcdcChargers) {
      // Lange Strecke Starter→Booster ist fachgerecht (Motorraum); Sicherung sitzt am Plus.
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        starterBatteryNode.id,
        booster.id,
        'plus',
        meters(cableRuns.starterToHouseM)
      );
      addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        starterBatteryNode.id,
        booster.id,
        'minus',
        meters(cableRuns.starterToHouseM)
      );
    }
  }

  // Landstromanschlüsse werden NICHT pauschal als RCD-geschützt markiert.
  // Ob ein 30-mA-FI (RCD) vorhanden ist, muss am Bauteil gepflegt und von der
  // Live-Validierung nach DIN VDE 0100-721 angemahnt werden. Ein automatisches
  // Setzen würde einen fehlenden FI verschleiern (Stromschlaggefahr).
  const shorePowers = stableNodeOrder(nodesByType['shorePower'] || []);
  const transferSwitches = stableNodeOrder(nodesByType['transferSwitch'] || []);
  const interlockedTransferSwitches = transferSwitches.filter(isInterlockedTransferSwitch);
  const consumers230v = stableNodeOrder(nodesByType['consumer230v'] || []);
  const acChargers = [
    ...stableNodeOrder(nodesByType['acBatteryCharger'] || []),
    ...stableNodeOrder(nodesByType['electroblock'] || []),
  ];

  // ── 230 V: WELCHE Quelle speist WELCHEN Verbraucher? ─────────────────────
  //
  // Befund V2-AUTO-002: Der alte Stand nahm `inverters.at(0)` — den ersten
  // Wechselrichter in der Array-Reihenfolge. Bei zwei Geräten entschied damit
  // die Einfügereihenfolge über den Stromkreis, und derselbe Plan konnte nach
  // einem Reload anders verdrahtet sein. Ebenso wurden ALLE Landstromdosen
  // mit JEDEM AC-Ladegerät verbunden — zwei Quellen auf einem Kreis.
  //
  // Neue Regel, in dieser Reihenfolge und ohne Raten:
  //   1. ausdrückliche Zuordnung am Bauteil (`data.acSourceId`),
  //   2. bestehende Verdrahtung (aus dem AC-Modell gelesen),
  //   3. genau EINE verriegelte Netzvorrangschaltung (`transferSwitch`) →
  //      sie ist der gemeinsame Verteilpunkt für 230-V-Verbraucher
  //      (Landstrom → `ac_shore_in`, reiner Wechselrichter → `ac_inv_in`,
  //      Abgang über `ac_out`),
  //   4. ohne `transferSwitch`: genau EIN Wechselrichter im Plan → er ist der
  //      Verteilpunkt,
  //   5. kein Wechselrichter (und kein `transferSwitch`) und genau EINE
  //      Landstromdose → diese,
  //   6. sonst: NICHT verdrahten, Frage stellen (`AUTO-AC-001`).
  const acModel = buildAcSystem(currentNodes, userEdges);
  const acSourceNodes = new Map<string, Node>();
  for (const source of acModel.sources) {
    const node = nodeMap.get(source.id);
    if (node) acSourceNodes.set(source.id, node);
  }
  const singleTransferSwitch =
    transferSwitches.length === 1 && interlockedTransferSwitches.length === 1
      ? interlockedTransferSwitches[0]
      : undefined;
  const singleInverter = orderedInverters.length === 1 ? orderedInverters[0] : undefined;
  const singleShore = shorePowers.length === 1 ? shorePowers[0] : undefined;

  /** Quelle für einen 230-V-Verbraucher — `undefined` heißt „nicht entschieden". */
  const acSourceFor = (load: Node, allowInverter: boolean): Node | undefined => {
    const declared = safeText(load.data?.acSourceId);
    if (declared) {
      const node = acSourceNodes.get(declared) ?? nodeMap.get(declared);
      if (node) return node;
      conflicts.add({
        kind: 'ambiguous-ac-source',
        severity: 'warning',
        ruleId: 'AUTO-AC-002',
        message: `„${safeText(load.data?.label) || load.id}" verweist auf die Quelle „${declared}", die es im Plan nicht gibt.`,
        edgeIds: [],
        nodeIds: [load.id],
      });
      return undefined;
    }
    const wired = resolveAcSourceForLoad(load.id, acModel);
    if (wired) {
      const node = acSourceNodes.get(wired);
      if (node && (allowInverter || node.type === 'shorePower')) return node;
    }
    if (allowInverter) {
      if (singleTransferSwitch) return singleTransferSwitch;
      if (transferSwitches.length === 0) {
        if (singleInverter) return singleInverter;
        if (singleShore && orderedInverters.length === 0) return singleShore;
      }
    } else if (singleShore) {
      return singleShore;
    }

    const candidates = allowInverter
      ? [...interlockedTransferSwitches, ...orderedInverters, ...shorePowers]
      : [...shorePowers, ...orderedInverters];
    conflicts.add({
      kind: 'ambiguous-ac-source',
      severity: 'warning',
      ruleId: 'AUTO-AC-001',
      message:
        candidates.length === 0
          ? `„${safeText(load.data?.label) || load.id}" hat keine 230-V-Quelle im Plan — ohne Wechselrichter oder Landstrom bleibt das Gerät unversorgt.`
          : `„${safeText(load.data?.label) || load.id}" könnte von mehreren 230-V-Quellen gespeist werden. AutoWire entscheidet das nicht; bitte am Gerät die Quelle setzen (Feld „acSourceId").`,
      edgeIds: [],
      nodeIds: [load.id, ...candidates.map((node) => node.id)].sort(compareIds),
    });
    if (candidates.length > 0) {
      conflicts.ask(
        `Welche 230-V-Quelle speist „${safeText(load.data?.label) || load.id}" — ${candidates
          .map((node) => `„${safeText(node.data?.label) || node.id}"`)
          .join(' oder ')}?`
      );
    }
    return undefined;
  };

  for (const consumer of consumers230v) {
    const source = acSourceFor(consumer, true);
    if (!source) continue;
    const createdEdge = addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      source.id,
      consumer.id,
      acSourceHandleFor(source.type),
      'plus',
      meters(2),
      mm2(1.5)
    );
    reportMissingAcRcdIfNeeded({
      source,
      consumer,
      createdEdge,
      userEdges,
      nodeMap,
      conflicts,
    });
  }

  // Eigenständige Netzvorrangschaltung (ATS): Landstrom → `ac_shore_in` und
  // reiner Wechselrichter (ohne integrierten Umschalter) → `ac_inv_in`.
  // Bei mehreren ATS oder mehreren Quellen derselben Art nicht raten (Regel M).
  const nonCombiInverters = orderedInverters.filter((inverter) => !isCombiTransferInverter(inverter));
  wireTransferSwitchInputs({
    transferSwitches,
    shorePowers,
    inverterSources: nonCombiInverters,
    newEdges,
    edgeIdRef,
    existingConnections,
    conflicts,
  });

  // Landstrom → Wechselrichter-Eingang: Nur für explizite Kombi-Wechselrichter
  // mit integriertem Transferschalter (`hasTransferSwitch === true`). Reine
  // Wechselrichter erhalten keinen Landstrom-Durchgang auf `inverter:ac_in`.
  for (const inverter of orderedInverters) {
    if (shorePowers.length === 0) continue;
    const allowShoreFeed = isCombiTransferInverter(inverter);
    if (!allowShoreFeed) continue;
    const feed = acSourceFor(inverter, false);
    if (!feed || feed.type !== 'shorePower') continue;
    addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      feed.id,
      inverter.id,
      acSourceHandleFor(feed.type),
      'ac_in',
      meters(2),
      mm2(2.5)
    );
  }

  for (const acCharger of acChargers) {
    const declaredSource = safeText(acCharger.data?.acSourceId);
    if (shorePowers.length === 0 && !declaredSource) continue;
    const feed = acSourceFor(acCharger, false);
    if (!feed) continue;
    const sourceHandle = acSourceHandleFor(feed.type);
    if (existingConnections.has(`${feed.id}|${acCharger.id}|${sourceHandle}|plus`)) continue;
    addAcEdge(
      newEdges,
      edgeIdRef,
      existingConnections,
      feed.id,
      acCharger.id,
      sourceHandle,
      'ac_in',
      meters(2),
      mm2(2.5)
    );
  }

  const grounds = stableNodeOrder(nodesByType['ground'] || []);
  for (const ground of grounds) {
    const groundId = ground.id;
    // Nur eine echte direkte Anbindung an die Minus-Schiene bzw. den Shunt
    // zählt als bereits geerdet. Eine Nutzerkante „Masse → Verbraucher“ ist
    // KEIN Erdanschluss und darf die automatische Masseverlegung nicht
    // unterdrücken (vorheriger False-Positive).
    // Issue 7: Importpläne führen Bonds oft ohne Handle-Ids. Ein fehlender
    // Handle an einer rail/shunt↔ground-Kante ist die Minusseite (Plus Bonds
    // zur Karosserie sind per Definition ausgeschlossen); ohne Toleranz
    // entstand ein Doppel-Bond UND der Nutzer-Bond entkam der 16-mm²-Pflicht.
    const connectsToMinusSystem = (e: CableEdge): boolean =>
      (!e.sourceHandle || e.sourceHandle.includes('minus')) &&
      ((e.source === rails.minus.id && e.target === groundId) ||
        (e.target === rails.minus.id && e.source === groundId) ||
        (e.source === shuntNode.id && e.target === groundId) ||
        (e.target === shuntNode.id && e.source === groundId));
    const hasDirectGroundBond = [...userEdges, ...newEdges].some(connectsToMinusSystem);
    if (!hasDirectGroundBond) {
      const groundEdge = addDcEdge(
        newEdges,
        dcEdges,
        edgeIdRef,
        existingConnections,
        rails.minus.id,
        groundId,
        'minus',
        meters(1)
      );
      if (groundEdge) {
        // Massepunkt: 16 mm² als Mindestanbindung an die Karosserie.
        groundEdge.data!.crossSection = mm2(16);
      }
    }
    // 16 mm² auch auf bereits vorhandenen direkten Erdungs-Kanten erzwingen —
    // eine Nutzer-/geheilte Kante darf die VDE-Mindestanbindung nicht
    // unterschreiten.
    for (const edge of [...userEdges, ...newEdges]) {
      if (!connectsToMinusSystem(edge) || !edge.data) continue;
      const current = edgeCrossSection(edge);
      edge.data.crossSection = current > mm2(16) ? current : mm2(16);
      edge.data.edgeDomain = 'DC_12V';
    }
  }

  assignStableAutoEdgeIds(newEdges, userEdges, previousAutoEdgeIdsByConnection);
  const { previousFuseSizesByEdgeId, previousCrossSectionsByEdgeId } = restorePreviousAutoEdgeData(
    newEdges,
    existingEdges
  );

  // Bug-2-Fix: Wurde eine Nutzer-Hauptleitung Batterie(+) → Plus-Schiene über den
  // Hauptschalter umgehängt (AUTO-MAIN-SWITCH-BYPASS), trägt die neue Auto-Kante
  // Batterie(+) → Hauptschalter die vom Nutzer gewählte Hauptsicherung, Bauform
  // (z. B. 100 A Class T), Polabstand (fuseOffset) und den Querschnitt (z. B. 70 mm²).
  const preservedUserFuseEdgeIds = new Set<string>();
  if (mainSwitchNode) {
    const healedMainBranchSource = existingEdges.find(
      (e) =>
        !isAutoWiredEdge(e) &&
        e.source === batteryNode.id &&
        e.target === rails.plus.id &&
        handlePolarity(e.sourceHandle) === 'plus'
    );
    if (healedMainBranchSource?.data) {
      const battToSwitch = newEdges.find(
        (e) =>
          e.source === batteryNode.id &&
          e.target === mainSwitchNode.id &&
          handlePolarity(e.sourceHandle) === 'plus'
      );
      if (battToSwitch?.data) {
        const srcData = healedMainBranchSource.data;
        if (
          typeof srcData.crossSection === 'number' &&
          Number.isFinite(srcData.crossSection) &&
          srcData.crossSection > 0 &&
          !(Number(battToSwitch.data.crossSection) >= srcData.crossSection)
        ) {
          battToSwitch.data.crossSection = srcData.crossSection;
        }
        if (
          typeof srcData.fuseSize === 'number' &&
          Number.isFinite(srcData.fuseSize) &&
          srcData.fuseSize > 0 &&
          !(Number(battToSwitch.data.fuseSize) > 0)
        ) {
          battToSwitch.data.fuseSize = srcData.fuseSize;
          preservedUserFuseEdgeIds.add(battToSwitch.id);
        }
        if (isFuseType(srcData.fuseType) && !isFuseType(battToSwitch.data.fuseType)) {
          battToSwitch.data.fuseType = srcData.fuseType;
        }
        if (srcData.fuseOffset !== undefined && battToSwitch.data.fuseOffset === undefined) {
          battToSwitch.data.fuseOffset = srcData.fuseOffset;
        }
        if (
          Number(srcData.fuseBreakingCapacity) > 0 &&
          !(Number(battToSwitch.data.fuseBreakingCapacity) > 0)
        ) {
          battToSwitch.data.fuseBreakingCapacity = srcData.fuseBreakingCapacity;
        }
        if (Number(srcData.fuseMaxVoltageV) > 0 && !(Number(battToSwitch.data.fuseMaxVoltageV) > 0)) {
          battToSwitch.data.fuseMaxVoltageV = srcData.fuseMaxVoltageV;
        }
        if (
          typeof srcData.i2A === 'number' &&
          Number.isFinite(srcData.i2A) &&
          srcData.i2A > 0 &&
          !(Number(battToSwitch.data.i2A) > 0)
        ) {
          battToSwitch.data.i2A = srcData.i2A;
        }
      }
    }
  }

  // Nutzer-DC-Kanten mitdimensionieren (thermisch + Spannungsfall, Sicherungen korrigieren)
  const allEdges = [...userEdges, ...newEdges];
  const userDcEdges = userEdges.filter((e) => !isAcEdge(e, nodeMap));
  const allDcEdges = [...userDcEdges, ...dcEdges];

  // Ursprüngliche Nutzervorgaben merken, um erzwungene automatische Vergrößerungen
  // im AutoWire-Bericht als Hinweis zu dokumentieren.
  const initialUserSpecs = new Map<string, { crossSection?: number; fuseSize?: number }>();
  for (const edge of userEdges) {
    const cs = Number(edge.data?.crossSection);
    const fuse = Number(edge.data?.fuseSize);
    if ((Number.isFinite(cs) && cs > 0) || (Number.isFinite(fuse) && fuse > 0)) {
      initialUserSpecs.set(edge.id, {
        crossSection: Number.isFinite(cs) && cs > 0 ? cs : undefined,
        fuseSize: Number.isFinite(fuse) && fuse > 0 ? fuse : undefined,
      });
    }
  }

  // Nutzer-Kanten ohne gespeicherte Domäne werden hier eindeutig markiert:
  // topologisch AC (Landstrom/230-V-Gerät/AC-Ladegerät) → 'AC_230V',
  // Solar-Zuleitungen → 'Solar', alle übrigen DC-Kanten → 'DC_12V'. Ohne die
  // Markierungen blieben Nutzer-Kanten domänenlos und fielen zwischen DC- und
  // AC-Dimensionierung durch (Property „jede Kante ist dimensioniert“).
  stampUserEdgeDomains(userEdges, nodeMap);

  sizeDcEdges(
    allDcEdges,
    currentNodes,
    allEdges,
    sysVoltage,
    nodeMap,
    previousCrossSectionsByEdgeId,
    options?.routeLengthPxByEdgeId
  );
  applyFuseSizes(
    allDcEdges,
    currentNodes,
    sysVoltage,
    nodeMap,
    allEdges,
    previousFuseSizesByEdgeId,
    previousCrossSectionsByEdgeId,
    preservedUserFuseEdgeIds
  ); // ELE-005: Insel-BFS
  // ELE-002: Nicht ausführbare Dimensionierungen auf JEDER Leitung markieren
  // (auch der Minus-Rückleitung) — der Marker wird von der Live-Validierung
  // gelesen, vorher schrieb ihn niemand sichtbar.
  markInfeasibleSizing(allDcEdges, currentNodes, sysVoltage, allEdges);
  // DOM-002: Bauform der Sicherungen mitschreiben (kleinste Bauform, deren
  // Abschaltvermögen den Bank-Ik am Einbauort trägt) — sonst meldete Rule A7
  // in jedem Auto-Plan „Abschaltvermögen unbekannt".
  applyFuseTypes(allDcEdges, currentNodes, sysVoltage, allEdges);
  sizeAcEdges(allEdges, currentNodes, previousCrossSectionsByEdgeId, options?.routeLengthPxByEdgeId);

  // Hinweis im AutoWire-Bericht, wenn eine Nutzer-Leitung oder -Sicherung durch
  // eine Sicherheits- oder Spannungsfallregel automatisch vergrößert werden musste.
  for (const edge of userEdges) {
    const initial = initialUserSpecs.get(edge.id);
    if (!initial) continue;
    const nextCs = Number(edge.data?.crossSection);
    const nextFuse = Number(edge.data?.fuseSize);
    const csUpsized =
      initial.crossSection !== undefined && Number.isFinite(nextCs) && nextCs > initial.crossSection;
    const fuseUpsized =
      initial.fuseSize !== undefined && Number.isFinite(nextFuse) && nextFuse > initial.fuseSize;
    if (!csUpsized && !fuseUpsized) continue;
    const rawSrcLabel = nodeMap.get(edge.source)?.data?.label;
    const rawTgtLabel = nodeMap.get(edge.target)?.data?.label;
    const srcLabel = typeof rawSrcLabel === 'string' && rawSrcLabel.length > 0 ? rawSrcLabel : edge.source;
    const tgtLabel = typeof rawTgtLabel === 'string' && rawTgtLabel.length > 0 ? rawTgtLabel : edge.target;
    const parts: string[] = [];
    if (csUpsized) parts.push(`Querschnitt ${initial.crossSection} mm² → ${nextCs} mm²`);
    if (fuseUpsized) parts.push(`Sicherung ${initial.fuseSize} A → ${nextFuse} A`);
    conflicts.add({
      kind: 'upsized-user-edge',
      severity: 'info',
      ruleId: 'AUTO-UPSIZE-USER-EDGE',
      message: `Leitung ${srcLabel} → ${tgtLabel} wurde aus Sicherheits-/Spannungsfallgründen automatisch vergrößert (${parts.join(', ')}).`,
      edgeIds: [edge.id],
      nodeIds: [edge.source, edge.target],
    });
  }

  // P0 / V2-BMS-002: Das BMS ist eine DESIGN-CONSTRAINT, keine nachgelagerte
  // Warnung. Nach der Dimensionierung wird der tatsächliche Entladestrom der
  // Aufbaubank gegen das kleinste bekannte Budget (BMS, Bauteil, Sicherung,
  // Kabel, Modellgrenze) bewertet. Ein Überschreiten der BMS-Grenze erzeugt
  // einen KRITISCHEN Konflikt im Review-Dialog — der Plan wird nicht still
  // „passend“ dimensioniert. `sizeDcEdges` bleibt bewusst beim Laststrom:
  // ein auf 50 A gekapptes Kabel bei 147 A Last wäre gefährlicher.
  addDesignBudgetConflicts(currentNodes, allEdges, sysVoltage, batteryNode.id, conflicts);

  const fuseBoxFeed = allDcEdges.find(
    (e) =>
      e.source === rails.plus.id && e.target === fuseBoxNode.id && handlePolarity(e.sourceHandle) === 'plus'
  );
  const fuseBoxFeedSlot = fuseBoxFeed
    ? resolveFusedBusbarPlusSlotForEdge(
        fuseBoxFeed,
        nodeMap.get(fuseBoxFeed.source),
        nodeMap.get(fuseBoxFeed.target)
      )
    : null;
  const fuseBoxFeedRating = fuseBoxFeedSlot?.slot.rating ?? fuseBoxFeed?.data?.fuseSize;
  if (fuseBoxFeedRating && fuseBoxFeedRating > 0) {
    const currentRating = Number(fuseBoxNode.data.rating) || 0;
    if (autoCreatedNodeIds.has(fuseBoxNode.id) || currentRating < fuseBoxFeedRating) {
      fuseBoxNode.data.rating = fuseBoxFeedRating;
    }
  }

  // R-8 (M11-2): Optionales Auto-Layout direkt nach dem Verdrahten —
  // automatisch erzeugte Knoten rasten in Flussrichtung (Spalten je Schicht,
  // deterministisch). Nutzerknoten bleiben unangetastet.
  applyFlowLayout(
    currentNodes,
    allEdges.map((e) => ({ source: e.source, target: e.target })),
    autoCreatedNodeIds
  );

  const prunedNodes = pruneConduitNodes(currentNodes, allEdges);
  return { nodes: prunedNodes, edges: allEdges, report: conflicts.report() };
}
