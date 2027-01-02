import type { Node } from '../domain/graph'; // ARCH-001
import { createCableEdge } from '../domain/cableEdgeData';
import { BUILTIN_COMPONENT_DEFAULTS } from '../domain/componentDefaults';
import {
  FUSED_BUSBAR_SLOTS,
  parseFusedBusbarSlotHandle,
  readFusedBusbarSlot,
  type FusedBusbarSlotConfig,
  type FusedBusbarSlotNumber,
} from '../domain/fusedBusbar';
import { type Meters, type Mm2 } from '../units';
import { safeText } from '../safeText'; // AUDIT T1
import {
  CHARGER_TYPES,
  type CableEdge,
  canConnectBatteriesInSeries,
  connectionKey,
  isLeadChemistry,
  labelOf,
} from './primitives';
import { isStarterBattery, looksLikeMinusBusbar, looksLikePlusBusbar } from './validation';
import { isIntentPinned } from '../electricalGraph/intent';
import { isInterlockedTransferSwitch } from '../electricalGraph/acSystem';
import { busbarRoleOf } from '../domain/connectionPolicy';
import { handleDomain } from '../domain/handleDomains';
import { portSpecsForKind } from '../planner/layout-engine/ports';
import { compareIds } from '../sortOrder';
import type { ConflictCollector } from './conflicts';

/**
 * Leitet das kanonische 230-V-Quell-Handle eines Bauteiltyps aus dem
 * Port-Register (`portSpecsForKind`) ab (z. B. `ac_out` für `transferSwitch`,
 * `plus` für `shorePower` und `inverter`).
 */
export function acSourceHandleFor(nodeType: string | undefined): string {
  const match = portSpecsForKind(nodeType).find(
    (spec) => spec.role === 'source' && handleDomain(nodeType, spec.handle, 'source') === 'AC_230V'
  );
  return match?.handle ?? 'plus';
}

// lib/autoWire/routing.ts — Rails, Node-/Edge-Erzeugung, Nutzerkanten-Heilung (M6-6).

export function buildDictionaries(currentNodes: Node[]) {
  const nodesByType: Record<string, Node[]> = {};
  const nodesByLabel = new Map<string, Node>();
  for (const node of currentNodes) {
    const type = node.type || 'default';
    if (!nodesByType[type]) nodesByType[type] = [];
    nodesByType[type].push(node);
    if (node.data?.label) {
      nodesByLabel.set(`${type}-${safeText(node.data.label)}`, node);
    }
  }
  return { nodesByType, nodesByLabel };
}

import { relativeGridPosition } from './placement';

function deterministicAutoNodeId(currentNodes: readonly Node[], type: string, label: string): string {
  const base = `auto-node:${encodeURIComponent(type)}:${encodeURIComponent(label)}`;
  const used = new Set(currentNodes.map((node) => node.id));
  if (!used.has(base)) return base;

  // Deterministic collision handling: an imported/user id is never replaced,
  // and the same graph always selects the same first free suffix.
  let suffix = 1;
  while (used.has(`${base}:${suffix}`)) suffix += 1;
  return `${base}:${suffix}`;
}

export function ensureNode(
  currentNodes: Node[],
  nodesByType: Record<string, Node[]>,
  nodesByLabel: Map<string, Node>,
  batteryNode: Node,
  type: string,
  label: string,
  offsetX: number,
  offsetY: number,
  extraData: Record<string, unknown> = {}
): Node {
  let typeNodes = nodesByType[type];
  if (!typeNodes) {
    typeNodes = [];
    nodesByType[type] = typeNodes;
  }

  const key = `${type}-${label}`;
  let node = nodesByLabel.get(key);
  if (!node) {
    node = {
      id: deterministicAutoNodeId(currentNodes, type, label),
      type,
      // R-8 (M11-2): Platzierung in Flussrichtung auf dem 16-px-Raster —
      // Issue 11 (Härtung gegen fehlende Position) bleibt erhalten.
      position: relativeGridPosition(batteryNode, offsetX, offsetY),
      data: { label, ...extraData },
    };
    currentNodes.push(node);
    typeNodes.push(node);
    nodesByLabel.set(key, node);
  }
  return node;
}

type AutoEdgeIdRef = { counter: number; usedIds: Set<string> };

function nextAutoEdgeId(edgeIdRef: AutoEdgeIdRef, prefix: 'e-auto-' | 'e-auto-ac-'): string {
  let id = `${prefix}${edgeIdRef.counter++}`;
  while (edgeIdRef.usedIds.has(id)) id = `${prefix}${edgeIdRef.counter++}`;
  edgeIdRef.usedIds.add(id);
  return id;
}

export type DcEdgeHandleSpec = 'plus' | 'minus' | { sourceHandle: string; targetHandle: string };

export function addDcEdge(
  newEdges: CableEdge[],
  dcEdges: CableEdge[],
  edgeIdRef: AutoEdgeIdRef,
  existingConnections: Set<string>,
  sourceId: string,
  targetId: string,
  handle: DcEdgeHandleSpec,
  length: Meters,
  domain: 'DC_12V' | 'Solar' = 'DC_12V'
): CableEdge | null {
  const sourceHandle = typeof handle === 'string' ? handle : handle.sourceHandle;
  const targetHandle = typeof handle === 'string' ? handle : handle.targetHandle;
  const key = `${sourceId}|${targetId}|${sourceHandle}|${targetHandle}`;
  if (existingConnections.has(key)) return null;
  existingConnections.add(key);
  const edge: CableEdge = createCableEdge({
    id: nextAutoEdgeId(edgeIdRef, 'e-auto-'),
    source: sourceId,
    target: targetId,
    sourceHandle,
    targetHandle,
    // AUDIT D2: Herkunft als DATENFELD, nicht als ID-Präfix — AutoWire
    // erkennt seine eigenen Kanten am Flag wieder und ersetzt nur die.
    //
    // `lengthIsAssumption` (dreißigste Fassung): Die übergebene Länge ist eine
    // Planungsannahme (siehe `docs/ai/AUTOWIRE-CONTEXT.md` §7.3), kein
    // Messwert. Sie muss als solche erkennbar sein — sonst zeigt der Inspector
    // sie wie eine Nutzereingabe an.
    data: { length, lengthIsAssumption: true, edgeDomain: domain, autoWired: true },
  });
  newEdges.push(edge);
  dcEdges.push(edge);
  return edge;
}

export type FusedBusbarBranchRole =
  'inverter' | 'dcdcCharger' | 'mpptController' | 'charger' | 'fuse' | 'consumer';

const FUSED_BUSBAR_ROLE_LABEL_PATTERNS: Readonly<Record<FusedBusbarBranchRole, RegExp>> = {
  inverter: /wechselrichter|inverter|\bwr\b/i,
  dcdcCharger: /ladebooster|booster|dc.?dc|b2b/i,
  mpptController: /mppt|solar|laderegler|lader|charger/i,
  charger: /mppt|solar|laderegler|lader|charger/i,
  fuse: /verbraucher|verteiler|sicherung|fuse|bordnetz|12v|24v|48v/i,
  consumer: /verbraucher|consumer|last|load|bordnetz|12v|24v|48v/i,
};

const FUSED_BUSBAR_DEFAULT_SLOT_BY_ROLE: Readonly<Record<FusedBusbarBranchRole, FusedBusbarSlotNumber>> = {
  inverter: 1,
  dcdcCharger: 2,
  mpptController: 3,
  charger: 3,
  fuse: 4,
  consumer: 4,
};

const FUSED_BUSBAR_DEFAULT_RATING_BY_ROLE: Readonly<Record<FusedBusbarBranchRole, number>> = {
  inverter: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot1Rating,
  dcdcCharger: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot2Rating,
  mpptController: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot3Rating,
  charger: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot3Rating,
  fuse: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot4Rating,
  consumer: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot4Rating,
};

function labelMatchesOtherRole(label: string, role: FusedBusbarBranchRole): boolean {
  if (!label) return false;
  for (const [otherRole, pattern] of Object.entries(FUSED_BUSBAR_ROLE_LABEL_PATTERNS) as Array<
    [FusedBusbarBranchRole, RegExp]
  >) {
    if (otherRole === role) continue;
    if (
      (role === 'mpptController' && otherRole === 'charger') ||
      (role === 'charger' && otherRole === 'mpptController') ||
      (role === 'fuse' && otherRole === 'consumer') ||
      (role === 'consumer' && otherRole === 'fuse')
    ) {
      continue;
    }
    if (pattern.test(label)) return true;
  }
  return false;
}

/**
 * Deterministischer Slot-Vergeber für zweipolige Sicherungsverteiler (`fusedBusbar`).
 *
 * - Reserviert nutzerbelegte Plätze (`userEdges`) über `parseFusedBusbarSlotHandle`
 *   auf Quell- und Zielseite, damit manuelle Verkabelung nie überschrieben wird.
 * - Ordnet freie Plätze 1–4 rollen- und nennstromgerecht zu (`Wechselrichter`,
 *   `Ladebooster`, `MPPT Solar`, `12V Verbraucher` nach `BUILTIN_COMPONENT_DEFAULTS.fusedBusbar`).
 * - Gibt `null` zurück, wenn alle vier Plätze belegt sind (Überlauf auf Durchgangsklemme).
 */
export class FusedBusbarSlotAllocator {
  private readonly slots: readonly FusedBusbarSlotConfig[];
  private readonly occupiedSlots = new Set<FusedBusbarSlotNumber>();
  private readonly nodeToSlot = new Map<string, FusedBusbarSlotNumber>();

  constructor(fusedBusbarNode: Node, userEdges: readonly CableEdge[]) {
    const data = fusedBusbarNode.data as Record<string, unknown> | undefined;
    this.slots = FUSED_BUSBAR_SLOTS.map((slot) => readFusedBusbarSlot(data, slot));

    // Sort user edges deterministically so multiple user-wired slots for the
    // same peer always resolve to the lowest slot number.
    const sortedEdges = [...userEdges].sort((left, right) => compareIds(left.id, right.id));
    for (const edge of sortedEdges) {
      if (edge.source === fusedBusbarNode.id) {
        const parsed = parseFusedBusbarSlotHandle(edge.sourceHandle);
        if (parsed) {
          this.occupiedSlots.add(parsed.slot);
          const existing = this.nodeToSlot.get(edge.target);
          if (existing === undefined || parsed.slot < existing) {
            this.nodeToSlot.set(edge.target, parsed.slot);
          }
        }
      }
      if (edge.target === fusedBusbarNode.id) {
        const parsed = parseFusedBusbarSlotHandle(edge.targetHandle);
        if (parsed) {
          this.occupiedSlots.add(parsed.slot);
          const existing = this.nodeToSlot.get(edge.source);
          if (existing === undefined || parsed.slot < existing) {
            this.nodeToSlot.set(edge.source, parsed.slot);
          }
        }
      }
    }
  }

  /** Gibt den bereits zugewiesenen oder neu vergebenen Slot (1–4) zurück, sonst `null`. */
  allocate(nodeId: string, role: FusedBusbarBranchRole): FusedBusbarSlotNumber | null {
    const existing = this.nodeToSlot.get(nodeId);
    if (existing !== undefined) return existing;

    const freeSlots = this.slots.filter((cfg) => !this.occupiedSlots.has(cfg.slot));
    if (freeSlots.length === 0) return null;

    const labelPattern = FUSED_BUSBAR_ROLE_LABEL_PATTERNS[role];
    const defaultSlot = FUSED_BUSBAR_DEFAULT_SLOT_BY_ROLE[role];
    const targetRating = FUSED_BUSBAR_DEFAULT_RATING_BY_ROLE[role];

    const byRatingDistance = (left: FusedBusbarSlotConfig, right: FusedBusbarSlotConfig): number => {
      const leftDist = left.rating !== null ? Math.abs(left.rating - targetRating) : Number.POSITIVE_INFINITY;
      const rightDist =
        right.rating !== null ? Math.abs(right.rating - targetRating) : Number.POSITIVE_INFINITY;
      return leftDist - rightDist || left.slot - right.slot;
    };

    const byLowestRating = (left: FusedBusbarSlotConfig, right: FusedBusbarSlotConfig): number => {
      const leftRating = left.rating ?? Number.POSITIVE_INFINITY;
      const rightRating = right.rating ?? Number.POSITIVE_INFINITY;
      return leftRating - rightRating || left.slot - right.slot;
    };

    const slotComparator = role === 'consumer' ? byLowestRating : byRatingDistance;

    // 1. Expliziter Label-Treffer für die Zweig-Rolle
    const labelMatches = freeSlots.filter((cfg) => cfg.label !== '' && labelPattern.test(cfg.label));
    if (labelMatches.length > 0) {
      const chosen = [...labelMatches].sort(slotComparator)[0]!;
      return this.claim(nodeId, chosen.slot);
    }

    // 2. Kanonischer Standard-Slot für die Rolle (falls frei und nicht explizit anderweitig beschriftet)
    const canonical = freeSlots.find(
      (cfg) => cfg.slot === defaultSlot && !labelMatchesOtherRole(cfg.label, role)
    );
    if (canonical) {
      return this.claim(nodeId, canonical.slot);
    }

    // 3. Nächstliegender Nennstrom (bzw. kleinster Nennstrom bei Verbrauchern) zum Standard-Slot der Rolle
    const unlabeledOrNeutral = freeSlots.filter((cfg) => !labelMatchesOtherRole(cfg.label, role));
    const ratingPool = unlabeledOrNeutral.length > 0 ? unlabeledOrNeutral : freeSlots;
    const chosen = [...ratingPool].sort(slotComparator)[0]!;
    return this.claim(nodeId, chosen.slot);
  }

  private claim(nodeId: string, slot: FusedBusbarSlotNumber): FusedBusbarSlotNumber {
    this.occupiedSlots.add(slot);
    this.nodeToSlot.set(nodeId, slot);
    return slot;
  }
}

export function addDcSeriesEdge(
  newEdges: CableEdge[],
  dcEdges: CableEdge[],
  edgeIdRef: AutoEdgeIdRef,
  existingConnections: Set<string>,
  sourceId: string,
  targetId: string,
  length: Meters
): CableEdge | null {
  const forwardKey = `${sourceId}|${targetId}|plus|minus`;
  const reverseKey = `${targetId}|${sourceId}|minus|plus`;
  if (existingConnections.has(forwardKey) || existingConnections.has(reverseKey)) return null;
  existingConnections.add(forwardKey);
  const edge: CableEdge = createCableEdge({
    id: nextAutoEdgeId(edgeIdRef, 'e-auto-'),
    source: sourceId,
    target: targetId,
    sourceHandle: 'plus',
    targetHandle: 'minus',
    data: { length, lengthIsAssumption: true, edgeDomain: 'DC_12V', autoWired: true },
  });
  newEdges.push(edge);
  dcEdges.push(edge);
  return edge;
}

export function addAcEdge(
  newEdges: CableEdge[],
  edgeIdRef: AutoEdgeIdRef,
  existingConnections: Set<string>,
  sourceId: string,
  targetId: string,
  sourceHandle: string,
  targetHandle: string,
  length: Meters,
  crossSection: Mm2
): CableEdge | undefined {
  const key = `${sourceId}|${targetId}|${sourceHandle}|${targetHandle}`;
  if (existingConnections.has(key)) return undefined;
  existingConnections.add(key);
  const edge: CableEdge = createCableEdge({
    id: nextAutoEdgeId(edgeIdRef, 'e-auto-ac-'),
    source: sourceId,
    target: targetId,
    sourceHandle,
    targetHandle,
    // AUDIT D2: s. addDcEdge — Flag statt String-Präfix.
    // `lengthIsAssumption`: s. addDcEdge.
    data: { length, lengthIsAssumption: true, crossSection, edgeDomain: 'AC_230V', autoWired: true },
  });
  newEdges.push(edge);
  return edge;
}

export type Rails = { plus: Node; minus: Node };

export interface PowerstationDcEndpoint {
  nodeId: string;
  handle: string;
}

export interface PowerstationDcDistribution {
  /** Vorhandener zweipoliger Sicherungsverteiler (`fusedBusbar`), falls vorhanden. */
  fusedBusbar?: Node;
  /** Gewählte Plus-Sammelschiene (oder `fusedBusbar`), falls vorhanden. */
  plusBusbar?: Node;
  /** Gewählte Minus-Sammelschiene (oder `fusedBusbar`), falls vorhanden. */
  minusBusbar?: Node;
  /** Gewählter 12-V-Sicherungskasten (`fuse`), falls vorhanden. */
  fuseBox?: Node;
  /** Verteilpunkt für Plus-Abgänge zu 12-V-Verbrauchern. */
  plusDist: PowerstationDcEndpoint;
  /** Verteilpunkt für Minus-Rückleiter zu 12-V-Verbrauchern und Masse. */
  minusDist: PowerstationDcEndpoint;
}

export interface ResolvePowerstationDcDistributionInput {
  powerstation: Node;
  dcBusbars: readonly Node[];
  fusedBusbars: readonly Node[];
  fuseBox?: Node;
}

/**
 * Löst Plus- und Minus-DC-Verteilpunkte für einen Powerstation-Plan unabhängig
 * voneinander anhand der deklarierten Sammelschienen-Rolle (`busbarRoleOf`) und
 * der einpoligen Bauteilregeln (`fuse` ist streng Plus-polig) auf.
 *
 * Legt keine neuen Knoten an — ohne geeignete Sammelschiene fällt der jeweilige
 * Pol direkt auf `powerstation:dc_out_plus` bzw. `powerstation:dc_out_minus` zurück.
 */
export function resolvePowerstationDcDistribution(
  input: ResolvePowerstationDcDistributionInput
): PowerstationDcDistribution {
  const { powerstation, dcBusbars, fusedBusbars, fuseBox } = input;
  const primaryFusedBusbar = fusedBusbars[0];

  let plusBusbar: Node | undefined;
  let minusBusbar: Node | undefined;

  if (primaryFusedBusbar) {
    plusBusbar = primaryFusedBusbar;
    minusBusbar = primaryFusedBusbar;
  } else if (dcBusbars.length > 0) {
    const classified = dcBusbars.map((node) => ({
      node,
      role: busbarRoleOf(node.data as Record<string, unknown> | undefined),
    }));

    plusBusbar =
      classified.find((entry) => entry.role === 'positive')?.node ??
      classified.find((entry) => entry.role === 'dual')?.node ??
      classified.find((entry) => entry.role === 'unknown')?.node;

    minusBusbar =
      classified.find((entry) => entry.role === 'negative')?.node ??
      classified.find((entry) => entry.role === 'dual')?.node ??
      classified.find((entry) => entry.role === 'unknown' && entry.node.id !== plusBusbar?.id)?.node;
  }

  const plusDist: PowerstationDcEndpoint = fuseBox
    ? { nodeId: fuseBox.id, handle: 'plus' }
    : plusBusbar
      ? { nodeId: plusBusbar.id, handle: 'plus' }
      : { nodeId: powerstation.id, handle: 'dc_out_plus' };

  const minusDist: PowerstationDcEndpoint = minusBusbar
    ? { nodeId: minusBusbar.id, handle: 'minus' }
    : { nodeId: powerstation.id, handle: 'dc_out_minus' };

  return {
    fusedBusbar: primaryFusedBusbar,
    plusBusbar,
    minusBusbar,
    fuseBox,
    plusDist,
    minusDist,
  };
}

/** @internal für Unit-Tests exportiert. */

export function resolveRails(
  currentNodes: Node[],
  nodesByType: Record<string, Node[]>,
  nodesByLabel: Map<string, Node>,
  batteryNode: Node,
  autoCreatedNodeIds: Set<string>
): Rails {
  const fusedBusbars = nodesByType['fusedBusbar'] || [];
  const primaryFusedBusbar = fusedBusbars[0];
  if (primaryFusedBusbar) {
    // Ein zweipoliger Sicherungsverteiler (z. B. Lynx Distributor) führt
    // Plus- und Minus-Schiene intern getrennt in einem Gehäuse.
    return { plus: primaryFusedBusbar, minus: primaryFusedBusbar };
  }

  const busbars = nodesByType['busbar'] || [];
  const plusByRole = busbars.find(looksLikePlusBusbar);
  const minusByRole = busbars.find(looksLikeMinusBusbar);

  // A busbar is a conductor, not a combined plus/minus distribution block.
  // Reusing one node for both rails would directly connect the battery poles
  // through the generated backbone. Always select or create *two* nodes.
  const createRail = (role: 'positive' | 'negative'): Node => {
    const node = ensureNode(
      currentNodes,
      nodesByType,
      nodesByLabel,
      batteryNode,
      'busbar',
      role === 'positive' ? 'Plus-Schiene' : 'Minus-Schiene',
      role === 'positive' ? 280 : 560,
      role === 'positive' ? -120 : 80,
      { role, rating: BUILTIN_COMPONENT_DEFAULTS.busbar.rating }
    );
    autoCreatedNodeIds.add(node.id);
    return node;
  };

  let plus = plusByRole;
  let minus = minusByRole;
  // A legacy label can accidentally contain both terms; it must still not
  // turn one physical conductor into both polarities.
  if (plus?.id === minus?.id) minus = undefined;

  // An explicitly identified rail takes precedence over its array position.
  // Use a different unambiguous/generic rail for the other polarity whenever
  // possible before adding a new node.
  if (!plus) plus = busbars.find((node) => node.id !== minus?.id);
  if (!minus) minus = busbars.find((node) => node.id !== plus?.id);

  if (!plus) plus = createRail('positive');
  if (!minus) minus = createRail('negative');

  // Persist the inferred role too. This makes a subsequent auto-wire run
  // deterministic and lets the UI distinguish the two existing rails.
  plus.data = { ...plus.data, role: 'positive' };
  minus.data = { ...minus.data, role: 'negative' };

  return { plus, minus };
}

export function findOrCreate(
  currentNodes: Node[],
  nodesByType: Record<string, Node[]>,
  nodesByLabel: Map<string, Node>,
  batteryNode: Node,
  autoCreatedNodeIds: Set<string>,
  type: string,
  label: string,
  offsetX: number,
  offsetY: number,
  extraData: Record<string, unknown> = {},
  labelRegex?: RegExp
): Node {
  const byExact = nodesByLabel.get(`${type}-${label}`);
  if (byExact) return byExact;
  const typeNodes = nodesByType[type] || [];
  if (labelRegex) {
    const byRe = typeNodes.find((n) => labelRegex.test(labelOf(n)));
    if (byRe) return byRe;
  }
  if (typeNodes.length === 1) {
    const only = typeNodes[0];
    if (only) return only;
  }
  const created = ensureNode(
    currentNodes,
    nodesByType,
    nodesByLabel,
    batteryNode,
    type,
    label,
    offsetX,
    offsetY,
    extraData
  );
  autoCreatedNodeIds.add(created.id);
  return created;
}

export function retargetEdge(
  edge: CableEdge,
  next: { source?: string; target?: string; sourceHandle?: string; targetHandle?: string },
  existingConnections: Set<string>
): 'ok' | 'drop' {
  const oldKey = connectionKey(edge);
  const newSource = next.source ?? edge.source;
  const newTarget = next.target ?? edge.target;
  const newSourceHandle = next.sourceHandle ?? edge.sourceHandle;
  const newTargetHandle = next.targetHandle ?? edge.targetHandle;
  const newKey = `${newSource}|${newTarget}|${newSourceHandle || ''}|${newTargetHandle || ''}`;
  if (newKey === oldKey) return 'ok';
  if (existingConnections.has(newKey)) {
    existingConnections.delete(oldKey);
    return 'drop';
  }
  existingConnections.delete(oldKey);
  edge.source = newSource;
  edge.target = newTarget;
  if (next.sourceHandle !== undefined) edge.sourceHandle = next.sourceHandle;
  if (next.targetHandle !== undefined) edge.targetHandle = next.targetHandle;
  existingConnections.add(newKey);
  return 'ok';
}

/**
 * Fädelt unsichere Nutzer-Kanten in die Ziel-Topologie ein:
 *  - Batterie-Minus → X  wird zu  Shunt-Minus → X  (kein Shunt-Bypass)
 *  - X-Minus → Batterie/Shunt-Batteriepin  landet normalisiert auf der Minus-Schiene
 *  - Batterie-Plus → Verbraucher  führt über den Sicherungskasten; → Inverter/Lader
 *    über die Plus-Schiene; → 230-V-Seite  an den Wechselrichter-Ausgang oder entfällt
 *  - Ladequellen direkt auf die Batterie  werden auf die Plus-/Minus-Schiene gelegt
 *
 * Kanten, die nach dem Umlegen doppelt wären, entfallen (kein paralleler Pfad).
 */
/** @internal für Unit-Tests exportiert. */
export interface HealContext {
  nodeMap: Map<string, Node>;
  houseBatteryId: string;
  shuntId: string;
  mainSwitchId?: string;
  plusRailId: string;
  minusRailId: string;
  fuseBoxId: string;
  existingConnections: Set<string>;
  /**
   * Protokoll der Eingriffe (V2). Fehlt es, arbeitet die Heilung wie bisher —
   * aber dann weiß niemand, was passiert ist; `performAutoWiring` übergibt
   * immer einen Sammler.
   */
  report?: ConflictCollector;
}

export function healUserEdges(userEdges: CableEdge[], ctx: HealContext): CableEdge[] {
  // Kontext einmal benannt in lokale Konstanten legen — der Rumpf arbeitet
  // unverändert weiter (die acht Positional-Parameter waren 1:1
  // fehleranfällig in der Aufrufreihenfolge: shuntId/plusRailId ließen sich
  // ohne Compiler-Hinweis vertauschen).
  const {
    nodeMap,
    houseBatteryId,
    shuntId,
    mainSwitchId,
    plusRailId,
    minusRailId,
    fuseBoxId,
    existingConnections,
  } = ctx;
  const report = ctx.report;
  const dropIds = new Set<string>();
  const chargerTypeSet = new Set<string>(CHARGER_TYPES);

  for (const edge of userEdges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);

    // ── V2-AUTO-001: Nutzerabsicht schlägt Regel ───────────────────────────
    // Eine festgenagelte Kante (`locked`) oder eine ausdrücklich erklärte
    // Absicht (`intent: 'user' | 'required'`) wird NICHT umgebaut. Der
    // Konflikt wird benannt — entscheiden darf nur der Mensch.
    const pinned = isIntentPinned(edge);
    const nodeIds = [edge.source, edge.target];

    /**
     * Wendet eine Heilungsregel an. Gibt `true` zurück, wenn die Kante
     * behandelt wurde (der Aufrufer macht dann `continue`).
     */
    const heal = (
      ruleId: string,
      what: string,
      severityWhenPinned: 'warning' | 'critical',
      action: 'drop' | { source?: string; target?: string; sourceHandle?: string; targetHandle?: string }
    ): void => {
      if (pinned) {
        report?.add({
          kind: 'pinned-edge-violates-rule',
          severity: severityWhenPinned,
          ruleId,
          message: `Benutzerentscheidung widerspricht Regel ${ruleId}: ${what} Die Verbindung wurde unverändert gelassen.`,
          edgeIds: [edge.id],
          nodeIds,
        });
        return;
      }
      if (action === 'drop') {
        existingConnections.delete(connectionKey(edge));
        dropIds.add(edge.id);
        report?.add({
          kind: 'dropped-user-edge',
          severity: 'warning',
          ruleId,
          message: `Verbindung entfernt (Regel ${ruleId}): ${what}`,
          edgeIds: [edge.id],
          nodeIds,
        });
        return;
      }
      const before = `${edge.source} → ${edge.target}`;
      if (retargetEdge(edge, action, existingConnections) === 'drop') {
        dropIds.add(edge.id);
        report?.add({
          kind: 'dropped-user-edge',
          severity: 'warning',
          ruleId,
          message: `Verbindung entfernt (Regel ${ruleId}): ${what} Nach dem Umlegen wäre sie ein zweiter, paralleler Pfad gewesen.`,
          edgeIds: [edge.id],
          nodeIds,
        });
        return;
      }
      report?.add({
        kind: 'healed-user-edge',
        severity: 'info',
        ruleId,
        message: `Verbindung umgelegt (Regel ${ruleId}): ${what} ${before} → ${edge.source} → ${edge.target}.`,
        edgeIds: [edge.id],
        nodeIds,
      });
    };

    const sourceIsHouseMinus = edge.source === houseBatteryId && !!edge.sourceHandle?.includes('minus');
    const targetIsHouseMinus = edge.target === houseBatteryId && !!edge.targetHandle?.includes('minus');

    // AUDIT ELE-001: Batterie×Batterie plus↔minus ist nur innerhalb derselben
    // erklärten `series`-/`series-parallel`-Bank mit gleicher Chemie und
    // Nennspannung zulässig. Alles andere bleibt ein Kurzschlusspfad und wird
    // beim AutoWire-Lauf entfernt.
    const sourceIsBattery = sourceNode?.type === 'battery';
    const targetIsBattery = targetNode?.type === 'battery';
    if (sourceIsBattery && targetIsBattery) {
      const sPlus = !!edge.sourceHandle?.includes('plus');
      const tMinus = !!edge.targetHandle?.includes('minus');
      const sMinus = !!edge.sourceHandle?.includes('minus');
      const tPlus = !!edge.targetHandle?.includes('plus');
      if (((sPlus && tMinus) || (sMinus && tPlus)) && !canConnectBatteriesInSeries(sourceNode, targetNode)) {
        heal(
          'ELE-001',
          'Plus und Minus zweier Batterien direkt verbunden — ohne erklärte Reihenschaltung (bankTopology) ist das ein Kurzschlusspfad.',
          'critical',
          'drop'
        );
        continue;
      }
    }

    // AUDIT ELE-002: Solar-Kanten nur zwischen Panels (String) oder Panel
    // → Laderegler/MPPT bzw. Powerstation-PV-Eingang (`pv_plus`/`pv_minus`).
    // Direktverbindungen zu Batterie/Verbraucher sowie Nicht-PV-Ports einer
    // Powerstation sind fachlich falsch und werden beim AutoWire-Lauf entfernt.
    const isSolarType = (type?: string): boolean => type === 'solar' || type === 'roofSolar';
    const sourceSolar = isSolarType(sourceNode?.type);
    const targetSolar = isSolarType(targetNode?.type);
    if (sourceSolar || targetSolar) {
      const other = sourceSolar ? targetNode : sourceNode;
      const solarPair = sourceSolar && targetSolar;
      const otherIsController = other?.type === 'mpptController' || other?.type === 'charger';
      const powerstationPvTarget =
        sourceSolar &&
        targetNode?.type === 'powerstation' &&
        handleDomain('powerstation', edge.targetHandle, 'target') === 'Solar';
      if (!solarPair && !otherIsController && !powerstationPvTarget) {
        heal(
          'ELE-002',
          'Solarmodul ohne Laderegler verbunden — die Modulspannung liegt ungeregelt am Ziel an.',
          'critical',
          'drop'
        );
        continue;
      }
    }

    if (sourceIsHouseMinus && edge.target !== shuntId && targetNode?.type !== 'battery') {
      heal(
        'AUTO-SHUNT-BYPASS',
        'Minus-Abgang direkt an der Batterie umgeht den Batteriecomputer (Shunt) — er misst dann nicht den gesamten Strom.',
        'warning',
        { source: shuntId }
      );
      continue;
    }
    if (targetIsHouseMinus && edge.source !== shuntId && sourceNode?.type !== 'battery') {
      // Issue 1: Der Minus-Port auf der TARGET-Seite des Shunts ist die
      // BATTERIESITE — dort zu landen wäre erneut ein Shunt-Bypass. Rückleiter
      // landen auf der Minus-SCHIENE, Richtung normalisiert (Schiene -> X),
      // damit die Kante mit der Auto-Kante dedupliziert statt parallel zu
      // stehen (key: rail|X|minus|minus, identisch zu addDcEdge).
      heal(
        'AUTO-SHUNT-BYPASS',
        'Rückleiter direkt auf die Batterieklemme umgeht den Batteriecomputer (Shunt).',
        'warning',
        { source: minusRailId, target: edge.source }
      );
      continue;
    }

    // Issue 1, Fall 2: Kanten, die direkt auf den Batterie-Pin des Shunts
    // zeigen (target:shunt, targetHandle:minus), waren ein unentdeckter
    // Bypass, weil kein Zweig sie fing.
    if (
      edge.target === shuntId &&
      !!edge.targetHandle?.includes('minus') &&
      sourceNode?.type !== 'battery' &&
      edge.source !== shuntId
    ) {
      if (edge.source === minusRailId) {
        // Schiene -> Shunt-Batteriepin umgeht alle Lasten; die korrekte
        // Shunt->Schiene-Kante stellt das Auto-Wiring. Diese Kante entfällt.
        heal(
          'AUTO-SHUNT-BYPASS',
          'Minus-Schiene direkt auf den Batterie-Pin des Shunts gelegt — das überbrückt die Messstrecke.',
          'warning',
          'drop'
        );
        continue;
      }
      heal(
        'AUTO-SHUNT-BYPASS',
        'Verbindung auf den Batterie-Pin des Shunts umgeht die Messstrecke.',
        'warning',
        { source: minusRailId, target: edge.source }
      );
      continue;
    }

    const sourceIsHousePlus = edge.source === houseBatteryId && !!edge.sourceHandle?.includes('plus');
    if (sourceIsHousePlus) {
      if (mainSwitchId && edge.target === plusRailId) {
        heal(
          'AUTO-MAIN-SWITCH-BYPASS',
          'Plus-Abgang direkt an der Batterie umgeht den Batterie-Hauptschalter.',
          'warning',
          { source: mainSwitchId }
        );
        continue;
      }
      if (targetNode?.type === 'consumer') {
        if (targetNode.data?.unswitched === true) {
          continue;
        }
        heal(
          'AUTO-FUSE-BYPASS',
          'Verbraucher direkt an der Batterie-Plusklemme — die Leitung ist dann nicht abgesichert.',
          'critical',
          { source: fuseBoxId }
        );
        continue;
      }
      if (targetNode?.type === 'inverter') {
        heal(
          'AUTO-RAIL-NORMALISE',
          'Wechselrichter wird über die Plus-Schiene gespeist, nicht direkt von der Klemme.',
          'warning',
          { source: plusRailId }
        );
        continue;
      }
      if (targetNode?.type === 'fuse' && edge.target !== plusRailId) {
        heal(
          'AUTO-RAIL-NORMALISE',
          'Sicherung sitzt im Abgang der Plus-Schiene, nicht direkt an der Klemme.',
          'warning',
          { source: plusRailId }
        );
        continue;
      }
      // Issue 5b: Ladegeräte hängen nie direkt an der Batterie-Plus-Klemme.
      // Richtung normalisieren (charger -> Plus-Schiene); dedupliziert gegen
      // die Auto-Zuleitung, statt sie parallel zu verdoppeln.
      // AC-Ladeeingänge (`acBatteryCharger`, `electroblock:ac_in`) gehören nicht
      // in diese DC-Umkehrung — sie fallen unten unter `ELE-AC-DIRECT`.
      if (
        targetNode &&
        chargerTypeSet.has(targetNode.type || '') &&
        targetNode.type !== 'acBatteryCharger' &&
        handleDomain(targetNode.type, edge.targetHandle, 'target') !== 'AC_230V'
      ) {
        heal(
          'AUTO-RAIL-NORMALISE',
          'Ladequelle speist über die Plus-Schiene, nicht direkt auf die Batterieklemme.',
          'warning',
          { source: edge.target, target: plusRailId, sourceHandle: 'plus', targetHandle: 'plus' }
        );
        continue;
      }
      // Issue 5a: Eine 12-V-Batterie speist nie direkt eine 230-V-Seite.
      // Landstrom ist eine reine Quelle (kein Eingang) und darf weder von der
      // Batterie noch von einem Wechselrichter gespeist werden.
      if (targetNode?.type === 'shorePower') {
        heal(
          'ELE-AC-DIRECT',
          'Landstromanschluss direkt an der 12-V-Batterie — Landstrom ist eine reine 230-V-Quelle und darf nicht gespeist werden.',
          'critical',
          'drop'
        );
        continue;
      }
      // 230-V-Ladeeingänge (`acBatteryCharger`, `electroblock:ac_in`) dürfen
      // weder direkt von der Batterie noch über einen Wechselrichter gespeist
      // werden (Rückkopplungskreis Batterie → Wechselrichter → Ladegerät).
      if (
        targetNode?.type === 'acBatteryCharger' ||
        (targetNode?.type === 'electroblock' &&
          handleDomain(targetNode.type, edge.targetHandle, 'target') === 'AC_230V')
      ) {
        heal(
          'ELE-AC-DIRECT',
          '230-V-Ladeeingang direkt an der 12-V-Batterie — ein Netz-Ladegerät darf weder von der Batterie noch vom Wechselrichter gespeist werden.',
          'critical',
          'drop'
        );
        continue;
      }
      // Existiert ein Wechselrichter (bzw. eine verriegelte ATS), hängt die
      // Kante an dessen AC-Ausgang; sonst entfällt sie — als Direktabgang war
      // sie fachlich nie zulässig, und eine erhaltene Leiche würde die
      // Validierung nur verwirren.
      if (targetNode?.type === 'consumer230v' || targetNode?.type === 'transferSwitch') {
        const transferSwitches = [...nodeMap.values()]
          .filter((nd) => nd.type === 'transferSwitch')
          .sort((left, right) => compareIds(left.id, right.id));
        const singleInterlockedAts =
          transferSwitches.length === 1 && isInterlockedTransferSwitch(transferSwitches[0])
            ? transferSwitches[0]
            : undefined;
        // V2-AUTO-002: `find()` nahm den ERSTEN Wechselrichter im Array —
        // bei zwei Geräten entschied die Einfügereihenfolge. Jetzt gilt die
        // kleinste ID (stabil), und bei Mehrdeutigkeit wird gefragt.
        const inverters = [...nodeMap.values()]
          .filter((nd) => nd.type === 'inverter')
          .sort((left, right) => compareIds(left.id, right.id));
        const inverter = inverters[0];

        if (targetNode.type === 'consumer230v' && singleInterlockedAts) {
          heal(
            'ELE-AC-DIRECT',
            '230-V-Gerät direkt an der 12-V-Batterie — die Verbindung gehört an den Ausgang der Netzvorrangschaltung.',
            'critical',
            {
              source: singleInterlockedAts.id,
              sourceHandle: acSourceHandleFor(singleInterlockedAts.type),
            }
          );
          if (!pinned && !dropIds.has(edge.id)) {
            edge.data = { ...edge.data, edgeDomain: 'AC_230V' };
          }
          continue;
        }

        if (inverters.length > 1) {
          report?.add({
            kind: 'ambiguous-ac-source',
            severity: 'warning',
            ruleId: 'AUTO-AC-SOURCE',
            message:
              'Mehrere Wechselrichter vorhanden — die 230-V-Verbindung wurde dem Gerät mit der kleinsten ID zugeordnet. Bitte die Quelle am Verbraucher ausdrücklich setzen (Feld „acSourceId“).',
            edgeIds: [edge.id],
            nodeIds: inverters.map((nd) => nd.id),
          });
        }
        if (inverter) {
          heal(
            'ELE-AC-DIRECT',
            '230-V-Gerät direkt an der 12-V-Batterie — die Verbindung gehört an den Wechselrichter-Ausgang.',
            'critical',
            {
              source: inverter.id,
              sourceHandle: acSourceHandleFor(inverter.type),
              ...(targetNode.type === 'transferSwitch' ? { targetHandle: 'ac_inv_in' } : {}),
            }
          );
          if (!pinned && !dropIds.has(edge.id)) {
            edge.data = { ...edge.data, edgeDomain: 'AC_230V' };
          }
        } else {
          heal(
            'ELE-AC-DIRECT',
            '230-V-Gerät direkt an der Batterie, aber kein Wechselrichter im Plan — die Verbindung ist fachlich nicht herstellbar.',
            'critical',
            'drop'
          );
        }
        continue;
      }
    }

    if (sourceNode && chargerTypeSet.has(sourceNode.type || '') && edge.target === houseBatteryId) {
      const rail = edge.sourceHandle?.includes('minus') ? minusRailId : plusRailId;
      heal(
        'AUTO-RAIL-NORMALISE',
        'Ladequelle speist über die Sammelschiene, nicht direkt auf die Batterieklemme.',
        'warning',
        { target: rail }
      );
    }
  }

  return userEdges.filter((e) => !dropIds.has(e.id));
}

/** @internal für Unit-Tests exportiert. */

export function pickHouseBattery(batteries: Node[]): Node | undefined {
  if (batteries.length === 0) return undefined;
  return batteries.find((b) => !isStarterBattery(b)) || batteries[0];
}

export function pickExistingStarter(
  batteries: Node[],
  house: Node,
  allowChemistryFallback: boolean
): Node | undefined {
  const others = batteries.filter((b) => b.id !== house.id);
  const byLabel = others.find(isStarterBattery);
  if (byLabel) return byLabel;
  // AGM/Blei als Starter nur, wenn ein Ladebooster die Starterseite braucht.
  // Ohne Booster ist eine zweite AGM eine Aufbaubatterie und wird parallel gelegt.
  // Bei drei+ Batterien wird eine zweite AGM NICHT automatisch zur Starter-
  // Batterie erklärt — das wäre ein unbeabsichtigter Umbau eines echten
  // Aufbaubatterien-Banks (z. B. zwei 100-Ah-AGM) in ein Starter-Paar.
  if (allowChemistryFallback && others.length === 1) return others.find(isLeadChemistry);
  return undefined;
}

/**
 * Verdrahtet das komplette System VDE-konform und abgesichert.
 *
 * @param initialNodes  Aktuelle Komponenten des Plans
 * @param existingEdges Aktuelle Kanten (Nutzer-Kanten bleiben erhalten;
 *                      Auto-Kanten früherer Läufe werden ersetzt)
 */
