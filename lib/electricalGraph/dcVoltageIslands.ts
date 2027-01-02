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
import { classifySystemVoltage } from './powerSystem';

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

/**
 * Prüft, ob zwei DC-Nennspannungen derselben Bordnetz-Spannungsebene
 * (12 V / 24 V / 48 V) angehören. Außerhalb der bekannten Klassen greift
 * der strenge Epsilon-Vergleich (`VOLTAGE_UNIFORM_EPSILON`), sodass zwei
 * verschiedene unbekannte Spannungen (z. B. 6 V vs. 80 V) nicht matchen.
 */
function areCompatibleDcVoltages(a: number, b: number): boolean {
  const classA = classifySystemVoltage(volts(a));
  const classB = classifySystemVoltage(volts(b));
  if (classA !== 'unknown' && classB !== 'unknown') {
    return classA === classB;
  }
  return Math.abs(a - b) <= VOLTAGE_UNIFORM_EPSILON;
}

/** Knoten-Typen, die als gemeinsame Minus-Sammelpunkte (Sammelschiene / Masse) dienen können. */
const SHARED_NEGATIVE_COLLECTOR_TYPES: ReadonlySet<string> = new Set(['busbar', 'fusedBusbar', 'ground']);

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
  /** Für spannungstrennende Wandler (z. B. `dcdcCharger`): DC-Insel der Eingangsseite (Handle-ID vor `target`). */
  readonly converterInputIslandId: ReadonlyMap<string, string>;
  /** Für spannungstrennende Wandler (z. B. `dcdcCharger`): DC-Insel der Ausgangsseite (Handle-ID vor `source`). */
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

/** Seite eines Wandlers (Eingang vs. Ausgang). */
export type ConverterSide = 'input' | 'output';

const EXPLICIT_CONVERTER_INPUT_HANDLES: ReadonlySet<string> = new Set(['dc_in_plus', 'dc_in_minus', 'ac_in']);

const EXPLICIT_CONVERTER_OUTPUT_HANDLES: ReadonlySet<string> = new Set([
  'dc_out_plus',
  'dc_out_minus',
  'ac_out',
]);

/**
 * Klassifiziert die Wandlerseite (Eingang vs. Ausgang) eines Kantenendpunkts.
 *
 * Explizite Wandler-Handle-IDs (`dc_in_plus`, `dc_in_minus`, `ac_in` → `'input'`;
 * `dc_out_plus`, `dc_out_minus`, `ac_out` → `'output'`) haben Vorrang vor der
 * React-Flow-Kantenrichtung. Für generische Handles (`plus`, `minus`, `null`,
 * `undefined`) fällt die Klassifikation auf die Endpunktrolle (`target` → `'input'`,
 * `source` → `'output'`) zurück.
 */
export function classifyConverterHandleSide(
  handle: string | null | undefined,
  endpointRole: 'source' | 'target'
): ConverterSide {
  if (typeof handle === 'string') {
    if (EXPLICIT_CONVERTER_INPUT_HANDLES.has(handle)) return 'input';
    if (EXPLICIT_CONVERTER_OUTPUT_HANDLES.has(handle)) return 'output';
  }
  return endpointRole === 'target' ? 'input' : 'output';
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
  if (bank.nominalVoltage === null) return null;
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

    const srcPol = handlePolarityOf(edge.sourceHandle);
    const tgtPol = handlePolarityOf(edge.targetHandle);

    // Batterie↔Batterie (inkl. Serien-Kabel plus↔minus und parallele Plus-Brücken)
    // verbindet beide Batterien in derselben positiven Spannungsinsel — reine
    // Minus-zu-Minus-Verbindungen (z. B. gemeinsame Masse zwischen Starter- und
    // Aufbaubatterie hinter einem DC-DC-Wandler) bleiben negative Leitungen.
    if (src.type === 'battery' && tgt.type === 'battery') {
      if (srcPol === 'minus' && tgtPol === 'minus') {
        negativeEdges.push(edge);
      } else {
        positiveEdges.push(edge);
      }
      continue;
    }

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
      if (edge.target === node.id) {
        const side = classifyConverterHandleSide(edge.targetHandle, 'target');
        if (side === 'input') inputIslands.add(islandId);
        else outputIslands.add(islandId);
      }
      if (edge.source === node.id) {
        const side = classifyConverterHandleSide(edge.sourceHandle, 'source');
        if (side === 'input') inputIslands.add(islandId);
        else outputIslands.add(islandId);
      }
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
  // Zwei-Pass-Erreichbarkeit über `negAdj` ab allen Knoten mit eindeutiger
  // Plus-Insel sowie expliziten Wandler-Minus-Handles (`dc_in_minus` /
  // `dc_out_minus`):
  //   Pass 1 (ungeblockt, O(V + E) mit max. 2 Zuständen pro Knoten): findet
  //     alle gemeinsamen Minus-Sammelpunkte (`busbar`, `fusedBusbar`, `ground`),
  //     die unabhängig von der Hop-Tiefe aus ≥2 Plus-Inseln erreichbar sind.
  //   Pass 2 (geblockt an gemeinsamen Sammelpunkten): ordnet eindeutige
  //     Serienelemente wie einen Aufbau-Shunt ihrer einzigen Insel zu; treffen
  //     zwei Inseln direkt an einem Nicht-Sammelpunkt aufeinander, bleibt auch
  //     dieser geteilt (`SHARED_NEGATIVE_SENTINEL`).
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

  const isUnassignedIsolatingConverter = (nodeId: string): boolean => {
    const node = nodeById.get(nodeId);
    return Boolean(
      node && DC_ISOLATING_CONVERTER_TYPES.has(node.type ?? '') && !islandIdByNodeId.has(nodeId)
    );
  };

  const resolveExplicitConverterNegativeIsland = (
    nodeId: string,
    handle: string | null | undefined
  ): string | undefined => {
    const node = nodeById.get(nodeId);
    if (!node || !DC_ISOLATING_CONVERTER_TYPES.has(node.type ?? '')) return undefined;
    if (handle === 'dc_in_minus') return converterInputIslandId.get(nodeId);
    if (handle === 'dc_out_minus') return converterOutputIslandId.get(nodeId);
    return undefined;
  };

  const negativeSeeds: Array<{ nodeId: string; islandId: string }> = [];
  const seededNodes = [...islandIdByNodeId.keys()].sort(compareIds);
  for (const nodeId of seededNodes) {
    negativeSeeds.push({ nodeId, islandId: islandIdByNodeId.get(nodeId)! });
  }
  for (const edge of negativeEdges) {
    const srcConverterIsland = resolveExplicitConverterNegativeIsland(edge.source, edge.sourceHandle);
    if (srcConverterIsland !== undefined && !isUnassignedIsolatingConverter(edge.target)) {
      negativeSeeds.push({ nodeId: edge.target, islandId: srcConverterIsland });
    }
    const tgtConverterIsland = resolveExplicitConverterNegativeIsland(edge.target, edge.targetHandle);
    if (tgtConverterIsland !== undefined && !isUnassignedIsolatingConverter(edge.source)) {
      negativeSeeds.push({ nodeId: edge.source, islandId: tgtConverterIsland });
    }
  }

  const runNegativeReachability = (blockedNodes?: ReadonlySet<string>): Map<string, string> => {
    const nodeTag = new Map<string, string>();
    const queue: string[] = [];

    const applyTag = (nodeId: string, incomingTag: string): void => {
      if (blockedNodes?.has(nodeId)) return;
      const current = nodeTag.get(nodeId);
      if (current === undefined) {
        nodeTag.set(nodeId, incomingTag);
        queue.push(nodeId);
      } else if (current !== SHARED_NEGATIVE_SENTINEL && current !== incomingTag) {
        nodeTag.set(nodeId, SHARED_NEGATIVE_SENTINEL);
        queue.push(nodeId);
      }
    };

    for (const { nodeId, islandId } of negativeSeeds) {
      applyTag(nodeId, islandId);
    }

    for (let head = 0; head < queue.length; head += 1) {
      const u = queue[head]!;
      const uTag = nodeTag.get(u)!;
      for (const { other: v } of negAdj.get(u) ?? []) {
        // Zweiseitige DC-Wandler (z. B. dcdcCharger) nicht über Minus als Brücke nutzen
        if (isUnassignedIsolatingConverter(v)) continue;
        applyTag(v, uTag);
      }
    }

    return nodeTag;
  };

  // Pass 1: Gemeinsame Minus-Sammelpunkte über alle Hop-Tiefen erkennen
  const pass1Tags = runNegativeReachability();
  const sharedNegativeCollectors = new Set<string>();
  for (const [nodeId, tag] of pass1Tags) {
    if (tag !== SHARED_NEGATIVE_SENTINEL) continue;
    const nodeType = nodeById.get(nodeId)?.type ?? '';
    if (SHARED_NEGATIVE_COLLECTOR_TYPES.has(nodeType)) {
      sharedNegativeCollectors.add(nodeId);
    }
  }

  // Pass 2: Erreichbarkeit ohne Traversierung durch gemeinsame Sammelpunkte
  const pass2Tags = runNegativeReachability(sharedNegativeCollectors);
  for (const [nodeId, tag] of pass2Tags) {
    if (islandIdByNodeId.has(nodeId) || sharedNegativeCollectors.has(nodeId)) continue;
    if (tag !== SHARED_NEGATIVE_SENTINEL) {
      islandIdByNodeId.set(nodeId, tag);
      draftById.get(tag)?.nodeIds.add(nodeId);
    }
  }

  const resolveNegativeEndpointIsland = (
    nodeId: string,
    handle: string | null | undefined
  ): string | undefined => {
    const explicit = resolveExplicitConverterNegativeIsland(nodeId, handle);
    if (explicit !== undefined) return explicit;
    if (sharedNegativeCollectors.has(nodeId)) return undefined;
    return islandIdByNodeId.get(nodeId);
  };

  for (const edge of negativeEdges) {
    const srcIsland = resolveNegativeEndpointIsland(edge.source, edge.sourceHandle);
    const tgtIsland = resolveNegativeEndpointIsland(edge.target, edge.targetHandle);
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
  const feedingDcdcByIslandId = new Map<string, Node[]>();
  for (const [converterId, targetIslandId] of converterOutputIslandId) {
    const converterNode = nodeById.get(converterId);
    if (converterNode?.type !== 'dcdcCharger') continue;
    const list = feedingDcdcByIslandId.get(targetIslandId);
    if (list) list.push(converterNode);
    else feedingDcdcByIslandId.set(targetIslandId, [converterNode]);
  }

  const fedPowerstationByIslandId = new Map<string, Node[]>();
  for (const [converterId, inputIslandId] of converterInputIslandId) {
    const converterNode = nodeById.get(converterId);
    if (converterNode?.type !== 'powerstation') continue;
    const list = fedPowerstationByIslandId.get(inputIslandId);
    if (list) list.push(converterNode);
    else fedPowerstationByIslandId.set(inputIslandId, [converterNode]);
  }

  const islands: DcVoltageIsland[] = [];
  const islandById = new Map<string, DcVoltageIsland>();

  for (const { id, draft } of namedDrafts) {
    draft.negativeEdgeIds.sort(compareIds);
    const nodeIds = [...draft.nodeIds].sort(compareIds);

    if (draft.batteryIds.length === 0) {
      const feedingDcdcs = feedingDcdcByIslandId.get(id);
      const powerstationVoltages = (fedPowerstationByIslandId.get(id) ?? [])
        .map(explicitNominalVoltageOf)
        .filter((v): v is number => v !== null);
      let status: DcIslandReason = 'no-battery';
      let nominalVoltageV: number | null = overrideV ?? fallbackV;
      let cellVoltageV: number | null = overrideV ?? fallbackV;

      if (feedingDcdcs && feedingDcdcs.length > 0) {
        const declaredVoltages = feedingDcdcs.map(explicitOutputVoltageOf);
        const validVoltages = declaredVoltages.filter((v): v is number => v !== null);
        const combinedVoltages = [...validVoltages, ...powerstationVoltages];
        const hasConflict =
          combinedVoltages.length > 1 &&
          combinedVoltages.some((v) => !areCompatibleDcVoltages(v, combinedVoltages[0]!));
        const allDeclared = validVoltages.length === feedingDcdcs.length;

        if (hasConflict) {
          status = 'voltage-conflict';
          nominalVoltageV = null;
          cellVoltageV = null;
        } else if (allDeclared) {
          nominalVoltageV = overrideV ?? powerstationVoltages[0] ?? validVoltages[0]!;
          cellVoltageV = nominalVoltageV;
        } else if (powerstationVoltages.length > 0) {
          // Powerstation auf der Ausgangsinsel bringt ihre eigene DC-Nennspannung mit
          // (z. B. variabler Lichtmaschinen-Lader ohne festes outputVoltageV -> Powerstation).
          nominalVoltageV = overrideV ?? powerstationVoltages[0]!;
          cellVoltageV = nominalVoltageV;
        } else {
          // Regel M (kein stiller Fallback): Fehlt `outputVoltageV` an einem speisenden
          // DC-DC-Wandler einer batterielosen Ausgangsinsel und es gibt keinen
          // expliziten `systemVoltageOverrideV`, darf NICHT die Hausspannung geerbt werden.
          nominalVoltageV = overrideV ?? null;
          cellVoltageV = overrideV ?? null;
        }
      }

      const island: DcVoltageIsland = {
        id,
        batteryIds: [],
        banks: [],
        supplyingBank: null,
        role: null,
        nominalVoltageV,
        cellVoltageV,
        status,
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
    const feedingDcdcVoltages = (feedingDcdcByIslandId.get(id) ?? [])
      .map(explicitOutputVoltageOf)
      .filter((v): v is number => v !== null);
    const hasDcdcOutputVoltageConflict =
      feedingDcdcVoltages.length > 0 &&
      (feedingDcdcVoltages.some((v) => !areCompatibleDcVoltages(v, feedingDcdcVoltages[0]!)) ||
        (validVoltages.length > 0 &&
          feedingDcdcVoltages.some((v) => !areCompatibleDcVoltages(v, validVoltages[0]!))));

    let status: DcIslandReason;
    let nominalVoltageV: number | null;
    let cellVoltageV: number | null;
    let supplyingBank: BatteryBank | null;
    let role: BankRole | null;

    if (hasInternalBankVoltageConflict || hasCrossBankVoltageConflict || hasDcdcOutputVoltageConflict) {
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

const isStarterBattery = (node: Node): boolean => {
  const data = node.data as Record<string, unknown> | undefined;
  if (data?.role === 'starter') return true;
  if (data?.role === 'house') return false;
  return typeof data?.label === 'string' && /start/i.test(data.label);
};

const explicitNominalVoltageOf = (node: Node): number | null => {
  const raw = (node.data as Record<string, unknown> | undefined)?.nominalVoltage;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
};

const explicitOutputVoltageOf = (node: Node): number | null => {
  const raw = (node.data as Record<string, unknown> | undefined)?.outputVoltageV;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
};

const chemistryDefaultVoltageOf = (node: Node): number => {
  const chemistry = normalizeBatteryChemistry((node.data as Record<string, unknown> | undefined)?.chemistry);
  return chemistry === 'AGM' || chemistry === 'Gel' || chemistry === 'Blei' ? 12.0 : 12.8;
};

/**
 * Ermittelt die Eingangs- (Starterseite) und Ausgangsspannung (Aufbauseite)
 * eines DC-DC-Ladeboosters anhand der DC-Spannungsinseln (`resolveDcVoltageIslands`).
 *
 * - Nutzt bei vorhandenen Kanten (oder übergebenem `dcIslands`-Modell) die
 *   Ein-/Ausgangsinseln aus `resolveDcVoltageIslands` (inkl. vollständiger
 *   Minus-Pol-Klassifikation für `fusedBusbar`, `dc_in_minus`, `dc_out_minus`,
 *   `minus` und `output_n` sowie Wandler-Entkopplung).
 * - Ohne Kanten oder ohne erreichbare Batterie auf einer Seite greift der
 *   Fallback auf Starter- bzw. Aufbaubatterien im Plan.
 * - Trägt KEINE der verbundenen Batterien eine explizite `nominalVoltage`
 *   und gehört keine zu einer deklarierten Serien- oder Serien-Parallel-Bank,
 *   liefert die Funktion `{ vIn: fallbackSystemVoltageV, vOut: fallbackSystemVoltageV }`
 *   (Verhältnis 1,0 — abwärtskompatibel für bestehende 12-V-Pläne ohne
 *   explizite Spannungsangabe).
 * - Regel M (kein stiller Fallback): Ist eine verbundene Wandler-Insel mehrdeutig
 *   (`voltage-conflict` oder `unassigned-bank-topology`) oder hat trotz Batterien
 *   keine aufgelöste `nominalVoltageV`, liefert die Funktion `undefined`.
 */
export function resolveDcdcSideVoltages(
  chargerId: string,
  nodes: readonly Node[],
  edges?: readonly Edge[],
  fallbackSystemVoltageV = 12.8,
  dcIslands?: DcVoltageIslandModel
): { vIn: number; vOut: number } | undefined {
  const safeFallback =
    Number.isFinite(fallbackSystemVoltageV) && fallbackSystemVoltageV > 0 ? fallbackSystemVoltageV : 12.8;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const islandModel: DcVoltageIslandModel | null =
    dcIslands ??
    (edges && edges.length > 0
      ? resolveDcVoltageIslands(nodes, edges as readonly Edge<CableEdgeData>[], {
          fallbackVoltageV: safeFallback,
        })
      : null);

  let allBatteries: Node[] | null = null;
  const getAllBatteries = (): Node[] => {
    allBatteries ??= nodes.filter((n) => n.type === 'battery');
    return allBatteries;
  };

  let fallbackBankModel: { model: BatteryBankModel; bankById: Map<string, BatteryBank> } | null = null;
  const getFallbackBankModel = (): { model: BatteryBankModel; bankById: Map<string, BatteryBank> } => {
    if (!fallbackBankModel) {
      const model = islandModel?.batteryBanks ?? deriveBatteryBanks(nodes, volts(12.8));
      const bankById = new Map(model.banks.map((bank) => [bank.id, bank]));
      fallbackBankModel = { model, bankById };
    }
    return fallbackBankModel;
  };

  const bankVoltageOf = (battery: Node): number | null => {
    const { model, bankById } = getFallbackBankModel();
    const bankId = model.bankOfBattery.get(battery.id);
    if (!bankId) return null;
    const bank = bankById.get(bankId);
    if (!bank || !bank.declared) return null;
    if (bank.topology !== 'series' && bank.topology !== 'series-parallel') return null;
    const cellVoltage = explicitNominalVoltageOf(battery) ?? chemistryDefaultVoltageOf(battery);
    return cellVoltage * bank.seriesCount;
  };

  const resolveFromBatteries = (
    batteries: readonly Node[],
    defaultIfEmpty: number
  ): { voltage: number; hasExplicit: boolean } => {
    for (const battery of batteries) {
      const bankV = bankVoltageOf(battery);
      if (bankV !== null) {
        return { voltage: bankV, hasExplicit: true };
      }
    }
    const explicit = batteries.map(explicitNominalVoltageOf).find((v): v is number => v !== null);
    if (explicit !== undefined) {
      return { voltage: explicit, hasExplicit: true };
    }
    const defaultVoltage = batteries[0] ? chemistryDefaultVoltageOf(batteries[0]) : defaultIfEmpty;
    return { voltage: defaultVoltage, hasExplicit: false };
  };

  const resolveSide = (side: 'input' | 'output'): { voltage: number; hasExplicit: boolean } | undefined => {
    const defaultIfEmpty = side === 'input' ? 12.0 : safeFallback;
    if (islandModel) {
      const islandId =
        side === 'input'
          ? islandModel.converterInputIslandId.get(chargerId)
          : islandModel.converterOutputIslandId.get(chargerId);
      const island: DcVoltageIsland | undefined =
        islandId !== undefined ? islandModel.islandById.get(islandId) : undefined;
      if (island && island.batteryIds.length > 0) {
        if (island.status === 'voltage-conflict' || island.status === 'unassigned-bank-topology') {
          return undefined;
        }
        if (island.nominalVoltageV === null) {
          return undefined;
        }
        const sideBatteries = island.batteryIds
          .map((id) => nodeById.get(id))
          .filter((n): n is Node => n !== undefined);
        const hasSeriesBank = island.banks.some(
          (bank) => bank.declared && (bank.topology === 'series' || bank.topology === 'series-parallel')
        );
        const hasExplicitNominal = sideBatteries.some(
          (battery) => explicitNominalVoltageOf(battery) !== null
        );
        const hasExplicit = hasSeriesBank || hasExplicitNominal;
        return { voltage: island.nominalVoltageV, hasExplicit };
      }
      if (side === 'output' && island && island.batteryIds.length === 0) {
        if (
          island.status === 'voltage-conflict' ||
          island.status === 'unassigned-bank-topology' ||
          island.nominalVoltageV === null
        ) {
          return undefined;
        }
        return { voltage: island.nominalVoltageV, hasExplicit: true };
      }
    }

    const batteries = getAllBatteries();
    const fallbackBatteries =
      side === 'input' ? batteries.filter(isStarterBattery) : batteries.filter((b) => !isStarterBattery(b));
    return resolveFromBatteries(fallbackBatteries, defaultIfEmpty);
  };

  const inputSide = resolveSide('input');
  const outputSide = resolveSide('output');
  if (!inputSide || !outputSide) {
    return undefined;
  }

  if (!inputSide.hasExplicit && !outputSide.hasExplicit) {
    return { vIn: safeFallback, vOut: safeFallback };
  }

  return { vIn: inputSide.voltage, vOut: outputSide.voltage };
}
