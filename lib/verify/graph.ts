/**
 * lib/verify/graph.ts — PLAN → FORMALES MODELL (Konduktionsgraph).
 *
 * Diese Datei ist die EINZIGE Stelle, an der UI-nahe Plandaten (`Node`/`Edge`
 * mit `data`-Feldern) in das Verifikationsmodell übersetzt werden. Zwei Regeln
 * gelten hier absolut:
 *
 *   1. **Keine stille Annahme.** Jeder bekannte Bauteiltyp hat genau eine
 *      Zeile in `DECLARED_HANDLES`/`componentBehavior`; ein unbekannter Typ
 *      wird `{ kind: 'UNKNOWN' }` und als Datenloch berichtet. Ein fehlendes
 *      `crossSection` wird `null` — nicht 2,5 mm²; eine fehlende Länge wird
 *      `null` — nicht 0 m (0 m hätte keinen Spannungsfall und würde die
 *      Leitung stillschweigend „gesund“ rechnen).
 *   2. **Eine Autorität je Frage.** Die Kabel-Domäne kommt aus der
 *      Edge-Domänen-Autorität (`getEdgeDomain`, gespeicherter Wert gewinnt),
 *      der topologieabhängige Betriebsstrom aus `currentFlow`
 *      (`lib/electricalGraph/currentFlow.ts`) — dieselbe Quelle, die die
 *      Edge-Labels und die Live-Validierung anzeigen. Port-Domänen von
 *      Durchführungen (Schiene/Leerrohr/Sicherungskasten/Shunt/Masse) werden
 *      aus den angeschlossenen Kabeln verfeinert, solange diese einheitlich
 *      sind (AUDIT RC-2: ein 230-V-Kreis über eine AC-Schiene ist keine
 *      „Domänenkreuzung“ und der AC-Schutzpfad darf die Schiene passieren).
 *      Die Verifikation erfindet keine zweite Stromrechnung.
 *
 * Die Handle-Tabelle dupliziert bewusst den Registry-Vertrag (lib/ darf nicht
 * aus components/ importieren, ARCH-Regel A). Dass beide übereinstimmen,
 * erzwingt `graph.test.ts` gegen die echte Registry — so kann keine dritte
 * Kopie unbemerkt entstehen (Präzedenz: `lib/domain/handleDomains.test.ts`).
 */

import type { CableEdgeData } from '../domain/cableEdgeData';
import {
  normalizeElectroblockShuntRouting,
  normalizeElectroblockTrennrelaisMode,
} from '../domain/electroblock';
import type { Edge, Node } from '../domain/graph';
import { buildAcSystem } from '../electricalGraph/acSystem';
import { deriveBatteryBanks } from '../electricalGraph/batteryBank';
import { edgeDomainOf, getCableCurrents } from '../electricalGraph/currentFlow';
import { resolveDcVoltageIslands } from '../electricalGraph/dcVoltageIslands';
import { isFuseType, type FuseType } from '../shortCircuit';
import { resolveSolarEdgeFuseContext, solarArrayTopologyOf, solarDropBasisVoltageOf } from '../solar';
import { safeText } from '../safeText';
import { PX_PER_METER, parseDecimalString, parseQuantity, mm2, meters, toNumber } from '../units';
import {
  getBaseBatteryVoltage,
  getHandleDomain,
  getSystemVoltage,
  isStarterBatteryNode,
} from '../vde-standards';
import {
  FUSED_BUSBAR_ALL_HANDLES,
  FUSED_BUSBAR_MINUS_HANDLES,
  FUSED_BUSBAR_PLUS_HANDLES,
  resolveEffectiveDcEdgeProtection,
} from '../domain/fusedBusbar';
import {
  AC_BATTERY_CHARGER_AC_TARGET_HANDLES,
  ELECTROBLOCK_AC_TARGET_HANDLES,
  type HandleDomainValue,
} from '../domain/handleDomains';

import { productClassOfFuseType } from './deviceClasses';
import type {
  CableModel,
  CircuitComponent,
  ComponentBehavior,
  ConductionGraph,
  DomainClass,
  ElectroblockModel,
  InstallationContext,
  LoadClass,
  Polarity,
  PortKey,
  PortRef,
  PortRole,
  ProtectionDevice,
  ProtectionPlacement,
  ShuntModel,
} from './types';

/** Kantenform des Planers (Datenform ohne UI-Bezug). */
export type PlanEdge = Edge<CableEdgeData>;

// ============================================================================
// 1. BAUTEILTYPEN → VERHALTENSKLASSE
// ============================================================================

/** Wasser-/Fluidiktypen (Domäne FLUID, nie elektrisch). */
export const FLUID_NODE_TYPES: readonly string[] = [
  'freshWaterTank',
  'grayWaterTank',
  'pump',
  'accumulator',
  'preFilter',
  'boiler',
  'mixingValve',
  'drinkingFilter',
  'frostDrain',
  'sink',
  'shower',
];

/** Dach-/Hintergrundknoten (kein Leiter, keine Verbindung). */
export const NON_CONDUCTIVE_NODE_TYPES: readonly string[] = ['roofWindow', 'roofBackground'];

/** Solar-Panel-Typen (Domäne 'Solar', MPP-Bemessung). */
export const SOLAR_PANEL_NODE_TYPES: readonly string[] = ['solar', 'roofSolar'];

/**
 * Deklarierte Handles je Bauteiltyp — Vertrag mit der Registry.
 * Inhalt und Rollen müssen `components/registry/builtinComponents.ts`
 * entsprechen (`graph.test.ts` vergleicht beide Quellen).
 */
export const DECLARED_HANDLES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  battery: ['plus', 'minus'],
  powerstation: [
    'pv_plus',
    'pv_minus',
    'dc_in_plus',
    'dc_in_minus',
    'ac_in',
    'dc_out_plus',
    'dc_out_minus',
    'ac_out',
  ],
  shunt: ['minus'],
  busbar: ['plus', 'minus'],
  fusedBusbar: FUSED_BUSBAR_ALL_HANDLES,
  mpptController: ['plus', 'minus'],
  dcdcCharger: ['plus', 'minus'],
  acBatteryCharger: ['ac_in', 'plus', 'minus'],
  electroblock: ['ac_in', 'plus', 'minus'],
  solar: ['plus', 'minus'],
  roofSolar: ['plus', 'minus'],
  charger: ['plus', 'minus'],
  consumer: ['plus', 'minus'],
  fuse: ['plus'],
  mainSwitch: ['plus'],
  conduit: [],
  inverter: ['ac_in', 'plus', 'minus'],
  shorePower: ['plus'],
  transferSwitch: ['ac_shore_in', 'ac_inv_in', 'ac_out'],
  consumer230v: ['plus'],
  ground: ['minus'],
  freshWaterTank: ['in', 'out'],
  grayWaterTank: ['in', 'out'],
  pump: ['in', 'out'],
  accumulator: ['in', 'out'],
  preFilter: ['in', 'out'],
  boiler: ['in', 'out'],
  mixingValve: ['in', 'out'],
  drinkingFilter: ['in', 'out'],
  frostDrain: ['in', 'out'],
  sink: ['in', 'out'],
  shower: ['in', 'out'],
  roofWindow: [],
  roofBackground: [],
});

/** Ist `handleId` am Bauteiltyp deklariert? (Unbekannter Typ ⇒ false.) */
export function isDeclaredHandle(nodeType: string, handleId: string | null): boolean {
  const declared = DECLARED_HANDLES[nodeType];
  if (!declared) return false;
  return handleId !== null && declared.includes(handleId);
}

/** Ist der Typ überhaupt im Verhaltensmodell bekannt? */
export function isKnownNodeType(nodeType: string): boolean {
  return Object.prototype.hasOwnProperty.call(DECLARED_HANDLES, nodeType);
}

const isWaterType = (nodeType: string): boolean => FLUID_NODE_TYPES.includes(nodeType);

/** Datenfeld eines Knotens als endlicher Zahlwert (sonst `null`). */
function numberField(data: Record<string, unknown> | undefined, field: string): number | null {
  const value = data?.[field];
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return parseDecimalString(value);
  return null;
}

function stringField(data: Record<string, unknown> | undefined, field: string): string | null {
  const value = data?.[field];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Lastklasse aus `data.loadClass`, sonst `standard` (dokumentierter Default). */
export function loadClassOf(node: Node): LoadClass {
  const declared = stringField(node.data as Record<string, unknown> | undefined, 'loadClass');
  if (
    declared === 'charging' ||
    declared === 'sensitive' ||
    declared === 'standard' ||
    declared === 'safety'
  ) {
    return declared;
  }
  return 'standard';
}

/**
 * Verhaltensklasse eines Bauteils.
 *
 * `null`-Felder bedeuten „nicht angegeben“ und werden von den Prüfungen als
 * Datenlücke geführt — nie durch einen Default ersetzt.
 */
export function componentBehavior(node: Node): ComponentBehavior {
  const data = node.data as Record<string, unknown> | undefined;
  const type = node.type ?? '';
  const nominalVoltageV = numberField(data, 'nominalVoltage');

  switch (type) {
    case 'battery':
      // Dieselbe Rollenlogik wie die App (`isStarterBatteryNode`): explizites
      // `role`-Feld gewinnt, sonst die Label-Heuristik.
      return {
        kind: 'SOURCE',
        carrier: 'dc',
        role: isStarterBatteryNode(node) ? 'starter-battery' : 'house-battery',
        nominalVoltageV,
      };
    case 'solar':
    case 'roofSolar':
      return { kind: 'SOURCE', carrier: 'solar', role: 'pv-array', nominalVoltageV: null };
    case 'shorePower': {
      const declared = stringField(data, 'systemForm');
      const declaredSystemForm =
        declared === 'TN-S' || declared === 'TN-C' || declared === 'TT' || declared === 'IT'
          ? declared
          : null;
      return { kind: 'SOURCE', carrier: 'ac', role: 'shore-entry', nominalVoltageV, declaredSystemForm };
    }
    case 'inverter':
    case 'powerstation': {
      const bond = stringField(data, 'neutralEarthBond');
      const neutralEarthBond: 'always' | 'dynamic' | 'never' | null =
        bond === 'always' || bond === 'dynamic' || bond === 'never' ? bond : null;
      const base = {
        kind: 'CONVERTER' as const,
        inputDomain: 'DC_ELV' as const,
        outputDomain: 'AC_LV' as const,
        efficiency: numberField(data, 'efficiency'),
        continuousPowerW: numberField(data, 'continuousPower') ?? numberField(data, 'watts'),
        neutralEarthBond,
        hasIntegratedRcd: typeof data?.hasRcd === 'boolean' ? data.hasRcd : null,
      };
      if (type === 'powerstation') {
        const rawCapacityWh = numberField(data, 'capacityWh');
        return {
          ...base,
          dcOutputSource: true,
          capacityWh: rawCapacityWh !== null && rawCapacityWh > 0 ? rawCapacityWh : null,
        };
      }
      return base;
    }
    case 'acBatteryCharger':
      return {
        kind: 'CONVERTER',
        inputDomain: 'AC_LV',
        outputDomain: 'DC_ELV',
        efficiency: numberField(data, 'efficiency'),
        continuousPowerW: null,
      };
    case 'electroblock':
      return {
        kind: 'CONVERTER',
        inputDomain: 'AC_LV',
        outputDomain: 'DC_ELV',
        efficiency: numberField(data, 'efficiency'),
        continuousPowerW: null,
        dcPassThrough: true,
      };
    case 'charger':
    case 'mpptController':
    case 'dcdcCharger':
      return {
        kind: 'CONVERTER',
        inputDomain: 'DC_ELV',
        outputDomain: 'DC_ELV',
        efficiency: numberField(data, 'efficiency'),
        continuousPowerW: null,
      };
    case 'consumer':
      return {
        kind: 'LOAD',
        loadClass: loadClassOf(node),
        ratedPowerW: numberField(data, 'watts'),
        currentA: numberField(data, 'amps'),
      };
    case 'consumer230v':
      return {
        kind: 'LOAD',
        loadClass: loadClassOf(node),
        ratedPowerW: numberField(data, 'watts'),
        currentA: null,
      };
    case 'fuse':
      return { kind: 'PROTECTION', device: fuseNodeDevice(data) };
    case 'shunt':
      return { kind: 'MEASUREMENT', measurement: 'shunt' };
    case 'ground':
      return { kind: 'REFERENCE', reference: 'chassis' };
    case 'transferSwitch':
      return {
        kind: 'TRANSFER_SWITCH',
        interlocked: typeof data?.interlocked === 'boolean' ? data.interlocked : null,
      };
    case 'busbar':
    case 'fusedBusbar':
    case 'mainSwitch':
    case 'conduit':
      // Leerrohr, Hauptschalter und Sammelschiene FÜHREN weiter, sie unterbrechen
      // im geschlossenen Zustand nicht: PASSIVE heißt „verbindet, ohne selbst Quelle/Last zu sein“.
      return { kind: 'PASSIVE' };
    default:
      break;
  }

  if (isWaterType(type) || NON_CONDUCTIVE_NODE_TYPES.includes(type)) return { kind: 'NON_ELECTRICAL' };
  return {
    kind: 'UNKNOWN',
    reason: `Bauteiltyp „${type || '(ohne type)'}“ ist im Verifikationsmodell nicht abgebildet`,
  };
}

/**
 * Schutzorgan eines `fuse`-KNOTENS aus seinen Daten.
 *
 * Fehlt `rating`, bleibt In = 0 → die Prüfungen melden UNPROVABLE. Eine
 * angenommene Nennstromstärke wäre eine erfundene Schutzwirkung.
 */
function fuseNodeDevice(data: Record<string, unknown> | undefined): ProtectionDevice {
  const rating = numberField(data, 'rating');
  const variant = data?.fuseType;
  const repoVariant: FuseType | null = isFuseType(variant) ? variant : null;
  return {
    type: 'fuse',
    productClass: repoVariant ? productClassOfFuseType(repoVariant) : null,
    variant: repoVariant,
    ratedCurrentA: rating ?? 0,
    i2A: numberField(data, 'i2A'),
    breakingCapacityA: numberField(data, 'fuseBreakingCapacity'),
    maxVoltageV: numberField(data, 'fuseMaxVoltageV'),
  };
}

/** Deutsche Kennzeichnung der Strommethode des Stromfluss-Modells. */
function currentFlowMethodLabel(method: string): string {
  switch (method) {
    case 'explicit-totalAmps':
      return 'deklarierte totalAmps';
    case 'solar-panel':
      return 'Panelstrom (String-Kollaps, MPP)';
    case 'flow-model':
      return 'topologieabhängiger Stromfluss';
    case 'string-internal':
      return 'Serien-String (voller Stringstrom)';
    case 'no-flow':
      return 'keine Last/Quelle im Abschnitt';
    case 'undetermined':
      return 'nicht bestimmbar';
    case 'excluded':
      return 'kein Stromleiter';
    default:
      return method;
  }
}

// ============================================================================
// 2. PORTS: POLARITÄT UND DOMÄNENKLASSE
// ============================================================================

/** Stabiler Portschlüssel. */
export function portKey(nodeId: string, handleId: string | null, role: PortRole): PortKey {
  return `${nodeId}::${role}::${handleId ?? '(ohne-handle)'}`;
}

const PLUS_LIKE = new Set([
  'plus',
  'pv_plus',
  'dc_in_plus',
  'dc_out_plus',
  'ac_out',
  'L',
  'ac',
  'output',
  ...FUSED_BUSBAR_PLUS_HANDLES,
]);
const MINUS_LIKE = new Set([
  'minus',
  'pv_minus',
  'dc_in_minus',
  'dc_out_minus',
  'output_n',
  ...FUSED_BUSBAR_MINUS_HANDLES,
]);
const NEUTRAL_LIKE = new Set(['N', 'neutral', 'n']);

/**
 * Polarität eines Handles.
 *
 * Am Wechselrichter ist das Quell-`plus` der Außenleiter (230 V), am
 * Batteriepol ist `plus` der Pluspol — die Zuordnung berücksichtigt beides,
 * ohne die Domäne zu duplizieren (die bleibt Sache von `getHandleDomain`).
 * Unbekannte Handles sind `none`, damit keine Polaritätsaussage entsteht.
 */
export function polarityOfHandle(nodeType: string, handleId: string | null, role: PortRole): Polarity {
  if (handleId === null) return 'none';
  if (isWaterType(nodeType)) return 'none';
  if (handleId === 'in' || handleId === 'out') return 'none';
  if (handleId === 'PE' || handleId === 'pe' || handleId === 'earth') return 'protective-earth';
  if (NEUTRAL_LIKE.has(handleId)) return 'neutral';
  if (handleId === 'ac_in' || handleId === 'ac_out' || handleId === 'ac_shore_in' || handleId === 'ac_inv_in')
    return 'line';
  if (PLUS_LIKE.has(handleId)) {
    const isAcSide =
      nodeType === 'shorePower' || nodeType === 'consumer230v' || nodeType === 'transferSwitch';
    const isInverterOutput =
      (nodeType === 'inverter' && role === 'source' && handleId !== 'minus') ||
      (nodeType === 'powerstation' && role === 'source' && handleId === 'ac_out');
    const isAcChargerInput =
      (nodeType === 'acBatteryCharger' &&
        role === 'target' &&
        AC_BATTERY_CHARGER_AC_TARGET_HANDLES.includes(handleId)) ||
      (nodeType === 'electroblock' && role === 'target' && ELECTROBLOCK_AC_TARGET_HANDLES.includes(handleId));
    return isAcSide || isInverterOutput || isAcChargerInput ? 'line' : 'positive';
  }
  if (MINUS_LIKE.has(handleId)) return 'negative';
  if (handleId === 'signal' || handleId === 'sense' || handleId === 'data') return 'signal';
  return 'none';
}

/**
 * Domänenklasse aus Knotentyp + Wert der Domänen-Autorität.
 *
 * Fluidik und Dachflächen werden **vor** der Autorität abgefangen: Für
 * Wasserhandles liefert `getHandleDomain` konservativ 'DC_12V' (unbekannte
 * Typen gelten als DC, damit die strengeren DC-Regeln greifen) — im
 * Verifikationsmodell wäre das falsch, es ist kein Leiter.
 */
export function domainClassFor(nodeType: string, sourceDomain: HandleDomainValue): DomainClass {
  if (isWaterType(nodeType)) return 'FLUID';
  if (NON_CONDUCTIVE_NODE_TYPES.includes(nodeType)) return 'NON_ELECTRICAL';
  if (sourceDomain === 'AC_230V') return 'AC_LV';
  return 'DC_ELV';
}

/** Träger einer Leitung (Spannungsfall-Basis, Strompfad). */
export function carrierFor(
  sourceDomain: HandleDomainValue,
  nodeTypes: readonly string[]
): CableModel['carrier'] {
  if (nodeTypes.some(isWaterType)) return 'water';
  if (sourceDomain === 'Solar' || nodeTypes.some((type) => SOLAR_PANEL_NODE_TYPES.includes(type))) {
    return 'solar';
  }
  if (sourceDomain === 'AC_230V') return 'ac';
  return 'dc';
}

/** Port eines Kantenendpunkts bauen. */
function portOf(nodeId: string, node: Node, handleId: string | null, role: PortRole): PortRef {
  const nodeType = node.type ?? '';
  const sourceDomain = getHandleDomain(nodeType, handleId, role);
  return {
    key: portKey(nodeId, handleId, role),
    nodeId,
    nodeType,
    handleId,
    role,
    sourceDomain,
    domain: domainClassFor(nodeType, sourceDomain),
    polarity: polarityOfHandle(nodeType, handleId, role),
  };
}

// ============================================================================
// 3. SCHUTZORGANE AUS KANTENDATEN
// ============================================================================

/** Oberstrom-Schutzorgan aus `edge.data` (DC: `fuseSize`, ggf. Bauform). */
export function edgeOvercurrentDevice(data: CableEdgeData | undefined): ProtectionDevice | null {
  const size = data?.fuseSize;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return null;
  const variant = isFuseType(data?.fuseType) ? data.fuseType : null;
  return {
    type: 'fuse',
    productClass: variant ? productClassOfFuseType(variant) : null,
    variant,
    ratedCurrentA: size,
    i2A: numberField(data, 'i2A'),
    breakingCapacityA: typeof data?.fuseBreakingCapacity === 'number' ? data.fuseBreakingCapacity : null,
    maxVoltageV: numberField(data, 'fuseMaxVoltageV'),
  };
}

/** AC-Schutzorgane aus `edge.data.acProtection` (LS und/oder FI/LS). */
export function edgeAcDevices(data: CableEdgeData | undefined): ProtectionDevice[] {
  const descriptor = data?.acProtection;
  const size = data?.fuseSize;
  const devices: ProtectionDevice[] = [];
  const characteristic =
    descriptor?.characteristic === 'B' ||
    descriptor?.characteristic === 'C' ||
    descriptor?.characteristic === 'D'
      ? descriptor.characteristic
      : null;
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    devices.push({
      type: 'mcb',
      characteristic,
      ratedCurrentA: size,
      i2A: null,
      breakingCapacityKA:
        typeof descriptor?.breakingCapacityKA === 'number' ? descriptor.breakingCapacityKA : null,
      poles:
        descriptor?.poles === 1 || descriptor?.poles === 2
          ? descriptor.poles
          : descriptor?.kind === 'rcbo'
            ? 2
            : null,
    });
  }
  if (descriptor?.kind === 'rcbo') {
    const declared = descriptor.residualType;
    const residualType =
      declared === 'AC' || declared === 'A' || declared === 'F' || declared === 'B' ? declared : null;
    devices.push({
      type: 'rcd',
      ratedResidualCurrentA: 0.03,
      residualType,
      poles: 2,
      selective: false,
    });
  }
  return devices;
}

/**
 * Integrierte Abgangssicherung einer abgesicherten Sammelschiene (`busbar` mit `fused: true`).
 *
 * Wirkt am positiven DC-Ausgang der Schiene (`positionFromSourceM: 0`), sofern die
 * angeschlossene Leitung kein eigenes `edge.data.fuseSize` definiert. Fehlt
 * `branchFuseRating`, bleibt `ratedCurrentA = 0` → AMP-001/AMP-010 melden UNVERIFIABLE.
 */
function busbarBranchFusePlacement(
  sourceNode: Node,
  from: PortRef,
  isAc: boolean
): ProtectionPlacement | null {
  if (isAc || sourceNode.type !== 'busbar' || from.polarity !== 'positive') return null;
  const sourceData = sourceNode.data as Record<string, unknown> | undefined;
  if (sourceData?.fused !== true) return null;
  const rating = numberField(sourceData, 'branchFuseRating');
  const variant = sourceData.fuseType;
  const repoVariant: FuseType | null = isFuseType(variant) ? variant : null;
  return {
    device: {
      type: 'fuse',
      productClass: repoVariant ? productClassOfFuseType(repoVariant) : null,
      variant: repoVariant,
      ratedCurrentA: rating !== null && rating > 0 ? rating : 0,
      i2A: null,
      breakingCapacityA: numberField(sourceData, 'fuseBreakingCapacity'),
      maxVoltageV: numberField(sourceData, 'fuseMaxVoltageV'),
    },
    host: 'node',
    hostId: sourceNode.id,
    positionFromSourceM: 0,
    assumedAtSource: true,
  };
}

/** Alle Schutzorgane einer Leitung mit Einbauort. */
export function protectionsOf(
  data: CableEdgeData | undefined,
  edgeId: string,
  isAc: boolean
): ProtectionPlacement[] {
  const rawOffset = data?.fuseOffset;
  const position =
    typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : null;
  const devices = isAc ? edgeAcDevices(data) : [];
  const dcDevice = isAc ? null : edgeOvercurrentDevice(data);
  if (dcDevice) devices.unshift(dcDevice);
  return devices.map((device) => ({
    device,
    host: 'edge-data' as const,
    hostId: edgeId,
    positionFromSourceM: position,
    // Ohne `fuseOffset` gilt der Vertrag des Planers: das Organ sitzt am
    // Batteriepol (≤ 0,2 m ungeschützt) — diese Annahme wird ausgewiesen.
    assumedAtSource: position === null,
  }));
}

// ============================================================================
// 4. KONDUKTIONSGRAPH BAUEN
// ============================================================================

/** Optionale geroutete Kabellängen in Canvas-Pixeln (`edgeId` → px aus `routeAllCables()`). */
export type RouteLengthPxByEdgeId = ReadonlyMap<string, number> | Readonly<Record<string, number>>;

export interface BuildGraphOptions {
  /** Installationskontext (Report/Metadaten; die Regelfilterung macht `rulesForContext`). */
  context?: InstallationContext;
  /** Systemspannung überschreiben (Standard: `getSystemVoltage`). */
  systemVoltageV?: number;
  /** Optionale geroutete Kabellängen in Canvas-Pixeln (`edgeId` → px). */
  routeLengthPxByEdgeId?: RouteLengthPxByEdgeId;
}

function isRouteLengthMap(value: RouteLengthPxByEdgeId): value is ReadonlyMap<string, number> {
  return value instanceof Map;
}

function lookupRoutedLengthPx(
  routeLengthPxByEdgeId: RouteLengthPxByEdgeId | undefined,
  edgeId: string
): number | undefined {
  if (!routeLengthPxByEdgeId) return undefined;
  const raw: number | undefined = isRouteLengthMap(routeLengthPxByEdgeId)
    ? routeLengthPxByEdgeId.get(edgeId)
    : routeLengthPxByEdgeId[edgeId];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

/**
 * Löst die Kabellänge (m) und das Annahme-Flag auf:
 *   1. Explizite `edge.data.length` (`lengthIsAssumption !== true`) gewinnt immer.
 *   2. Planungsannahme (`edge.data.length` mit `lengthIsAssumption === true`):
 *      konservatives Maximum aus gespeicherter Länge und gerouteter Länge aus
 *      `routeLengthPxByEdgeId` / `PX_PER_METER` (`lengthIsAssumption: true`).
 *   3. Geroutete Länge aus `routeLengthPxByEdgeId` / `PX_PER_METER` (`lengthIsAssumption: true`).
 *   4. Euklidischer Abstand zwischen endlichen, verschiedenen Knotenpositionen / `PX_PER_METER`
 *      (`lengthIsAssumption: true`).
 *   5. Andernfalls `null` (Regel M — `UNVERIFIABLE`, keine 0-m-Erfindung).
 */
function resolveCableLengthForGraph(
  edgeId: string,
  data: CableEdgeData | undefined,
  sourceNode: Node,
  targetNode: Node,
  routeLengthPxByEdgeId: RouteLengthPxByEdgeId | undefined
): { lengthM: number | null; lengthIsAssumption: boolean } {
  const explicit = parseQuantity(data?.length, meters);
  const routedPx = lookupRoutedLengthPx(routeLengthPxByEdgeId, edgeId);
  if (explicit !== null) {
    const storedM = toNumber(explicit);
    if (data?.lengthIsAssumption === true) {
      return {
        lengthM: routedPx !== undefined ? Math.max(storedM, routedPx / PX_PER_METER) : storedM,
        lengthIsAssumption: true,
      };
    }
    return {
      lengthM: storedM,
      lengthIsAssumption: false,
    };
  }

  if (routedPx !== undefined) {
    return {
      lengthM: routedPx / PX_PER_METER,
      lengthIsAssumption: true,
    };
  }

  const srcPos = sourceNode.position;
  const tgtPos = targetNode.position;
  if (
    srcPos &&
    tgtPos &&
    typeof srcPos.x === 'number' &&
    typeof srcPos.y === 'number' &&
    typeof tgtPos.x === 'number' &&
    typeof tgtPos.y === 'number' &&
    Number.isFinite(srcPos.x) &&
    Number.isFinite(srcPos.y) &&
    Number.isFinite(tgtPos.x) &&
    Number.isFinite(tgtPos.y)
  ) {
    const distancePx = Math.hypot(tgtPos.x - srcPos.x, tgtPos.y - srcPos.y);
    if (Number.isFinite(distancePx) && distancePx > 0) {
      return {
        lengthM: distancePx / PX_PER_METER,
        lengthIsAssumption: true,
      };
    }
  }

  return {
    lengthM: null,
    lengthIsAssumption: data?.lengthIsAssumption === true,
  };
}

/** Spannungsbasis einer Leitung für die ΔU-Prozentrechnung. */
export function nominalVoltageOfCable(cable: CableModel, systemVoltageV: number): number {
  if (cable.carrier === 'ac') return 230;
  if (cable.carrier === 'solar') {
    return cable.solarBasisVoltageV !== undefined && cable.solarBasisVoltageV > 0
      ? cable.solarBasisVoltageV
      : toNumber(solarDropBasisVoltageOf());
  }
  if (cable.dcIslandVoltageV === null) return Number.NaN;
  if (
    typeof cable.dcIslandVoltageV === 'number' &&
    Number.isFinite(cable.dcIslandVoltageV) &&
    cable.dcIslandVoltageV > 0
  ) {
    return cable.dcIslandVoltageV;
  }
  return systemVoltageV;
}

/**
 * Baut den Konduktionsgraphen aus Plan-Knoten und -Kanten.
 *
 * Wasser-Kanten werden **nicht** zu Kabeln: Sie sind Fluidik und würden sonst
 * als DC-Leitungen in die Ampazitätsprüfung geraten (genau der stille
 * Fehlertyp, den dieses Modul verhindert). Eine Kante zwischen Fluidik und
 * Elektrik wird stattdessen als `fluidBridge` festgehalten und von TOPO-005
 * gemeldet.
 */
export function buildConductionGraph(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  options: BuildGraphOptions = {}
): ConductionGraph {
  const nodeList: Node[] = [...nodes];
  const edgeList: PlanEdge[] = [...edges];
  const nodeById = new Map(nodeList.map((node) => [node.id, node]));
  const systemVoltageV = options.systemVoltageV ?? toNumber(getSystemVoltage(nodeList));
  const batteryBanks = deriveBatteryBanks(nodeList, getBaseBatteryVoltage(nodeList));
  const dcVoltageIslands = resolveDcVoltageIslands(nodeList, edgeList, {
    batteryBanks,
    systemVoltageOverrideV: options.systemVoltageV,
    fallbackVoltageV: systemVoltageV,
  });
  const batteryNodes = new Map(
    nodeList.filter((node) => node.type === 'battery').map((node) => [node.id, node])
  );

  // EINE Stromrechnung pro Planlauf (topologieabhängig, gecacht) — alle
  // Kanten-Ströme des Graphen kommen aus diesem Modell.
  // NUR die Test-Überschreibung `options.systemVoltageV` wird an das Modell
  // weitergegeben; im Normalbetrieb bleibt der Cache-Key auf `null`, damit
  // Engine, Edge-Label und Live-Validierung dieselbe Rechnung teilen (das
  // Modell löst die Spannung selbst aus den Knoten auf — eine Quelle).
  const currentModel = getCableCurrents(nodeList, edgeList, options.systemVoltageV);
  const solarTopology = solarArrayTopologyOf(nodeList, edgeList);

  const componentPorts = new Map<string, PortRef[]>();
  const components = new Map<string, CircuitComponent>();

  const registerPort = (port: PortRef): void => {
    const list = componentPorts.get(port.nodeId);
    if (list) list.push(port);
    else componentPorts.set(port.nodeId, [port]);
  };

  const cables: CableModel[] = [];
  const cablesByNode = new Map<string, CableModel[]>();
  const danglingEdges: Array<{ edgeId: string; missingNodeId: string }> = [];
  const unmodeledComponents: Array<{ edgeId: string; nodeId: string; nodeType: string }> = [];
  const unknownPorts: Array<{ edgeId: string; nodeId: string; handleId: string | null }> = [];
  const fluidBridges: Array<{ edgeId: string; fluidNodeId: string; otherNodeId: string }> = [];
  const shuntSides = new Map<string, { batterySide?: PortRef; loadSide?: PortRef }>();

  for (const edge of edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode) danglingEdges.push({ edgeId: edge.id, missingNodeId: edge.source });
    if (!targetNode) danglingEdges.push({ edgeId: edge.id, missingNodeId: edge.target });
    if (!sourceNode || !targetNode) continue;

    const from = portOf(edge.source, sourceNode, edge.sourceHandle ?? null, 'source');
    const to = portOf(edge.target, targetNode, edge.targetHandle ?? null, 'target');
    registerPort(from);
    registerPort(to);

    for (const port of [from, to]) {
      const portNode = nodeById.get(port.nodeId);
      if (!portNode) continue; // durch SYN-001 bereits gemeldet
      const behavior = componentBehavior(portNode);
      if (behavior.kind === 'UNKNOWN') {
        unmodeledComponents.push({ edgeId: edge.id, nodeId: port.nodeId, nodeType: port.nodeType });
      }
      if (!isDeclaredHandle(port.nodeType, port.handleId)) {
        unknownPorts.push({ edgeId: edge.id, nodeId: port.nodeId, handleId: port.handleId });
      }
    }

    const domainPair = [from.domain, to.domain];
    if (
      domainPair.includes('FLUID') &&
      domainPair.some((domain) => domain === 'DC_ELV' || domain === 'AC_LV')
    ) {
      fluidBridges.push({
        edgeId: edge.id,
        fluidNodeId: from.domain === 'FLUID' ? from.nodeId : to.nodeId,
        otherNodeId: from.domain === 'FLUID' ? to.nodeId : from.nodeId,
      });
    } else if (
      domainPair.includes('NON_ELECTRICAL') &&
      domainPair.some((d) => d === 'DC_ELV' || d === 'AC_LV')
    ) {
      // Dach-/Hintergrundknoten an einem Kabel: ebenfalls ein Fluidik-artiger
      // Modellbruch — dieselbe Meldung, anderer Grund.
      fluidBridges.push({
        edgeId: edge.id,
        fluidNodeId: from.domain === 'NON_ELECTRICAL' ? from.nodeId : to.nodeId,
        otherNodeId: from.domain === 'NON_ELECTRICAL' ? to.nodeId : from.nodeId,
      });
    }

    // Kabel-Domäne aus der Edge-Domänen-Autorität (gespeicherter Wert
    // gewinnt, sonst getEdgeDomain; Solar-Vorrang) — nicht aus dem From-Port
    // (AUDIT RC-2: ein Busbar-Port ist knotentypisch DC, das Kabel kann AC sein).
    const edgeDomain = edgeDomainOf(edge as Edge<CableEdgeData>, sourceNode.type, targetNode.type);
    const initialCarrier = carrierFor(edgeDomain, [from.nodeType, to.nodeType]);
    if (initialCarrier === 'water') continue; // Fluidik ist kein Kabel

    const data = edge.data;
    const isAc = edgeDomain === 'AC_230V';
    const crossSection = parseQuantity(data?.crossSection, mm2);
    const { lengthM, lengthIsAssumption } = resolveCableLengthForGraph(
      edge.id,
      data,
      sourceNode,
      targetNode,
      options.routeLengthPxByEdgeId
    );

    // Topologieabhängiger Betriebsstrom aus dem Stromfluss-Modell (eine
    // Rechnung pro Planlauf, gemeinsam mit UI/Live-Validierung gecacht).
    const explanation = currentModel.byEdgeId.get(edge.id);
    const currentA = explanation?.operatingCurrent ?? null;
    const currentSource =
      explanation === undefined
        ? 'currentFlow: nicht im Strommodell'
        : currentA === null
          ? 'currentFlow: nicht bestimmbar (Datenlücke — keine 0-A-Erfindung)'
          : `currentFlow: ${currentFlowMethodLabel(explanation.calculationMethod)}`;

    const isSolarFlowEdge = !isAc && explanation?.calculationMethod === 'solar-panel';
    const carrier = isSolarFlowEdge ? 'solar' : initialCarrier;

    const explainedSolarVoltage = explanation?.voltage;
    const solarBasisVoltageV =
      carrier === 'solar'
        ? isSolarFlowEdge &&
          typeof explainedSolarVoltage === 'number' &&
          Number.isFinite(explainedSolarVoltage) &&
          explainedSolarVoltage > 0
          ? explainedSolarVoltage
          : toNumber(
              solarDropBasisVoltageOf({
                nodes: nodeList,
                edges: edgeList,
                edge,
                topology: solarTopology,
              })
            )
        : undefined;

    const solarFuseContext =
      carrier === 'solar'
        ? resolveSolarEdgeFuseContext(edge, sourceNode, targetNode, solarTopology, nodeList, edgeList)
        : undefined;

    let cableProtections: ProtectionPlacement[];
    if (!isAc) {
      const effectiveProtection = resolveEffectiveDcEdgeProtection(edge, sourceNode, targetNode);
      const slotProtections: ProtectionPlacement[] = effectiveProtection.slots.map(
        ({ node, endpoint, slot }) => ({
          device: {
            type: 'fuse',
            productClass: slot.fuseType ? productClassOfFuseType(slot.fuseType) : null,
            variant: slot.fuseType,
            ratedCurrentA: slot.rating,
            i2A: null,
            breakingCapacityA: slot.breakingCapacityA,
            maxVoltageV: slot.maxVoltageV,
          },
          host: 'node',
          hostId: node.id,
          positionFromSourceM: endpoint === 'source' ? 0 : lengthM,
          assumedAtSource: false,
        })
      );
      if (slotProtections.length > 0) {
        cableProtections = effectiveProtection.includeEdgeDataProtection
          ? // Batterie ↔ entfernter `fusedBusbar`-Slot (in beiden Kantenrichtungen):
            // eine zusätzliche Inline-Sicherung am Batteriepol (AMP-003, ≤ 0,2 m) ist
            // ein eigenes physisches Schutzorgan am Batteriende, während die
            // Slot-Sicherung am entfernten Verteilerende sitzt.
            [...slotProtections, ...protectionsOf(data, edge.id, isAc)]
          : // Der `fusedBusbar`-Slot ist die alleinige Schutzquelle für diese Leitung;
            // veraltete Spiegelwerte auf `edge.data.fuseSize` (Altpläne) werden ignoriert.
            slotProtections;
      } else {
        cableProtections = protectionsOf(data, edge.id, isAc);
        if (cableProtections.length === 0) {
          const branchFuse = busbarBranchFusePlacement(sourceNode, from, isAc);
          if (branchFuse) cableProtections.push(branchFuse);
        }
      }
    } else {
      cableProtections = protectionsOf(data, edge.id, isAc);
    }

    const dcIslandId = carrier === 'dc' ? dcVoltageIslands.islandIdByEdgeId.get(edge.id) : undefined;
    const dcIsland = dcIslandId ? dcVoltageIslands.islandById.get(dcIslandId) : undefined;

    const cable: CableModel = {
      edgeId: edge.id,
      from,
      to,
      domain:
        from.domain === 'FLUID' || from.domain === 'NON_ELECTRICAL' ? from.domain : isAc ? 'AC_LV' : 'DC_ELV',
      sourceDomain: edgeDomain,
      carrier,
      ...(solarBasisVoltageV !== undefined ? { solarBasisVoltageV } : {}),
      ...(solarFuseContext !== undefined ? { solarFuseContext } : {}),
      ...(dcIsland !== undefined
        ? {
            dcIslandVoltageV: dcIsland.nominalVoltageV,
            dcIslandBankId: dcIsland.supplyingBank?.id ?? null,
            dcIslandRole: dcIsland.role,
            dcIslandStatus: dcIsland.status,
          }
        : {}),
      lengthM,
      lengthIsAssumption,
      crossSectionMm2: crossSection === null ? null : toNumber(crossSection),
      currentA,
      currentSource,
      currentExplanation: explanation,
      protections: cableProtections,
    };
    cables.push(cable);

    for (const nodeId of [from.nodeId, to.nodeId]) {
      const list = cablesByNode.get(nodeId);
      if (list) list.push(cable);
      else cablesByNode.set(nodeId, [cable]);
    }

    // Shunt-Messseiten (Registry-Vertrag `dcPassThrough`): `minus`-target ist
    // die Batterieseite (BAT−), `minus`-source die Lastseite (LOAD−). Eine
    // umgekehrte Verdrahtung wird NICHT geraten — TOPO-003 meldet dann, dass
    // die Messseiten nicht bestimmbar sind.
    for (const port of [from, to]) {
      if (port.nodeType !== 'shunt' || port.polarity !== 'negative') continue;
      const sides = shuntSides.get(port.nodeId) ?? {};
      if (port.role === 'target') sides.batterySide = port;
      else sides.loadSide = port;
      shuntSides.set(port.nodeId, sides);
    }
  }

  // ── Port-Domänen-Verfeinerung für Durchführungen (AUDIT RC-2) ──────────
  // Schienen, Leerrohre, Sicherungskästen, Shunts und Massepunkte haben
  // knotentypisch DC-Handles. Solange ALLE elektrischen Kabel an einem
  // solchem Knoten ein und dieselbe Domäne haben, gilt die Domäne der
  // Kabel (ein 230-V-Verteiler über eine Schiene ist AC). Gemischte
  // Anschlüsse bleiben DC — dann meldet SYN-004 die echte Kreuzung.
  for (const node of nodeList) {
    const behavior = componentBehavior(node);
    if (
      behavior.kind !== 'PASSIVE' &&
      behavior.kind !== 'PROTECTION' &&
      behavior.kind !== 'MEASUREMENT' &&
      behavior.kind !== 'REFERENCE'
    ) {
      continue;
    }
    const nodeCables = cablesByNode.get(node.id) ?? [];
    const domains = new Set<string>();
    for (const cable of nodeCables) {
      if (cable.carrier === 'water') continue;
      domains.add(cable.sourceDomain);
    }
    if (domains.size !== 1) continue;
    const onlyDomain = [...domains][0];
    if (onlyDomain !== 'AC_230V') continue;
    for (const port of componentPorts.get(node.id) ?? []) {
      port.domain = 'AC_LV';
      port.sourceDomain = 'AC_230V';
    }
  }

  for (const node of nodeList) {
    components.set(node.id, {
      nodeId: node.id,
      nodeType: node.type ?? '',
      behavior: componentBehavior(node),
      ports: componentPorts.get(node.id) ?? [],
      label: safeText((node.data as { label?: unknown } | undefined)?.label),
    });
  }

  const shunts: ShuntModel[] = nodeList
    .filter((node) => node.type === 'shunt')
    .map((node) => ({
      nodeId: node.id,
      batterySide: shuntSides.get(node.id)?.batterySide ?? null,
      loadSide: shuntSides.get(node.id)?.loadSide ?? null,
    }));

  const electroblocks: ElectroblockModel[] = nodeList
    .filter((node) => node.type === 'electroblock')
    .map((node) => {
      const data = node.data as Record<string, unknown> | undefined;
      const hasInternalTrennrelais = data?.hasInternalTrennrelais !== false;
      const normalizedMode = normalizeElectroblockTrennrelaisMode(stringField(data, 'trennrelaisMode'));
      const trennrelaisDisabled =
        data?.trennrelaisDisabled === true ||
        normalizedMode === 'disabled' ||
        normalizedMode === 'booster-loop';
      const trennrelaisMode: ElectroblockModel['trennrelaisMode'] =
        normalizedMode ?? (trennrelaisDisabled ? 'disabled' : 'active');
      const hasInternalShunt = data?.hasInternalShunt !== false;
      const shuntRouting: ElectroblockModel['shuntRouting'] =
        normalizeElectroblockShuntRouting(stringField(data, 'shuntRouting')) ?? 'external';
      return {
        nodeId: node.id,
        eblModel: stringField(data, 'eblModel'),
        hasInternalTrennrelais,
        trennrelaisDisabled,
        trennrelaisMode,
        hasInternalShunt,
        shuntRouting,
      };
    });

  const ac = buildAcSystem(nodeList, edgeList);

  return {
    components,
    cables,
    cableById: new Map(cables.map((cable) => [cable.edgeId, cable])),
    cablesByNode,
    fluidBridges,
    danglingEdges,
    unmodeledComponents,
    unknownPorts,
    shunts,
    electroblocks,
    batteryBanks,
    dcVoltageIslands,
    ac,
    batteryNodes,
    systemVoltageV,
    context: options.context ?? 'VEHICLE',
  };
}

/** Alle Leitungen, die an einem Knoten hängen. */
export function cablesAt(graph: ConductionGraph, nodeId: string): readonly CableModel[] {
  return graph.cablesByNode.get(nodeId) ?? [];
}

/** Nachbarknoten (undirektional) eines Knotens. */
export function neighborsOf(graph: ConductionGraph, nodeId: string): string[] {
  const neighbors: string[] = [];
  for (const cable of cablesAt(graph, nodeId)) {
    neighbors.push(cable.from.nodeId === nodeId ? cable.to.nodeId : cable.from.nodeId);
  }
  return neighbors;
}

/** Verhaltensklasse eines Knotens (UNKNOWN, wenn nicht im Modell). */
export function behaviorOf(graph: ConductionGraph, nodeId: string): ComponentBehavior {
  const component = graph.components.get(nodeId);
  if (component) return component.behavior;
  return { kind: 'UNKNOWN', reason: `Knoten „${nodeId}“ ist nicht im Modell` };
}

/** Anzeigename eines Knotens (Label, sonst Typ, sonst ID). */
export function labelOfNode(graph: ConductionGraph, nodeId: string): string {
  const component = graph.components.get(nodeId);
  if (!component) return nodeId;
  if (component.label !== '') return component.label;
  return component.nodeType !== '' ? component.nodeType : nodeId;
}

/** Gegenüberliegender Port einer Leitung. */
export function otherPort(cable: CableModel, nodeId: string): PortRef {
  return cable.from.nodeId === nodeId ? cable.to : cable.from;
}
