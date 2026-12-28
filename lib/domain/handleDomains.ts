/**
 * lib/domain/handleDomains.ts — EINE Domänen-Autorität für Handles (AUDIT ELE-007).
 *
 * Vorher beantworteten **zwei** Funktionen dieselbe Frage mit zwei Tabellen:
 *
 *   - `getHandleDomain` (Ziehen/`isValidConnection`) prüfte rollenblind:
 *     alles in `AC_HANDLES = ['plus','ac_out','L','ac','output','ac_in']`
 *     galt als 230 V — auch `ac_in`, obwohl das ein *Ziel*-Handle ist.
 *   - `getEdgeDomain` (Speichern/Sizing/Anzeige) prüfte rollenbewusst:
 *     `AC_SOURCE_HANDLES = ['plus','ac_out','L','ac','output']`,
 *     `AC_TARGET_HANDLES = ['ac_in']`.
 *
 * Damit war `getHandleDomain('inverter','ac_in','source') = AC_230V`, während
 * `getEdgeDomain('inverter', 'battery', 'ac_in', …) = DC_12V` ergab: beim
 * Ziehen galt eine Domäne, nach dem Speichern eine andere. Dazu kam eine
 * dritte Kopie der Zuordnung als statisches `domain`-Feld in
 * `components/registry/builtinComponents.ts`.
 *
 * Diese Datei ist die eine Quelle. `lib/electrical.ts` re-exportiert die
 * Funktionen unverändert (`getEdgeDomain`/`getHandleDomain`), die Registry
 * wird dagegen getestet (`lib/domain/handleDomains.test.ts` vergleicht jedes
 * deklarierte Handle der Bauteil-Registry gegen `handleDomain`) — eine
 * vierte Kopie kann so nicht mehr unbemerkt entstehen.
 *
 * Domänenlogik:
 *  - Solar-Knoten (`solar`, `roofSolar`) ⇒ 'Solar' (nicht hier, sondern in
 *    `getEdgeDomain`, weil es eine Kanten-, keine Handle-Eigenschaft ist).
 *  - `shorePower`/`consumer230v` ⇒ AC_230V an jedem Handle.
 *  - Wechselrichter: linke Seite (Ziel-Handles `plus`/`minus`) = 12-V-DC,
 *    rechte Seite (Quell-Handles `plus`/`ac_out`/`L`/`ac`/`output`) = 230 V,
 *    das Netz-Ziel `ac_in` = 230 V.
 *  - `acBatteryCharger` ist bewusst gemischt: nur das `plus`-**Ziel** ist
 *    Landstrom (AC), der Ladeausgang (`plus`/`minus` als Quelle) ist DC.
 *    Eine Pauschale entzog die DC-Ausgangsleitung der DC-Dimensionierung
 *    (AUDIT-AUTOWIRE Issue 4).
 */

export type HandleDomainValue = 'DC_12V' | 'AC_230V' | 'Solar';

export type HandleType = 'source' | 'target';

/** 230-V-Knoten: jedes Handle ist AC. */
export const AC_NODE_TYPES: readonly string[] = ['shorePower', 'consumer230v', 'transferSwitch'];

/** Netzvorrangschaltung (ATS): AC-Eingänge (Landstrom & Wechselrichter). */
export const TRANSFER_SWITCH_AC_TARGET_HANDLES: readonly string[] = ['ac_shore_in', 'ac_inv_in'];

/** Netzvorrangschaltung (ATS): gemeinsamer AC-Ausgang. */
export const TRANSFER_SWITCH_AC_SOURCE_HANDLES: readonly string[] = ['ac_out'];

/** Solar-Knoten: Domäne 'Solar' (eigene Kategorie, s. getEdgeDomain). */
export const SOLAR_NODE_TYPES: readonly string[] = ['solar', 'roofSolar'];

/** Wechselrichter-Quellhandles der 230-V-Seite. */
export const INVERTER_AC_SOURCE_HANDLES: readonly string[] = ['plus', 'ac_out', 'L', 'ac', 'output'];

/** Wechselrichter-Zielhandle der 230-V-Netzseite (Landstrom-Eingang). */
export const INVERTER_AC_TARGET_HANDLES: readonly string[] = ['ac_in'];

/** AC-Zielhandles des Mischdomänen-Ladegeräts (Landstrom; `plus` als Altplan-Alias). */
export const AC_BATTERY_CHARGER_AC_TARGET_HANDLES: readonly string[] = ['ac_in', 'plus'];

/** AC-Zielhandle eines Werks-Elektroblocks (230-V-Landstromeingang). */
export const ELECTROBLOCK_AC_TARGET_HANDLES: readonly string[] = ['ac_in'];

/** Powerstation-Zielhandles: Solar (PV), DC-Ladeeingang und 230-V-Landstrom. */
export const POWERSTATION_SOLAR_TARGET_HANDLES: readonly string[] = ['pv_plus', 'pv_minus'];
export const POWERSTATION_DC_TARGET_HANDLES: readonly string[] = ['dc_in_plus', 'dc_in_minus'];
export const POWERSTATION_AC_TARGET_HANDLES: readonly string[] = ['ac_in'];

/** Powerstation-Quellhandles: geregelter 12-V-DC-Ausgang und 230-V-AC-Ausgang. */
export const POWERSTATION_DC_SOURCE_HANDLES: readonly string[] = ['dc_out_plus', 'dc_out_minus'];
export const POWERSTATION_AC_SOURCE_HANDLES: readonly string[] = ['ac_out'];

const isIn = (list: readonly string[], value: string | null | undefined): boolean =>
  typeof value === 'string' && list.includes(value);

/**
 * Domäne **eines Handles** einer Komponente — die Funktion, die beim Ziehen
 * (`isValidConnection`) und beim Anlegen der Kante gelten muss.
 *
 * Unbekannte Knoten/Handles sind DC_12V (konservativ: DC-Regeln sind die
 * strengeren, was Querschnitt und Sicherung angeht). Ob ein unbekannter Typ
 * überhaupt verbindbar ist, entscheidet davon getrennt
 * `lib/domain/connectionPolicy.ts` (Deny-by-default, AUDIT V1).
 */
export function handleDomain(
  nodeType: string | undefined,
  handleId: string | null | undefined,
  handleType: HandleType | undefined
): HandleDomainValue {
  if (!nodeType) return 'DC_12V';
  // AUDIT N2: Solar-Knoten sind 'Solar' — auf Handle-Ebene, nicht erst auf
  // Kanten-Ebene. Vorher kannte diese Funktion nur AC/DC und antwortete für
  // ein Panel `DC_12V`, während `getEdgeDomain` dieselbe Kante als 'Solar'
  // einstufte: Beim Ziehen galt eine Grundlage, nach dem Speichern eine
  // andere (gemessen: `solar/plus/source → handle=DC_12V, edge=Solar`).
  // Genau an dieser Naht wird live validiert und beim Speichern dimensioniert
  // (`voltageDrop.ts` → `solarDropBasisVoltageOf`, MPP-Bemessungsspannung).
  if (SOLAR_NODE_TYPES.includes(nodeType)) return 'Solar';
  if (AC_NODE_TYPES.includes(nodeType)) return 'AC_230V';

  if (nodeType === 'mpptController') {
    // PV-Eingänge (links/target) sind Solar; Batterie-Ausgänge (rechts/source) sind DC_12V.
    return handleType === 'target' ? 'Solar' : 'DC_12V';
  }

  if (nodeType === 'acBatteryCharger') {
    // Nur die Landstrom-Zuführung ist AC; alles andere (Ladeausgang) ist DC.
    return handleType === 'target' && isIn(AC_BATTERY_CHARGER_AC_TARGET_HANDLES, handleId)
      ? 'AC_230V'
      : 'DC_12V';
  }

  if (nodeType === 'electroblock') {
    // Werks-Elektroblock (EBL): nur der 230-V-Landstromeingang (`ac_in`) ist AC;
    // alle DC-Klemmen (`plus`/`minus`) sind 12 V DC.
    return handleType === 'target' && isIn(ELECTROBLOCK_AC_TARGET_HANDLES, handleId) ? 'AC_230V' : 'DC_12V';
  }

  if (nodeType === 'inverter') {
    if (handleType === 'target') {
      return isIn(INVERTER_AC_TARGET_HANDLES, handleId) ? 'AC_230V' : 'DC_12V';
    }
    return isIn(INVERTER_AC_SOURCE_HANDLES, handleId) ? 'AC_230V' : 'DC_12V';
  }

  if (nodeType === 'powerstation') {
    if (handleType === 'target') {
      if (isIn(POWERSTATION_SOLAR_TARGET_HANDLES, handleId)) return 'Solar';
      if (isIn(POWERSTATION_AC_TARGET_HANDLES, handleId)) return 'AC_230V';
      return 'DC_12V';
    }
    if (isIn(POWERSTATION_AC_SOURCE_HANDLES, handleId)) return 'AC_230V';
    return 'DC_12V';
  }

  return 'DC_12V';
}

/**
 * Domäne **einer Kante** aus beiden Endpunkten — dieselbe Tabelle, nur
 * richtungsbewusst auf Quell- und Zielseite angewandt.
 *
 * Vorrangfolge Solar → AC → DC, identisch zu `getEdgeDomain` in
 * lib/electrical.ts (das seit AUDIT N2 nur noch delegiert): Panel-Zuleitungen
 * führen MPP-Strom und sind weder 12-V- noch 230-V-Kreise.
 */
export function edgeDomainOf(
  sourceNodeType: string | undefined,
  targetNodeType: string | undefined,
  sourceHandle: string | null | undefined,
  targetHandle: string | null | undefined
): HandleDomainValue {
  const sourceDomain = handleDomain(sourceNodeType, sourceHandle, 'source');
  const targetDomain = handleDomain(targetNodeType, targetHandle, 'target');
  if (sourceDomain === 'Solar' || targetDomain === 'Solar') return 'Solar';
  if (sourceDomain === 'AC_230V' || targetDomain === 'AC_230V') return 'AC_230V';
  return 'DC_12V';
}
