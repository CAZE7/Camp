/**
 * lib/solar.ts — PV-spezifisches Auslegungsmodell (AUDIT ELE-007).
 *
 * Vorher war im gesamten Solar-Pfad nur eine Imp-Näherung (watts / 18 V)
 * modelliert. Isc, kalte Leerlaufspannung (Voc), das Voc-Fenster des
 * Ladereglers und der Stringschutz fehlten komplett — obwohl das
 * ExpertPanel selbst davor warnt („MPPT muss Voc verkraften").
 *
 * Quellenlage (ehrlich, Stand 2026-09-07):
 * - Sicherungsfaktor 1,56 × Isc: NEC 690.8(A)(1) (max. Stromkreisstrom
 *   1,25 × Isc) × NEC 690.9(B)(1) (OCPD ≥ 125 % davon) = 1,5625 × Isc.
 *   VERIFIED über Mersen Tech-Topic „Sizing Fuses for Photovoltaic Systems
 *   per the NEC". Das ist die US-Regel (NEC) — als Modellannahme gewählt,
 *   weil sie am unteren Rand aller recherchierten Bereiche liegt (kleinste
 *   zulässige Sicherung, kein unnötiges Überdimensionieren).
 * - IEC 62548 (PV-Array-Auslegung): String-Sicherung im Bereich ca.
 *   1,25–2,4 × Isc (Entwurfsstand laut Fachartikel „Short circuit
 *   protection in PV systems", Ausgabe 2/2012) — UNVERIFIED im
 *   Klauselwortlaut, aber vereinbar mit dem 1,56-Mindestfaktor. Bei
 *   ≤ 2 parallelen Strings ist kein Stringschutz erforderlich
 *   (IEC-62548-Kontext) — der Planer modelliert Stringanzahlen nicht
 *   explizit und fordert daher konservativ immer die 1,56×Isc-Fläche.
 * - Stringkabel-Thermik ≥ 1,25 × Isc (IEC-62548-Kontext, Sekundärquelle):
 *   als Dimensionierungsstrom übernommen (SOLAR_CABLE_ISC_FACTOR).
 * - Temperaturkoeffizient der Leerlaufspannung (c-Si, datenblatttypisch):
 *   −0,25 bis −0,35 %/K. Modelldefault ist der schlechteste typische Wert
 *   −0,35 %/K (konservativ: höchste Kalt-Voc).
 * - Auslegungstemperatur −20 °C: MODELANNAHME für ein Fahrzeug in
 *   mitteleuropäischem Winterbetrieb (keine normative Verankerung im
 *   Fahrzeugkontext recherchiert); pro Panel über data.tempCoefficient
 *   überschreibbar.
 *
 * Alles hier ist reine Domänenlogik ohne React/Store-Abhängigkeit.
 */

import type { Node, Edge } from './domain/graph';
import { handleDomain } from './domain/handleDomains';
import { amps, quantityOr, volts, watts, type Amps, type Volts, type Watts } from './units';
import { VDE_SOLAR_VMP_VOLTAGE } from './vde-standards';

/**
 * Faktor Isc/Imp, wenn kein Datenblatt-Isc vorliegt.
 * Typische c-Si-Module liegen bei 1,03–1,25 × Imp; 1,25 deckt die Spanne
 * ab — fehlende Datenblattwerte dürfen nie zu NIEDRIG dimensionieren.
 */
export const SOLAR_ISC_IMPFALLBACK_FACTOR = 1.25;

/** Thermischer Dimensionierungsstrom Stringkabel = 1,25 × Isc (IEC-62548-Kontext). */
export const SOLAR_CABLE_ISC_FACTOR = 1.25;

/** Mindest-Sicherung Solar-Zuleitung = 1,5625 × Isc (NEC 690.8 × 690.9). */
export const SOLAR_FUSE_ISC_FACTOR = 1.5625;

/** Default Temperaturkoeffizient Voc: −0,35 %/K (schlechtester typischer c-Si-Wert). */
export const SOLAR_VOC_TEMP_COEFF_PER_KELVIN = -0.0035;

/** Auslegungs-Mindesttemperatur (Modellannahme Fahrzeug/Winter, s. Dateikopf). */
export const SOLAR_DESIGN_MIN_TEMPERATURE_C = -20;

/** STC-Referenztemperatur der Datenblattwerte. */
export const SOLAR_STC_TEMPERATURE_C = 25;

/** Standard-Spannungsabstand über Vbat zum MPPT-Ladestart (Victron: Vpv ≥ Vbat + 5 V). */
export const SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET: Volts = volts(5);

/** Relativer Vmp-Toleranzwert für parallele Strings am selben MPPT (5 %, mind. 1 V). */
export const SOLAR_PARALLEL_VMP_MISMATCH_RATIO = 0.05;

/**
 * Zulässige relative Abweichung zwischen eingetragener Nennleistung (`watts`)
 * und dem Produkt aus Arbeitsspannung und Betriebsstrom (`vmp × amps`), um
 * normale Datenblatt-Rundungen (z. B. 175 W vs. 19,4 V × 9,03 A) zuzulassen.
 */
export const SOLAR_POWER_MISMATCH_TOLERANCE_RATIO = 0.1;

const isSolarType = (type: string | undefined): boolean => type === 'solar' || type === 'roofSolar';

const isMpptOrChargerType = (type: string | undefined): boolean =>
  type === 'mpptController' || type === 'powerstation' || type === 'charger';

const isBusbarType = (type: string | undefined): boolean => type === 'busbar' || type === 'fusedBusbar';

export const isPvPassthroughType = (type: string | undefined): boolean =>
  isSolarType(type) || type === 'fuse' || type === 'conduit' || isBusbarType(type);

const dataOf = (node: Node | undefined): Record<string, unknown> | undefined => node?.data;

/** Alle Solar-Panels (solar/roofSolar) eines Plans. */
export function solarPanelsOf(nodes: readonly Node[]): Node[] {
  return nodes.filter((n) => isSolarType(n.type));
}

/** Panel-Nennleistung in W (ungültige Angaben → 0 W). */
export function solarWattsOf(node: Node | undefined): Watts {
  return quantityOr(dataOf(node)?.watts, watts, watts(0));
}

const solarVmpFromData = (data: Record<string, unknown> | undefined): Volts => {
  const vmp = quantityOr(data?.vmp, volts, volts(0));
  if (vmp > 0) return vmp;
  const voltage = quantityOr(data?.voltage, volts, volts(0));
  if (voltage > 0) return voltage;
  return VDE_SOLAR_VMP_VOLTAGE;
};

/**
 * MPP-Betriebsspannung Vmp eines Panels:
 * Datenblatt `vmp` > Legacy `voltage` > `VDE_SOLAR_VMP_VOLTAGE` (18 V).
 */
export function solarVmpOf(node: Node | undefined): Volts {
  return solarVmpFromData(dataOf(node));
}

/** Editierbare elektrische Solarmodul-Felder, die über P = U × I gekoppelt sind. */
export type SolarEditableElectricField = 'watts' | 'vmp' | 'amps';

/** Synchronisierter Patch für Solarmodul-Daten (`watts`, `vmp`, `amps`, Legacy-`voltage`). */
export type SolarElectricPatch = {
  watts?: number;
  vmp?: number;
  voltage?: undefined;
  amps?: number;
};

/**
 * Erzeugt einen konsistenten Daten-Patch beim Bearbeiten von Leistung (`watts`),
 * Arbeitsspannung (`vmp`) oder Strom (`amps`) eines Solarmoduls:
 * - `watts` geändert → `vmp` bleibt unverändert, `amps = round(watts / vmp, 0,1 A)`
 * - `vmp` geändert → Legacy-`voltage` wird geleert; bei explizitem `amps > 0`
 *   wird `watts = round(vmp × amps)` auf ganze Watt nachgeführt
 * - `amps` geändert → `watts = round(vmp × amps)` auf ganze Watt nachgeführt
 */
export function buildSolarElectricPatch(
  currentData: Record<string, unknown> | undefined,
  field: SolarEditableElectricField,
  value: number
): SolarElectricPatch {
  if (!Number.isFinite(value) || value <= 0) {
    return field === 'vmp' ? { vmp: value, voltage: undefined } : { [field]: value };
  }

  if (field === 'watts') {
    const activeVmp = Number(solarVmpFromData(currentData));
    const derivedAmps = Math.round((value / activeVmp) * 10) / 10;
    return { watts: value, amps: derivedAmps };
  }

  if (field === 'vmp') {
    const activeAmps = Number(quantityOr(currentData?.amps, amps, amps(0)));
    if (activeAmps > 0) {
      return { vmp: value, voltage: undefined, watts: Math.round(value * activeAmps) };
    }
    return { vmp: value, voltage: undefined };
  }

  const activeVmp = Number(solarVmpFromData(currentData));
  return { amps: value, watts: Math.round(activeVmp * value) };
}

/**
 * Betriebsstrom Imp eines Panels für NsMp-Topologie und Dashboard:
 * Datenblatt `amps` wenn > 0, sonst `watts / solarVmpOf(panel)`.
 */
export function solarOperatingImpOf(node: Node | undefined): Amps {
  const explicit = quantityOr(dataOf(node)?.amps, amps, amps(0));
  if (explicit > 0) return explicit;
  const vmp = solarVmpOf(node);
  return vmp > 0 ? amps(solarWattsOf(node) / vmp) : amps(0);
}

/**
 * Imp-Näherung / Betriebsstrom eines Panels:
 * Delegiert an `solarOperatingImpOf` (Datenblatt `amps` > `watts / solarVmpOf(node)`),
 * sodass 36-V- und Hochvolt-Module nicht pauschal durch 18 V geteilt werden.
 * Ohne `vmp`/`voltage`/`amps` bleibt der Fallback `VDE_SOLAR_VMP_VOLTAGE` (18 V).
 */
export function solarImpOf(node: Node | undefined): Amps {
  return solarOperatingImpOf(node);
}

/**
 * Isc: Datenblattwert (solar.data.isc) wenn vorhanden, > 0 und physikalisch
 * plausibel (Isc ≥ Imp), sonst konservative Schätzung 1,25 × Imp (Begründung s. Konstante).
 */
export function solarIscOf(node: Node | undefined): Amps {
  const imp = solarImpOf(node);
  const isc = quantityOr(dataOf(node)?.isc, amps, amps(0));
  return isc > 0 && isc >= imp ? isc : amps(imp * SOLAR_ISC_IMPFALLBACK_FACTOR);
}

/**
 * Prüft, ob ein Solarmodul einen gespeicherten positiven Kurzschlussstrom (Isc)
 * unterhalb seines Betriebsstroms (Imp) trägt — physikalisch unmöglich
 * (z. B. veralteter Datenblattwert nach einer Leistungsänderung).
 */
export function hasImplausibleSolarIsc(node: Node | undefined): boolean {
  const isc = quantityOr(dataOf(node)?.isc, amps, amps(0));
  if (isc <= 0) return false;
  const imp = solarImpOf(node);
  return imp > 0 && isc < imp;
}

/** Detailbefund bei Widerspruch zwischen eingetragener Leistung und Vmp × Imp. */
export interface SolarPowerMismatch {
  declaredWatts: Watts;
  impliedWatts: Watts;
  vmp: Volts;
  amps: Amps;
  relativeDiff: number;
}

/**
 * Prüft, ob die explizit gespeicherte Modulleistung (`watts`) um mehr als
 * `SOLAR_POWER_MISMATCH_TOLERANCE_RATIO` vom Produkt aus Arbeitsspannung (`vmp`)
 * und explizitem Betriebsstrom (`amps`) abweicht.
 *
 * Module ohne explizite `watts` oder ohne explizite `amps` (z. B. `roofSolar`)
 * lösen keinen Befund aus, da der fehlende Wert konsistent abgeleitet wird.
 */
export function solarPowerMismatchOf(node: Node | undefined): SolarPowerMismatch | null {
  const declaredWatts = solarWattsOf(node);
  if (declaredWatts <= 0) return null;
  const explicitAmps = quantityOr(dataOf(node)?.amps, amps, amps(0));
  if (explicitAmps <= 0) return null;
  const vmp = solarVmpOf(node);
  const impliedWatts = watts(Number(vmp) * Number(explicitAmps));
  const reference = Math.max(Number(declaredWatts), Number(impliedWatts));
  if (reference <= 0) return null;
  const relativeDiff = Math.abs(Number(declaredWatts) - Number(impliedWatts)) / reference;
  if (relativeDiff <= SOLAR_POWER_MISMATCH_TOLERANCE_RATIO) return null;
  return {
    declaredWatts,
    impliedWatts,
    vmp,
    amps: explicitAmps,
    relativeDiff,
  };
}

/** Boolesche Kurzform zu `solarPowerMismatchOf`. */
export function hasSolarPowerMismatch(node: Node | undefined): boolean {
  return solarPowerMismatchOf(node) !== null;
}

/** Thermischer Dimensionierungsstrom der Panel-Zuleitung (≥ 1,25 × Isc). */
export function solarDesignCurrentOf(node: Node | undefined): Amps {
  return amps(Math.max(solarImpOf(node), solarIscOf(node) * SOLAR_CABLE_ISC_FACTOR));
}

/** Mindest-Sicherungsstrom der Panel-Zuleitung (1,5625 × Isc, NEC-Regel). */
export function solarFuseFloorOf(node: Node | undefined): Amps {
  return amps(solarIscOf(node) * SOLAR_FUSE_ISC_FACTOR);
}

/**
 * Grenze, ab der ein gespeicherter Temperaturkoeffizient als PROZENTANGABE
 * (%/K) und nicht als Bruch (1/K) gelesen wird.
 *
 * Physikalisch gibt es keine Überschneidung: c-Si-Module liegen bei
 * −0,20…−0,50 %/K, also −0,0020…−0,0050 als Bruch. Die Größenordnungen
 * unterscheiden sich um Faktor 100 — ein Schwellwert dazwischen ist damit
 * keine Raterei, sondern eine trennende Messgröße.
 */
export const SOLAR_TEMP_COEFF_PERCENT_THRESHOLD = 0.05;

/**
 * Temperaturkoeffizient Voc als BRUCH pro Kelvin — die einzige Lesestelle
 * dieses Datenfelds (AUDIT S1).
 *
 * Das Feld war doppeldeutig: Die UI beschriftete es mit „%/K" und schrieb
 * `−Math.abs(val)`, also **−0,35**; das Modell rechnete mit einem Bruch
 * (Default **−0,0035**). Beides stand im selben Feld. Gemessene Folge für ein
 * 22-V-Panel bei −20 °C: 25,47 V mit dem Default, **368,5 V** mit dem
 * UI-Wert — Faktor 14,5 auf eine Sicherheitsprüfung (Voc-Fenster des
 * Ladereglers). Die Anzeige behauptete „%/K", der Code rechnete „1/K".
 *
 * Hier wird normalisiert, und zwar an der Lesegrenze statt per Migration:
 *  - |TK| ≥ 0,05 ⇒ Prozentangabe ⇒ /100 (Altpläne und UI-Schreibweise),
 *  - |TK| < 0,05  ⇒ bereits ein Bruch (Datenblatt-Schreibweise des Modells),
 *  - fehlend/positiv/unsinnig ⇒ dokumentierter Default.
 * Der Schwellwert ist begründet (s. Konstante), nicht geraten.
 */
export function solarTempCoefficientPerKelvin(raw: unknown): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : Number.NaN;
  // Positiv oder unlesbar: ein positiver TK würde bedeuten, Voc STEIGE in der
  // Kälte — physikalisch falsch für c-Si. Default statt stiller Übernahme.
  if (Number.isNaN(value) || value >= 0) return SOLAR_VOC_TEMP_COEFF_PER_KELVIN;
  return value <= -SOLAR_TEMP_COEFF_PERCENT_THRESHOLD ? value / 100 : value;
}

/**
 * Kalte Leerlaufspannung EINES Panels:
 *   Voc(T_min) = Voc_STC · (1 + |TK| · (STC − T_min))
 * Liefert null, wenn kein Datenblatt-Voc (node.data.voc > 0) vorliegt —
 * raten (z. B. aus Vmp hochrechnen) wäre unehrlich; die Validierung
 * fordert stattdessen den Datenblattwert an.
 *
 * null auch dann, wenn der Temperaturfaktor nicht positiv ist (AUDIT S1):
 * Bei Zelltemperaturen über STC wird der Faktor kleiner als 1, und mit einem
 * unsinnigen Koeffizienten oder einer Auslegungstemperatur weit über 25 °C
 * (z. B. +60 °C NOCT-Fall) kippt er ins Negative. `volts()` wirft dort
 * RangeError — in der Live-Validierung ein uncaught Exception, der das Panel
 * beim Tippen einer Zahl abraumen ließ. Ehrliche Antwort ist „nicht
 * bewertbar" (null), dieselbe wie bei fehlendem Datenblatt-Voc.
 */
export function solarColdVocOf(
  node: Node | undefined,
  minTempC: number = SOLAR_DESIGN_MIN_TEMPERATURE_C
): Volts | null {
  const data = dataOf(node);
  const voc = quantityOr(data?.voc, volts, volts(0));
  if (voc <= 0) return null;
  const coeff = solarTempCoefficientPerKelvin(data?.tempCoefficient);
  const factor = 1 + Math.abs(coeff) * (SOLAR_STC_TEMPERATURE_C - minTempC);
  if (!(factor > 0)) return null; // auch NaN: `!(NaN > 0)` ist true
  return volts(voc * factor);
}

/** Solar↔Solar-Kante ohne eindeutige Polaritäts-Handles (plus/minus). */
export interface SolarAmbiguousEdge {
  edgeId: string;
  sourceId: string;
  targetId: string;
  sourceHandle: string | null;
  targetHandle: string | null;
}

/** Aufgelöster Serien-String (Ns Panels in Reihe). */
export interface SolarStringTopology {
  id: string;
  panels: Node[];
  /** Anzahl seriell verschalteter Module (Ns). */
  seriesCount: number;
  /** Betriebsspannung des Strings (Σ Vmp). */
  vmp: Volts;
  /** MPP-Strom des Strings (Minimum der Panel-Imp im Serienstrang). */
  imp: Amps;
  /** Kurzschlussstrom des Strings (konservatives Maximum der Panel-Isc im Strang). */
  isc: Amps;
  /** Nennleistung des Strings (Σ W). */
  watts: Watts;
  /** Kalte Leerlaufspannung des Strings bei T_min (Σ Voc_kalt). */
  coldVoc: Volts;
  missingVoc: boolean;
  uncomputableVoc: boolean;
}

/** Aufgelöste NsMp-Topologie für einen konkreten MPPT-/Solar-Laderegler. */
export interface MpptSolarArrayTopology {
  controllerId: string;
  strings: SolarStringTopology[];
  /** Anzahl paralleler Strings (Mp). */
  parallelCount: number;
  /** Serienlängen je parallelem String (z. B. [2, 2] für 2s2p). */
  seriesCounts: number[];
  /** Lesbare Notation (z. B. '2s2p', '2s+1s', '0s0p'). */
  notation: string;
  /** Maximale Kalt-Voc über alle parallelen Strings dieses Reglers. */
  maxColdVoc: Volts;
  /** Wirksame Betriebsspannung am MPPT-Eingang (min String-Vmp bei Parallelschaltung). */
  operatingVmp: Volts;
  /** Höchste String-Vmp dieses Reglers. */
  maxVmp: Volts;
  /** Kombinierter MPP-Strom aller parallelen Strings (Σ String-Imp). */
  combinedImp: Amps;
  /** Kombinierter Kurzschlussstrom aller parallelen Strings (Σ String-Isc). */
  combinedIsc: Amps;
  /** Angeschlossene Solar-Gesamtleistung dieses Reglers (Σ String-W). */
  totalWatts: Watts;
  missingVoc: boolean;
  uncomputableVoc: boolean;
  ambiguousEdges: SolarAmbiguousEdge[];
  /** True wenn ≥ 2 parallele Strings ungleiche Serienlängen oder Spannungen haben. */
  hasParallelMismatch: boolean;
}

/** Vollständige polaritätsbewusste NsMp-Topologie eines Plans. */
export interface SolarArrayTopology {
  strings: SolarStringTopology[];
  stringByPanelId: ReadonlyMap<string, SolarStringTopology>;
  byMpptId: ReadonlyMap<string, MpptSolarArrayTopology>;
  ambiguousEdges: SolarAmbiguousEdge[];
  parallelCount: number;
  arrayVmp: Volts;
  arrayImp: Amps;
  arrayIsc: Amps;
  maxColdVoc: Volts;
  totalWatts: Watts;
  missingVoc: boolean;
  uncomputableVoc: boolean;
}

function handlePolarityOf(handleId: string | null | undefined): 'plus' | 'minus' | null {
  if (typeof handleId !== 'string' || handleId.trim() === '') return null;
  const lower = handleId.toLowerCase();
  if (lower === 'plus' || lower.includes('plus')) return 'plus';
  if (lower === 'minus' || lower.includes('minus')) return 'minus';
  return null;
}

function formatTopologyNotation(seriesCounts: readonly number[]): string {
  if (seriesCounts.length === 0) return '0s0p';
  const first = seriesCounts[0]!;
  if (seriesCounts.every((n) => n === first)) {
    return `${first}s${seriesCounts.length}p`;
  }
  return seriesCounts.map((n) => `${n}s`).join('+');
}

function buildSolarStrings(
  panels: readonly Node[],
  edges: readonly Edge[],
  minTempC?: number
): { strings: SolarStringTopology[]; ambiguousEdges: SolarAmbiguousEdge[] } {
  const byId = new Map(panels.map((p) => [p.id, p]));
  const seriesAdj = new Map<string, string[]>();
  for (const p of panels) seriesAdj.set(p.id, []);

  const ambiguousEdges: SolarAmbiguousEdge[] = [];
  const seenAmbiguous = new Set<string>();

  for (const edge of edges) {
    const s = byId.get(edge.source);
    const t = byId.get(edge.target);
    if (!s || !t || s.id === t.id) continue;

    const pS = handlePolarityOf(edge.sourceHandle);
    const pT = handlePolarityOf(edge.targetHandle);

    if (pS === null || pT === null) {
      // Regel M: fehlende Polaritäts-Handles explizit melden statt still zu raten.
      // Für die Kalt-Voc-Sicherheit konservativ als Serie gewertet (höhere Voc).
      if (!seenAmbiguous.has(edge.id)) {
        seenAmbiguous.add(edge.id);
        ambiguousEdges.push({
          edgeId: edge.id,
          sourceId: edge.source,
          targetId: edge.target,
          sourceHandle: edge.sourceHandle ?? null,
          targetHandle: edge.targetHandle ?? null,
        });
      }
      seriesAdj.get(s.id)!.push(t.id);
      seriesAdj.get(t.id)!.push(s.id);
      continue;
    }

    if (pS !== pT) {
      // plus ↔ minus ⇒ Reihenschaltung (Serie)
      seriesAdj.get(s.id)!.push(t.id);
      seriesAdj.get(t.id)!.push(s.id);
    }
    // plus ↔ plus oder minus ↔ minus ⇒ Parallelschaltung (Strings bleiben getrennt)
  }

  const visited = new Set<string>();
  const strings: SolarStringTopology[] = [];
  const sortedPanels = [...panels].sort((a, b) => a.id.localeCompare(b.id));

  for (const p of sortedPanels) {
    if (visited.has(p.id)) continue;
    const chain: Node[] = [];
    const queue = [p.id];
    visited.add(p.id);
    while (queue.length > 0) {
      const id = queue.shift()!;
      chain.push(byId.get(id)!);
      const neighbors = [...(seriesAdj.get(id) ?? [])].sort((a, b) => a.localeCompare(b));
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    chain.sort((a, b) => a.id.localeCompare(b.id));

    let vmpSum = 0;
    let minImp = Infinity;
    let maxIsc = 0;
    let wattsSum = 0;
    let coldVocSum = 0;
    let missingVoc = false;
    let uncomputableVoc = false;

    for (const panel of chain) {
      const panelVmp = solarVmpOf(panel);
      const panelImp = solarOperatingImpOf(panel);
      const panelIsc = solarIscOf(panel);
      const explicitWatts = solarWattsOf(panel);
      const panelWatts = explicitWatts > 0 ? explicitWatts : watts(panelVmp * panelImp);

      vmpSum += panelVmp;
      if (panelImp < minImp) minImp = panelImp;
      if (panelIsc > maxIsc) maxIsc = panelIsc;
      wattsSum += panelWatts;

      const coldVoc = solarColdVocOf(panel, minTempC);
      if (coldVoc === null) {
        if (solarHasDatasheetVoc(panel)) uncomputableVoc = true;
        else missingVoc = true;
      } else {
        coldVocSum += coldVoc;
      }
    }

    strings.push({
      id: chain.map((n) => n.id).join('+'),
      panels: chain,
      seriesCount: chain.length,
      vmp: volts(vmpSum),
      imp: amps(minImp === Infinity ? 0 : minImp),
      isc: amps(maxIsc),
      watts: watts(wattsSum),
      coldVoc: volts(coldVocSum),
      missingVoc,
      uncomputableVoc,
    });
  }

  return { strings, ambiguousEdges };
}

function pvSideReachablePanelIds(
  controllerId: string,
  nodeById: ReadonlyMap<string, Node>,
  edges: readonly Edge[]
): Set<string> {
  const controllerNode = nodeById.get(controllerId);
  const enforceControllerSolarDomain =
    controllerNode?.type === 'mpptController' || controllerNode?.type === 'powerstation';

  const adj = new Map<string, Array<{ other: string; edge: Edge }>>();
  for (const edge of edges) {
    const s = adj.get(edge.source);
    if (s) s.push({ other: edge.target, edge });
    else adj.set(edge.source, [{ other: edge.target, edge }]);
    const t = adj.get(edge.target);
    if (t) t.push({ other: edge.source, edge });
    else adj.set(edge.target, [{ other: edge.source, edge }]);
  }

  const visited = new Set<string>([controllerId]);
  const panelIds = new Set<string>();
  const queue = [controllerId];

  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const { other: next, edge } of adj.get(id) ?? []) {
      if (visited.has(next)) continue;
      const nextNode = nodeById.get(next);
      if (!nextNode) continue;
      if (isSolarType(nextNode.type)) {
        visited.add(next);
        panelIds.add(next);
        queue.push(next);
      } else if (isPvPassthroughType(nextNode.type)) {
        if (id === controllerId && enforceControllerSolarDomain && isBusbarType(nextNode.type)) {
          const isSource = edge.source === controllerId;
          const controllerHandle = isSource ? edge.sourceHandle : edge.targetHandle;
          const controllerHandleType = isSource ? 'source' : 'target';
          if (handleDomain(controllerNode.type, controllerHandle, controllerHandleType) !== 'Solar') {
            continue;
          }
        }
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return panelIds;
}

function hasParallelStringMismatch(strings: readonly SolarStringTopology[]): boolean {
  if (strings.length <= 1) return false;
  const firstCount = strings[0]!.seriesCount;
  if (strings.some((s) => s.seriesCount !== firstCount)) return true;
  let minVmp = Infinity;
  let maxVmp = 0;
  for (const s of strings) {
    if (s.vmp < minVmp) minVmp = s.vmp;
    if (s.vmp > maxVmp) maxVmp = s.vmp;
  }
  const tolerance = Math.max(1, maxVmp * SOLAR_PARALLEL_VMP_MISMATCH_RATIO);
  return maxVmp - minVmp > tolerance;
}

/**
 * Polaritätsbewusster NsMp-Topologie-Solver (reine Domänenlogik ohne React/Store).
 *
 * Trennt serielle Kanten (`plus`↔`minus`) von parallelen Zweigen
 * (`plus`↔`plus`, `minus`↔`minus` oder mehrere Strings am selben MPPT) und
 * berechnet je String sowie je MPPT-Laderegler `Ns`, `Mp`, Kalt-`Voc`,
 * Betriebs-`Vmp`, kombinierten `Isc` und parallele Mismatches.
 */
export function solarArrayTopologyOf(
  nodes: readonly Node[],
  edges: readonly Edge[],
  minTempC?: number
): SolarArrayTopology {
  const panels = solarPanelsOf(nodes);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const { strings, ambiguousEdges } = buildSolarStrings(panels, edges, minTempC);

  const stringByPanelId = new Map<string, SolarStringTopology>();
  for (const s of strings) {
    for (const p of s.panels) {
      stringByPanelId.set(p.id, s);
    }
  }

  const byMpptId = new Map<string, MpptSolarArrayTopology>();
  for (const node of nodes) {
    if (!isMpptOrChargerType(node.type)) continue;
    const reachableIds = pvSideReachablePanelIds(node.id, nodeById, edges);
    const connectedStrings = strings.filter((s) => s.panels.some((p) => reachableIds.has(p.id)));
    const connectedPanelIds = new Set<string>();
    for (const s of connectedStrings) {
      for (const p of s.panels) connectedPanelIds.add(p.id);
    }
    const mpptAmbiguous = ambiguousEdges.filter(
      (a) => connectedPanelIds.has(a.sourceId) && connectedPanelIds.has(a.targetId)
    );
    const seriesCounts = connectedStrings.map((s) => s.seriesCount);
    const maxColdVoc =
      connectedStrings.length > 0 ? volts(Math.max(...connectedStrings.map((s) => s.coldVoc))) : volts(0);
    const operatingVmp =
      connectedStrings.length > 0 ? volts(Math.min(...connectedStrings.map((s) => s.vmp))) : volts(0);
    const maxVmp =
      connectedStrings.length > 0 ? volts(Math.max(...connectedStrings.map((s) => s.vmp))) : volts(0);
    const combinedImp = amps(connectedStrings.reduce((sum, s) => sum + s.imp, 0));
    const combinedIsc = amps(connectedStrings.reduce((sum, s) => sum + s.isc, 0));
    const totalWatts = watts(connectedStrings.reduce((sum, s) => sum + s.watts, 0));

    byMpptId.set(node.id, {
      controllerId: node.id,
      strings: connectedStrings,
      parallelCount: connectedStrings.length,
      seriesCounts,
      notation: formatTopologyNotation(seriesCounts),
      maxColdVoc,
      operatingVmp,
      maxVmp,
      combinedImp,
      combinedIsc,
      totalWatts,
      missingVoc: connectedStrings.some((s) => s.missingVoc),
      uncomputableVoc: connectedStrings.some((s) => s.uncomputableVoc),
      ambiguousEdges: mpptAmbiguous,
      hasParallelMismatch: hasParallelStringMismatch(connectedStrings),
    });
  }

  const arrayVmp = strings.length > 0 ? volts(Math.max(...strings.map((s) => s.vmp))) : volts(0);
  const arrayImp = amps(strings.reduce((sum, s) => sum + s.imp, 0));
  const arrayIsc = amps(strings.reduce((sum, s) => sum + s.isc, 0));
  const maxColdVoc = strings.length > 0 ? volts(Math.max(...strings.map((s) => s.coldVoc))) : volts(0);
  const totalWatts = watts(strings.reduce((sum, s) => sum + s.watts, 0));

  return {
    strings,
    stringByPanelId,
    byMpptId,
    ambiguousEdges,
    parallelCount: strings.length,
    arrayVmp,
    arrayImp,
    arrayIsc,
    maxColdVoc,
    totalWatts,
    missingVoc: strings.some((s) => s.missingVoc),
    uncomputableVoc: strings.some((s) => s.uncomputableVoc),
  };
}

/**
 * Series-Strings erkennen: polaritätsbewusste Verbundkomponenten über
 * serielle Solar↔Solar-Kanten (`plus`↔`minus`). Parallele Kanten
 * (`plus`↔`plus`, `minus`↔`minus`) halten Strings getrennt.
 */
export function solarStringsOf(nodes: readonly Node[], edges: readonly Edge[]): Node[][] {
  return solarArrayTopologyOf(nodes, edges).strings.map((s) => s.panels);
}

/** Liegt ein Datenblatt-Voc vor? Trennt „Wert fehlt" von „Wert nicht auswertbar". */
export function solarHasDatasheetVoc(node: Node | undefined): boolean {
  return quantityOr(dataOf(node)?.voc, volts, volts(0)) > 0;
}

/**
 * Maximale KALT-Voc je String: Summe der Kalt-Voc der Panels im String.
 * Delegiert an `solarArrayTopologyOf` (polaritätsbewusst).
 */
export function stringColdVocOf(
  nodes: readonly Node[],
  edges: readonly Edge[],
  minTempC?: number
): { stringVoc: Volts[]; missingVoc: boolean; uncomputableVoc: boolean } {
  const topology = solarArrayTopologyOf(nodes, edges, minTempC);
  return {
    stringVoc: topology.strings.map((s) => s.coldVoc),
    missingVoc: topology.missingVoc,
    uncomputableVoc: topology.uncomputableVoc,
  };
}

/** Das Panel-Endpunkt einer Kante, falls eines existiert (sonst undefined). */
export function solarPanelEndOf(source: Node | undefined, target: Node | undefined): Node | undefined {
  if (isSolarType(source?.type)) return source;
  if (isSolarType(target?.type)) return target;
  return undefined;
}

/** Kontext für die aufgelöste PV-Spannungsfall-Referenzspannung. */
export interface SolarDropBasisContext {
  nodes: readonly Node[];
  edges: readonly Edge[];
  edge?: Pick<Edge, 'source' | 'target'>;
  /** Optionale vorkalkulierte Topologie (vermeidet Neuberechnung in Schleifen). */
  topology?: SolarArrayTopology;
}

/**
 * Referenzspannung (Basis) des Spannungsfalls auf der Panel-Zuleitung
 * (Panel → Laderegler):
 *
 * Mit Graph-Kontext liefert die Funktion die aufgelöste String-Betriebsspannung
 * `Vmp` (z. B. ~38,8 V bei 2s von 19,4-V-Modulen statt pauschal 18 V).
 * Ohne Kontext oder ohne aufgelöste Panel-/String-Vmp bleibt der konservative
 * Fallback `VDE_SOLAR_VMP_VOLTAGE` (18 V).
 */
export function solarDropBasisVoltageOf(context?: SolarDropBasisContext): Volts {
  if (!context) return VDE_SOLAR_VMP_VOLTAGE;
  const topology = context.topology ?? solarArrayTopologyOf(context.nodes, context.edges);
  if (context.edge) {
    const byId = new Map(context.nodes.map((n) => [n.id, n]));
    const sourceNode = byId.get(context.edge.source);
    const targetNode = byId.get(context.edge.target);
    const panel = solarPanelEndOf(sourceNode, targetNode);
    if (panel) {
      const str = topology.stringByPanelId.get(panel.id);
      if (str && str.vmp > 0) return str.vmp;
      return solarVmpOf(panel);
    }
    for (const end of [sourceNode, targetNode]) {
      if (end && isMpptOrChargerType(end.type)) {
        const mppt = topology.byMpptId.get(end.id);
        if (mppt && mppt.operatingVmp > 0) return mppt.operatingVmp;
      }
    }
  }
  return topology.arrayVmp > 0 ? topology.arrayVmp : VDE_SOLAR_VMP_VOLTAGE;
}

function edgePolarityOf(
  edge: Partial<Pick<Edge, 'sourceHandle' | 'targetHandle'>>
): 'plus' | 'minus' | 'series' | null {
  const pS = handlePolarityOf(edge.sourceHandle);
  const pT = handlePolarityOf(edge.targetHandle);
  if (pS && pT) {
    return pS === pT ? pS : 'series';
  }
  return pS ?? pT;
}

function matchesTargetEdge(
  candidate: Edge,
  target: Pick<Edge, 'source' | 'target'> & Partial<Pick<Edge, 'id' | 'sourceHandle' | 'targetHandle'>>
): boolean {
  if (target.id !== undefined) return candidate.id === target.id;
  const sameOrder = candidate.source === target.source && candidate.target === target.target;
  const reverseOrder = candidate.source === target.target && candidate.target === target.source;
  if (!sameOrder && !reverseOrder) return false;
  if (target.sourceHandle !== undefined || target.targetHandle !== undefined) {
    if (sameOrder) {
      return (
        (candidate.sourceHandle ?? null) === (target.sourceHandle ?? null) &&
        (candidate.targetHandle ?? null) === (target.targetHandle ?? null)
      );
    }
    return (
      (candidate.sourceHandle ?? null) === (target.targetHandle ?? null) &&
      (candidate.targetHandle ?? null) === (target.sourceHandle ?? null)
    );
  }
  return true;
}

type SolarEdgeQuery = Pick<Edge, 'source' | 'target'> &
  Partial<Pick<Edge, 'id' | 'sourceHandle' | 'targetHandle'>>;

const isNonSolarPvPassthroughType = (type: string | undefined): boolean =>
  isPvPassthroughType(type) && !isSolarType(type);

function inferPassthroughEdgePolarity(
  edge: SolarEdgeQuery,
  byId: ReadonlyMap<string, Node>,
  edges: readonly Edge[]
): 'plus' | 'minus' | null {
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const endpointId of [edge.source, edge.target]) {
    const endpoint = byId.get(endpointId);
    if (endpoint && isNonSolarPvPassthroughType(endpoint.type) && !visited.has(endpointId)) {
      visited.add(endpointId);
      queue.push(endpointId);
    }
  }
  if (queue.length === 0) return null;

  let sawPlus = false;
  let sawMinus = false;
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const candidate of edges) {
      if (candidate.source !== id && candidate.target !== id) continue;
      const polarity = edgePolarityOf(candidate);
      if (polarity === 'plus') sawPlus = true;
      else if (polarity === 'minus') sawMinus = true;

      const other = candidate.source === id ? candidate.target : candidate.source;
      if (visited.has(other)) continue;
      const otherNode = byId.get(other);
      if (otherNode && isNonSolarPvPassthroughType(otherNode.type)) {
        visited.add(other);
        queue.push(other);
      }
    }
  }
  if (sawPlus && !sawMinus) return 'plus';
  if (sawMinus && !sawPlus) return 'minus';
  return null;
}

interface SolarEdgeFeedingStringsResult {
  hasGraphResolution: boolean;
  strings: SolarStringTopology[];
}

function solarEdgeFeedingStringsOf(
  nodes: readonly Node[],
  edge: SolarEdgeQuery,
  edges?: readonly Edge[],
  precomputedTopology?: SolarArrayTopology
): SolarEdgeFeedingStringsResult {
  if (precomputedTopology && precomputedTopology.strings.length === 0) {
    return { hasGraphResolution: true, strings: [] };
  }
  const panels = solarPanelsOf(nodes);
  if (panels.length === 0) {
    return { hasGraphResolution: true, strings: [] };
  }
  if (!edges || edges.length === 0) {
    return { hasGraphResolution: false, strings: [] };
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const topology = precomputedTopology ?? solarArrayTopologyOf(nodes, edges);
  const sourceNode = byId.get(edge.source);
  const targetNode = byId.get(edge.target);

  // Serielle Panel↔Panel-Kante innerhalb desselben Strings trägt genau den String-Isc.
  const queriedPolarity = edgePolarityOf(edge);
  if (queriedPolarity === 'series' && isSolarType(sourceNode?.type) && isSolarType(targetNode?.type)) {
    const str = topology.stringByPanelId.get(edge.source);
    if (str && str.panels.some((p) => p.id === edge.target)) {
      return { hasGraphResolution: true, strings: [str] };
    }
  }

  const excludedEdgeIds = new Set<string>();
  for (const candidate of edges) {
    if (matchesTargetEdge(candidate, edge)) {
      excludedEdgeIds.add(candidate.id);
    }
  }
  if (excludedEdgeIds.size === 0) {
    return { hasGraphResolution: false, strings: [] };
  }

  // Bei Zweileiter-Plänen (plus + minus) Kanten der Gegenpolarität ausblenden,
  // damit der Rückleiter keinen Umweg am getesteten Kabel vorbei bildet.
  const effectivePolarity = queriedPolarity ?? inferPassthroughEdgePolarity(edge, byId, edges);
  const oppositePolarity =
    effectivePolarity === 'plus' ? 'minus' : effectivePolarity === 'minus' ? 'plus' : null;

  const adj = new Map<string, Array<{ edgeId: string; other: string }>>();
  for (const e of edges) {
    if (oppositePolarity !== null && edgePolarityOf(e) === oppositePolarity) continue;
    const s = adj.get(e.source);
    if (s) s.push({ edgeId: e.id, other: e.target });
    else adj.set(e.source, [{ edgeId: e.id, other: e.target }]);
    const t = adj.get(e.target);
    if (t) t.push({ edgeId: e.id, other: e.source });
    else adj.set(e.target, [{ edgeId: e.id, other: e.source }]);
  }

  const canReachSink = (startPanelId: string, skipExcluded: boolean): boolean => {
    const visited = new Set<string>([startPanelId]);
    const queue = [startPanelId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const link of adj.get(id) ?? []) {
        if (skipExcluded && excludedEdgeIds.has(link.edgeId)) continue;
        if (visited.has(link.other)) continue;
        const nextNode = byId.get(link.other);
        if (!nextNode) continue;
        if (!isPvPassthroughType(nextNode.type)) {
          return true;
        }
        visited.add(link.other);
        queue.push(link.other);
      }
    }
    return false;
  };

  const feedingStrings = new Map<string, SolarStringTopology>();
  let anyPanelReachesSink = false;

  for (const panel of panels) {
    if (!canReachSink(panel.id, false)) continue;
    anyPanelReachesSink = true;
    if (!canReachSink(panel.id, true)) {
      const str = topology.stringByPanelId.get(panel.id);
      if (str) feedingStrings.set(str.id, str);
    }
  }

  if (!anyPanelReachesSink) {
    return { hasGraphResolution: false, strings: [] };
  }

  return { hasGraphResolution: true, strings: [...feedingStrings.values()] };
}

function solarEdgeTotalIscOf(
  nodes: readonly Node[],
  edge: SolarEdgeQuery,
  edges?: readonly Edge[],
  precomputedTopology?: SolarArrayTopology
): Amps {
  const result = solarEdgeFeedingStringsOf(nodes, edge, edges, precomputedTopology);
  if (!result.hasGraphResolution) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const panel = solarPanelEndOf(byId.get(edge.source), byId.get(edge.target));
    return panel ? solarIscOf(panel) : amps(0);
  }

  let totalIsc = 0;
  for (const str of result.strings) {
    totalIsc += str.isc;
  }
  return amps(totalIsc);
}

/**
 * Thermischer Dimensionierungsstrom für eine konkrete PV-Kante (1,25 × Σ Isc):
 *
 * Mit `edges`-Kontext traversiert die Funktion den PV-Teilgraphen durch
 * Panels, Leerrohre (`conduit`), Sicherungen (`fuse`) und PV-Sammelschienen
 * (`busbar`/`fusedBusbar`) bis zum MPPT-/Laderegler und summiert `Isc` über
 * alle speisenden parallelen Strings dieser Kante.
 *
 * Ohne `edges` (oder ohne verbundenen Sink) bleibt der sichere Einzel-Endpunkt-
 * Fallback (`solarPanelEndOf` → `1,25 × solarIscOf`).
 */
export function solarEdgeDesignCurrentOf(
  nodes: readonly Node[],
  edge: SolarEdgeQuery,
  edges?: readonly Edge[],
  topology?: SolarArrayTopology
): Amps {
  return amps(solarEdgeTotalIscOf(nodes, edge, edges, topology) * SOLAR_CABLE_ISC_FACTOR);
}

/**
 * Mindest-Sicherungsstrom für eine konkrete Kante (1,5625 × Σ Isc):
 *
 * Mit `edges`-Kontext traversiert die Funktion den PV-Teilgraphen durch
 * Panels, Leerrohre (`conduit`), Sicherungen (`fuse`) und PV-Sammelschienen
 * (`busbar`/`fusedBusbar`) bis zum MPPT-/Laderegler, gruppiert alle speisenden Panels nach
 * ihrem Serien-String (`solarArrayTopologyOf`) und summiert `Isc` über alle
 * parallelen Strings auf dieser Kante.
 *
 * Ohne `edges` (oder ohne verbundenen Sink) bleibt der sichere Einzel-Endpunkt-
 * Fallback (`solarPanelEndOf` → `solarFuseFloorOf`).
 */
export function solarEdgeFuseFloorOf(
  nodes: readonly Node[],
  edge: SolarEdgeQuery,
  edges?: readonly Edge[],
  topology?: SolarArrayTopology
): Amps {
  return amps(solarEdgeTotalIscOf(nodes, edge, edges, topology) * SOLAR_FUSE_ISC_FACTOR);
}

/** Auflösungsstatus des PV-Sicherungskontexts (Kalt-Voc & Isc) einer Solar-Kante. */
export type SolarEdgeFuseStatus =
  'resolved' | 'missing-voc' | 'uncomputable-voc' | 'missing-isc' | 'unresolved-topology';

/**
 * Einheitliche Quelle für PV-Sicherungsprüfungen (AutoWire, AMP-004, AutoFix):
 * - Spannung = kalte Leerlaufspannung (`coldVocV`, Modellannahme −20 °C, Standard-TK −0,35 %/K)
 * - Fehlerstrom = String- bzw. Array-Kurzschlussstrom (`faultCurrentA` = I_sc)
 *
 * Regel M: Fehlende oder unberechenbare Modul-`Voc` fällt niemals still auf `Vmp`
 * oder einen Default zurück, sondern liefert einen expliziten Status.
 */
export type SolarEdgeFuseContext =
  | {
      status: 'resolved';
      coldVocV: Volts;
      faultCurrentA: Amps;
      scope: 'string' | 'mppt' | 'array';
    }
  | {
      status: Exclude<SolarEdgeFuseStatus, 'resolved'>;
      coldVocV: null;
      faultCurrentA: Amps | null;
      scope: 'string' | 'mppt' | 'array' | 'none';
    };

function fuseContextFromStrings(
  strings: readonly SolarStringTopology[],
  scope: 'string' | 'mppt' | 'array'
): SolarEdgeFuseContext {
  if (strings.length === 0) {
    return { status: 'unresolved-topology', coldVocV: null, faultCurrentA: null, scope: 'none' };
  }
  const missingVoc = strings.some((s) => s.missingVoc);
  const uncomputableVoc = strings.some((s) => s.uncomputableVoc);
  const maxColdVoc = volts(Math.max(...strings.map((s) => s.coldVoc)));
  const combinedIsc = amps(strings.reduce((sum, s) => sum + s.isc, 0));

  if (missingVoc) {
    return {
      status: 'missing-voc',
      coldVocV: null,
      faultCurrentA: combinedIsc > 0 ? combinedIsc : null,
      scope,
    };
  }
  if (uncomputableVoc || !(maxColdVoc > 0)) {
    return {
      status: 'uncomputable-voc',
      coldVocV: null,
      faultCurrentA: combinedIsc > 0 ? combinedIsc : null,
      scope,
    };
  }
  if (!(combinedIsc > 0)) {
    return { status: 'missing-isc', coldVocV: null, faultCurrentA: null, scope };
  }
  return { status: 'resolved', coldVocV: maxColdVoc, faultCurrentA: combinedIsc, scope };
}

/**
 * Löst die prüfrelevante PV-Spannung (Kalt-Voc) und den Fehlerstrom (I_sc)
 * für eine Solar-Kante aus der bereits berechneten `SolarArrayTopology` auf.
 *
 * Mit `nodes`- und `edges`-Kontext werden `coldVocV` und `faultCurrentA` exakt
 * über die speisenden Strings dieser Kante (PV-Teilgraph-Schnitt) aggregiert,
 * sodass parallele Sammelleitungen (z. B. `pv1 -> pv2 -> mppt`) und
 * Zwischenkanten in Multi-MPPT-Plänen weder Fehlerströme unterschätzen noch
 * fremde Arrays vermischen.
 */
export function resolveSolarEdgeFuseContext(
  edge: SolarEdgeQuery,
  sourceNode: Node | undefined,
  targetNode: Node | undefined,
  solarTopology: SolarArrayTopology,
  nodes?: readonly Node[],
  edges?: readonly Edge[]
): SolarEdgeFuseContext {
  if (nodes && edges && edges.length > 0) {
    const feeding = solarEdgeFeedingStringsOf(nodes, edge, edges, solarTopology);
    if (feeding.hasGraphResolution && feeding.strings.length > 0) {
      const scope: 'string' | 'mppt' | 'array' =
        feeding.strings.length === 1
          ? 'string'
          : solarTopology.byMpptId.has(edge.target) || solarTopology.byMpptId.has(edge.source)
            ? 'mppt'
            : 'array';
      return fuseContextFromStrings(feeding.strings, scope);
    }
  }

  const panel = solarPanelEndOf(sourceNode, targetNode);
  if (panel) {
    const str = solarTopology.stringByPanelId.get(panel.id);
    if (!str) {
      return { status: 'unresolved-topology', coldVocV: null, faultCurrentA: null, scope: 'none' };
    }
    return fuseContextFromStrings([str], 'string');
  }

  const mppt = solarTopology.byMpptId.get(edge.target) ?? solarTopology.byMpptId.get(edge.source);
  if (mppt) {
    if (mppt.strings.length === 0) {
      return { status: 'unresolved-topology', coldVocV: null, faultCurrentA: null, scope: 'none' };
    }
    return fuseContextFromStrings(mppt.strings, 'mppt');
  }

  if (solarTopology.strings.length > 0 && solarTopology.byMpptId.size <= 1) {
    return fuseContextFromStrings(solarTopology.strings, 'array');
  }

  return { status: 'unresolved-topology', coldVocV: null, faultCurrentA: null, scope: 'none' };
}
