/**
 * lib/domain/terminals.ts — Reine, React-freie Anschluss- und Kabel-ID-Regeln.
 *
 * Eine gemeinsame Quelle für:
 *  - Anschlussart je Bauteiltyp und Handle (Rohrkabelschuh mit Bolzengröße,
 *    Aderendhülse bei Schraub-/Federklemmen, oder explizit offen nach Regel M)
 *  - Polaritäts-/Klemmenbezeichnung je Handle (`+`, `-`, `AC IN`, …)
 *  - Deterministische Kabel-IDs (`-W01`, `-W02`, …) in Plan-Kantenreihenfolge
 *
 * ARCH-001 (Rule A / Rule B): keine React-, Store- oder Komponenten-Importe.
 * Rule M: Unbekannte Bauteile (z. B. unkonfigurierte Netzvorrangschaltung oder
 * unbekannte Altplan-Typen) werden ausdrücklich als offen gemeldet statt still
 * einen M8-Rohrkabelschuh zuzuweisen.
 */

import { handlePolarity } from './connectionPolicy';
import { parseFusedBusbarSlotHandle } from './fusedBusbar';
import type { HandleDomainValue, HandleType } from './handleDomains';

export type StudBoltSize = 'M6' | 'M8' | 'M10';

export type TerminalKind = 'stud' | 'ferrule' | 'mc4' | 'unknown';

export type TerminalSpec =
  | { readonly kind: 'stud'; readonly bolt: StudBoltSize }
  | { readonly kind: 'ferrule' }
  | { readonly kind: 'mc4' }
  | { readonly kind: 'unknown'; readonly reason: string };

export interface ResolveTerminalInput {
  nodeType: string | undefined;
  handleId?: string | null;
  handleType?: HandleType;
  domain: HandleDomainValue;
  crossSectionMm2: number;
  nodeData?: Record<string, unknown>;
}

const STUD_ONLY_NODE_TYPES = new Set([
  'battery',
  'shunt',
  'busbar',
  'fusedBusbar',
  'ground',
  'mainSwitch',
  'alternator',
]);

const SOLAR_CONNECTOR_NODE_TYPES = new Set(['solar', 'roofSolar']);

const SCREW_CLAMP_NODE_TYPES = new Set([
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'acCharger',
  'charger',
  'consumer',
  'shorePower',
  'consumer230v',
]);

const BOLT_DOWN_FUSE_TYPES = new Set(['ul248-classT', 'classT', 'mega', 'anl', 'mrbf', 'midi']);

export const UNKNOWN_TERMINAL_REASON = 'Anschlussart offen (am Gerät prüfen)';

function formatCrossSectionDe(crossSectionMm2: number): string {
  return String(crossSectionMm2).replace('.', ',');
}

function studBoltForCrossSection(crossSectionMm2: number): StudBoltSize {
  if (crossSectionMm2 >= 35) return 'M10';
  if (crossSectionMm2 >= 10) return 'M8';
  return 'M6';
}

/**
 * Bestimmt die Anschlussart an einem Leitungsende anhand von Bauteiltyp,
 * Handle, Domäne und Querschnitt.
 *
 * - Schraubklemmen-Geräte (`mpptController`, `dcdcCharger`, `acBatteryCharger`,
 *   `consumer`, …) erhalten auch bei ≥ 10 mm² eine Aderendhülse statt eines
 *   erzwungenen M8-Rohrkabelschuhs.
 * - `inverter` unterscheidet nach Domäne: DC-Seite = Bolzen (`stud`),
 *   AC-Seite = Schraubklemme (`ferrule`).
 * - `powerstation` unterscheidet nach Domäne/Port: Solar (`pv_plus`/`pv_minus`) = `mc4`,
 *   AC (`ac_in`/`ac_out`) = `ferrule`, DC (`dc_in_*`/`dc_out_*`) = `ferrule` (< 10 mm²)
 *   bzw. `stud` (≥ 10 mm²).
 * - `transferSwitch` und unbekannte Bauteiltypen liefern `unknown` (Regel M).
 */
export function resolveTerminalSpec(input: ResolveTerminalInput): TerminalSpec {
  const { nodeType, handleId, domain, crossSectionMm2, nodeData } = input;

  if (!nodeType || nodeType === 'transferSwitch') {
    return { kind: 'unknown', reason: UNKNOWN_TERMINAL_REASON };
  }

  if (nodeType === 'powerstation') {
    if (domain === 'Solar' || handleId === 'pv_plus' || handleId === 'pv_minus') {
      return { kind: 'mc4' };
    }
    if (domain === 'AC_230V' || handleId === 'ac_in' || handleId === 'ac_out') {
      return { kind: 'ferrule' };
    }
    if (crossSectionMm2 < 10) {
      return { kind: 'ferrule' };
    }
    return { kind: 'stud', bolt: studBoltForCrossSection(crossSectionMm2) };
  }

  if (nodeType === 'inverter') {
    if (domain === 'AC_230V') {
      return { kind: 'ferrule' };
    }
    return { kind: 'stud', bolt: studBoltForCrossSection(crossSectionMm2) };
  }

  if (nodeType === 'electroblock') {
    if (domain === 'AC_230V' || crossSectionMm2 < 10) {
      return { kind: 'ferrule' };
    }
    return { kind: 'stud', bolt: studBoltForCrossSection(crossSectionMm2) };
  }

  if (SOLAR_CONNECTOR_NODE_TYPES.has(nodeType)) {
    return { kind: 'mc4' };
  }

  if (STUD_ONLY_NODE_TYPES.has(nodeType)) {
    return { kind: 'stud', bolt: studBoltForCrossSection(crossSectionMm2) };
  }

  if (nodeType === 'fuse') {
    const rawFuseType = typeof nodeData?.fuseType === 'string' ? nodeData.fuseType : '';
    const rating = Number(nodeData?.rating);
    const isBoltDownFuse =
      BOLT_DOWN_FUSE_TYPES.has(rawFuseType) ||
      (Number.isFinite(rating) && rating >= 60 && crossSectionMm2 >= 6) ||
      crossSectionMm2 >= 10;
    if (isBoltDownFuse) {
      return { kind: 'stud', bolt: studBoltForCrossSection(crossSectionMm2) };
    }
    if (crossSectionMm2 >= 6) {
      return { kind: 'stud', bolt: 'M6' };
    }
    return { kind: 'ferrule' };
  }

  if (SCREW_CLAMP_NODE_TYPES.has(nodeType)) {
    return { kind: 'ferrule' };
  }

  return { kind: 'unknown', reason: UNKNOWN_TERMINAL_REASON };
}

/** Menschenlesbare deutsche Bezeichnung für ein einzelnes Leitungsende. */
export function formatTerminalLabel(spec: TerminalSpec, crossSectionMm2: number): string {
  const csLabel = formatCrossSectionDe(crossSectionMm2);
  if (spec.kind === 'stud') {
    return `Rohrkabelschuh ${csLabel} mm² ${spec.bolt}`;
  }
  if (spec.kind === 'ferrule') {
    return `Aderendhülse ${csLabel} mm²`;
  }
  if (spec.kind === 'mc4') {
    return `MC4-Stecker ${csLabel} mm²`;
  }
  return `Anschluss ${csLabel} mm² offen (am Gerät prüfen)`;
}

/** Stabiler Gruppierungsschlüssel für die Stücklisten-Aggregation der Anschlüsse. */
export function terminalBucketKey(spec: TerminalSpec, crossSectionMm2: number): string {
  const csKey = String(crossSectionMm2);
  if (spec.kind === 'stud') return `stud:${csKey}:${spec.bolt}`;
  if (spec.kind === 'ferrule') return `ferrule:${csKey}`;
  if (spec.kind === 'mc4') return `mc4:${csKey}`;
  return `unknown:${csKey}`;
}

/** Sortierreihenfolge für Stücklisten-Anschlüsse (Bolzen → Aderendhülse → MC4 → Offen). */
export function terminalKindSortOrder(kind: TerminalKind): number {
  if (kind === 'stud') return 0;
  if (kind === 'ferrule') return 1;
  if (kind === 'mc4') return 2;
  return 3;
}

/** Sortierreihenfolge für Bolzengrößen. */
export function studBoltSortOrder(bolt: StudBoltSize | undefined): number {
  if (bolt === 'M6') return 0;
  if (bolt === 'M8') return 1;
  if (bolt === 'M10') return 2;
  return 3;
}

/**
 * Formatiert die Klemmen-/Polaritätsbezeichnung eines Handles für Kabelplan,
 * Stückliste und Kabelmarker (`+`, `-`, `PV+`, `DC-In+`, `12V-Out+`, `AC-In`, `AC-Out`, `AC Landstrom`, …).
 */
export function formatHandlePolarityLabel(
  handleId: string | null | undefined,
  domain: HandleDomainValue
): string | undefined {
  if (domain === 'AC_230V') {
    if (handleId === 'ac_shore_in') return 'AC Landstrom';
    if (handleId === 'ac_inv_in') return 'AC WR';
    if (handleId === 'ac_in' || handleId === 'ac-in') return 'AC-In';
    if (handleId === 'ac_out' || handleId === 'ac-out') return 'AC-Out';
    return 'L/N/PE';
  }

  if (handleId === 'pv_plus') return 'PV+';
  if (handleId === 'pv_minus') return 'PV-';
  if (handleId === 'dc_in_plus') return 'DC-In+';
  if (handleId === 'dc_in_minus') return 'DC-In-';
  if (handleId === 'dc_out_plus') return '12V-Out+';
  if (handleId === 'dc_out_minus') return '12V-Out-';

  const fusedSlot = parseFusedBusbarSlotHandle(handleId);
  if (fusedSlot) {
    return `F${fusedSlot.slot}${fusedSlot.polarity === 'plus' ? '+' : '-'}`;
  }

  const polarity = handlePolarity(handleId);
  if (polarity === 'plus') return '+';
  if (polarity === 'minus') return '-';
  if (handleId === 'pv-in') return 'PV';
  return undefined;
}

/** Deterministische Kabel-ID aus 0-basiertem Kantenindex (`-W01`, `-W02`, …). */
export function formatWireId(index: number): string {
  return `-W${String(index + 1).padStart(2, '0')}`;
}

/** Ermittelt die deterministische Kabel-ID einer Kante aus der Plan-Kantenliste. */
export function wireIdForEdge(edges: readonly { readonly id: string }[], edgeId: string): string | undefined {
  const index = edges.findIndex((edge) => edge.id === edgeId);
  return index >= 0 ? formatWireId(index) : undefined;
}
