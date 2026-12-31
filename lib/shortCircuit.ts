/**
 * lib/shortCircuit.ts — Kurzschlussstrom-Schätzung & Abschaltvermögen
 * (AUDIT DOM-002, erster Modellschnitt 2026-09-08).
 *
 * Vorher fehlte jede Aussage zu Kurzschlussstrom (Ik), Batterie-
 * Innenwiderstand (Ri) und Abschaltvermögen (AIC/kA) der Sicherung — die
 * Dimensionierung schützte den Leiter im ÜBERLASTfall, sagte aber nichts
 * darüber, ob die Sicherung den KURZSCHLUSSstrom der Batteriebank überhaupt
 * trennen kann.
 *
 * Modell (bewusst ein erster, ehrlich begrenzter Schnitt):
 * - Ri kommt aus data.internalResistance (mΩ, Datenblatt/BMS-Doku schlägt
 *   Schätzung). Ohne Angabe: Faustformel Ri ≈ CHEMISTRY_WERT(100 Ah) ×
 *   100/Kapazität — typische Größenordnung gängiger 12-V-Blöcke,
 *   UNVERIFIED im Einzelprodukt (Anker: Herstellerangaben typischer
 *   LiFePO4-Drop-ins ≈ 2–5 mΩ gesamt, AGM-Starterbatterien ≈ 3–8 mΩ).
 * - Die Bank wird nach ihrer deklarierten Topologie (`deriveBatteryBanks`)
 *   modelliert: `single` (Ri = Ri_block, U = U_block), `parallel`
 *   (Ri = 1 / Σ(1/Ri_i), U = U_block), `series` (Ri = Σ Ri_i, U = Ns · U_block)
 *   und `series-parallel` (bei einheitlichem Block-Ri: Ri = (Ns/Np) · Ri_block,
 *   U = Ns · U_block). Ist eine Mehrbatterie-Hausbank `unassigned`, gemischt-
 *   spannig oder fehlen Innenwiderstände, liefert das Modell ehrlich `null`
 *   (Regel M — kein stiller Rückgriff auf Parallelschaltung).
 * - Ik am Sicherungseinbauort: Ik = U_nom / (Ri_bank + R_Leitung(Pol→Sicherung))
 *   mit R_Leitung = 2·L/(58·A) (Kupfer, Hin+Rück). fuseOffset fehlt → 0 m
 *   (Sicherung direkt am Pol = ungünstigster Fall). Spannungsbasis ist die
 *   Nennspannung (Ruhe): der volle Akku liegt wenige Prozent darüber —
 *   als Schätzung ausgewiesen, nicht als Grenzfallrechnung.
 * - Forderung an das Abschaltvermögen: ABYC E-11 AIC-Tabelle (main:
 *   1 500 A bis 750 CCA / 3 000 A bis 1 250 CCA / 5 000 A darüber, 12 V;
 *   branch jeweils die Hälfte) — die kA-Tabelle unten spiegelt
 *   HERSTELLER-DATENBLATTWERTE (Nachpflege 2026-09-08, VERIFIED):
 *   Littelfuse-Blatt (ATO/MINI 1 000 A @32 VDC, MEGA/MIDI 2 000 A @32 VDC)
 *   sowie Blue-Sea-„Quick Guide to Fuses" (ANL 6 000 A @32 VDC,
 *   MIDI/AMI 5 000 A @32 VDC, MRBF/Terminal 10 000 A @14 VDC /
 *   5 000 A @32 VDC / 2 000 A @58 VDC, Class T 20 000 A @160 VDC).
 *   Bei MIDI streuen die Hersteller (Littelfuse 2 000 vs. Blue Sea 5 000) —
 *   der Tabelleneintrag ist der konservative Minimalanker. MRBF ist
 *   explizit SPANNUNGSABHÄNGIG: breakingCapacityAOf wertet die System-
 *   spannung aus. Datenblattwert des konkreten Produkts schlägt die
 *   Tabelle (edge.data.fuseBreakingCapacity).
 * - Ri ist last-/temperaturabhängig: Kälte erhöht Ri (Ik sinkt um bis zu
 *   ~50 % bei Blei-Blöcken, LiFePO4 weniger betroffen) und Entladeende
 *   senkt die Polspannung. Beides wirkt auf die Abschaltbetrachtung nur
 *   ENTLASTEND (höchstes Ik = warm & voll = hier ohnehin angesetzte
 *   Nennwerte) — für das Sicherheitsverbotsschema unkritisch, für die
 *   Verfügbarkeit (Fehlauslösung) relevant; nicht weiter modelliert.
 *
 * Nicht enthalten (weiter offen, im ExpertPanel als Modellgrenze
 * ausgewiesen): temperatur-/Ladezustandsabhängiges Ri, Peukert, I²t/
 * Durchlassenergie (Selektivität), Lichtbogenenergie, AC-seitiges Ik.
 */

import { COPPER_CONDUCTIVITY_MS_PER_MM2 } from './materials';

import type { Node } from './domain/graph';
import { deriveBatteryBanks, type BatteryBank, type BatteryBankModel } from './electricalGraph/batteryBank';
import { DEFAULT_SYSTEM_VOLTAGE, getBaseBatteryVoltage } from './vde-standards';
import { normalizeBatteryChemistry } from './peukert';

/**
 * κ von Kupfer bei 20 °C — eine Quelle (lib/materials.ts, AUDIT ELE-010).
 * Vorher stand hier eine eigene 58, während die Spannungsfall-Seite mit
 * ρ = 0,0175 rechnete (Kehrwert 0,017241): zwei Kupferwerte für denselben
 * Werkstoff in derselben App.
 */
const COPPER_CONDUCTIVITY = COPPER_CONDUCTIVITY_MS_PER_MM2;

/** Bauformen mit typischem DC-Abschaltvermögen — s. Dateikopf (UNVERIFIED). */
export type FuseType = 'ato' | 'midi' | 'mega' | 'anl' | 'mrbf' | 'classT';

export const FUSE_TYPES: readonly FuseType[] = ['ato', 'midi', 'mega', 'anl', 'mrbf', 'classT'];

/** Spannungsband-Eintrag für das DC-Abschaltvermögen einer Sicherungsbauform. */
export interface FuseVoltageBand {
  readonly maxVolts: number;
  readonly capacity: number;
}

/**
 * Einheitlicher DC-Sicherungskatalog (Hersteller-Datenblattanker, VERIFIED):
 * maximale zulässige DC-Nennspannung (`maxVoltageV`), zulässiger
 * Nennstrombereich laut Herstellerkatalog (`minCurrentA`–`maxCurrentA`) und
 * spannungsabhängiges Abschaltvermögen je Bauform.
 */
export interface FuseSpec {
  readonly maxVoltageV: number;
  readonly minCurrentA: number;
  readonly maxCurrentA: number;
  readonly breakingCapacityByVoltage: readonly FuseVoltageBand[];
  /** Norm-/Hersteller-Datenblattquelle für den Katalogeintrag. */
  readonly source: string;
}

/**
 * Einheitliche DC-Spezifikation je Bauform (Littelfuse + Blue Sea):
 * - Spannungsfestigkeit: Standard-Kfz-/Bolzensicherungen (`ato`, `midi`,
 *   `mega`, `anl`) sind konservativ auf max. 32 V DC begrenzt; 48-V-Systeme
 *   (51,2 V nominal) erfordern `mrbf` (bis 58 V DC / 2 kA) oder `classT`
 *   (bis 160 V DC / 20 kA) bzw. explizite Datenblattwerte (`fuseMaxVoltageV` +
 *   `fuseBreakingCapacity`).
 * - Nennstrombereiche laut Herstellerkatalog (`minCurrentA`–`maxCurrentA`):
 *   - `ato` (ISO 8820-3 / Littelfuse 257): 1–40 A
 *   - `midi` (Littelfuse MIDI 498 / Blue Sea AMI): 30–200 A
 *   - `mega` (Littelfuse MEGA 298): 40–500 A
 *   - `anl` (Littelfuse / Blue Sea ANL): konservativ 35–500 A
 *   - `mrbf` (Blue Sea / Bussmann MRBF 5175–5191): 30–300 A
 *   - `classT` (Littelfuse JLLN / Bussmann JJN 160 VDC / Blue Sea 5112–5121): 100–400 A
 */
export const FUSE_SPECS: Record<FuseType, FuseSpec> = {
  ato: {
    maxVoltageV: 32,
    minCurrentA: 1,
    maxCurrentA: 40,
    breakingCapacityByVoltage: [{ maxVolts: 32, capacity: 1_000 }],
    source: 'ISO 8820-3 / Littelfuse ATO 257 (1 000 A @ 32 V DC, 1–40 A)',
  },
  midi: {
    maxVoltageV: 32,
    minCurrentA: 30,
    maxCurrentA: 200,
    breakingCapacityByVoltage: [{ maxVolts: 32, capacity: 2_000 }],
    source: 'Littelfuse MIDI 498 / ISO 8820-5 (2 000 A @ 32 V DC, 30–200 A)',
  },
  mega: {
    maxVoltageV: 32,
    minCurrentA: 40,
    maxCurrentA: 500,
    breakingCapacityByVoltage: [{ maxVolts: 32, capacity: 2_000 }],
    source: 'Littelfuse MEGA 298 / ISO 8820-5 (2 000 A @ 32 V DC, 40–500 A)',
  },
  anl: {
    maxVoltageV: 32,
    minCurrentA: 35,
    maxCurrentA: 500,
    breakingCapacityByVoltage: [{ maxVolts: 32, capacity: 6_000 }],
    source: 'Littelfuse / Blue Sea ANL (6 000 A @ 32 V DC, 35–500 A)',
  },
  mrbf: {
    maxVoltageV: 58,
    minCurrentA: 30,
    maxCurrentA: 300,
    breakingCapacityByVoltage: [
      { maxVolts: 16, capacity: 10_000 }, // 12-V-Systeme inkl. Ladefenster (@14 V DC)
      { maxVolts: 32, capacity: 5_000 }, // 24-V-Systeme (@32 V DC)
      { maxVolts: 58, capacity: 2_000 }, // 48-V-Systeme (@58 V DC)
    ],
    source: 'Blue Sea / Bussmann MRBF 5175–5191 (10 kA @ 14 V / 5 kA @ 32 V / 2 kA @ 58 V DC, 30–300 A)',
  },
  classT: {
    maxVoltageV: 160,
    minCurrentA: 100,
    maxCurrentA: 400,
    breakingCapacityByVoltage: [{ maxVolts: 160, capacity: 20_000 }],
    source: 'UL 248-15 / Littelfuse JLLN / Blue Sea Class T (20 000 A @ 160 V DC, 100–400 A)',
  },
};

/**
 * Abschaltvermögen (A) der Bauformen — Hersteller-Datenblattanker für den
 * 12-V-Referenzkorridor (Quellenlage im Dateikopf, VERIFIED 2026-09-08:
 * Littelfuse-Datenblätter + Blue-Sea-„Quick Guide to Fuses"). MIDI ist der
 * konservative Minimalanker der Herstellerstreuung (2 000 Littelfuse vs.
 * 5 000 Blue Sea). Spannungsabhängigkeit und DC-Spannungsgrenzen führt
 * `FUSE_SPECS` / `breakingCapacityAOf`. Das Datenblatt des konkreten Produkts
 * schlägt die Tabelle (`edge.data.fuseBreakingCapacity` / `fuseMaxVoltageV`).
 */
export const FUSE_BREAKING_CAPACITY_A: Record<FuseType, number> = {
  ato: FUSE_SPECS.ato.breakingCapacityByVoltage[0]!.capacity,
  midi: FUSE_SPECS.midi.breakingCapacityByVoltage[0]!.capacity,
  mega: FUSE_SPECS.mega.breakingCapacityByVoltage[0]!.capacity,
  anl: FUSE_SPECS.anl.breakingCapacityByVoltage[0]!.capacity,
  mrbf: FUSE_SPECS.mrbf.breakingCapacityByVoltage[0]!.capacity,
  classT: FUSE_SPECS.classT.breakingCapacityByVoltage[0]!.capacity,
};

/** MRBF-Abschaltvermögen (A) je Nennspannungskorridor — Blue-Sea-Datenblatt. */
export const MRBF_BREAKING_CAPACITY_BY_VOLTAGE: ReadonlyArray<FuseVoltageBand> =
  FUSE_SPECS.mrbf.breakingCapacityByVoltage;

/** Anzeige-Namen der Bauformen (EdgeInspector). */
export const FUSE_TYPE_LABELS: Record<FuseType, string> = {
  ato: 'Flachsicherung (ATO/Blade)',
  midi: 'MIDI-Sicherung',
  mega: 'MEGA-Sicherung',
  anl: 'ANL-Sicherung',
  mrbf: 'Pol-Sicherung (MRBF)',
  classT: 'Class T',
};

export const isFuseType = (value: unknown): value is FuseType =>
  typeof value === 'string' && (FUSE_TYPES as readonly string[]).includes(value);

/**
 * Ri-Kennwert (mΩ) je 100 Ah nach Chemie — Faustformel-Anker für die
 * 12-V-Referenzspannung (12,8 V für LiFePO4, 12,0 V für AGM/Gel/Blei),
 * s. Dateikopf. LiFePO4 inkl. typischem BMS-Innenwiderstand.
 */
export const BATTERY_RI_MILLIOHM_AT_100AH: Record<string, number> = {
  LiFePO4: 3,
  AGM: 5,
  Gel: 6,
  // Nassblei: gleicher Blei-Familienanker wie Gel (6 mΩ/100 Ah).
  Blei: 6,
};

/**
 * 12-V-Referenzspannung (V) je Batteriechemie für die Spannungsskalierung der
 * Ri-Faustformel: ein nativer 25,6-V-Block (8S) hat doppelt so viele Zellen in
 * Reihe wie ein 12,8-V-Block (4S) und damit den doppelten Innenwiderstand; ein
 * 51,2-V-Block (16S) den vierfachen.
 */
export const BATTERY_REFERENCE_VOLTAGE_V: Record<string, number> = {
  LiFePO4: 12.8,
  AGM: 12.0,
  Gel: 12.0,
  Blei: 12.0,
};

const dataOf = (node: Node | undefined): Record<string, unknown> | undefined => node?.data;

const finitePositive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

/** Datenblatt-Ri (mΩ), wenn eingetragen — sonst null. */
export function explicitInternalResistanceMilliOhmOf(node: Node | undefined): number | null {
  return finitePositive(dataOf(node)?.internalResistance);
}

/**
 * Chemie-Referenzspannung (V) eines Blocks (`BATTERY_REFERENCE_VOLTAGE_V`),
 * z. B. 12,0 V für AGM/Gel/Blei und 12,8 V für LiFePO4. Unbekannte oder
 * fehlende Chemie fällt konservativ auf `DEFAULT_SYSTEM_VOLTAGE` (12,8 V) zurück.
 */
function referenceVoltageOf(node: Node | undefined): number {
  const chemistry = normalizeBatteryChemistry(dataOf(node)?.chemistry);
  if (chemistry === null) return DEFAULT_SYSTEM_VOLTAGE;
  return BATTERY_REFERENCE_VOLTAGE_V[chemistry] ?? DEFAULT_SYSTEM_VOLTAGE;
}

/**
 * Geschätzter Innenwiderstand (mΩ) EINES Batterieblocks:
 * Datenblatt (internalResistance) schlägt Faustformel
 * RI(100 Ah, 12 V) × (100 / Kapazität(Ah)) × (U_nom / U_ref).
 * Fehlt `nominalVoltage`, gilt die Chemie-Referenzspannung (Faktor 1 —
 * 12-V-Referenzwerte bleiben unverändert). null, wenn weder Datenblatt noch
 * Chemie+Kapazität eine Schätzung erlauben (unehrlich raten statt null —
 * der Aufrufer meldet dann „Daten fehlen").
 */
export function internalResistanceMilliOhmOf(node: Node | undefined): number | null {
  const explicit = explicitInternalResistanceMilliOhmOf(node);
  if (explicit !== null) return explicit;
  const capacity = finitePositive(dataOf(node)?.capacity);
  if (capacity === null) return null;
  const chemistry = normalizeBatteryChemistry(dataOf(node)?.chemistry) ?? 'LiFePO4';
  const ri100 = BATTERY_RI_MILLIOHM_AT_100AH[chemistry] ?? BATTERY_RI_MILLIOHM_AT_100AH['LiFePO4']!;
  const referenceVoltageV = referenceVoltageOf(node);
  const nominalVoltageV = nominalVoltageOf(node);
  return ((ri100 * 100) / capacity) * (nominalVoltageV / referenceVoltageV);
}

/**
 * Nennspannung des Blocks (`data.nominalVoltage`), sonst die
 * Chemie-Referenzspannung (`BATTERY_REFERENCE_VOLTAGE_V`: 12,0 V für
 * AGM/Gel/Blei, 12,8 V für LiFePO4) bzw. `DEFAULT_SYSTEM_VOLTAGE` bei
 * fehlender oder unbekannter Chemie.
 */
function nominalVoltageOf(node: Node | undefined): number {
  const v = finitePositive(dataOf(node)?.nominalVoltage);
  return v ?? referenceVoltageOf(node);
}

/** Kurzschlussstrom (A) eines Blocks an seinen Polklemmen (U_nom / Ri). */
export function batteryShortCircuitCurrentA(node: Node | undefined): number | null {
  const ri = internalResistanceMilliOhmOf(node);
  if (ri === null) return null;
  return nominalVoltageOf(node) / (ri / 1000);
}

const RI_UNIFORM_EPSILON = 1e-6;
const VOLTAGE_UNIFORM_EPSILON = 0.01;

interface ResolvedBank {
  bank: BatteryBank & { topology: Exclude<BatteryBank['topology'], 'unassigned'> };
  members: readonly Node[];
}

/**
 * Löst eine eindeutige, deklarierte (bzw. Einzel-)Batteriebank aus
 * `deriveBatteryBanks` auf.
 *
 * - Mit expliziter `bankId`: wertet genau diese Bank aus (Starter- ODER
 *   Aufbaubank), sodass Dual-Voltage-Inseln ihren eigenen Kurzschlussstrom
 *   erhalten.
 * - Ohne `bankId`: bisheriges Verhalten — löst die eindeutige Hausbank auf.
 *
 * Gibt `null` zurück, sobald die Zielbank fehlt, mehrere unentschiedene
 * Hausbänke vorliegen oder die Topologie `unassigned` ist (Regel M: kein
 * stiller Fallback auf Parallelschaltung).
 */
function resolveTargetBank(
  batteries: readonly Node[],
  bankModel?: BatteryBankModel,
  bankId?: string
): ResolvedBank | null {
  const batteryNodes = batteries.filter((node) => node.type === 'battery');
  if (batteryNodes.length === 0) return null;

  const model = bankModel ?? deriveBatteryBanks(batteryNodes, getBaseBatteryVoltage(batteryNodes));
  let bank: BatteryBank | undefined;
  if (bankId !== undefined) {
    bank = model.banks.find((candidate) => candidate.id === bankId);
    if (!bank) return null;
  } else {
    const houseBanks = model.banks.filter((candidate) => candidate.role === 'house');
    if (houseBanks.length !== 1) return null;
    bank = houseBanks[0]!;
  }

  if (bank.topology === 'unassigned') return null;

  const byId = new Map(batteryNodes.map((node) => [node.id, node]));
  const members = bank.batteryIds
    .map((id) => byId.get(id))
    .filter((node): node is Node => node !== undefined);
  if (members.length !== bank.batteryIds.length || members.length === 0) return null;

  return { bank: { ...bank, topology: bank.topology }, members };
}

function equivalentRiFromResolved({ bank, members }: ResolvedBank): number | null {
  const ris: number[] = [];
  for (const member of members) {
    const ri = internalResistanceMilliOhmOf(member);
    if (ri === null || !(ri > 0)) return null;
    ris.push(ri);
  }

  switch (bank.topology) {
    case 'single':
      return ris[0]!;
    case 'parallel': {
      let conductance = 0;
      for (const ri of ris) conductance += 1 / ri;
      return 1 / conductance;
    }
    case 'series':
      return ris.reduce((sum, ri) => sum + ri, 0);
    case 'series-parallel': {
      const reference = ris[0]!;
      const uniform = ris.every((ri) => Math.abs(ri - reference) <= RI_UNIFORM_EPSILON);
      if (!uniform) return null;
      return (bank.seriesCount / bank.parallelCount) * reference;
    }
  }
}

/**
 * Ersatz-Innenwiderstand (mΩ) der Batteriebank gemäß deklarierter
 * Banktopologie (`single`, `parallel`, `series`, `series-parallel`).
 * Ohne `bankId` gilt die Haus-Batteriebank (Starterbatterien gehören fachlich
 * nicht in den Haus-Kreis); mit `bankId` wird genau diese Bank (Starter oder
 * Aufbau) ausgewertet.
 * `null`, wenn die Zielbank `unassigned` ist, mehrere getrennte Hausbänke
 * vorliegen, ein Block keinen schätzbaren Ri besitzt oder eine
 * `series-parallel`-Bank uneinheitliche Block-Innenwiderstände hat.
 */
export function bankEquivalentRiMilliOhm(
  batteries: readonly Node[],
  bankModel?: BatteryBankModel,
  bankId?: string
): number | null {
  const resolved = resolveTargetBank(batteries, bankModel, bankId);
  return resolved ? equivalentRiFromResolved(resolved) : null;
}

/**
 * Systemspannung der Bank fürs Ik-Modell — `null`, wenn die Zielbank keine
 * EINHEITLICHE Nennspannung hat (BEFUND K-3, Reparatur 2026-11-06) oder ihre
 * Topologie `unassigned` ist.
 *
 * Für `series` und `series-parallel` gilt `U_bank = Ns * U_block`.
 *
 * Die Toleranz (10 mV) fängt nur die Gleitkommarepräsentation derselben
 * Nennspannung ab — sie ist keine fachliche Bandbreite. Fehlt `nominalVoltage`
 * bei einzelnen Blöcken, greift die Chemie-Referenzspannung (12,0 V für
 * AGM/Gel/Blei, 12,8 V für LiFePO4 bzw. Systemdefault bei unbekannter oder
 * fehlender Chemie): ein nicht deklarierter Block derselben Chemie stimmt so
 * mit explizit deklarierten Blöcken überein, während gemischte Chemien
 * (z. B. 12,8 V LiFePO4 + 12,0 V AGM) weiterhin ehrlich `null` liefern.
 */
function bankVoltage({ bank, members }: ResolvedBank): number | null {
  const voltages = members.map(nominalVoltageOf);
  const reference = voltages[0]!;
  const uniform = voltages.every((voltage) => Math.abs(voltage - reference) <= VOLTAGE_UNIFORM_EPSILON);
  if (!uniform) return null;

  if (bank.topology === 'series' || bank.topology === 'series-parallel') {
    return bank.seriesCount * reference;
  }
  return reference;
}

/**
 * Max. Kurzschlussstrom (A) der Bank unmittelbar an den Polklemmen —
 * konservativ OHNE jede Leitungsdämpfung.
 * Mit optionaler `bankId` wird genau diese Bank (Starter oder Aufbau) berechnet.
 */
export function bankShortCircuitCurrentA(
  batteries: readonly Node[],
  _systemVoltage: number = DEFAULT_SYSTEM_VOLTAGE,
  bankModel?: BatteryBankModel,
  bankId?: string
): number | null {
  const resolved = resolveTargetBank(batteries, bankModel, bankId);
  if (!resolved) return null;
  const ri = equivalentRiFromResolved(resolved);
  if (ri === null) return null;
  const voltage = bankVoltage(resolved);
  // Gemischtspannige oder unentschiedene Bank: kein I_k. Nicht raten, nicht mitteln.
  if (voltage === null) return null;
  return voltage / (ri / 1000);
}

/**
 * Konservative Übergangswiderstände im vorgeschalteten DC-Pfad (IEC 60364 /
 * Fahrzeug-Bordnetz-Praxis): absichtlich klein gewählt, damit `I_k` am
 * nachgelagerten Einbauort niemals geschönt (unterschätzt) wird.
 */
export const UPSTREAM_TERMINAL_RESISTANCE_OHM = 0.0005;
export const UPSTREAM_FUSE_RESISTANCE_OHM = 0.0005;

/** Widerstand (Ω) eines einzelnen Kupferleiters (einfache Länge L, κ = 58 m/(Ω·mm²)). */
export function singleConductorResistanceOhm(lengthM: number, crossSectionMm2: number): number {
  if (!(lengthM >= 0) || !(crossSectionMm2 > 0)) return 0;
  return lengthM / (COPPER_CONDUCTIVITY * crossSectionMm2);
}

/** Leitungswiderstand (Ω) des Leitungspaars Batteriepol → Sicherung (Hin+Rück). */
export function cableLoopResistanceOhm(lengthM: number, crossSectionMm2: number): number {
  if (!(lengthM >= 0) || !(crossSectionMm2 > 0)) return 0;
  return (lengthM * 2) / (COPPER_CONDUCTIVITY * crossSectionMm2);
}

/**
 * Prospektiver Kurzschlussstrom (A) am Einbauort einer Sicherung unter
 * Berücksichtigung des vorgeschalteten Schleifenwiderstands (Hin- und
 * Rückleiter + Übergangs-/Sicherungswiderstände bis zum Einbauort) sowie des
 * lokalen Abschnitts bis zur Sicherung (`fuseOffsetM`):
 *
 *   I_k = U_bank / (R_i,bank + R_upstream_loop + R_local_loop)
 *
 * Bei `upstreamLoopResistanceOhm = 0` und fehlendem `fuseOffsetM` entspricht
 * der Wert exakt dem Klemmen-Kurzschlussstrom unmittelbar an der Batterie.
 */
export function shortCircuitWithUpstreamLoopA(
  batteries: readonly Node[],
  upstreamLoopResistanceOhm: number,
  fuseOffsetM: number | undefined,
  crossSectionMm2: number | undefined,
  _systemVoltage: number = DEFAULT_SYSTEM_VOLTAGE,
  bankModel?: BatteryBankModel,
  bankId?: string
): number | null {
  const resolved = resolveTargetBank(batteries, bankModel, bankId);
  if (!resolved) return null;
  const ri = equivalentRiFromResolved(resolved);
  if (ri === null) return null;
  const upstreamR =
    typeof upstreamLoopResistanceOhm === 'number' &&
    Number.isFinite(upstreamLoopResistanceOhm) &&
    upstreamLoopResistanceOhm > 0
      ? upstreamLoopResistanceOhm
      : 0;
  const length =
    typeof fuseOffsetM === 'number' && Number.isFinite(fuseOffsetM) && fuseOffsetM > 0 ? fuseOffsetM : 0;
  const hasValidCrossSection =
    typeof crossSectionMm2 === 'number' && Number.isFinite(crossSectionMm2) && crossSectionMm2 > 0;
  const loopResistanceOhm =
    length > 0 && hasValidCrossSection ? cableLoopResistanceOhm(length, crossSectionMm2) : 0;
  const rTotal = ri / 1000 + upstreamR + loopResistanceOhm;
  const voltage = bankVoltage(resolved);
  if (voltage === null) return null;
  return voltage / rTotal;
}

/**
 * Kurzschlussstrom (A) am Sicherungseinbauort: Ik = U / (Ri_bank + R_Leitung).
 * `fuseOffsetM` fehlt → 0 m (Polnähe = ungünstigster Fall, s. Dateikopf).
 * Fehlt `crossSectionMm2` oder ist nicht positiv/endlich bei positivem
 * `fuseOffsetM`, wird konservativ mit 0 Ω Leitungswiderstand (`I_k(0 m)`)
 * gerechnet (Regel M — kein stiller Querschnitt-Fallback).
 * Mit optionaler `bankId` wird genau diese Bank (Starter oder Aufbau) berechnet.
 * null, wenn die Bank nicht schätzbar ist.
 */
export function shortCircuitAtFuseA(
  batteries: readonly Node[],
  fuseOffsetM: number | undefined,
  crossSectionMm2: number | undefined,
  systemVoltage: number = DEFAULT_SYSTEM_VOLTAGE,
  bankModel?: BatteryBankModel,
  bankId?: string
): number | null {
  return shortCircuitWithUpstreamLoopA(
    batteries,
    0,
    fuseOffsetM,
    crossSectionMm2,
    systemVoltage,
    bankModel,
    bankId
  );
}

/** Maximale zulässige DC-Nennspannung (V) einer Sicherungsbauform laut Katalog, sonst null. */
export function maxVoltageVOfFuseType(fuseType: unknown): number | null {
  if (!isFuseType(fuseType)) return null;
  return FUSE_SPECS[fuseType].maxVoltageV;
}

/** Maximaler Nennstrom (A) einer Sicherungsbauform laut Katalog, sonst null. */
export function maxCurrentAOfFuseType(fuseType: unknown): number | null {
  if (!isFuseType(fuseType)) return null;
  return FUSE_SPECS[fuseType].maxCurrentA;
}

/**
 * Prüft, ob die Standard-Bauform für die angegebene DC-Systemspannung zugelassen
 * ist (`systemVoltageV <= FUSE_SPECS[fuseType].maxVoltageV`).
 */
export function isFuseTypeRatedForVoltage(fuseType: unknown, systemVoltageV: number): boolean {
  const maxVoltageV = maxVoltageVOfFuseType(fuseType);
  if (maxVoltageV === null) return false;
  if (typeof systemVoltageV !== 'number' || !Number.isFinite(systemVoltageV) || systemVoltageV <= 0) {
    return false;
  }
  return systemVoltageV <= maxVoltageV;
}

/**
 * Prüft, ob die Standard-Bauform für den angegebenen Nennstrom im
 * Herstellerkatalog existiert (`minCurrentA <= fuseSizeA <= maxCurrentA`).
 */
export function isFuseTypeRatedForCurrent(fuseType: unknown, fuseSizeA: number): boolean {
  if (!isFuseType(fuseType)) return false;
  if (typeof fuseSizeA !== 'number' || !Number.isFinite(fuseSizeA) || fuseSizeA <= 0) {
    return false;
  }
  const spec = FUSE_SPECS[fuseType];
  return fuseSizeA >= spec.minCurrentA && fuseSizeA <= spec.maxCurrentA;
}

/**
 * Wirksames Abschaltvermögen (A) einer abgesicherten Kante:
 * explizites Datenfeld (Datenblatt) schlägt Bauform-Tabelle, sonst null
 * (= nicht bewertbar — Aufrufer meldet „Typ angeben", statt zu schweigen).
 * `systemVoltageV` prüft für ALLE Bauformen die DC-Spannungsgrenze aus
 * `FUSE_SPECS` (32 V für ATO/MIDI/MEGA/ANL, 58 V für MRBF, 160 V für Class T)
 * und steuert den MRBF-Korridor (10/5/2 kA für 16/32/58 V DC). Überschreitet
 * `systemVoltageV` die Bauform-Spannungsgrenze ohne expliziten Datenblattwert,
 * liefert die Funktion ehrlich `null`. Ohne `systemVoltageV` gilt der 12-V-Wert.
 */
export function breakingCapacityAOf(
  fuseType: unknown,
  explicitA: unknown,
  systemVoltageV?: number
): number | null {
  const explicit = finitePositive(explicitA);
  if (explicit !== null) return explicit;
  if (!isFuseType(fuseType)) return null;
  const spec = FUSE_SPECS[fuseType];
  if (typeof systemVoltageV === 'number' && Number.isFinite(systemVoltageV)) {
    if (systemVoltageV > spec.maxVoltageV) return null;
    const band = spec.breakingCapacityByVoltage.find((b) => systemVoltageV <= b.maxVolts);
    return band ? band.capacity : null;
  }
  return FUSE_BREAKING_CAPACITY_A[fuseType];
}
