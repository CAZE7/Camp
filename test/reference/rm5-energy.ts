/**
 * test/reference/rm5-energy.ts — REFERENZMODELL 5: Kapazität, Peukert, Solar.
 *
 * Zweck
 * =====
 * Unabhängige Nachrechnung der Energie- und Ertragskette:
 *   - Batteriekapazität aus Tagesbedarf, Autarkie und Entladetiefe,
 *   - Peukert-Korrektur der nutzbaren Kapazität,
 *   - Ladestrom im Ladefenster,
 *   - Solarstrom eines Moduls (I_mp, I_sc) und der Sicherungsboden 1,5625·I_sc.
 *
 * Kein Import aus `lib/batterySizing.ts`, `lib/peukert.ts`, `lib/solar.ts`.
 *
 * Mathematische Definition
 * ------------------------
 *     E_nutz   = P_Tag · d                              [Wh]
 *     C_nom    = E_nutz / (U · DoD)                     [Ah]
 *     C_nom,Res= C_nom · (1 + r/100)
 *     C_Empf   = ceil(C_nom,Res / 5 Ah) · 5 Ah
 *     k_Faktor = min(1, (I_20 / I)^(k − 1)),  I_20 = C/20
 *     C_nutz   = C_Empf · DoD · k_Faktor                [Ah]
 *     I_Laden  = (P_Tag / (U · h_Fenster)) · f_Ladereserve
 *     I_mp     = P_Panel / U_MPP                        [A]
 *     I_sc     = Datenblatt, sonst 1,25 · I_mp          [A]
 *     I_Design = max(I_mp, 1,25 · I_sc)                 [A]
 *     I_Sicherung,min = 1,5625 · I_sc                   [A]
 *
 * Einheiten
 * ---------
 * Wh, Ah, V, A, h, W; Exponent k und Faktoren dimensionslos.
 *
 * Gültigkeitsbereich
 * ------------------
 * - Ein Batterieblock, eine Chemie, konstante Entladetiefe.
 * - Peukert nur für I > I_20 (darunter ist der Faktor 1; die Formel würde
 *   sonst > 1 liefern und Kapazität „gewinnen“).
 * - Modul mit 18 V MPP-Spannung (12-V-Systempanel).
 *
 * Bekannte Grenzen
 * ----------------
 * - **Peukert-Exponenten sind Chemie-Faustwerte (UNVERIFIED).** 1,05 / 1,12 /
 *   1,15 sind Größenordnungen aus der Literatur, keine Datenblattwerte des
 *   konkreten Blocks. Ein Datenblattwert schlägt sie.
 * - Keine Alterung, keine Temperaturwirkung auf die Kapazität, keine
 *   Zyklenzahl — das Repo modelliert das ausdrücklich nicht, und dieses Modell
 *   erfindet es nicht dazu.
 * - Die Entladetiefe je Chemie ist ein Planungswert, kein Garantiewert des
 *   Herstellers.
 * - `1,25` (I_sc-Schätzung aus I_mp) und `1,5625` (Sicherungsboden) sind
 *   **MODELLANNAHMEN**. Für 1,5625 wird landläufig NEC §690.9 angeführt; die
 *   IEC-Seite (60364-7-712) ist im Repo **nicht** belegt. Der Faktor steht
 *   deshalb hier als Modellwert, nicht als Normzitat.
 *
 * Quellen
 * -------
 * - Peukert-Gleichung: Wilhelm Peukert, 1897 — **physikalische Gleichung**,
 *   die Exponenten sind empirisch je Zelle.
 * - DoD-Werte: Planungspraxis je Chemie — **MODELLANNAHME**.
 * - 5-Ah-Raster: Marktüblichkeit (Baugrößen), **MODELLANNAHME**.
 *
 * Abweichungstoleranz
 * -------------------
 * Exakt (≤ 1e-9 relativ) gegenüber `sizeBattery`, `peukertCapacityFactor` und
 * den Solarfunktionen bei gleichen Eingaben.
 */

/** Entladetiefe je Chemie (0…1) — Planungswert, kein Garantiewert. */
export const REF_DOD: Readonly<Record<string, number>> = {
  LiFePO4: 0.9,
  AGM: 0.5,
  Gel: 0.5,
  Blei: 0.3,
};

/** Peukert-Exponent je Chemie — Chemie-Faustwert (UNVERIFIED). */
export const REF_PEUKERT_K: Readonly<Record<string, number>> = {
  LiFePO4: 1.05,
  AGM: 1.12,
  Gel: 1.15,
  Blei: 1.15,
};

/** Ladestrom-Reserve des Modells (Ladezeit-Aufschlag). */
export const REF_CHARGE_DERATING_FACTOR = 1.15;

/** Kapazitätsraster [Ah]. */
export const REF_CAPACITY_STEP_AH = 5;

/** MPP-Spannung eines 12-V-Systempanels [V]. */
export const REF_SOLAR_VMP_V = 18;

/** I_sc-Schätzung aus I_mp — MODELLANNAHME. */
export const REF_SOLAR_ISC_FALLBACK = 1.25;

/** Thermischer Solar-Leitungsstrom-Faktor — MODELLANNAHME. */
export const REF_SOLAR_CABLE_ISC_FACTOR = 1.25;

/** Sicherungsboden-Faktor — MODELLANNAHME (NEC-nah, IEC nicht belegt). */
export const REF_SOLAR_FUSE_ISC_FACTOR = 1.5625;

/** Peukert-Faktor min(1, (I_20/I)^(k−1)); 1 wenn keine Reduktion. */
export function refPeukertFactor(capacity20hAh: number, currentA: number, k: number): number {
  if (!(capacity20hAh > 0) || !(currentA > 0) || !(k >= 1)) return 1;
  const referenceCurrent = capacity20hAh / 20;
  if (currentA <= referenceCurrent) return 1;
  return Math.min(1, Math.pow(referenceCurrent / currentA, k - 1));
}

export interface RefBatteryInput {
  dailyEnergyWh: number;
  autonomyDays: number;
  systemVoltageV: number;
  chemistry: string;
  reservePercent?: number;
  referenceCurrentA?: number;
  chargeWindowHours?: number;
  /** Expliziter Peukert-Exponent (Datenblatt) schlägt den Chemie-Anker. */
  peukertExponent?: number;
}

export interface RefBatteryResult {
  requiredUsableWh: number;
  dodFraction: number;
  requiredNominalAh: number;
  requiredNominalWithReserveAh: number;
  recommendedNominalAh: number;
  peukertFactor: number;
  usableAh: number;
  chargeCurrentA: number;
}

/**
 * Kapazitätsbemessung inklusive Peukert und Ladestrom.
 *
 * @throws RangeError bei nicht-positiven Eingaben, unbekannter Chemie oder
 *   Reserve außerhalb 0…50 % — ein geratener Wert wäre keine Bemessung.
 */
export function refSizeBattery(input: RefBatteryInput): RefBatteryResult {
  const {
    dailyEnergyWh,
    autonomyDays,
    systemVoltageV,
    chemistry,
    reservePercent = 0,
    chargeWindowHours = 5,
  } = input;

  if (!(dailyEnergyWh > 0)) throw new RangeError(`refSizeBattery: Tagesbedarf > 0 (${dailyEnergyWh})`);
  if (!(autonomyDays > 0)) throw new RangeError(`refSizeBattery: Autarkietage > 0 (${autonomyDays})`);
  if (!(systemVoltageV > 0)) throw new RangeError(`refSizeBattery: Systemspannung > 0 (${systemVoltageV})`);
  if (!(chargeWindowHours > 0))
    throw new RangeError(`refSizeBattery: Ladefenster > 0 (${chargeWindowHours})`);
  if (!(reservePercent >= 0 && reservePercent <= 50)) {
    throw new RangeError(`refSizeBattery: Reserve 0…50 % (${reservePercent})`);
  }

  const dodFraction = REF_DOD[chemistry];
  if (dodFraction === undefined) {
    throw new RangeError(`refSizeBattery: unbekannte Chemie „${chemistry}“`);
  }

  const requiredUsableWh = dailyEnergyWh * autonomyDays;
  const requiredNominalAh = requiredUsableWh / (systemVoltageV * dodFraction);
  const requiredNominalWithReserveAh = requiredNominalAh * (1 + reservePercent / 100);
  const recommendedNominalAh =
    Math.ceil(requiredNominalWithReserveAh / REF_CAPACITY_STEP_AH) * REF_CAPACITY_STEP_AH;

  const averageCurrentA =
    input.referenceCurrentA !== undefined && input.referenceCurrentA > 0
      ? input.referenceCurrentA
      : dailyEnergyWh / systemVoltageV / 24;

  const k = input.peukertExponent ?? REF_PEUKERT_K[chemistry] ?? REF_PEUKERT_K['LiFePO4']!;
  const peukertFactor = refPeukertFactor(recommendedNominalAh, averageCurrentA, k);
  const chargeCurrentA = (dailyEnergyWh / (systemVoltageV * chargeWindowHours)) * REF_CHARGE_DERATING_FACTOR;

  return {
    requiredUsableWh,
    dodFraction,
    requiredNominalAh,
    requiredNominalWithReserveAh,
    recommendedNominalAh,
    peukertFactor,
    usableAh: recommendedNominalAh * dodFraction * peukertFactor,
    chargeCurrentA,
  };
}

/** I_mp = P / 18 V [A]. */
export function refSolarImp(watts: number): number {
  return watts / REF_SOLAR_VMP_V;
}

/** I_sc: Datenblatt, sonst 1,25 · I_mp [A]. */
export function refSolarIsc(watts: number, iscFromDatasheet?: number): number {
  return iscFromDatasheet !== undefined && iscFromDatasheet > 0
    ? iscFromDatasheet
    : refSolarImp(watts) * REF_SOLAR_ISC_FALLBACK;
}

/** Thermischer Leitungsstrom der Panel-Zuleitung [A]. */
export function refSolarDesignCurrent(watts: number, iscFromDatasheet?: number): number {
  return Math.max(refSolarImp(watts), refSolarIsc(watts, iscFromDatasheet) * REF_SOLAR_CABLE_ISC_FACTOR);
}

/** Mindest-Sicherungsstrom der Panel-Zuleitung [A]. */
export function refSolarFuseFloor(watts: number, iscFromDatasheet?: number): number {
  return refSolarIsc(watts, iscFromDatasheet) * REF_SOLAR_FUSE_ISC_FACTOR;
}

/**
 * Kalte Leerlaufspannung eines Moduls bei Auslegungs-Mindesttemperatur [V]:
 * `U_oc(T) = U_oc,STC · (1 + TK · (T − 25 °C))` mit TK < 0.
 *
 * @throws RangeError bei positivem TK — ein Modul, dessen Spannung in der Kälte
 *   STEIGT, gibt es bei c-Si nicht; ein solcher Wert ist ein Eingabefehler.
 */
export function refColdVoc(input: {
  vocStcV: number;
  tempCoeffPerKelvin: number;
  designMinTemperatureC: number;
  stcTemperatureC?: number;
}): number {
  const stc = input.stcTemperatureC ?? 25;
  if (!(input.tempCoeffPerKelvin < 0)) {
    throw new RangeError(`refColdVoc: TK muss negativ sein (${input.tempCoeffPerKelvin})`);
  }
  return input.vocStcV * (1 + input.tempCoeffPerKelvin * (input.designMinTemperatureC - stc));
}

// ============================================================================
// Erweiterung RM-5: 12/24/48-V-Solarstrings, MPPT-Ladestrom, Solar-Sizing
// ============================================================================

/** Winterertragsfaktor (35 % des Sommerertrags) — MODELLANNAHME. */
export const REF_SOLAR_WINTER_REDUCTION = 0.35;

/** Standard-Tagesertrag [kWh/kWp/Tag] im Solarrechner — Eingabestandard. */
export const REF_DEFAULT_YIELD_KWH_PER_KWP_DAY = 3.0;

/** Bezugsleistung für kWp [W]. */
export const REF_KWP_WATTS = 1000;

/** Nominale 12-V-Batteriespannung für MPPT-Ladestromberechnung [V] (LiFePO4 4s). */
export const REF_DEFAULT_SYSTEM_VOLTAGE_V = 12.8;

/** Skalierte MPP-Bezugsspannung für 12 V (18 V), 24 V (36 V) und 48 V (72 V). */
export function refScaledMppVoltage(systemVoltageV: number): number {
  if (!(systemVoltageV > 0)) {
    throw new RangeError(`refScaledMppVoltage: Systemspannung > 0 (${systemVoltageV})`);
  }
  return REF_SOLAR_VMP_V * (systemVoltageV / 12);
}

/** Skalierte nominale Batteriespannung für 12 V (12,8 V), 24 V (25,6 V) und 48 V (51,2 V). */
export function refScaledChargeVoltage(systemVoltageV: number): number {
  if (!(systemVoltageV > 0)) {
    throw new RangeError(`refScaledChargeVoltage: Systemspannung > 0 (${systemVoltageV})`);
  }
  return REF_DEFAULT_SYSTEM_VOLTAGE_V * (systemVoltageV / 12);
}

/**
 * Mehr-Panel-String-Kennwerte (Reihe × Parallel) für 12-V-, 24-V- und 48-V-Systeme.
 * Reihenschaltung addiert U_mpp, Parallelschaltung addiert I_mp.
 */
export function refSolarStringMetrics(input: {
  panelWatts: number;
  seriesCount: number;
  parallelCount: number;
  panelVmpV?: number;
}): { totalWatts: number; stringVoltageV: number; stringCurrentA: number } {
  const vmp = input.panelVmpV ?? REF_SOLAR_VMP_V;
  if (!(input.panelWatts > 0) || !(vmp > 0) || !(input.seriesCount >= 1) || !(input.parallelCount >= 1)) {
    throw new RangeError('refSolarStringMetrics: positive Parameter erforderlich');
  }
  const panelImp = input.panelWatts / vmp;
  return {
    totalWatts: input.panelWatts * input.seriesCount * input.parallelCount,
    stringVoltageV: vmp * input.seriesCount,
    stringCurrentA: panelImp * input.parallelCount,
  };
}

/**
 * Unabhängiger MPPT-Batterieladestrom auf der Batteriesammelschiene [A]:
 *   I_Bat = (P_PV · η_MPPT) / U_Bat
 * (Unabhängig von der PV-String-Spannung; MPPT setzt PV-Leistung auf Batteriespannung um.)
 */
export function refMpptBatteryChargeCurrent(
  peakWatts: number,
  batteryVoltageV: number,
  mpptEfficiency = 1
): number {
  if (!(peakWatts >= 0) || !(batteryVoltageV > 0) || !(mpptEfficiency > 0 && mpptEfficiency <= 1)) {
    throw new RangeError('refMpptBatteryChargeCurrent: ungültige Eingaben');
  }
  return (peakWatts * mpptEfficiency) / batteryVoltageV;
}

/** Mindest-Nennstrom eines MPPT-Reglers im Handoff (0,1-A-Aufrundung ohne Wirkungsgradabschlag). */
export function refRequiredMpptAmps(solarWatts: number, systemVoltageV: number): number {
  if (
    !Number.isFinite(solarWatts) ||
    solarWatts <= 0 ||
    !Number.isFinite(systemVoltageV) ||
    systemVoltageV <= 0
  ) {
    return 0;
  }
  return Math.ceil((solarWatts / systemVoltageV) * 10) / 10;
}

export interface RefSolarSizingInput {
  dailyEnergyWh: number;
  yieldKwhPerKwpDay?: number;
  systemVoltageV: number;
  panelWatts?: number;
  winterDesign?: boolean;
  deratePercent?: number;
  mpptEfficiency?: number;
}

export interface RefSolarSizingResult {
  effectiveYieldKwhPerKwpDay: number;
  seasonFactor: number;
  requiredPeakWatts: number;
  recommendedPeakWatts: number;
  panelCount: number;
  effectiveMppVoltageV: number;
  effectiveChargeVoltageV: number;
  expectedChargeCurrentA: number;
  coverageFactor: number;
}

/** Unabhängige Nachrechnung von `sizeSolarArray` für 12 V, 24 V und 48 V. */
export function refSizeSolarArray(input: RefSolarSizingInput): RefSolarSizingResult {
  const {
    dailyEnergyWh,
    yieldKwhPerKwpDay,
    systemVoltageV,
    panelWatts = 100,
    winterDesign = false,
    deratePercent = 0,
    mpptEfficiency = REF_DEFAULT_MPPT_EFFICIENCY,
  } = input;

  const baseYieldKwhPerKwpDay =
    yieldKwhPerKwpDay !== undefined ? yieldKwhPerKwpDay : winterDesign ? 0.63 : 4.2;

  if (!(dailyEnergyWh > 0) || !(baseYieldKwhPerKwpDay > 0) || !(systemVoltageV > 0) || !(panelWatts > 0)) {
    throw new RangeError('refSizeSolarArray: positive Eingaben erforderlich');
  }
  if (!(deratePercent >= 0 && deratePercent <= 70)) {
    throw new RangeError(`refSizeSolarArray: Abschlag 0…70 % (${deratePercent})`);
  }
  if (!Number.isFinite(mpptEfficiency) || mpptEfficiency <= 0 || mpptEfficiency > 1) {
    throw new RangeError(`refSizeSolarArray: MPPT-Wirkungsgrad (0, 1] (${mpptEfficiency})`);
  }

  const seasonFactor = baseYieldKwhPerKwpDay / 4.2;
  const effectiveYieldKwhPerKwpDay = baseYieldKwhPerKwpDay * (1 - deratePercent / 100);
  const yieldWhPerKwpDay = effectiveYieldKwhPerKwpDay * 1000 * mpptEfficiency;
  const requiredPeakWatts = (dailyEnergyWh / yieldWhPerKwpDay) * REF_KWP_WATTS * REF_CHARGE_DERATING_FACTOR;
  const panelCount = Math.max(1, Math.ceil(requiredPeakWatts / panelWatts));
  const recommendedPeakWatts = panelCount * panelWatts;
  const effectiveMppVoltageV = refScaledMppVoltage(systemVoltageV);
  const effectiveChargeVoltageV = refScaledChargeVoltage(systemVoltageV);
  const expectedChargeCurrentA = refMpptBatteryChargeCurrent(
    recommendedPeakWatts,
    effectiveChargeVoltageV,
    mpptEfficiency
  );
  const expectedYieldWh = (recommendedPeakWatts / REF_KWP_WATTS) * yieldWhPerKwpDay;

  return {
    effectiveYieldKwhPerKwpDay,
    seasonFactor,
    requiredPeakWatts,
    recommendedPeakWatts,
    panelCount,
    effectiveMppVoltageV,
    effectiveChargeVoltageV,
    expectedChargeCurrentA,
    coverageFactor: expectedYieldWh / (dailyEnergyWh * REF_CHARGE_DERATING_FACTOR),
  };
}

// ============================================================================
// Erweiterung RM-5: Wechselrichter-Dimensionierung (Anlaufstrom & DC-Strom)
// ============================================================================

/** Wechselrichter-Wirkungsgrad η — MODELLANNAHME. */
export const REF_INVERTER_EFFICIENCY = 0.85;

/** Entladeschlussspannungsfaktor U_min / U_nenn (12,8 V → 12,0 V) — MODELLANNAHME. */
export const REF_DISCHARGE_VOLTAGE_FACTOR = 0.9375;

/** Anlaufstrom-Multiplikatoren je Lastkategorie — MODELLANNAHME. */
export const REF_SURGE_MULTIPLIERS: Readonly<Record<string, number>> = {
  resistive: 1,
  electronics: 1.25,
  motor: 3,
  pump: 4,
  compressor: 5,
};

export interface RefInverterLoad {
  watts: number;
  loadCategory?: string;
  surgeMultiplier?: number;
}

export function refEffectiveSurgeMultiplier(
  load: Pick<RefInverterLoad, 'loadCategory' | 'surgeMultiplier'>
): number {
  if (
    typeof load.surgeMultiplier === 'number' &&
    Number.isFinite(load.surgeMultiplier) &&
    load.surgeMultiplier >= 1 &&
    load.surgeMultiplier <= 10
  ) {
    return load.surgeMultiplier;
  }
  if (load.loadCategory && REF_SURGE_MULTIPLIERS[load.loadCategory] !== undefined) {
    return REF_SURGE_MULTIPLIERS[load.loadCategory]!;
  }
  return 1;
}

export function refSizeInverter(input: {
  loads: readonly RefInverterLoad[];
  systemVoltageV: number;
  efficiency?: number;
}): {
  continuousWatts: number;
  peakSurgeWatts: number;
  dcInputAmps: number;
  peakDcInputAmps: number;
  floorVoltageV: number;
  efficiency: number;
} {
  const efficiency = input.efficiency ?? REF_INVERTER_EFFICIENCY;
  if (!(input.systemVoltageV > 0) || !Number.isFinite(input.systemVoltageV)) {
    throw new RangeError('refSizeInverter: Systemspannung > 0');
  }
  if (!(efficiency > 0 && efficiency <= 1) || !Number.isFinite(efficiency)) {
    throw new RangeError('refSizeInverter: Wirkungsgrad (0, 1]');
  }

  let continuousWatts = 0;
  let maxExtraSurgeWatts = 0;
  for (const load of input.loads) {
    if (!Number.isFinite(load.watts) || load.watts < 0) {
      throw new RangeError('refSizeInverter: Verbraucherleistung ≥ 0');
    }
    if (load.watts === 0) continue;
    const k = refEffectiveSurgeMultiplier(load);
    continuousWatts += load.watts;
    const extra = load.watts * (k - 1);
    if (extra > maxExtraSurgeWatts) maxExtraSurgeWatts = extra;
  }

  const peakSurgeWatts = continuousWatts + maxExtraSurgeWatts;
  const floorVoltageV = input.systemVoltageV * REF_DISCHARGE_VOLTAGE_FACTOR;
  const dcInputAmps = continuousWatts > 0 ? continuousWatts / (floorVoltageV * efficiency) : 0;
  const peakDcInputAmps = peakSurgeWatts > 0 ? peakSurgeWatts / (floorVoltageV * efficiency) : 0;

  return {
    continuousWatts,
    peakSurgeWatts,
    dcInputAmps,
    peakDcInputAmps,
    floorVoltageV,
    efficiency,
  };
}

// ============================================================================
// Erweiterung RM-5: Netto-Tagesenergiebilanz & 5-Tage-SoC-Verlauf
// ============================================================================

/** Standard-MPPT-Wirkungsgrad — MODELLANNAHME. */
export const REF_DEFAULT_MPPT_EFFICIENCY = 0.95;

/** Sichtbare Ertragspresets [kWh/kWp/Tag] — MODELLANNAHME. */
export const REF_SOLAR_YIELD_PRESETS: Readonly<
  Record<string, { yieldKwhPerKwpDay: number; isWinter: boolean }>
> = {
  summer_central_eu: { yieldKwhPerKwpDay: 4.2, isWinter: false },
  transition_central_eu: { yieldKwhPerKwpDay: 2.0, isWinter: false },
  winter_flat_roof: { yieldKwhPerKwpDay: 0.63, isWinter: true },
  winter_southern_eu: { yieldKwhPerKwpDay: 2.5, isWinter: false },
};

export function refDailyConsumptionAh(input: {
  dcConsumers: ReadonlyArray<{ watts: number; hours: number; isHeater?: boolean }>;
  acConsumers: ReadonlyArray<{ watts: number; hours: number }>;
  inverters?: ReadonlyArray<{ idleWatts: number; hours?: number }>;
  systemVoltageV: number;
  isWinter: boolean;
}): { dcAh: number; acAh: number; idleAh: number; totalAh: number } {
  let dcAh = 0;
  for (const c of input.dcConsumers) {
    if (!(c.watts > 0) || !(c.hours > 0)) continue;
    const factor = input.isWinter && c.isHeater ? 2 : 1;
    dcAh += (c.watts / input.systemVoltageV) * c.hours * factor;
  }
  let acAh = 0;
  let maxAcHours = 0;
  for (const c of input.acConsumers) {
    if (!(c.watts > 0) || !(c.hours > 0)) continue;
    if (c.hours > maxAcHours) maxAcHours = c.hours;
    acAh += ((c.watts / input.systemVoltageV) * c.hours) / REF_INVERTER_EFFICIENCY;
  }
  let idleAh = 0;
  for (const inv of input.inverters ?? []) {
    if (!(inv.idleWatts > 0)) continue;
    const h =
      inv.hours !== undefined
        ? Math.min(24, Math.max(0, inv.hours))
        : maxAcHours > 0
          ? Math.min(24, maxAcHours)
          : 24;
    idleAh += (inv.idleWatts * h) / input.systemVoltageV;
  }
  return { dcAh, acAh, idleAh, totalAh: dcAh + acAh + idleAh };
}

export function refDailyRechargeAh(input: {
  installedSolarWp: number;
  yieldKwhPerKwpDay: number;
  mpptEfficiency?: number;
  systemVoltageV: number;
  b2bAmpsHours?: ReadonlyArray<{ amps: number; hours: number }>;
  shoreAmpsHours?: ReadonlyArray<{ amps: number; hours: number }>;
}): { solarAh: number; b2bAh: number; shoreAh: number; totalAh: number } {
  const eta = input.mpptEfficiency ?? REF_DEFAULT_MPPT_EFFICIENCY;
  const solarWh = input.installedSolarWp * input.yieldKwhPerKwpDay * eta;
  const solarAh = solarWh / input.systemVoltageV;
  let b2bAh = 0;
  for (const b of input.b2bAmpsHours ?? []) {
    if (b.amps > 0 && b.hours > 0) b2bAh += (b.amps * Math.min(24, b.hours)) / REF_CHARGE_DERATING_FACTOR;
  }
  let shoreAh = 0;
  for (const s of input.shoreAmpsHours ?? []) {
    if (s.amps > 0 && s.hours > 0) shoreAh += (s.amps * Math.min(24, s.hours)) / REF_CHARGE_DERATING_FACTOR;
  }
  return { solarAh, b2bAh, shoreAh, totalAh: solarAh + b2bAh + shoreAh };
}

export function refFiveDaySoc(input: {
  nominalCapacityAh: number;
  netBalanceAh: number;
  dodLimitPercent: number;
}): { endOfDaySocPercents: number[]; firstDodBreachDay: number | null } {
  const dodFloor = Math.max(0, Math.min(100, 100 - input.dodLimitPercent));
  const socs: number[] = [];
  let firstBreach: number | null = null;
  let soc = 100;
  for (let day = 1; day <= 5; day++) {
    if (input.nominalCapacityAh > 0) {
      const deltaPercent = (input.netBalanceAh / input.nominalCapacityAh) * 100;
      soc = Math.max(0, Math.min(100, soc + deltaPercent));
    } else if (input.netBalanceAh < 0) {
      soc = 0;
    }
    socs.push(soc);
    if (firstBreach === null && soc <= dodFloor) {
      firstBreach = day;
    }
  }
  return { endOfDaySocPercents: socs, firstDodBreachDay: firstBreach };
}

// ============================================================================
// Erweiterung RM-5: Ladebooster-Sizing & Powerstation-Energiebilanz
// ============================================================================

/** Zuschlagfaktor (20 %) für die Konstantspannungsphase — MODELLANNAHME. */
export const REF_LADEBOOSTER_CV_FACTOR = 1.2;

/** Standard-DC-DC-Wirkungsgrad (90 %) — MODELLANNAHME. */
export const REF_DCDC_EFFICIENCY = 0.9;

/** Standard-Fahrzeug-Grundlast [A] — MODELLANNAHME. */
export const REF_VEHICLE_BASE_LOAD_A = 20;

/** C-Raten-Fenster je Chemie für den Ladebooster-Rechner. */
export const REF_LADEBOOSTER_WINDOWS: Readonly<
  Record<'lifepo4' | 'lead', { readonly min: number; readonly max: number }>
> = {
  lifepo4: { min: 0.3, max: 0.5 },
  lead: { min: 0.2, max: 0.3 },
};

/** Unabhängige Einordnung des Ziel-Ladestroms in eine Ladebooster-Geräteklasse. */
export function refClassifyLadeboosterDeviceClass(currentA: number): string {
  if (currentA <= 35) return '30-A-Klasse';
  if (currentA <= 75) return '60–70-A-Klasse';
  if (currentA <= 100) return '90-A-Klasse';
  if (currentA <= 130) return '100–120-A-Klasse';
  return 'über 120 A – Einzelfall prüfen';
}

export interface RefLadeboosterSizingResult {
  minCurrentA: number;
  maxCurrentA: number;
  targetCurrentA: number;
  sizedCurrentA: number;
  cRate: number;
  deviceClass: string;
  windowPosition: 'below' | 'within' | 'above';
  boosterInputA: number;
  totalAlternatorLoadA: number;
  alternatorUtilizationPercent: number;
  alternatorState: 'ok' | 'warn' | 'bad';
}

/**
 * Unabhängige Nachrechnung des Ladebooster-Rechners (`lib/ladeboosterSizing.ts`):
 * C-Raten-Klemme, CV-Phase (1,2×), Geräteklasse und Lichtmaschinen-Auslastung.
 */
export function refLadeboosterSizing(input: {
  batteryAh: number;
  chemistry: 'lifepo4' | 'lead';
  driveHours: number;
  alternatorA: number;
}): RefLadeboosterSizingResult {
  const win = REF_LADEBOOSTER_WINDOWS[input.chemistry];
  const minCurrentA = input.batteryAh * win.min;
  const maxCurrentA = input.batteryAh * win.max;
  const targetCurrentA = (input.batteryAh / input.driveHours) * REF_LADEBOOSTER_CV_FACTOR;
  const sizedCurrentA = Math.min(maxCurrentA, Math.max(minCurrentA, targetCurrentA));
  const cRate = targetCurrentA / input.batteryAh;
  const windowPosition: 'below' | 'within' | 'above' =
    targetCurrentA > maxCurrentA ? 'above' : targetCurrentA < minCurrentA ? 'below' : 'within';

  const boosterInputA = sizedCurrentA > 0 ? sizedCurrentA / REF_DCDC_EFFICIENCY : 0;
  const totalAlternatorLoadA = boosterInputA + REF_VEHICLE_BASE_LOAD_A;
  const alternatorUtilizationPercent =
    input.alternatorA > 0 ? (totalAlternatorLoadA / input.alternatorA) * 100 : 0;
  const alternatorState: 'ok' | 'warn' | 'bad' =
    alternatorUtilizationPercent > 100 ? 'bad' : alternatorUtilizationPercent > 80 ? 'warn' : 'ok';

  return {
    minCurrentA,
    maxCurrentA,
    targetCurrentA,
    sizedCurrentA,
    cRate,
    deviceClass: refClassifyLadeboosterDeviceClass(sizedCurrentA),
    windowPosition,
    boosterInputA,
    totalAlternatorLoadA,
    alternatorUtilizationPercent,
    alternatorState,
  };
}

/**
 * Unabhängige Nachrechnung der Powerstation-Kapazitätsaggregation
 * (kombiniert optionale klassische Hausbank mit 1..n Powerstations).
 */
export function refPowerstationBatteryStats(input: {
  baseNominalAh?: number;
  baseUsableAh?: number;
  baseEffectiveDod?: number;
  powerstations: ReadonlyArray<{ capacityWh: number; chemistry?: string }>;
  systemVoltageV: number;
}): { nominalCapacityAh: number; usableCapacityAh: number; effectiveDod: number } {
  const baseNominal = input.baseNominalAh ?? 0;
  const baseUsable = input.baseUsableAh ?? 0;
  const baseDod = input.baseEffectiveDod ?? 0;

  let psNominalAh = 0;
  let psUsableAh = 0;
  let psWeightedDod = 0;

  for (const ps of input.powerstations) {
    if (!(ps.capacityWh > 0)) continue;
    const dod = ps.chemistry !== undefined && ps.chemistry in REF_DOD ? REF_DOD[ps.chemistry]! : 0.9;
    const ah = ps.capacityWh / input.systemVoltageV;
    psNominalAh += ah;
    psUsableAh += ah * dod;
    psWeightedDod += ah * dod;
  }

  const nominalCapacityAh = baseNominal + psNominalAh;
  const usableCapacityAh = baseUsable + psUsableAh;
  const effectiveDod =
    nominalCapacityAh > 0 ? (baseNominal * baseDod + psWeightedDod) / nominalCapacityAh : baseDod;

  return { nominalCapacityAh, usableCapacityAh, effectiveDod };
}

/**
 * Unabhängige Nachrechnung des stromgewichteten MPPT-Wirkungsgrads über
 * MPPT-Regler und Powerstations (Powerstation nutzt `REF_DEFAULT_MPPT_EFFICIENCY`).
 */
export function refWeightedMpptEfficiency(
  controllers: ReadonlyArray<{ kind: 'mppt' | 'powerstation'; efficiency?: number; amps?: number }>
): number {
  let weightedSum = 0;
  let totalAmps = 0;
  let fallbackSum = 0;
  let count = 0;

  for (const ctrl of controllers) {
    const rawEff = ctrl.kind === 'powerstation' ? REF_DEFAULT_MPPT_EFFICIENCY : ctrl.efficiency;
    let eff = REF_DEFAULT_MPPT_EFFICIENCY;
    if (typeof rawEff === 'number' && Number.isFinite(rawEff) && rawEff > 0 && rawEff <= 100) {
      eff = rawEff > 1 ? rawEff / 100 : rawEff;
    }
    const a = typeof ctrl.amps === 'number' && Number.isFinite(ctrl.amps) && ctrl.amps > 0 ? ctrl.amps : 0;
    count += 1;
    fallbackSum += eff;
    if (a > 0) {
      weightedSum += a * eff;
      totalAmps += a;
    }
  }

  if (totalAmps > 0) return weightedSum / totalAmps;
  if (count > 0) return fallbackSum / count;
  return REF_DEFAULT_MPPT_EFFICIENCY;
}

// ============================================================================
// Erweiterung RM-5: Europäische 12-Monats-Flachdach-Solarkurven (5 Regionen)
// ============================================================================

export type RefSolarRegionId =
  'scandinavia' | 'northern_germany' | 'central_europe' | 'alpine' | 'southern_europe';

/** Unabhängige 12-Monats-Referenzkurven (kWh/kWp/Tag, horizontal 0° Flachdach). */
export const REF_REGIONAL_MONTHLY_YIELD: Readonly<Record<RefSolarRegionId, readonly number[]>> = {
  scandinavia: [0.25, 0.65, 1.55, 2.75, 3.65, 4.05, 3.85, 3.05, 1.95, 0.95, 0.38, 0.2],
  northern_germany: [0.52, 1.05, 1.9, 2.95, 3.7, 4.0, 3.85, 3.3, 2.35, 1.35, 0.7, 0.44],
  central_europe: [0.78, 1.32, 2.1, 3.15, 3.85, 4.2, 4.1, 3.55, 2.6, 1.6, 0.95, 0.63],
  alpine: [0.95, 1.55, 2.45, 3.35, 4.05, 4.4, 4.3, 3.75, 2.85, 1.85, 1.12, 0.8],
  southern_europe: [1.95, 2.55, 3.55, 4.45, 5.15, 5.55, 5.45, 4.9, 3.95, 2.9, 2.15, 1.8],
};

/** Relativer Ertragsfaktor bezogen auf Mitteleuropa Juni (4,20 kWh/kWp/Tag), geklemmt auf [0, 1]. */
export function refRegionalSolarFactor(regionId: RefSolarRegionId, month: number): number {
  const curve = REF_REGIONAL_MONTHLY_YIELD[regionId];
  const yieldVal = curve[month - 1];
  if (yieldVal === undefined || !(yieldVal >= 0)) {
    throw new RangeError(`refRegionalSolarFactor: ungültiger Monat ${month}`);
  }
  return Math.min(1, yieldVal / 4.2);
}
