/**
 * lib/domain/fusedBusbar.ts — Reines Domänenmodell für zweipolige
 * Sicherungsverteiler (`fusedBusbar`, z. B. Victron Lynx Distributor,
 * Blue Sea SafetyHub 150).
 *
 * Regel A: Keine UI-/React-Abhängigkeiten; gemeinsam genutzt von Schema,
 * Verbindungsregeln, Stromfluss, Verifikation, AutoWire, Node-Karte und
 * Inspektor.
 */

import { isFuseType, type FuseType } from '../shortCircuit';

export const FUSED_BUSBAR_SLOTS = [1, 2, 3, 4] as const;

export type FusedBusbarSlotNumber = (typeof FUSED_BUSBAR_SLOTS)[number];

export interface FusedBusbarSlotConfig {
  slot: FusedBusbarSlotNumber;
  rating: number | null;
  fuseType: FuseType | null;
  label: string;
  maxVoltageV: number | null;
  breakingCapacityA: number | null;
}

export function fusedBusbarSlotHandleId(
  slot: FusedBusbarSlotNumber,
  polarity: 'plus' | 'minus'
): `slot-${FusedBusbarSlotNumber}-${'plus' | 'minus'}` {
  return `slot-${slot}-${polarity}`;
}

export const FUSED_BUSBAR_PLUS_HANDLES: readonly string[] = Object.freeze(
  FUSED_BUSBAR_SLOTS.map((slot) => fusedBusbarSlotHandleId(slot, 'plus'))
);

export const FUSED_BUSBAR_MINUS_HANDLES: readonly string[] = Object.freeze(
  FUSED_BUSBAR_SLOTS.map((slot) => fusedBusbarSlotHandleId(slot, 'minus'))
);

export const FUSED_BUSBAR_SLOT_HANDLES: readonly string[] = Object.freeze(
  FUSED_BUSBAR_SLOTS.flatMap((slot) => [
    fusedBusbarSlotHandleId(slot, 'plus'),
    fusedBusbarSlotHandleId(slot, 'minus'),
  ])
);

export const FUSED_BUSBAR_ALL_HANDLES: readonly string[] = Object.freeze([
  'plus',
  'minus',
  ...FUSED_BUSBAR_SLOT_HANDLES,
]);

export function parseFusedBusbarSlotHandle(
  handleId: string | null | undefined
): { slot: FusedBusbarSlotNumber; polarity: 'plus' | 'minus' } | null {
  if (typeof handleId !== 'string') return null;
  const match = /^slot-([1-4])-(plus|minus)$/.exec(handleId);
  if (!match) return null;
  const slotNum = Number(match[1]) as FusedBusbarSlotNumber;
  const polarity = match[2] as 'plus' | 'minus';
  return { slot: slotNum, polarity };
}

function parsePositiveNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export function readFusedBusbarSlot(
  data: Record<string, unknown> | undefined,
  slot: FusedBusbarSlotNumber
): FusedBusbarSlotConfig {
  const rating = parsePositiveNumber(data?.[`slot${slot}Rating`]);
  const rawType = data?.[`slot${slot}FuseType`];
  const fuseType: FuseType | null =
    rawType === 'ul248-classT' ? 'classT' : isFuseType(rawType) ? rawType : null;
  const rawLabel = data?.[`slot${slot}Label`];
  const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  const maxVoltageV = parsePositiveNumber(data?.[`slot${slot}MaxVoltageV`]);
  const breakingCapacityA = parsePositiveNumber(data?.[`slot${slot}BreakingCapacityA`]);
  return { slot, rating, fuseType, label, maxVoltageV, breakingCapacityA };
}

export function readFusedBusbarSlots(data: Record<string, unknown> | undefined): FusedBusbarSlotConfig[] {
  return FUSED_BUSBAR_SLOTS.map((slot) => readFusedBusbarSlot(data, slot));
}

export interface FusedBusbarEdgeLike {
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface FusedBusbarNodeLike {
  id: string;
  type?: string | null;
  data?: unknown;
}

export interface ResolvedFusedBusbarSlot<TNode extends FusedBusbarNodeLike = FusedBusbarNodeLike> {
  node: TNode;
  endpoint: 'source' | 'target';
  slot: FusedBusbarSlotConfig & { rating: number; polarity: 'plus' };
}

export function readFusedBusbarSlotForHandle(
  data: Record<string, unknown> | undefined,
  handleId: string | null | undefined
): (FusedBusbarSlotConfig & { polarity: 'plus' | 'minus' }) | null {
  const parsed = parseFusedBusbarSlotHandle(handleId);
  if (!parsed) return null;
  return {
    ...readFusedBusbarSlot(data, parsed.slot),
    polarity: parsed.polarity,
  };
}

/**
 * Liefert alle aktiven `slot-N-plus`-Sicherungen eines `fusedBusbar`-Knotens
 * an den beiden Endpunkten einer DC-Plus-Leitung (Quelle zuerst, dann Ziel).
 */
export function resolveFusedBusbarPlusSlotsForEdge<TNode extends FusedBusbarNodeLike>(
  edge: FusedBusbarEdgeLike,
  sourceNode: TNode | undefined,
  targetNode: TNode | undefined
): ResolvedFusedBusbarSlot<TNode>[] {
  const resolved: ResolvedFusedBusbarSlot<TNode>[] = [];
  const endpoints: Array<{
    node: TNode | undefined;
    handleId: string | null | undefined;
    endpoint: 'source' | 'target';
  }> = [
    { node: sourceNode, handleId: edge.sourceHandle, endpoint: 'source' },
    { node: targetNode, handleId: edge.targetHandle, endpoint: 'target' },
  ];

  for (const { node, handleId, endpoint } of endpoints) {
    if (node?.type !== 'fusedBusbar') continue;
    const slot = readFusedBusbarSlotForHandle(node.data as Record<string, unknown> | undefined, handleId);
    if (slot && slot.polarity === 'plus' && slot.rating !== null && slot.rating > 0) {
      resolved.push({
        node,
        endpoint,
        slot: { ...slot, rating: slot.rating, polarity: 'plus' },
      });
    }
  }

  return resolved;
}

export interface FusedBusbarEdgeProtectionLike extends FusedBusbarEdgeLike {
  data?: {
    fuseSize?: unknown;
  };
}

export type EffectiveDcProtectionSource = 'fused-busbar-slot' | 'edge-data' | 'none';

export interface EffectiveDcEdgeProtection<TNode extends FusedBusbarNodeLike = FusedBusbarNodeLike> {
  /** Alle aktiven `slot-N-plus`-Sicherungen an den Kantenendpunkten (Quelle vor Ziel). */
  slots: ResolvedFusedBusbarSlot<TNode>[];
  /** Primärer aktiver Slot (Quelle vor Ziel), oder `null`. */
  primarySlot: ResolvedFusedBusbarSlot<TNode> | null;
  /**
   * `true`, wenn an mindestens einem Ende eine Batterie ohne dortigen
   * `fusedBusbar`-Slot hängt (Batterie ↔ entfernter Slot in beiden Richtungen).
   */
  hasBatteryAtUnfusedEnd: boolean;
  /**
   * `true`, wenn `edge.data.fuseSize` (und zugehörige Kanten-Sicherungsfelder)
   * zusätzlich bzw. alleinig als Schutzorgan berücksichtigt werden müssen.
   * Auf normalen `fusedBusbar`-Slot-Kanten ist dies `false`, sodass veraltete
   * Spiegelwerte auf `edge.data.fuseSize` ignoriert werden.
   */
  includeEdgeDataProtection: boolean;
  /**
   * Wirksamer Nennstrom (A) der maßgeblichen Sicherung für Kantenprüfung und
   * Badge-Anzeige (`null`, wenn keine gültige Sicherung aktiv ist).
   */
  effectiveFuseSize: number | null;
  /**
   * Nennstrom (A) einer Batteriepol-Inline-Sicherung (`edge.data.fuseSize`)
   * für die 20-cm-/Offset-Prüfung am Batterieende (`null`, wenn keine wirksame
   * Inline-Sicherung vorliegt).
   */
  batteryPoleFuseSize: number | null;
  /** Herkunft von `effectiveFuseSize`. */
  source: EffectiveDcProtectionSource;
}

function parseStrictPositiveNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
}

/**
 * Löst den wirksamen DC-Schutz einer Leitung aus ihren Endpunkten, Handles und
 * Kantendaten nach der autoritativen Vorrangregel auf:
 *
 * 1. Aktive `fusedBusbar`-`slot-N-plus`-Sicherungen sind die alleinige
 *    Schutzquelle für Nicht-Batteriepol-Leitungen; veraltete Spiegelwerte auf
 *    `edge.data.fuseSize` werden ignoriert.
 * 2. Bei `battery` ↔ entferntem `fusedBusbar`-Slot (in beiden Kantenrichtungen)
 *    bleibt die Batteriepol-Inline-Sicherung (`edge.data.fuseSize` + `fuseOffset`)
 *    als eigenes physisches Schutzorgan am Batteriende aktiv (`main-fuse-distance`
 *    / `fuse-offset`).
 * 3. Ohne aktiven `fusedBusbar`-Slot gilt `edge.data.fuseSize`.
 */
export function resolveEffectiveDcEdgeProtection<TNode extends FusedBusbarNodeLike>(
  edge: FusedBusbarEdgeProtectionLike,
  sourceNode: TNode | undefined,
  targetNode: TNode | undefined
): EffectiveDcEdgeProtection<TNode> {
  const slots = resolveFusedBusbarPlusSlotsForEdge(edge, sourceNode, targetNode);
  const primarySlot = slots[0] ?? null;
  const edgeFuseSize = parseStrictPositiveNumber(edge.data?.fuseSize);

  if (primarySlot !== null) {
    const hasSourceSideSlot = slots.some((s) => s.endpoint === 'source');
    const hasTargetSideSlot = slots.some((s) => s.endpoint === 'target');
    const hasBatteryAtUnfusedEnd =
      (!hasSourceSideSlot && sourceNode?.type === 'battery') ||
      (!hasTargetSideSlot && targetNode?.type === 'battery');

    return {
      slots,
      primarySlot,
      hasBatteryAtUnfusedEnd,
      includeEdgeDataProtection: hasBatteryAtUnfusedEnd,
      effectiveFuseSize: primarySlot.slot.rating,
      batteryPoleFuseSize: hasBatteryAtUnfusedEnd ? edgeFuseSize : null,
      source: 'fused-busbar-slot',
    };
  }

  return {
    slots,
    primarySlot: null,
    hasBatteryAtUnfusedEnd: false,
    includeEdgeDataProtection: true,
    effectiveFuseSize: edgeFuseSize,
    batteryPoleFuseSize: edgeFuseSize,
    source: edgeFuseSize !== null ? 'edge-data' : 'none',
  };
}

/**
 * Liefert die aktive `slot-N-plus`-Sicherung samt zugehörigem `fusedBusbar`-Knoten
 * für eine DC-Plus-Leitung (Quelle bevorzugt vor Ziel), oder `null`.
 */
export function resolveFusedBusbarPlusSlotForEdge<TNode extends FusedBusbarNodeLike>(
  edge: FusedBusbarEdgeLike,
  sourceNode: TNode | undefined,
  targetNode: TNode | undefined
): ResolvedFusedBusbarSlot<TNode> | null {
  return resolveFusedBusbarPlusSlotsForEdge(edge, sourceNode, targetNode)[0] ?? null;
}
