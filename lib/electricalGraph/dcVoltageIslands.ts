/**
 * lib/electricalGraph/dcVoltageIslands.ts — AUFLÖSUNG ISOLIERTER DC-SPANNUNGSINSELN.
 *
 * Warum dieses Modul existiert:
 * Dual-Voltage-Camper-Pläne (z. B. 12-V-Starterbatterie + 24-V- oder 48-V-Aufbaubank
 * über einen DC-DC-Ladebooster) haben getrennte Gleichspannungs-Inseln. Eine einzige
 * globale `systemVoltageV` verfälscht Betriebsstrom, Spannungsfall (VDR-001/VDR-002)
 * und Abschaltvermögen/Lichtbogen-Spannungsgrenzen (AMP-004).
 *
 * Vertrag (eine Quelle für `currentFlow.ts` und `lib/verify/*`):
 *   1. Positive DC-Kanten werden per Union-Find zu isolierten DC-Inseln partitioniert;
 *      die Traversierung stoppt an spannungstrennenden Wandlern (`dcdcCharger`,
 *      `inverter`, `mpptController`, `acBatteryCharger`, `charger`, `powerstation`).
 *      Elektroblöcke (`electroblock`, `dcPassThrough: true`) trennen DC nicht.
 *   2. Jede Insel wird ihren speisenden Batteriebänken aus `deriveBatteryBanks`,
 *      ihrer Rolle (`starter` | `house`) und ihrer Nennspannung zugeordnet.
 *   3. Gemeinsame Minus-Sammelschienen oder Fahrzeugmasse (`ground`) verschmelzen
 *      NIEMALS zwei getrennte Plus-Inseln; Minus-Rückleitungen erben per
 *      Multi-Source-BFS die Insel ihres jeweiligen Stromkreises.
 *   4. Regel M (kein stiller Fallback): Widersprüchliche Batteriespannungen oder
 *      eine unentschiedene Banktopologie (`unassigned`) innerhalb EINER Insel liefern
 *      `nominalVoltageV: null` und `supplyingBank: null` → `UNVERIFIABLE`.
 *
 * Schicht (ADR 0008): reine Domäne, keine UI-/Store-/React-Flow-Importe.
 */

import type { CableEdgeData } from '../domain/cableEdgeData';
import { FUSED_BUSBAR_MINUS_HANDLES, FUSED_BUSBAR_PLUS_HANDLES } from '../domain/fusedBusbar';
import type { Edge, Node } from '../domain/graph';
import { getEdgeDomain } from '../electrical';
import { normalizeBatteryChemistry } from '../peukert';
import { compareIds } from '../sortOrder';
import { parseQuantity, toNumber, volts } from '../units';
import { DEFAULT_SYSTEM_VOLTAGE, LEAD_SYSTEM_VOLTAGE } from '../vde-standards';
import { deriveBatteryBanks, type BankRole, type BatteryBank, type BatteryBankModel } from './batteryBank';

/** Wandler, die DC-Spannungsinseln auf der Plus-Seite voneinander entkoppeln. */
export const DC_ISOLATING_CONVERTER_TYPES: ReadonlySet<string> = new Set([
  'dcdcCharger',
  'inverter',
  'mpptController',
  'acBatteryCharger',
  'charger',
  'powerstation',
]);

/** Wandler mit genau einer DC-Anschlussseite (ihre Knoten-Insel ist eindeutig). */
const SINGLE_DC_SIDE_CONVERTER_TYPES: ReadonlySet<string> = new Set([
  'inverter',
  'mpptController',
  'acBatteryCharger',
]);

const ELECTRICAL_NODE_TYPES: ReadonlySet<string> = new Set([
  'battery',
  'powerstation',
  'solar',
  'roofSolar',
  'shorePower',
  'transferSwitch',
  'inverter',
  'acBatteryCharger',
  'electroblock',
  'charger',
  'mpptController',
  'dcdcCharger',
  'consumer',
  'consumer230v',
  'fuse',
  'mainSwitch',
  'shunt',
  'ground',
  'busbar',
  'fusedBusbar',
  'conduit',
]);

const VOLTAGE_UNIFORM_EPSILON = 0.01;
const SHARED_NEGATIVE_SENTINEL = '__shared__';

/** Ergebnisstatus der Spannungsauflösung einer DC-Insel. */
export type DcIslandReason = 'resolved' | 'voltage-conflict' | 'unassigned-bank-topology' | 'no-battery';

/** Eine isolierte DC-Spannungsinsel mit zugeordneten Batteriebänken und Leitungen. */
export interface DcVoltageIsland {
  /** Deterministische ID (`dc-island:<erste Batterie- oder Kanten-ID>`). */
  readonly id: string;
  /** Batterieknoten-IDs dieser Insel (aufsteigend sortiert). */
  readonly batteryIds: readonly string[];
  /** Speisende Batteriebänke aus `deriveBatteryBanks` (aufsteigend nach ID). */
  readonly banks: readonly BatteryBank[];
  /** Eindeutige speisende Bank (genau eine Bank, nicht `unassigned`, kein Spannungskonflikt), sonst `null`. */
  readonly supplyingBank: BatteryBank | null;
  /** Eindeutige Bankrolle (`'starter' | 'house'`), sonst `null`. */
  readonly role: BankRole | null;
  /** Aufgelöste Nennspannung (V); `null` bei Spannungskonflikt oder `unassigned`-Banktopologie. */
  readonly nominalVoltageV: number | null;
  /**
   * Einheitliche Einzelblock-Nennspannung (V) der Batterien dieser Insel, falls
   * kein Spannungskonflikt vorliegt; sonst `null`. Erlaubt der topologischen
   * Stromfluss-Rechnung (`currentFlow.ts`) die Bewertung gleichspanniger, noch
   * nicht deklarierter Batteriegruppen, während die Verifikation (`nominalVoltageV`)
   * streng `UNVERIFIABLE` bleibt.
   */
  readonly cellVoltageV: number | null;
  /** Grund für die Auflösung bzw. Unbestimmbarkeit. */
  readonly status: DcIslandReason;
  /** Positive DC-Kanten-IDs dieser Insel (sortiert). */
  readonly positiveEdgeIds: readonly string[];
  /** Zugeordnete negative DC-Rückleitungen dieser Insel (sortiert). */
  readonly negativeEdgeIds: readonly string[];
  /** Knoten-IDs dieser Insel (sortiert). */
  readonly nodeIds: readonly string[];
}

/** Vollständiges DC-Inselmodell eines Plans. */
export interface DcVoltageIslandModel {
  readonly islands: readonly DcVoltageIsland[];
  /** Insel-ID → DcVoltageIsland. */
  readonly islandById: ReadonlyMap<string, DcVoltageIsland>;
  /** Kanten-ID (Plus- oder zugeordnete Minus-DC-Kante) → Insel-ID. */
  readonly islandIdByEdgeId: ReadonlyMap<string, string>;
  /** Knoten-ID → Insel-ID (Nicht-Wandler, Einzel-DC-Wandler, eindeutige Minus-Knoten). */
  readonly islandIdByNodeId: ReadonlyMap<string, string>;
  /** Für spannungstrennende Wandler (z. B. `dcdcCharger`): DC-Insel der Eingangsseite (`target`). */
  readonly converterInputIslandId: ReadonlyMap<string, string>;
  /** Für spannungstrennende Wandler (z. B. `dcdcCharger`): DC-Insel der Ausgangsseite (`source`). */
  readonly converterOutputIslandId: ReadonlyMap<string, string>;
  /** Verwendetes Batteriebank-Modell. */
  readonly batteryBanks: BatteryBankModel;
}

export interface ResolveDcVoltageIslandsOptions {
  /** Vorberechnetes Batteriebank-Modell (optional; wird sonst abgeleitet). */
  batteryBanks?: BatteryBankModel;
  /**
   * Explizite Systemspannungs-Überschreibung (Test-Option `systemVoltageV`).
   * Wenn gesetzt, erhalten konfliktfreie DC-Inseln diese Spannung.
   */
  systemVoltageOverrideV?: number;
  /** Fallback-Spannung für Inseln ohne Batterie (Standard: `12.8 V`). */
  fallbackVoltageV?: number;
}

const isSolarType = (type: string | undefined): boolean => type === 'solar' || type === 'roofSolar';

function edgeDomainForIsland(
  edge: Edge<CableEdgeData>,
  sourceType: string | undefined,
  targetType: string | undefined
): 'DC_12V' | 'AC_230V' | 'Solar' {
  if (isSolarType(sourceType) || isSolarType(targetType)) return 'Solar';
  const stored = edge.data?.edgeDomain;
  if (stored === 'DC_12V' || stored === 'AC_230V' || stored === 'Solar') return stored;
  return getEdgeDomain(sourceType, targetType, edge.sourceHandle, edge.targetHandle);
}

function handlePolarityOf(handle: string | null | undefined): 'plus' | 'minus' | null {
  if (
    handle === 'plus' ||
    handle === 'pv_plus' ||
    handle === 'dc_in_plus' ||
    handle === 'dc_out_plus' ||
    (typeof handle === 'string' && FUSED_BUSBAR_PLUS_HANDLES.includes(handle))
  ) {
    return 'plus';
  }
  if (
    handle === 'minus' ||
    handle === 'pv_minus' ||
    handle === 'dc_in_minus' ||
    handle === 'dc_out_minus' ||
    handle === 'output_n' ||
    (typeof handle === 'string' && FUSED_BUSBAR_MINUS_HANDLES.includes(handle))
  ) {
    return 'minus';
  }
  return null;
}

/**
 * Einzelblock-Nennspannung einer Batterie aus ihren eigenen Daten
 * (`nominalVoltage` → sonst Chemie-Default: AGM/Gel/Blei = 12,0 V, sonst 12,8 V).
 * Verhindert, dass eine 48-V-Aufbaubank einer Starterbatterie ohne explizites
 * `nominalVoltage` ihre 48 V aufdrückt.
 */
function ownBatteryCellVoltageV(node: Node): number {
  const data = node.data as { nominalVoltage?: unknown; chemistry?: unknown } | undefined;
  const explicit = parseQuantity(data?.nominalVoltage, volts);
  if (explicit !== null && explicit > 0) return toNumber(explicit);
  const chemistry = normalizeBatteryChemistry(data?.chemistry);
  if (chemistry === 'AGM' || chemistry === 'Gel' || chemistry === 'Blei') {
    return toNumber(LEAD_SYSTEM_VOLTAGE);
  }
  return toNumber(DEFAULT_SYSTEM_VOLTAGE);
}

/**
 * Nennspannung einer Batteriebank anhand der eigenen Mitgliedsblöcke.
 * Liefert `null`, wenn die Mitglieder unterschiedliche Einzelspannungen tragen
 * (Spannungskonflikt innerhalb der Bank).
 */
function resolveBankVoltageV(bank: BatteryBank, nodeById: ReadonlyMap<string, Node>): number | null {
  const voltages: number[] = [];
  for (const id of bank.batteryIds) {
    const node = nodeById.get(id);
    if (!node) return null;
    voltages.push(ownBatteryCellVoltageV(node));
  }
  if (voltages.length === 0) return null;
  const ref = voltages[0]!;
  const uniform = voltages.every((v) => Math.abs(v - ref) <= VOLTAGE_UNIFORM_EPSILON);
  if (!uniform) return null;
  if (bank.declared && (bank.topology === 'series' || bank.topology === 'series-parallel')) {
    return ref * bank.seriesCount;
  }
  return ref;
}

/**
 * Partitioniert alle DC-Knoten und DC-Leitungen deterministisch in isolierte
 * DC-Spannungsinseln.
 */
export function resolveDcVoltageIslands(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  options: ResolveDcVoltageIslandsOptions = {}
): DcVoltageIslandModel {
  const sortedNodes = [...nodes].sort((a, b) => compareIds(a.id, b.id));
  const sortedEdges = [...edges].sort((a, b) => compareIds(a.id, b.id));
  const nodeById = new Map(sortedNodes.map((n) => [n.id, n]));

  const hasOverride =
    typeof options.systemVoltageOverrideV === 'number' &&
    Number.isFinite(options.systemVoltageOverrideV) &&
    options.systemVoltageOverrideV > 0;
  const overrideV = hasOverride ? options.systemVoltageOverrideV! : undefined;

  const fallbackV =
    typeof options.fallbackVoltageV === 'number' &&
    Number.isFinite(options.fallbackVoltageV) &&
    options.fallbackVoltageV > 0
      ? options.fallbackVoltageV
      : toNumber(DEFAULT_SYSTEM_VOLTAGE);

  const batteryBanks = options.batteryBanks ?? deriveBatteryBanks(sortedNodes, DEFAULT_SYSTEM_VOLTAGE);
  const bankById = new Map(batteryBanks.banks.map((b) => [b.id, b]));

  // ── 1. DC-Kanten klassifizieren (Plus vs. Minus) ───────────────────────
  const positiveEdges: Edge<CableEdgeData>[] = [];
  const negativeEdges: Edge<CableEdgeData>[] = [];

  for (const edge of sortedEdges) {
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (!src || !tgt) continue;
    if (!ELECTRICAL_NODE_TYPES.has(src.type ?? '') || !ELECTRICAL_NODE_TYPES.has(tgt.type ?? '')) {
      continue;
    }
    const domain = edgeDomainForIsland(edge, src.type, tgt.type);
    if (domain !== 'DC_12V') continue;

    // Batterie↔Batterie (inkl. Serien-Kabel plus↔minus) verbindet beide
    // Batterien in derselben positiven Spannungsinsel.
    if (src.type === 'battery' && tgt.type === 'battery') {
      positiveEdges.push(edge);
      continue;
    }

    const srcPol = handlePolarityOf(edge.sourceHandle);
    const tgtPol = handlePolarityOf(edge.targetHandle);
    if (srcPol === 'minus' || tgtPol === 'minus') {
      negativeEdges.push(edge);
    } else {
      positiveEdges.push(edge);
    }
  }

  // ── 2. Union-Find über positive DC-Kanten & Batterien ──────────────────
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const ensureKey = (k: string): void => {
    if (!parent.has(k)) parent.set(k, k);
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (compareIds(ra, rb) <= 0) parent.set(rb, ra);
    else parent.set(ra, rb);
  };

  const positiveEdgesByNode = new Map<string, Edge<CableEdgeData>[]>();
  const addPosIncident = (nodeId: string, edge: Edge<CableEdgeData>): void => {
    const list = positiveEdgesByNode.get(nodeId);
    if (list) list.push(edge);
    else positiveEdgesByNode.set(nodeId, [edge]);
  };

  for (const node of sortedNodes) {
    if (node.type === 'battery') ensureKey(`bat:${node.id}`);
  }
  for (const edge of positiveEdges) {
    ensureKey(`edge:${edge.id}`);
    addPosIncident(edge.source, edge);
    addPosIncident(edge.target, edge);
  }

  // An jedem Nicht-Wandler-Knoten gehören alle positiven DC-Kanten (und eine
  // Batterie selbst) derselben Spannungsinsel an. Spannungstrennende Wandler
  // (`DC_ISOLATING_CONVERTER_TYPES`) überbrücken NICHT.
  for (const node of sortedNodes) {
    if (DC_ISOLATING_CONVERTER_TYPES.has(node.type ?? '')) continue;
    const incident = positiveEdgesByNode.get(node.id) ?? [];
    if (node.type === 'battery') {
      const batKey = `bat:${node.id}`;
      for (const edge of incident) union(batKey, `edge:${edge.id}`);
    } else if (incident.length > 1) {
      const firstKey = `edge:${incident[0]!.id}`;
      for (let i = 1; i < incident.length; i += 1) {
        union(firstKey, `edge:${incident[i]!.id}`);
      }
    }
  }

  // ── 3. Positive Komponenten sammeln ────────────────────────────────────
  interface IslandDraft {
    batteryIds: string[];
    positiveEdgeIds: string[];
    negativeEdgeIds: string[];
    nodeIds: Set<string>;
  }
  const draftByRoot = new Map<string, IslandDraft>();
  const getDraft = (root: string): IslandDraft => {
    let draft = draftByRoot.get(root);
    if (!draft) {
      draft = { batteryIds: [], positiveEdgeIds: [], negativeEdgeIds: [], nodeIds: new Set() };
      draftByRoot.set(root, draft);
    }
    return draft;
  };

  for (const node of sortedNodes) {
    if (node.type !== 'battery') continue;
    const draft = getDraft(find(`bat:${node.id}`));
    draft.batteryIds.push(node.id);
    draft.nodeIds.add(node.id);
  }
  for (const edge of positiveEdges) {
    const draft = getDraft(find(`edge:${edge.id}`));
    draft.positiveEdgeIds.push(edge.id);
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (src && !DC_ISOLATING_CONVERTER_TYPES.has(src.type ?? '')) draft.nodeIds.add(src.id);
    if (tgt && !DC_ISOLATING_CONVERTER_TYPES.has(tgt.type ?? '')) draft.nodeIds.add(tgt.id);
  }

  // Deterministische Insel-IDs vergeben
  const namedDrafts = [...draftByRoot.values()]
    .map((draft) => {
      draft.batteryIds.sort(compareIds);
      draft.positiveEdgeIds.sort(compareIds);
      const anchor = draft.batteryIds[0] ?? draft.positiveEdgeIds[0] ?? 'empty';
      return { id: `dc-island:${anchor}`, draft };
    })
    .sort((a, b) => compareIds(a.id, b.id));

  const islandIdByEdgeId = new Map<string, string>();
  const islandIdByNodeId = new Map<string, string>();
  const draftById = new Map<string, IslandDraft>();

  for (const { id, draft } of namedDrafts) {
    draftById.set(id, draft);
    for (const edgeId of draft.positiveEdgeIds) islandIdByEdgeId.set(edgeId, id);
    for (const nodeId of draft.nodeIds) islandIdByNodeId.set(nodeId, id);
  }

  // ── 4. Wandler-Seiten (Ein-/Ausgangsinsel) bestimmen ───────────────────
  const converterInputIslandId = new Map<string, string>();
  const converterOutputIslandId = new Map<string, string>();

  for (const node of sortedNodes) {
    if (!DC_ISOLATING_CONVERTER_TYPES.has(node.type ?? '')) continue;
    const incident = positiveEdgesByNode.get(node.id) ?? [];
    if (incident.length === 0) continue;

    const inputIslands = new Set<string>();
    const outputIslands = new Set<string>();
    const allIslands = new Set<string>();

    for (const edge of incident) {
      const islandId = islandIdByEdgeId.get(edge.id);
      if (!islandId) continue;
      allIslands.add(islandId);
      if (edge.target === node.id) inputIslands.add(islandId);
      if (edge.source === node.id) outputIslands.add(islandId);
    }

    if (inputIslands.size === 1) {
      converterInputIslandId.set(node.id, [...inputIslands][0]!);
    }
    if (outputIslands.size === 1) {
      converterOutputIslandId.set(node.id, [...outputIslands][0]!);
    }
    if (SINGLE_DC_SIDE_CONVERTER_TYPES.has(node.type ?? '') && allIslands.size === 1) {
      const onlyIslandId = [...allIslands][0]!;
      islandIdByNodeId.set(node.id, onlyIslandId);
      draftById.get(onlyIslandId)?.nodeIds.add(node.id);
    }
  }

  // ── 5. Minus-Rückleitungen & reine Minus-Knoten zuordnen ───────────────
  // Multi-Source-BFS ab allen Knoten mit eindeutiger Plus-Insel. Ein Knoten,
  // der aus ≥2 verschiedenen Plus-Inseln erreichbar ist (gemeinsame
  // Minus-Sammelschiene / Fahrzeugmasse), bleibt geteilt (`SHARED_NEGATIVE_SENTINEL`)
  // und verschmilzt NIEMALS die positiven Inseln.
  const negAdj = new Map<string, Array<{ edge: Edge<CableEdgeData>; other: string }>>();
  const addNegAdj = (nodeId: string, edge: Edge<CableEdgeData>, other: string): void => {
    const list = negAdj.get(nodeId);
    if (list) list.push({ edge, other });
    else negAdj.set(nodeId, [{ edge, other }]);
  };
  for (const edge of negativeEdges) {
    addNegAdj(edge.source, edge, edge.target);
    addNegAdj(edge.target, edge, edge.source);
  }

  const nodeDist = new Map<string, number>();
  const nodeIslands = new Map<string, Set<string>>();
  const queue: string[] = [];

  const seededNodes = [...islandIdByNodeId.keys()].sort(compareIds);
  for (const nodeId of seededNodes) {
    nodeDist.set(nodeId, 0);
    nodeIslands.set(nodeId, new Set([islandIdByNodeId.get(nodeId)!]));
    queue.push(nodeId);
  }

  for (let head = 0; head < queue.length; head += 1) {
    const u = queue[head]!;
    const dist = nodeDist.get(u)!;
    const uSet = nodeIslands.get(u)!;
    const propagated: readonly string[] =
      uSet.size > 1 || uSet.has(SHARED_NEGATIVE_SENTINEL) ? [SHARED_NEGATIVE_SENTINEL] : [...uSet];

    for (const { other: v } of negAdj.get(u) ?? []) {
      const vNode = nodeById.get(v);
      // Zweisseitige DC-Wandler (z. B. dcdcCharger) nicht über Minus als Brücke nutzen
      if (vNode && DC_ISOLATING_CONVERTER_TYPES.has(vNode.type ?? '') && !islandIdByNodeId.has(v)) {
        continue;
      }
      const existingDist = nodeDist.get(v);
      if (existingDist === undefined) {
        nodeDist.set(v, dist + 1);
        nodeIslands.set(v, new Set(propagated));
        queue.push(v);
      } else if (existingDist === dist + 1) {
        const vSet = nodeIslands.get(v)!;
        for (const tag of propagated) vSet.add(tag);
      }
    }
  }

  for (const [nodeId, tags] of nodeIslands) {
    if (islandIdByNodeId.has(nodeId)) continue;
    if (tags.size === 1 && !tags.has(SHARED_NEGATIVE_SENTINEL)) {
      const onlyId = [...tags][0]!;
      islandIdByNodeId.set(nodeId, onlyId);
      draftById.get(onlyId)?.nodeIds.add(nodeId);
    }
  }

  for (const edge of negativeEdges) {
    const srcIsland = islandIdByNodeId.get(edge.source);
    const tgtIsland = islandIdByNodeId.get(edge.target);
    let assigned: string | undefined;
    if (srcIsland && tgtIsland) {
      if (srcIsland === tgtIsland) assigned = srcIsland;
    } else if (srcIsland) {
      assigned = srcIsland;
    } else if (tgtIsland) {
      assigned = tgtIsland;
    }
    if (assigned) {
      islandIdByEdgeId.set(edge.id, assigned);
      draftById.get(assigned)?.negativeEdgeIds.push(edge.id);
    }
  }

  // ── 6. Insel-Spannung, Bank und Rolle auflösen ─────────────────────────
  const islands: DcVoltageIsland[] = [];
  const islandById = new Map<string, DcVoltageIsland>();

  for (const { id, draft } of namedDrafts) {
    draft.negativeEdgeIds.sort(compareIds);
    const nodeIds = [...draft.nodeIds].sort(compareIds);

    if (draft.batteryIds.length === 0) {
      const island: DcVoltageIsland = {
        id,
        batteryIds: [],
        banks: [],
        supplyingBank: null,
        role: null,
        nominalVoltageV: overrideV ?? fallbackV,
        cellVoltageV: overrideV ?? fallbackV,
        status: 'no-battery',
        positiveEdgeIds: draft.positiveEdgeIds,
        negativeEdgeIds: draft.negativeEdgeIds,
        nodeIds,
      };
      islands.push(island);
      islandById.set(id, island);
      continue;
    }

    const bankIdSet = new Set<string>();
    for (const batId of draft.batteryIds) {
      const bankId = batteryBanks.bankOfBattery.get(batId);
      if (bankId) bankIdSet.add(bankId);
    }
    const banks = [...bankIdSet]
      .sort(compareIds)
      .map((bankId) => bankById.get(bankId))
      .filter((bank): bank is BatteryBank => bank !== undefined);

    const hasUnassigned = banks.length === 0 || banks.some((bank) => bank.topology === 'unassigned');
    const bankVoltages = banks.map((bank) => resolveBankVoltageV(bank, nodeById));
    const hasInternalBankVoltageConflict = bankVoltages.some((v) => v === null);
    const validVoltages = bankVoltages.filter((v): v is number => v !== null);
    const hasCrossBankVoltageConflict =
      validVoltages.length > 1 &&
      validVoltages.some((v) => Math.abs(v - validVoltages[0]!) > VOLTAGE_UNIFORM_EPSILON);

    let status: DcIslandReason;
    let nominalVoltageV: number | null;
    let cellVoltageV: number | null;
    let supplyingBank: BatteryBank | null;
    let role: BankRole | null;

    if (hasInternalBankVoltageConflict || hasCrossBankVoltageConflict) {
      status = 'voltage-conflict';
      nominalVoltageV = null;
      cellVoltageV = null;
      supplyingBank = null;
      role = null;
    } else if (hasUnassigned) {
      status = 'unassigned-bank-topology';
      nominalVoltageV = null;
      cellVoltageV = overrideV ?? validVoltages[0] ?? null;
      supplyingBank = null;
      role = banks.length > 0 && banks.every((b) => b.role === banks[0]!.role) ? banks[0]!.role : null;
    } else {
      status = 'resolved';
      nominalVoltageV = overrideV ?? validVoltages[0]!;
      cellVoltageV = nominalVoltageV;
      supplyingBank = banks.length === 1 ? banks[0]! : null;
      role = banks.every((b) => b.role === banks[0]!.role) ? banks[0]!.role : null;
    }

    const island: DcVoltageIsland = {
      id,
      batteryIds: draft.batteryIds,
      banks,
      supplyingBank,
      role,
      nominalVoltageV,
      cellVoltageV,
      status,
      positiveEdgeIds: draft.positiveEdgeIds,
      negativeEdgeIds: draft.negativeEdgeIds,
      nodeIds,
    };
    islands.push(island);
    islandById.set(id, island);
  }

  return {
    islands,
    islandById,
    islandIdByEdgeId,
    islandIdByNodeId,
    converterInputIslandId,
    converterOutputIslandId,
    batteryBanks,
  };
}
