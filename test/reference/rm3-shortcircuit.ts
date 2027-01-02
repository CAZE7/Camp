/**
 * test/reference/rm3-shortcircuit.ts — REFERENZMODELL 3: Kurzschlussstrom und
 * Abschaltvermögen einer Batteriebank.
 *
 * Zweck
 * =====
 * Unabhängige Nachrechnung von
 *   - Block-Innenwiderstand R_i aus Nennkapazität und Chemie,
 *   - Ersatzwiderstand der Parallelschaltung,
 *   - Kurzschlussstrom an den Polklemmen und am Sicherungseinbauort,
 *   - Vergleich mit dem Abschaltvermögen des Schutzorgans.
 *
 * **Zusätzlich macht dieses Modell eine Eigenschaft sichtbar, die die
 * Produktivfunktion heute verletzt: Repräsentationsinvarianz.** Der
 * Kurzschlussstrom einer Bank darf von der Reihenfolge der Batterieknoten
 * nicht abhängen.
 *
 * KORREKTUR AN DIESEM KOMMENTAR (Audit 2026-11-05): Hier stand, dieses Modell
 * „prüfe" die Invarianz. Das ist nicht wahr und war irreführend. RM-3 stellt
 * die Eigenschaft nur **her** (Summation der Leitwerte, einheitliche
 * Nennspannung) — ein Modul kann seine eigene Unabhängigkeit nicht belegen.
 * Geprüft wird sie ausschließlich im Test
 * (`test/invariants/electrical-invariants.test.ts`, Befund K-3), indem
 * dieselbe Bank in beiden Reihenfolgen durch die **Produktivfunktion**
 * geschickt wird. Befund K-3 (I-E-11) wird damit reproduzierbar, aber von der
 * Testhülle, nicht von diesem Modul.
 *
 * Mathematische Definition
 * ------------------------
 *     R_i,Block = (ρ_100Ah / C_nominal) · 100          [mΩ]   (lineare Skalierung)
 *     1/R_i,Bank = Σ 1/R_i,Block                        [mΩ]
 *     I_k,Pol   = U_Bank / (R_i,Bank / 1000)            [A]
 *     R_Leitung = k · L · ρ_Cu(20 °C) / A               [Ω]    (k = 2)
 *     I_k,Sicherung = U_Bank / (R_i,Bank/1000 + R_Leitung)
 *
 * Einheiten
 * ---------
 * R [mΩ] bzw. [Ω], C [Ah], U [V], I [A], L [m], A [mm²].
 *
 * Gültigkeitsbereich
 * ------------------
 * - Alle Blöcke einer Bank haben **dieselbe** Nennspannung. Eine Bank aus
 *   12,8 V-LiFePO4 und 12,0 V-AGM parallel ist elektrisch keine Bank, sondern
 *   ein Ausgleichsstrom-Kreis; für sie gibt es hier bewusst KEIN Ergebnis
 *   (`refBankVoltage` liefert `null`, die I_k-Funktionen ebenfalls).
 * - Temperatur 20 °C (die Produktivwerte sind ebenfalls 20-°C-Anker).
 * - Reine Parallelschaltung, keine Kabel zwischen den Blöcken.
 *
 * Bekannte Grenzen — ausdrücklich
 * -------------------------------
 * Das ist die wichtigste Aussage dieses Moduls: **Der Kurzschlussstrom ist eine
 * Schätzung, kein Messwert.** Er hängt an R_i, und R_i ist ein Chemie-Anker
 * (3 mΩ/100 Ah LiFePO4, 5 AGM, 6 Gel/Blei), nicht ein Datenblattwert des
 * konkreten Blocks. Der Fehler kann leicht ±30 % betragen. Deshalb:
 *   - Ein Datenblatt-R_i schlägt den Anker (das Produktivmodell kann das,
 *     dieses Modell bildet nur den Anker nach).
 *   - Das Abschaltvermögen wird gegen ein 6-kA/10-kA-Raster geprüft, nicht
 *     gegen einen gemessenen prospektiven Strom.
 *   - 20 °C ist der ungünstigste Fall für R_i (warm ⇒ größer ⇒ I_k kleiner);
 *     der kalte Wert ist damit die **obere** Schranke — konservativ für die
 *     Abschaltvermögensprüfung, NICHT konservativ für die Selektivität.
 *
 * Quellen
 * -------
 * - R_i-Anker: CAMP-Modellwerte (`BATTERY_RI_MILLIOHM_AT_100AH`), abgeleitet
 *   aus Hersteller-Datenblättern üblicher Bauformen. Status:
 *   **MODELLANNAHME / Herstellerdaten-Mittel**, kein Normwert.
 * - Abschaltvermögen-Raster 6 kA / 10 kA: IEC 60898-1. **Normbeleg.**
 * - ρ_Cu(20 °C) = 0,0175 Ω·mm²/m: Materialwert (s. RM-1).
 *
 * Abweichungstoleranz
 * -------------------
 * Exakt (≤ 1e-9 relativ) gegenüber `bankEquivalentRiMilliOhm` und
 * `batteryShortCircuitCurrentA` des Produktivmodells, **solange die Bank
 * gleichspannig ist**. Bei gemischten Nennspannungen liefert dieses Modell
 * `null` (nicht schätzbar) — dort ist eine Abweichung kein Fehler, sondern der
 * Befund.
 */

/** R_i-Anker je 100 Ah [mΩ] — CAMP-Modellwerte, erneut deklariert. */
export const REF_RI_100AH: Readonly<Record<string, number>> = {
  LiFePO4: 3,
  AGM: 5,
  Gel: 6,
  Blei: 6,
};

/** Materialwert Kupfer [Ω·mm²/m] bei 20 °C. */
export const REF_RHO_CU = 0.0175;

/** Abschaltvermögen-Raster nach IEC 60898-1 [kA]. */
export const REF_BREAKING_CAPACITY_KA: readonly number[] = [6, 10];

export interface RefBatteryBlock {
  id: string;
  /** Nennkapazität [Ah], > 0. */
  capacityAh: number;
  chemistry: string;
  /** Nennspannung [V]; `undefined` ⇒ Systemspannung. */
  nominalVoltageV?: number;
  /** Rolle; 'starter' wird wie im Produktivmodell ausgeschlossen. */
  role?: string;
  /** Datenblatt-R_i [mΩ], schlägt den Chemie-Anker. */
  internalResistanceMilliOhm?: number;
}

/** Block-Innenwiderstand [mΩ]; Datenblatt schlägt Chemie-Anker. */
export function refBlockRi(block: RefBatteryBlock): number | null {
  if (block.internalResistanceMilliOhm !== undefined) {
    return block.internalResistanceMilliOhm > 0 ? block.internalResistanceMilliOhm : null;
  }
  if (!(block.capacityAh > 0)) return null;
  const anchor = REF_RI_100AH[block.chemistry] ?? REF_RI_100AH['LiFePO4']!;
  return (anchor * 100) / block.capacityAh;
}

/** Haus-Blöcke (ohne Starter). */
export function refHouseBlocks(blocks: readonly RefBatteryBlock[]): RefBatteryBlock[] {
  return blocks.filter((block) => block.role !== 'starter');
}

/**
 * Ersatz-Innenwiderstand der Parallelschaltung [mΩ].
 * Summe der Leitwerte — reihenfolgeunabhängig **per Konstruktion**.
 */
export function refBankRi(blocks: readonly RefBatteryBlock[]): number | null {
  const house = refHouseBlocks(blocks);
  let conductance = 0;
  let counted = 0;
  for (const block of house) {
    const ri = refBlockRi(block);
    if (ri !== null && ri > 0) {
      conductance += 1 / ri;
      counted += 1;
    }
  }
  return counted > 0 && conductance > 0 ? 1 / conductance : null;
}

/**
 * Einheitliche Nennspannung der Bank [V] — oder `null`, wenn die Blöcke
 * unterschiedliche Nennspannungen haben.
 *
 * Das ist die fachliche Kernaussage dieses Moduls: eine Parallelbank aus
 * Blöcken verschiedener Nennspannung ist keine definierte Quelle. Weder
 * „der erste Block gewinnt“ noch „der Durchschnitt“ ist eine Aussage, die man
 * einem Sicherheitsurteil zugrunde legen darf. `null` heißt: **nicht
 * schätzbar** — und das muss der Aufrufer als Datenlücke behandeln.
 */
export function refBankVoltage(blocks: readonly RefBatteryBlock[], systemVoltageV: number): number | null {
  const house = refHouseBlocks(blocks);
  if (house.length === 0) return systemVoltageV;
  const voltages = house.map((block) => block.nominalVoltageV ?? systemVoltageV);
  const unique = [...new Set(voltages)];
  return unique.length === 1 ? unique[0]! : null;
}

/**
 * Kurzschlussstrom der Bank an den Polklemmen [A] — oder `null`, wenn die Bank
 * nicht schätzbar ist (kein R_i, uneinheitliche Nennspannung).
 */
export function refBankShortCircuitCurrent(
  blocks: readonly RefBatteryBlock[],
  systemVoltageV: number
): number | null {
  const ri = refBankRi(blocks);
  const voltage = refBankVoltage(blocks, systemVoltageV);
  if (ri === null || voltage === null) return null;
  return voltage / (ri / 1000);
}

/** Leitungswiderstand Hin+Rück [Ω]. */
export function refCableLoopResistance(lengthM: number, crossSectionMm2: number): number {
  if (!(lengthM >= 0) || !(crossSectionMm2 > 0)) return 0;
  return (2 * lengthM * REF_RHO_CU) / crossSectionMm2;
}

/**
 * Kurzschlussstrom am Sicherungseinbauort [A]:
 * `I_k = U / (R_i,Bank + R_Leitung)`, `null` wenn nicht schätzbar.
 */
export function refShortCircuitAtFuse(
  blocks: readonly RefBatteryBlock[],
  fuseOffsetM: number | undefined,
  crossSectionMm2: number | undefined,
  systemVoltageV: number,
  fallbackCrossSectionMm2 = 16
): number | null {
  const ri = refBankRi(blocks);
  const voltage = refBankVoltage(blocks, systemVoltageV);
  if (ri === null || voltage === null) return null;
  const length = typeof fuseOffsetM === 'number' && fuseOffsetM > 0 ? fuseOffsetM : 0;
  const section =
    typeof crossSectionMm2 === 'number' && crossSectionMm2 > 0 ? crossSectionMm2 : fallbackCrossSectionMm2;
  return voltage / (ri / 1000 + refCableLoopResistance(length, section));
}

/** Reicht das Abschaltvermögen für den Kurzschlussstrom? `null` = nicht bewertbar. */
export function refBreakingCapacitySufficient(
  prospectiveIkA: number | null,
  breakingCapacityKA: number
): boolean | null {
  if (prospectiveIkA === null) return null;
  return prospectiveIkA <= breakingCapacityKA * 1000;
}

// ============================================================================
// Erweiterung RM-3: Serien- und Serien-Parallel-Bänke (24 V / 48 V)
// sowie DC-Sicherungsspannungsgrenzen & MRBF-Spannungsbänder (unabhängig)
// ============================================================================

export type RefBankTopology = 'single' | 'parallel' | 'series' | 'series-parallel';

export interface RefBankConfig {
  topology: RefBankTopology;
  seriesCount: number;
  parallelCount: number;
}

const REF_RI_UNIFORM_EPSILON = 1e-6;
const REF_VOLTAGE_UNIFORM_EPSILON = 0.01;

/**
 * Unabhängige Berechnung des Ersatz-Innenwiderstands [mΩ] für `single`,
 * `parallel`, `series` und `series-parallel` (24 V / 48 V).
 *
 * - `single`: R_i,0
 * - `parallel`: 1 / Σ(1 / R_i,k)
 * - `series`: Σ R_i,k
 * - `series-parallel`: (N_s / N_p) · R_i,Block bei einheitlichem Block-R_i,
 *   sonst `null` (nicht schätzbar).
 */
export function refTopologyBankRi(blocks: readonly RefBatteryBlock[], config: RefBankConfig): number | null {
  const house = refHouseBlocks(blocks);
  if (house.length === 0) return null;

  const ris: number[] = [];
  for (const block of house) {
    const ri = refBlockRi(block);
    if (ri === null || !(ri > 0)) return null;
    ris.push(ri);
  }

  switch (config.topology) {
    case 'single':
      return ris.length === 1 ? ris[0]! : null;
    case 'parallel': {
      let conductance = 0;
      for (const ri of ris) conductance += 1 / ri;
      return conductance > 0 ? 1 / conductance : null;
    }
    case 'series':
      if (config.seriesCount < 1 || ris.length !== config.seriesCount) return null;
      return ris.reduce((sum, ri) => sum + ri, 0);
    case 'series-parallel': {
      if (
        config.seriesCount < 1 ||
        config.parallelCount < 1 ||
        ris.length !== config.seriesCount * config.parallelCount
      ) {
        return null;
      }
      const ref = ris[0]!;
      if (!ris.every((ri) => Math.abs(ri - ref) <= REF_RI_UNIFORM_EPSILON)) {
        return null;
      }
      return (config.seriesCount / config.parallelCount) * ref;
    }
  }
}

/**
 * Unabhängige Berechnung der Bank-Nennspannung [V]:
 * `U_bank = N_s · U_block` für `series` und `series-parallel`, sonst `U_block`.
 * Uneinheitliche Blockspannungen liefern `null`.
 */
export function refTopologyBankVoltage(
  blocks: readonly RefBatteryBlock[],
  systemVoltageV: number,
  config: RefBankConfig
): number | null {
  const house = refHouseBlocks(blocks);
  if (house.length === 0) return null;
  const voltages = house.map((b) => b.nominalVoltageV ?? systemVoltageV);
  const ref = voltages[0]!;
  if (!voltages.every((v) => Math.abs(v - ref) <= REF_VOLTAGE_UNIFORM_EPSILON)) {
    return null;
  }
  if (config.topology === 'series' || config.topology === 'series-parallel') {
    return config.seriesCount * ref;
  }
  return ref;
}

/** Kurzschlussstrom an den Polklemmen [A] für beliebige deklarierte Banktopologie. */
export function refTopologyBankShortCircuitCurrent(
  blocks: readonly RefBatteryBlock[],
  systemVoltageV: number,
  config: RefBankConfig
): number | null {
  const ri = refTopologyBankRi(blocks, config);
  const voltage = refTopologyBankVoltage(blocks, systemVoltageV, config);
  if (ri === null || voltage === null) return null;
  return voltage / (ri / 1000);
}

/** Kurzschlussstrom am Sicherungseinbauort [A] für beliebige deklarierte Banktopologie. */
export function refTopologyShortCircuitAtFuse(
  blocks: readonly RefBatteryBlock[],
  fuseOffsetM: number | undefined,
  crossSectionMm2: number | undefined,
  systemVoltageV: number,
  config: RefBankConfig,
  fallbackCrossSectionMm2 = 16
): number | null {
  const ri = refTopologyBankRi(blocks, config);
  const voltage = refTopologyBankVoltage(blocks, systemVoltageV, config);
  if (ri === null || voltage === null) return null;
  const length = typeof fuseOffsetM === 'number' && fuseOffsetM > 0 ? fuseOffsetM : 0;
  const section =
    typeof crossSectionMm2 === 'number' && crossSectionMm2 > 0 ? crossSectionMm2 : fallbackCrossSectionMm2;
  return voltage / (ri / 1000 + refCableLoopResistance(length, section));
}

export type RefFuseType = 'ato' | 'midi' | 'mega' | 'anl' | 'mrbf' | 'classT' | 'gpv';

/** Unabhängige DC-Spannungsgrenzen je Sicherungsbauform [V] (Littelfuse + Blue Sea + IEC 60269-6). */
export const REF_FUSE_MAX_VOLTAGE_V: Readonly<Record<RefFuseType, number>> = {
  ato: 32,
  midi: 32,
  mega: 32,
  anl: 32,
  mrbf: 58,
  classT: 160,
  gpv: 1000,
};

/** Unabhängiges Abschaltvermögen je Bauform und Spannungsband [A]. */
export const REF_FUSE_BREAKING_BANDS: Readonly<
  Record<RefFuseType, readonly { readonly maxVolts: number; readonly capacityA: number }[]>
> = {
  ato: [{ maxVolts: 32, capacityA: 1_000 }],
  midi: [{ maxVolts: 32, capacityA: 2_000 }],
  mega: [{ maxVolts: 32, capacityA: 2_000 }],
  anl: [{ maxVolts: 32, capacityA: 6_000 }],
  mrbf: [
    { maxVolts: 16, capacityA: 10_000 },
    { maxVolts: 32, capacityA: 5_000 },
    { maxVolts: 58, capacityA: 2_000 },
  ],
  classT: [{ maxVolts: 160, capacityA: 20_000 }],
  gpv: [{ maxVolts: 1000, capacityA: 10_000 }],
};

export function refFuseMaxVoltageV(fuseType: RefFuseType): number {
  return REF_FUSE_MAX_VOLTAGE_V[fuseType];
}

export function refIsFuseRatedForVoltage(fuseType: RefFuseType, systemVoltageV: number): boolean {
  if (!Number.isFinite(systemVoltageV) || systemVoltageV <= 0) return false;
  return systemVoltageV <= REF_FUSE_MAX_VOLTAGE_V[fuseType];
}

export function refFuseBreakingCapacityA(fuseType: RefFuseType, systemVoltageV: number): number | null {
  if (!Number.isFinite(systemVoltageV) || systemVoltageV <= 0) return null;
  if (systemVoltageV > REF_FUSE_MAX_VOLTAGE_V[fuseType]) return null;
  const band = REF_FUSE_BREAKING_BANDS[fuseType].find((entry) => systemVoltageV <= entry.maxVolts);
  return band ? band.capacityA : null;
}

/**
 * Alle Permutationen einer Liste — die Prüfmaschine für I-E-11.
 * Bewusst als Generator über Indizes statt Rekursion über Werte (Batterien
 * können dieselben Werte tragen; es geht um Position, nicht um Gleichheit).
 *
 * Bei n! > `limit` wird abgebrochen: lieber eine benannte Teilmenge als ein
 * Test, der Minuten läuft und deshalb abgeschaltet wird.
 */
export function* refPermutations<T>(items: readonly T[], limit = 24): Generator<T[]> {
  const n = items.length;
  let produced = 0;
  const indices = items.map((_, index) => index);
  const counters = new Array<number>(n).fill(0);
  yield indices.map((index) => items[index]!);
  produced += 1;
  let i = 0;
  while (i < n) {
    if (counters[i]! < i) {
      const j = i % 2 === 0 ? 0 : counters[i]!;
      const tmp = indices[j]!;
      indices[j] = indices[i]!;
      indices[i] = tmp;
      yield indices.map((index) => items[index]!);
      produced += 1;
      if (produced >= limit) return;
      counters[i] = counters[i]! + 1;
      i = 0;
    } else {
      counters[i] = 0;
      i += 1;
    }
  }
}
