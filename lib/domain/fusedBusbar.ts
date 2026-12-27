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
