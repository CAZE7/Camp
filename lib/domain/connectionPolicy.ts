/**
 * lib/domain/connectionPolicy.ts — Deny-by-default-Grundlage der
 * Verbindungsregeln (AUDIT V1).
 *
 * Warum diese Datei existiert
 * ===========================
 * `isConnectionAllowed` (lib/connectionRules.ts) war **fail-open**: Alles, was
 * keine der wenigen expliziten Negativregeln traf, galt als erlaubt. Fünf
 * messbare Folgen:
 *
 *   1. Dachfenster → Batterie                    ALLOWED
 *   2. unbekannter/fehlender Bauteiltyp → Batterie ALLOWED
 *   3. Verbraucher → Batterie (fremder Modus)     ALLOWED
 *   4. Batterie ‖ Batterie anderer Chemie         ALLOWED
 *   5. Self-Loop (Quelle = Ziel)                  ALLOWED
 *
 * Ein unbekannter Typ lieferte über `getHandleDomain(undefined, …)` konservativ
 * `DC_12V` — „konservativ" heißt hier: dieselbe Domäne wie fast alles andere,
 * also kein Blocker. Die Domänen-Trennung konnte nur greifen, wenn BEIDE
 * Endpunkte bekannt waren.
 *
 * Deny-by-default braucht eine Liste dessen, was der Planer kennt. Diese Liste
 * liegt hier und NICHT in `components/registry/builtinComponents.ts`: Nach
 * ARCH-001/ADR-0008 darf `lib/` nicht von `components/` abhängen (die Registry
 * sagt selbst: „Sie ersetzt keine Fachlogik"). Deshalb gilt dasselbe Muster wie
 * bei `lib/domain/handleDomains.ts` — die Tabelle gehört der Domäne, und ein
 * Test (`connectionPolicy.test.ts`) vergleicht sie gegen die Registry. Eine
 * dritte Kopie kann so nicht unbemerkt entstehen.
 */

import { FUSED_BUSBAR_MINUS_HANDLES, FUSED_BUSBAR_PLUS_HANDLES } from './fusedBusbar';
import { SOLAR_NODE_TYPES } from './handleDomains';

/** Betriebsart, in der eine Verbindung gezogen wird. */
export type ConnectionMode = 'electric' | 'water';

/**
 * Elektrische Bauteiltypen — Spiegel von `components/registry` (alle Specs mit
 * `mode: 'electric'`) plus `roofSolar`. Das Dach-Solarmodul hat keinen
 * Component-Spec (es ist ein Fahrzeug-Dachelement, kein Katalog-Bauteil), ist
 * aber elektrisch vollwertig: Strings, Panel→MPPT, Solar-Dimensionierung.
 */
export const ELECTRIC_NODE_TYPES: readonly string[] = [
  'battery',
  'powerstation',
  'shunt',
  'busbar',
  'fusedBusbar',
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'solar',
  'charger',
  'inverter',
  'shorePower',
  'transferSwitch',
  'electroblock',
  'consumer',
  'consumer230v',
  'fuse',
  'mainSwitch',
  'ground',
  ...SOLAR_NODE_TYPES.filter((type) => type !== 'solar'), // 'roofSolar'
];

/** Wasser-Bauteiltypen — Spiegel der Registry-Specs mit `mode: 'water'`. */
export const WATER_NODE_TYPES: readonly string[] = [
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

/** Wasser-Bauteiltypen, deren Ausgang Abwasser (Grauwasser) führt. */
export const WATER_GRAY_SOURCE_TYPES: readonly string[] = ['grayWaterTank', 'sink', 'shower'];

/** Wasser-Bauteiltypen, deren Eingang Abwasser (Grauwasser) aufnehmen darf. */
export const WATER_GRAY_TARGET_TYPES: readonly string[] = ['grayWaterTank'];

/**
 * Prüft, ob eine Wasserverbindung Abwasser aus einem Grauwasser-Ausgang
 * (`grayWaterTank`, `sink`, `shower`) in ein Nicht-Grauwasser-Bauteil
 * zurückführen würde.
 */
export function isGrayWaterBackflow(sourceType: string | undefined, targetType: string | undefined): boolean {
  if (typeof sourceType !== 'string' || sourceType === '') return false;
  if (typeof targetType !== 'string' || targetType === '') return false;
  return WATER_GRAY_SOURCE_TYPES.includes(sourceType) && !WATER_GRAY_TARGET_TYPES.includes(targetType);
}

/**
 * Bekannte, aber bewusst NICHT verbindbare Typen: Dachelemente ohne
 * Anschluss sowie Leerrohre (reine Kabelbündel-Container über
 * `data.assignedEdges`). Ein Dachfenster hat keine elektrische Funktion —
 * dass es verbindbar war, ist Befund V1/1.
 */
export const NON_CONNECTABLE_NODE_TYPES: readonly string[] = ['roofWindow', 'roofBackground', 'conduit'];

/**
 * Polarität eines Handles — Rolle statt Namensvergleich (AUDIT V1).
 *
 * Vorher entschied `handleId.includes('plus')`: Ein Handle `plus-main`,
 * `plus2` oder `surplus` wäre als Plus-Pol gelesen worden, `minus` in
 * `minus-sensor` likewise. Die Handle-Ids der Bauteile sind in der Registry
 * deklariert und kurz (`plus`, `minus`, `ac_in`, `in`, `out`) — exakter
 * Vergleich ist damit streng UND korrekt. `null` = keine DC-Polarität
 * (AC-Anschluss, Wasser, Leerrohr): dort gilt die Polaritätsregel nicht.
 */
export type HandlePolarity = 'plus' | 'minus' | null;

export function handlePolarity(handleId: string | null | undefined): HandlePolarity {
  if (
    handleId === 'plus' ||
    handleId === 'pv_plus' ||
    handleId === 'dc_in_plus' ||
    handleId === 'dc_out_plus' ||
    (typeof handleId === 'string' && FUSED_BUSBAR_PLUS_HANDLES.includes(handleId))
  ) {
    return 'plus';
  }
  if (
    handleId === 'minus' ||
    handleId === 'pv_minus' ||
    handleId === 'dc_in_minus' ||
    handleId === 'dc_out_minus' ||
    (typeof handleId === 'string' && FUSED_BUSBAR_MINUS_HANDLES.includes(handleId))
  ) {
    return 'minus';
  }
  return null;
}

/**
 * Ist dieser Bauteiltyp im aktiven Modus überhaupt verbindbar?
 *
 * Drei Ablehnungsgründe, alle ausdrücklich: unbekannter Typ (Import-Tippfehler,
 * entferntes Bauteil), Typ ohne Anschlüsse (Dachelement) und Typ des falschen
 * Modus (Wasserbauteil im Stromplan).
 */
export function isConnectableNodeType(nodeType: string | undefined, mode: ConnectionMode): boolean {
  if (typeof nodeType !== 'string' || nodeType === '') return false;
  if (NON_CONNECTABLE_NODE_TYPES.includes(nodeType)) return false;
  return mode === 'water' ? WATER_NODE_TYPES.includes(nodeType) : ELECTRIC_NODE_TYPES.includes(nodeType);
}

/** Rolle einer Sammelschiene: Plus-, Minus-, Zweipol-Schiene oder unbekannt. */
export type BusbarRole = 'positive' | 'negative' | 'dual' | 'unknown';

/**
 * Rolle einer Sammelschiene aus `data.role`, ersatzweise aus dem Label —
 * dieselbe Reihenfolge wie `looksLikePlusBusbar`/`looksLikeMinusBusbar` in
 * lib/autoWire/validation.ts (eine Logik, zwei Verbraucher).
 *
 * Warum das hier gebraucht wird: Plus-Schiene ↔ Minus-Schiene ist ein
 * direkter Kurzschluss über die Batterie. Die Polaritätsregel sieht ihn
 * NICHT, weil beide Schienen denselben Handle-Namen tragen können
 * (`plus` an der Plus-Schiene → `plus` an der Minus-Schiene): gleicher Name,
 * entgegengesetzte Rolle. Eine zweipolige Sammelschiene (`dual`, z. B.
 * Lynx Distributor) führt dagegen beide Pole getrennt auf `plus` und `minus`.
 */
export function busbarRoleOf(data: Record<string, unknown> | undefined): BusbarRole {
  const role = typeof data?.role === 'string' ? data.role : '';
  if (role === 'positive' || role === 'negative' || role === 'dual') return role;
  const label = typeof data?.label === 'string' ? data.label : '';
  if (/dual[\s-]?bus|zweipolig|plus\s*\/\s*minus|\+\s*\/\s*-/i.test(label)) return 'dual';
  if (/minus|negativ/i.test(label)) return 'negative';
  if (/plus|positiv/i.test(label)) return 'positive';
  return 'unknown';
}

/**
 * Abhängige Sicherungsfelder einer `busbar`-Sammelschiene, die nur bei
 * aktiven integrierten Sicherungen (`isBusbarFused(data) === true`) gültig sind.
 */
export const BUSBAR_FUSE_DEPENDENT_KEYS = [
  'fuseSlots',
  'branchFuseRating',
  'fuseType',
  'fuseMaxVoltageV',
  'fuseBreakingCapacity',
] as const;

export type BusbarFuseDependentKey = (typeof BUSBAR_FUSE_DEPENDENT_KEYS)[number];
export type BusbarFuseClearKey = 'fused' | BusbarFuseDependentKey;

/**
 * Hat eine Sammelschiene wirksame integrierte Sicherungen?
 *
 * Minus-Sammelschienen führen ausschließlich den Rückleiter und können
 * elektrisch keine integrierten Abgangssicherungen tragen — selbst dann nicht,
 * wenn ein Alt- oder geteilter Plan noch `fused: true` in `node.data` enthält.
 */
export function isBusbarFused(data: Record<string, unknown> | undefined): boolean {
  return data?.fused === true && busbarRoleOf(data) !== 'negative';
}

/**
 * Liefert alle Sicherungsschlüssel einer Sammelschiene, die nach einer Änderung
 * aus `nextData` entfernt werden müssen:
 * - Bei `busbarRoleOf(nextData) === 'negative'`: `fused` (sofern vorhanden) und
 *   alle vorhandenen abhängigen Sicherungsfelder.
 * - Bei `nextData.fused !== true`: alle vorhandenen abhängigen Sicherungsfelder.
 */
export function busbarFuseKeysToClear(nextData: Record<string, unknown> | undefined): BusbarFuseClearKey[] {
  if (!nextData) return [];
  const role = busbarRoleOf(nextData);
  if (role !== 'negative' && nextData.fused === true) return [];
  const keys: BusbarFuseClearKey[] = [];
  if (role === 'negative' && Object.prototype.hasOwnProperty.call(nextData, 'fused')) {
    keys.push('fused');
  }
  for (const key of BUSBAR_FUSE_DEPENDENT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(nextData, key)) {
      keys.push(key);
    }
  }
  return keys;
}

/**
 * Erlaubter DC-Pol eines einpoligen Bauteils (`'plus'` oder `'minus'`).
 *
 * `null` bedeutet: das Bauteil ist nicht auf einen einzelnen Pol beschränkt
 * (zweipoliges Bauteil wie Batterie/Verbraucher, nicht-polares Bauteil oder
 * eine noch untypisierte Alt-Sammelschiene mit `busbarRoleOf === 'unknown'`).
 */
export function allowedPoleForNode(
  nodeType: string | undefined,
  nodeData?: Record<string, unknown>
): 'plus' | 'minus' | null {
  if (nodeType === 'shunt' || nodeType === 'ground') return 'minus';
  if (nodeType === 'fuse' || nodeType === 'mainSwitch') return 'plus';
  if (nodeType === 'busbar') {
    const role = busbarRoleOf(nodeData);
    if (role === 'positive') return 'plus';
    if (role === 'negative') return 'minus';
  }
  return null;
}
