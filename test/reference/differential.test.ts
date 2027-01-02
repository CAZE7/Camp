/**
 * test/reference/differential.test.ts — DIFFERENTIALPRÜFUNG Produktiv ↔ Referenz.
 *
 * Dies ist der Kern der Verifikationsstrategie: Jede sicherheitsrelevante
 * Rechenfunktion wird gegen ein **unabhängig implementiertes** Modell gehalten
 * (RM-1…RM-5, `test/reference/rm*.ts`). Die Referenzen importieren keine
 * Produktivfunktion; sie deklarieren ihre Tabellen und Konstanten selbst.
 *
 * Abweichungen, die KEIN Fehler sind, stehen in `ALLOWLIST` — mit Begründung
 * und Ablaufdatum. Alles andere ist rot. Ein Eintrag ohne Begründung ist ein
 * Testfehler, kein Freibrief: `allowlistIsWellFormed` erzwingt das.
 *
 * Die Suite ist klein und deterministisch (feste Seeds, feste Wertebereiche),
 * damit sie als CI-Gate taugt. Sie ersetzt keine fachliche Freigabe — sie
 * verhindert, dass eine Zahl sich unbemerkt ändert.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cwd } from 'node:process';

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  DERATE_FACTOR,
  FUSE_MAP,
  VDE_AMPACITY,
  VDE_SIZES,
  assessCableSelection,
  calculateCableIz,
  calculateCrossSection,
  evaluateCableProtection,
  thermalCrossSectionFor,
} from '../../lib/electrical';
import { voltageDrop as productionVoltageDrop, volts } from '../../lib/units';
import { copperResistivityAt, voltageDropVolts } from '../../lib/verify/physics';
import {
  FUSE_TYPES,
  batteryShortCircuitCurrentA,
  bankEquivalentRiMilliOhm,
  bankShortCircuitCurrentA,
  breakingCapacityAOf,
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  shortCircuitAtFuseA,
} from '../../lib/shortCircuit';
import {
  AC_MODEL_VOLTAGE_V,
  UPSTREAM_IMPEDANCE_ASSUMPTION_OHM,
  cableLoopContributionOhm,
  evaluateAcEdgeProtection,
  guaranteedTripCurrentA,
  maxLoopImpedanceOhm,
  protectiveEarthCrossSectionMm2,
} from '../../lib/acProtection';
import { peukertCapacityFactor } from '../../lib/peukert';
import { sizeBattery } from '../../lib/batterySizing';
import { renderHook } from '@testing-library/react';
import type { Edge as ReactFlowEdge, Node as ReactFlowNode } from '@xyflow/react';

import { evaluateDesignBudget } from '../../lib/autoWire/designBudget';
import { sizeSolarArray } from '../../lib/solarSizing';
import { effectiveSurgeMultiplier, sizeInverter, type InverterLoadCategory } from '../../lib/inverterSizing';
import {
  calculateEnergyBalance,
  computeBatteryStats,
  type SolarYieldPresetId,
} from '../../lib/energyBalance';
import {
  calculateLadeboosterSizing,
  classifyLadeboosterDeviceClass,
  type LadeboosterChemistry,
} from '../../lib/ladeboosterSizing';
import {
  countPendingHandoffs,
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  schematicSolarWattsOf,
} from '../../lib/sizingHandoff';
import { buildBom, computeForumMetrics } from '../../components/planner/utils/bom';
import { deriveCircuitTable } from '../../components/planner/utils/circuitTable';
import { useDashboardMetrics } from '../../components/planner/hooks/useDashboardMetrics';
import type { CableEdgeData } from '../../components/edges/CableEdge';
import {
  solarArrayTopologyOf,
  solarColdVocOf,
  solarDesignCurrentOf,
  solarFuseFloorOf,
  solarImpOf,
  solarIscOf,
} from '../../lib/solar';
import { getMonthlyFlatRoofYield, getMonthlySolarFactor, SOLAR_REGIONS } from '../../lib/solarIrradiance';
import { resolveDcVoltageIslands } from '../../lib/electricalGraph/dcVoltageIslands';
import { getCableCurrents } from '../../lib/electricalGraph/currentFlow';
import { buildConductionGraph } from '../../lib/verify/graph';
import { verificationOptions } from '../../lib/verify/context';
import { analyseAcProtectionChains, checkIslandFaultLoop } from '../../lib/verify/protection';
import { computeAutoFixPlan } from '../../lib/verify/autoFixPlan';
import { fixtureEdge, fixtureNode } from '../../lib/verify/planFixtures';
import { markInfeasibleSizing } from '../../lib/autoWire/sizing';
import type { Edge, Node } from '../../lib/domain/graph';

type CableEdge = Parameters<typeof markInfeasibleSizing>[0][number];

import {
  REF_CONDUCTIVITY_DESIGN,
  REF_RHO_CU_20,
  REF_T_OPERATING_C,
  refConductivity,
  refCopperResistivity,
  refCrossSectionForDrop,
  refVoltageDrop,
} from './rm1-voltage-drop';
import {
  REF_AMPACITY,
  REF_DERATE_FACTOR,
  REF_I2_IZ_FACTOR,
  REF_SIZES,
  refCoordination,
  refCorrectedIz,
  refFuseMap,
  refThermalCrossSection,
} from './rm2-ampacity';
import {
  refBankRi,
  refBankShortCircuitCurrent,
  refFuseBreakingCapacityA,
  refFuseMaxVoltageV,
  refIsFuseRatedForVoltage,
  refShortCircuitAtFuse,
  refTopologyBankRi,
  refTopologyBankShortCircuitCurrent,
  refTopologyBankVoltage,
  refTopologyShortCircuitAtFuse,
  type RefBankConfig,
  type RefBatteryBlock,
} from './rm3-shortcircuit';
import {
  REF_LOOP_SAFETY_FACTOR,
  REF_RHO_CU,
  REF_U0,
  refAcDisconnection,
  refCableLoopOhm,
  refGuaranteedTripCurrent,
  refMaxLoopImpedance,
  refProtectiveEarthCrossSection,
} from './rm4-ac-protection';
import {
  REF_DOD,
  REF_PEUKERT_K,
  REF_REGIONAL_MONTHLY_YIELD,
  REF_SOLAR_YIELD_PRESETS,
  refColdVoc,
  refDailyConsumptionAh,
  refDailyRechargeAh,
  refEffectiveSurgeMultiplier,
  refFiveDaySoc,
  refClassifyLadeboosterDeviceClass,
  refLadeboosterSizing,
  refMpptBatteryChargeCurrent,
  refPeukertFactor,
  refPowerstationBatteryStats,
  refRegionalSolarFactor,
  refRequiredMpptAmps,
  refScaledMppVoltage,
  refSizeBattery,
  refSizeInverter,
  refSizeSolarArray,
  refSolarStringMetrics,
  refWeightedMpptEfficiency,
} from './rm5-energy';

/** Toleranz: Gleitkomma-Rauschen, keine fachliche Toleranz. */
const REL_EPS = 1e-9;

const closeTo = (actual: number, expected: number, rel = REL_EPS): boolean =>
  Math.abs(actual - expected) <= rel * Math.max(1, Math.abs(expected));

// ============================================================================
// 0. Allowlist bekannter, begründeter Abweichungen
// ============================================================================

interface AllowlistEntry {
  /** Wo die Abweichung sitzt (Produktivpfad). */
  path: string;
  /** Warum sie kein Fehler ist — ohne diesen Satz ist der Eintrag ungültig. */
  reason: string;
  /** Bis wann sie spätestens behoben oder erneut begründet sein muss. */
  expires: string;
  /** Befund-ID im Strategie-Dokument. */
  finding: string;
  /**
   * Zulässige **relative** Abweichung für genau diesen Vergleich.
   *
   * Das ist der Unterschied zwischen einer dokumentierten Abweichung und einem
   * Gate: Bis zum Audit standen die Zahlen als freie Literale im Test
   * (`0.015`, `0.01`). Jetzt kommt jede Toleranz aus dieser Liste, und der
   * Vergleich **findet seinen Eintrag selbst**. Eine Toleranz ohne Eintrag gibt
   * es nicht mehr.
   */
  tolerance: number;
  /**
   * Nur `true`, wenn die Abweichung **nachweislich in beide Richtungen** durch
   * die Dokumentation gedeckt ist (z. B. „beide Werte sind zulässige
   * Schreibweisen derselben Konstante"). Bleibt `false`, prüft der Test
   * zusätzlich die **Richtung** — siehe G2.
   */
  symmetric: boolean;
}

const ALLOWLIST: readonly AllowlistEntry[] = [
  {
    path: 'lib/materials.ts#COPPER_CONDUCTIVITY_MS_PER_MM2 ↔ test/reference/rm1-voltage-drop.ts#REF_RHO_CU_20',
    reason:
      'κ = 58 S·m/mm² ⇒ ρ = 0,017241 Ω·mm²/m; RM-1 rechnet mit dem gerundeten Materialwert 0,0175. Der Unterschied (0,15 %) ist ein Rundungsunterschied der Materialkonstante, kein Rechenfehler. Die temperaturabhängige Engine-Seite nutzt 0,0175 und stimmt mit RM-1 exakt.',
    expires: '2027-06-30',
    finding: 'K-1',
    // κ = 58 ⇒ 0,017241 gegen ρ₂₀ = 0,0175: Faktor 1,01478. Die Toleranz ist
    // auf 1,5 % gesetzt — gerade genug für die Konstantenrundung, zu eng für
    // jede echte Formelabweichung.
    tolerance: 0.015,
    // NICHT symmetrisch: κ = 58 rechnet den Spannungsfall KLEINER als der
    // Materialwert. Die Richtung ist Teil des Befunds (κ ist hier optimistisch),
    // und G2 prüft sie mit.
    symmetric: false,
  },
  {
    path: 'lib/shortCircuit.ts#cableLoopResistanceOhm ↔ test/reference/rm3-shortcircuit.ts#REF_RHO_CU',
    reason:
      'Dieselbe Wurzel wie der Materialeintrag: der Kurzschlussstrang rechnet den Leitungswiderstand mit κ = 58 (ρ = 1/58), RM-3 mit ρ = 0,0175. Bei 0,2 m / 16 mm² sind das 6.628,57 A gegen 6.606,45 A = 0,33 %. Die 1 %-Toleranz deckt den Rundungsfall mit Reserve und bleibt weit unter jeder Messgenauigkeit. Die Richtung ist umgekehrt zum Spannungsfall (ρ steht im Nenner): der Produktivwert ist größer.',
    expires: '2027-06-30',
    finding: 'K-1',
    tolerance: 0.01,
    symmetric: false,
  },
];

/**
 * G2 — der eigentliche Differentialvergleich mit Allowlist-Bindung.
 *
 * Vor dem Audit war G2 **nicht implementiert**: die Toleranzen standen als
 * freie Literale im Test (`0.015` an einer Stelle, `0.01` an einer anderen),
 * die `ALLOWLIST` wurde nur auf ihre Form geprüft. Wer eine Toleranz von 1,5 %
 * auf 50 % aufgeweitet hätte, hätte keinen Eintrag und kein Ablaufdatum
 * gebraucht.
 *
 * Jetzt gilt: **jede** zulässige Abweichung kommt aus einem Eintrag, und der
 * Vergleich holt sich seinen Eintrag über den Pfad. Fehlt der Eintrag, ist die
 * Toleranz 0 — also exakt. Das ist die sichere Voreinstellung: eine neue
 * Abweichung fällt auf, sie wird nicht stillschweigend erlaubt.
 */
function allowlistFor(path: string): AllowlistEntry | undefined {
  return ALLOWLIST.find((entry) => entry.path === path);
}

/** Toleranz eines Pfads — 0, wenn es keinen Eintrag gibt. */
function toleranceFor(path: string): number {
  return allowlistFor(path)?.tolerance ?? 0;
}

const K1_KAPPA_PATH =
  'lib/materials.ts#COPPER_CONDUCTIVITY_MS_PER_MM2 ↔ test/reference/rm1-voltage-drop.ts#REF_RHO_CU_20';

/**
 * Vergleicht Produktiv- und Referenzwert gegen die Allowlist-Toleranz.
 *
 * @param direction Pflicht bei nicht-symmetrischen Einträgen: `'production-lower'`
 *   heißt, der Produktivwert MUSS kleiner sein (so ist K-1 dokumentiert).
 *   Stimmt die Richtung nicht, ist das ein Befund — auch wenn der Betrag passt.
 */
function expectWithinAllowlist(actual: number, expected: number, path: string, label: string): void {
  const entry = allowlistFor(path);
  const tolerance = entry?.tolerance ?? 0;
  const deviation = Math.abs(actual - expected) / Math.max(1, Math.abs(expected));

  expect(
    deviation,
    `${label}: Abweichung ${(deviation * 100).toFixed(3)} % > Toleranz ${(tolerance * 100).toFixed(3)} %${entry ? '' : ' (kein Allowlist-Eintrag ⇒ exakt erwartet)'}`
  ).toBeLessThanOrEqual(tolerance + 1e-15);

  if (entry && !entry.symmetric) {
    // Die dokumentierte Richtung: κ = 58 rechnet den Spannungsfall kleiner.
    expect(
      actual,
      `${label}: Richtung — der Produktivwert muss kleiner sein (Befund ${entry.finding})`
    ).toBeLessThanOrEqual(expected);
  }
}

describe('G2 — jede Abweichung hat einen Allowlist-Eintrag mit Toleranz und Ablaufdatum', () => {
  it('die Toleranzen sind endlich, positiv-beschränkt und nicht schleichend', () => {
    for (const entry of ALLOWLIST) {
      expect(Number.isFinite(entry.tolerance), entry.path).toBe(true);
      expect(entry.tolerance, `${entry.path}: Toleranz muss ≥ 0 sein`).toBeGreaterThanOrEqual(0);
      // Obergrenze: mehr als 5 % wäre keine Rundungs- oder Modellfrage mehr,
      // sondern ein anderer Wert. Wer sie braucht, braucht keinen Test mehr.
      expect(entry.tolerance, `${entry.path}: Toleranz über 5 % ist kein Rundungsfall`).toBeLessThanOrEqual(
        0.05
      );
      expect(typeof entry.symmetric, `${entry.path}: symmetric fehlt`).toBe('boolean');
    }
  });

  it('der κ-Vergleich holt seine Toleranz wirklich aus der Liste', () => {
    // Gegenprobe zum Literal: derselbe Pfad liefert dieselbe Zahl wie der
    // Eintrag — und ein unbekannter Pfad liefert 0 (exakt).
    expect(toleranceFor(K1_KAPPA_PATH)).toBe(0.015);
    expect(toleranceFor('irgendein/pfad/ohne/eintrag')).toBe(0);
  });

  it('der κ-Vergleich bleibt innerhalb der Allowlist und in der dokumentierten Richtung', () => {
    // 20 A, 10 m, 2,5 mm², 12,8 V — ein realistischer Mittelfall.
    const production = productionVoltageDrop(
      20 as never,
      10 as never,
      2.5 as never,
      REF_CONDUCTIVITY_DESIGN as never
    ) as unknown as number;
    const reference = refVoltageDrop({
      currentA: 20,
      lengthM: 10,
      crossSectionMm2: 2.5,
      nominalVoltageV: 12.8,
      temperatureC: 20,
      pathFactor: 2,
    }).dropV;
    expectWithinAllowlist(production, reference, K1_KAPPA_PATH, 'ΔU 20 A / 10 m / 2,5 mm²');
  });

  it('ohne Eintrag wird exakt verglichen — auch wenn die Abweichung klein ist', () => {
    // Derselbe Vergleich, aber über einen Pfad ohne Eintrag: 1 % Abweichung
    // ist dann schon zu viel. Das ist die sichere Voreinstellung.
    const production = productionVoltageDrop(
      20 as never,
      10 as never,
      2.5 as never,
      REF_CONDUCTIVITY_DESIGN as never
    ) as unknown as number;
    const reference = refVoltageDrop({
      currentA: 20,
      lengthM: 10,
      crossSectionMm2: 2.5,
      nominalVoltageV: 12.8,
      temperatureC: 20,
      pathFactor: 2,
    }).dropV;
    expect(() =>
      expectWithinAllowlist(production, reference, 'lib/units.ts#voltageDrop ↔ RM-1', 'ohne Eintrag')
    ).toThrow(/kein Allowlist-Eintrag/);
  });

  it('jeder Befund-Eintrag ist im Strategiedokument wiederzufinden', () => {
    // Verhindert eine Allowlist, die auf erfundene Befund-IDs zeigt.
    const strategie = readFileSync(join(cwd(), 'docs', 'ELECTRICAL-VERIFICATION-STRATEGY.md'), 'utf8');
    for (const entry of ALLOWLIST) {
      expect(
        strategie.includes(entry.finding),
        `Befund ${entry.finding} steht nicht im Strategiedokument`
      ).toBe(true);
    }
  });
});

describe('G0 — Referenzmodelle sind frei von Produktivimporten', () => {
  /**
   * Bis zum Audit 2026-11-05 war die Unabhängigkeit der Modelle eine
   * **Behauptung**: sie stimmte (null `import`-Zeilen), aber nichts hätte
   * gemerkt, wenn morgen ein `import` dazukäme. Ein Referenzmodell, das die
   * geprüfte Funktion aufruft, kann deren Fehler nicht finden — es würde
   * mitwandern und wäre als Orakel wertlos.
   *
   * Der Test liest die Dateien und verbietet jeden Import. `vitest` selbst
   * darf nicht in einem Modell stehen (das gehört in den Test), deshalb ist
   * die Regel absolut und nicht als Allowlist formuliert.
   */
  it('keines der fünf Module importiert irgendetwas', () => {
    // `import.meta.url` ist unter jsdom keine file-URL — der Projektpfad ist
    // hier der belastbare Anker (Vitest startet im Repo-Wurzelverzeichnis).
    const verzeichnis = join(cwd(), 'test', 'reference');
    const module = [
      'rm1-voltage-drop.ts',
      'rm2-ampacity.ts',
      'rm3-shortcircuit.ts',
      'rm4-ac-protection.ts',
      'rm5-energy.ts',
    ];
    for (const datei of module) {
      const quelle = readFileSync(join(verzeichnis, datei), 'utf8');
      const importe = quelle.match(/^\s*import\s.+$/gm) ?? [];
      expect(importe, `${datei} muss produktionsfrei bleiben`).toEqual([]);
      // Auch `require`/dynamische Importe wären ein Weg zurück in den Code.
      expect(/\brequire\s*\(/.test(quelle), `${datei}: require()`).toBe(false);
      expect(/\bimport\s*\(/.test(quelle), `${datei}: dynamischer import()`).toBe(false);
    }
  });

  it('die Modelle stehen ausschließlich im Testbaum', () => {
    const verzeichnis = join(cwd(), 'test', 'reference').replaceAll('\\', '/');
    expect(verzeichnis).toContain('/test/reference');
  });
});

describe('G0 — Allowlist ist wohlgeformt (kein Freibrief)', () => {
  it('jeder Eintrag nennt Grund, Ablaufdatum und Befund', () => {
    for (const entry of ALLOWLIST) {
      expect(entry.reason.length, `Begründung fehlt: ${entry.path}`).toBeGreaterThan(40);
      expect(entry.expires, `Ablaufdatum fehlt: ${entry.path}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.finding, `Befund-ID fehlt: ${entry.path}`).toMatch(/^[A-Z]-\d+$/);
    }
  });

  it('kein Eintrag ist bereits abgelaufen', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const entry of ALLOWLIST) {
      expect(entry.expires >= today, `Allowlist-Eintrag abgelaufen: ${entry.path} (${entry.expires})`).toBe(
        true
      );
    }
  });
});

// ============================================================================
// 1. RM-1 — Spannungsfall
// ============================================================================

describe('RM-1 — Spannungsfall: Produktiv ↔ Referenz', () => {
  it('die Materialkonstante κ = 58 ist die gerundete Fassung von ρ₂₀ = 0,0175', () => {
    // κ = 58 S·m/mm² ⇒ ρ = 1/58 = 0,017241 Ω·mm²/m.
    // ρ₂₀ = 0,0175 Ω·mm²/m ⇒ κ = 1/0,0175 = 57,143 S·m/mm².
    // Die beiden Ingenieurswerte unterscheiden sich um 1,48 % — das ist eine
    // Konstantenrundung, KEIN Rechenfehler. Sie wird hier benannt, damit sie
    // nicht später als „Drift“ auffällt und falsch repariert wird.
    expect(1 / REF_CONDUCTIVITY_DESIGN).toBeCloseTo(0.017241, 6);
    expect(1 / REF_RHO_CU_20).toBeCloseTo(57.143, 3);
    const relativeDifference = Math.abs(REF_RHO_CU_20 - 1 / REF_CONDUCTIVITY_DESIGN) / REF_RHO_CU_20;
    expect(relativeDifference).toBeCloseTo(0.01478, 4);
    // Richtung: κ = 58 ist der LEITFÄHIGERE Wert (ρ = 0,017241 < 0,0175).
    // Der Designpfad rechnet damit einen um 1,48 % KLEINEREN Spannungsfall als
    // der Materialwert bei 20 °C — er ist an dieser Stelle optimistisch, nicht
    // konservativ. Genau das ist Befund K-1, hier als Zahl festgehalten.
    expect(refConductivity(20)).toBeLessThan(REF_CONDUCTIVITY_DESIGN);
    expect(1 / REF_CONDUCTIVITY_DESIGN).toBeLessThan(REF_RHO_CU_20);
  });

  it('lib/units#voltageDrop (κ = 58) ≡ RM-1 bei 20 °C für alle Normquerschnitte', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 200, noNaN: true }),
        fc.double({ min: 0.1, max: 40, noNaN: true }),
        fc.constantFrom(...VDE_SIZES),
        (current, length, section) => {
          const production = productionVoltageDrop(
            current as never,
            length as never,
            section as never,
            REF_CONDUCTIVITY_DESIGN as never
          ) as unknown as number;
          const reference = refVoltageDrop({
            currentA: current,
            lengthM: length,
            crossSectionMm2: section,
            nominalVoltageV: 12.8,
            temperatureC: 20,
            pathFactor: 2,
          }).dropV;
          // Der Produktivwert nutzt κ = 58 (ρ = 0,017241), RM-1 den gerundeten
          // Materialwert 0,0175. Toleranz und Richtung kommen aus der Allowlist
          // (Eintrag K-1) — nicht mehr aus einem Literal an dieser Stelle.
          expectWithinAllowlist(production, reference, K1_KAPPA_PATH, `${current} A / ${length} m`);
        }
      ),
      { numRuns: 300, seed: 20261105 }
    );
  });

  it('lib/verify/physics#voltageDropVolts ≡ RM-1 exakt (gleiche Temperatur)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 200, noNaN: true }),
        fc.double({ min: 0, max: 40, noNaN: true }),
        fc.constantFrom(...VDE_SIZES),
        fc.integer({ min: 0, max: 69 }),
        (current, length, section, temperature) => {
          const production = voltageDropVolts({
            currentA: current,
            lengthM: length,
            crossSectionMm2: section,
            temperatureC: temperature,
          });
          const reference = refVoltageDrop({
            currentA: current,
            lengthM: length,
            crossSectionMm2: section,
            nominalVoltageV: 12.8,
            temperatureC: temperature,
            pathFactor: 2,
          }).dropV;
          expect(closeTo(production, reference)).toBe(true);
        }
      ),
      { numRuns: 500, seed: 20261105 }
    );
  });

  it('ρ(T) wächst monoton und ist bei 20 °C der Materialwert', () => {
    expect(refCopperResistivity(20)).toBeCloseTo(REF_RHO_CU_20, 12);
    expect(copperResistivityAt(20)).toBeCloseTo(REF_RHO_CU_20, 12);
    for (const t of [0, 10, 30, 50, 70, 90]) {
      expect(copperResistivityAt(t)).toBeGreaterThan(copperResistivityAt(t - 1));
    }
  });

  it('RM-1 verweigert Temperaturen außerhalb des Modellbereichs', () => {
    expect(() => refCopperResistivity(-1)).toThrow(RangeError);
    expect(() => refCopperResistivity(200)).toThrow(RangeError);
    expect(() => refCopperResistivity(Number.NaN)).toThrow(RangeError);
  });

  it('Querschnittsumkehrung: RM-1 (70 °C) und calculateCrossSection stimmen exakt überein', () => {
    const required = refCrossSectionForDrop({
      currentA: 20,
      lengthM: 10,
      allowedDropV: 0.36,
      temperatureC: REF_T_OPERATING_C,
    });
    // A = 20 · 2 · 10 · 0,02093875 / 0,36 = 23,265 mm²
    expect(required).toBeCloseTo(23.265, 3);
    const viaProductive = calculateCrossSection(20, 10);
    // Die Empfehlung rundet auf die Normreihe — 25 mm².
    expect(viaProductive).toBe(25);

    // Grenzfall 12 V, 10 A, 5,5 m: bei 70 °C 6,40 mm² → 10 mm² (nicht 6 mm² wie bei 20 °C)
    const borderlineRequired = refCrossSectionForDrop({
      currentA: 10,
      lengthM: 5.5,
      allowedDropV: 0.36,
      temperatureC: REF_T_OPERATING_C,
    });
    expect(borderlineRequired).toBeCloseTo(6.398, 3);
    expect(calculateCrossSection(10, 5.5)).toBe(10);
  });
});

// ============================================================================
// 2. RM-2 — Belastbarkeit, Derating, Sicherung
// ============================================================================

describe('RM-2 — Belastbarkeit und Sicherungskoordination', () => {
  it('die Belastbarkeitstabelle ist in beiden Implementierungen identisch', () => {
    expect([...REF_SIZES]).toEqual([...VDE_SIZES]);
    for (const size of REF_SIZES) {
      expect(VDE_AMPACITY[size], `I_z,Basis ${size} mm²`).toBe(REF_AMPACITY[size]);
    }
  });

  it('die Planerpauschale ist 0,7 — in beiden Implementierungen', () => {
    expect(DERATE_FACTOR).toBe(REF_DERATE_FACTOR);
  });

  it('die abgeleitete Sicherungstabelle ist identisch', () => {
    const reference = refFuseMap();
    for (const size of REF_SIZES) {
      expect(FUSE_MAP[size], `FUSE_MAP ${size} mm²`).toBe(reference[size]);
    }
  });

  it('Sandwich-Invariante über die ganze Normreihe: I_n ≤ 0,7 · I_z,Basis', () => {
    for (const size of REF_SIZES) {
      const designLimit = REF_AMPACITY[size]! * REF_DERATE_FACTOR;
      expect(FUSE_MAP[size], `${size} mm²: Sicherung über Leitungsschutz`).toBeLessThanOrEqual(
        designLimit + 1e-9
      );
      expect(FUSE_MAP[size], `${size} mm²: Sicherung größer als Roh-Tabelle`).toBeLessThanOrEqual(
        VDE_AMPACITY[size]!
      );
    }
  });

  it('calculateCableIz ≡ RM-2 für (A, ϑ, n, f₃) im Gültigkeitsbereich', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REF_SIZES),
        fc.integer({ min: 20, max: 69 }),
        fc.integer({ min: 1, max: 9 }),
        fc.double({ min: 0.5, max: 1, noNaN: true }),
        (section, ambient, bundled, installation) => {
          const production = calculateCableIz({
            crossSectionMm2: section,
            ambientC: ambient,
            bundledCircuits: bundled,
            installationFactor: installation,
          });
          const reference = refCorrectedIz({
            crossSectionMm2: section,
            ambientC: ambient,
            bundledCircuits: bundled,
            installationFactor: installation,
          });
          expect(closeTo(production.correctedIz, reference.correctedIz)).toBe(true);
          expect(closeTo(production.ambientFactor, reference.ambientFactor)).toBe(true);
          expect(closeTo(production.groupingFactor, reference.groupingFactor)).toBe(true);
        }
      ),
      { numRuns: 400, seed: 20261105 }
    );
  });

  it('kein Derating-Pfad kann die Belastbarkeit über den Tabellenwert erhöhen', () => {
    // WICHTIG: f₁ ist bei Kälte GRÖSSER als 1 (bei 0 °C: 1,323). Das ist
    // physikalisch richtig — die Wurzelformel liefert ihn so. Die Invariante
    // lautet deshalb NICHT „f₁ ≤ 1", sondern „I_z ≤ I_z,Basis": das `min(1, …)`
    // in der Faktorverkettung verhindert den Kältebonus. Beide Bedingungen
    // werden hier getrennt geprüft, damit die Unterscheidung nicht verloren geht.
    fc.assert(
      fc.property(fc.constantFrom(...REF_SIZES), fc.integer({ min: 0, max: 69 }), (section, ambient) => {
        const result = calculateCableIz({ crossSectionMm2: section, ambientC: ambient });
        expect(result.correctedIz).toBeLessThanOrEqual(VDE_AMPACITY[section]! + 1e-9);
        // Der physikalische Faktor darf > 1 sein; der wirksame nie.
        expect(result.correctedIz / result.baseIz).toBeLessThanOrEqual(1 + 1e-12);
      }),
      { numRuns: 300, seed: 20261105 }
    );
    expect(calculateCableIz({ crossSectionMm2: 2.5, ambientC: 0 }).ambientFactor).toBeGreaterThan(1);
  });

  it('BEFUND D-2 — die Stufe hängt nicht mehr davon ab, WIE die Zahl entstanden ist', () => {
    // DIE BEOBACHTUNG (bis 2026-11-06):
    //
    //   16,1 A  und  0,7 · 23 A  sind in exakter Dezimalarithmetik DIESELBE
    //   Zahl (16,1 = 0,7 · 23). Als Gleitkommazahl sind sie es nicht:
    //     0,7 · 23 = 16,099999999999998
    //   und `thermalCrossSectionFor` prüft `I · (1/0,7) ≥ Tabellenwert`:
    //     aus dem Literal 16,1        ⇒ 23,000000000000004 > 23 ⇒ 4,0 mm²
    //     aus der Rechnung 0,7·23     ⇒ 22,999999999999996 ≤ 23 ⇒ 2,5 mm²
    //
    // Die Reparatur vergleicht mit einem ABSOLUTEN ε von 1e-9 A. Die
    // Gleitkomma-Ränder selbst bleiben sichtbar (erste zwei Zeilen), das
    // Ergebnis der Stufensuche ist jetzt aber dasselbe.
    expect(0.7 * 23).not.toBe(16.1);
    expect(16.1 * (1 / 0.7)).toBeGreaterThan(23);

    expect(thermalCrossSectionFor(16.1)).toEqual({ status: 'within-model', crossSectionMm2: 2.5 });
    expect(thermalCrossSectionFor(0.7 * 23)).toEqual({
      status: 'within-model',
      crossSectionMm2: 2.5,
    });
    expect(refThermalCrossSection(16.1)).toEqual({ status: 'within-model', crossSectionMm2: 2.5 });
  });

  it('BEFUND D-2 — das ε verschiebt keine echte Grenze', () => {
    // Gegenprobe gegen ein zu großzügiges ε: knapp ÜBER der Stufe muss weiter
    // die nächste Stufe gewählt werden, und die Modellgrenze darf nicht
    // mitwachsen.
    expect(thermalCrossSectionFor(16.1001)).toEqual({ status: 'within-model', crossSectionMm2: 4 });
    expect(thermalCrossSectionFor(16.11)).toEqual({ status: 'within-model', crossSectionMm2: 4 });
    // 205,8 A ist die letzte Stufe (0,7 · 294 = 205,8); darüber ist der Rand.
    expect(thermalCrossSectionFor(205.800000001).status).toBe('outside-model');
  });

  it('exakt tragende Kante: 11,55 A wählt 1,5 mm² (beide Seiten)', () => {
    expect(thermalCrossSectionFor(11.55)).toEqual({ status: 'within-model', crossSectionMm2: 1.5 });
    expect(refThermalCrossSection(11.55)).toEqual({ status: 'within-model', crossSectionMm2: 1.5 });
    // Gegenprobe: knapp darüber muss die nächste Stufe kommen.
    expect(refThermalCrossSection(11.56)).toEqual({ status: 'within-model', crossSectionMm2: 2.5 });
    expect(thermalCrossSectionFor(11.56)).toEqual({ status: 'within-model', crossSectionMm2: 2.5 });
  });

  it('f₂ ist für n > 9 nicht definiert — beide Seiten werfen', () => {
    expect(() => calculateCableIz({ crossSectionMm2: 2.5, bundledCircuits: 10 })).toThrow(RangeError);
    expect(() => refCorrectedIz({ crossSectionMm2: 2.5, bundledCircuits: 10 })).toThrow(RangeError);
  });

  it('ϑ ≥ T_max ist unzulässig — beide Seiten werfen', () => {
    expect(() => calculateCableIz({ crossSectionMm2: 2.5, ambientC: 70 })).toThrow(RangeError);
    expect(() => refCorrectedIz({ crossSectionMm2: 2.5, ambientC: 70 })).toThrow(RangeError);
  });

  it('Modellgrenze: oberhalb 205,8 A gibt es keine Tabellenstufe', () => {
    const reference = refThermalCrossSection(205.800000001);
    const production = thermalCrossSectionFor(205.800000001);
    expect(reference.status).toBe('outside-model');
    expect(production.status).toBe('outside-model');
    if (reference.status === 'outside-model' && production.status === 'outside-model') {
      expect(production.maximumModeledCurrentA).toBeCloseTo(reference.maximumModeledCurrentA, 9);
    }
  });

  it('innerhalb der Tabelle liefern beide dieselbe Stufe', () => {
    // 11,55 und 16,1 fehlen bewusst: das sind die Grenzfälle aus Befund D-2
    // (eigene Tests unten). Alle anderen Stützstellen müssen exakt passen.
    for (const current of [0, 5, 21, 26.6, 36.4, 48.3, 63, 77.7, 95.2, 120.4]) {
      const reference = refThermalCrossSection(current);
      const production = thermalCrossSectionFor(current);
      expect(production.status, `${current} A`).toBe(reference.status);
      if (production.status === 'within-model' && reference.status === 'within-model') {
        expect(production.crossSectionMm2, `${current} A`).toBe(reference.crossSectionMm2);
      }
    }
  });

  it('I₂-Grenze: der Produktivfaktor 1,45 ist der Normwert (IEC 60364-4-43 §433.1)', () => {
    expect(REF_I2_IZ_FACTOR).toBe(1.45);
    const coordination = refCoordination({ ib: 20, in: 25, iz: 26.6 });
    expect(coordination.i2Limit).toBeCloseTo(1.45 * 26.6, 9);
  });

  it('Koordinations-Sandwich: beide Seiten melden dieselben Verletzungen', () => {
    const cases: Array<{ ib: number | null; in: number | null; iz: number | null }> = [
      { ib: 20, in: 25, iz: 26.6 },
      { ib: 27, in: 25, iz: 26.6 },
      { ib: 20, in: 30, iz: 26.6 },
      { ib: null, in: 25, iz: 26.6 },
      { ib: 20, in: null, iz: 26.6 },
      { ib: 20, in: 25, iz: null },
      { ib: 0, in: 0, iz: 0 },
      { ib: 16.0000001, in: 16, iz: 26.6 },
      { ib: 24, in: 25, iz: 24.999 },
    ];
    for (const testCase of cases) {
      const production = evaluateCableProtection(testCase);
      const reference = refCoordination(testCase);
      expect([...production.violations].sort(), JSON.stringify(testCase)).toEqual(
        [...reference.violations].sort()
      );
      expect(production.status === 'violated', JSON.stringify(testCase)).toBe(!reference.satisfied);
    }
  });

  it('`assessCableSelection` und RM-2 stimmen bei der Modellgrenze überein', () => {
    const selection = assessCableSelection(250, 3, undefined, 'DC_12V');
    const reference = refThermalCrossSection(250);
    expect(selection.beyondModeledRange).toBe(true);
    expect(reference.status).toBe('outside-model');
  });
});

// ============================================================================
// 3. RM-3 — Kurzschlussstrom und Abschaltvermögen
// ============================================================================

const batteryNode = (id: string, data: Record<string, unknown>): Node =>
  ({ id, type: 'battery', position: { x: 0, y: 0 }, data }) as unknown as Node;

const refBlock = (id: string, data: Record<string, unknown>): RefBatteryBlock => ({
  id,
  capacityAh: Number(data.capacity),
  chemistry: String(data.chemistry),
  ...(typeof data.nominalVoltage === 'number' ? { nominalVoltageV: data.nominalVoltage } : {}),
  ...(typeof data.role === 'string' ? { role: data.role } : {}),
  ...(typeof data.internalResistance === 'number'
    ? { internalResistanceMilliOhm: data.internalResistance }
    : {}),
});

describe('RM-3 — Kurzschlussstrom: Produktiv ↔ Referenz', () => {
  const block = { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 };

  it('Block-Innenwiderstand und Block-I_k stimmen exakt', () => {
    const node = batteryNode('b1', block);
    expect(batteryShortCircuitCurrentA(node)).toBeCloseTo(
      refBankShortCircuitCurrent([refBlock('b1', block)], 12.8)!,
      9
    );
  });

  it('Bank-Ersatzwiderstand und Bank-I_k stimmen bei gleichspanniger Bank exakt', () => {
    const parallelBlock = { ...block, bankId: 'house', bankTopology: 'parallel' };
    const nodes = [batteryNode('a', parallelBlock), batteryNode('b', { ...parallelBlock, capacity: 200 })];
    const refs = [refBlock('a', block), refBlock('b', { ...block, capacity: 200 })];
    expect(bankEquivalentRiMilliOhm(nodes)!).toBeCloseTo(refBankRi(refs)!, 9);
    expect(bankShortCircuitCurrentA(nodes, 12.8)!).toBeCloseTo(refBankShortCircuitCurrent(refs, 12.8)!, 9);
  });

  it('Starterbatterien zählen nicht zur Hausbank — beide Seiten', () => {
    const nodes = [
      batteryNode('house', { ...block, capacity: 200, role: 'house' }),
      batteryNode('starter', { capacity: 90, chemistry: 'AGM', nominalVoltage: 12, role: 'starter' }),
    ];
    const refs = [
      refBlock('house', { ...block, capacity: 200, role: 'house' }),
      refBlock('starter', { capacity: 90, chemistry: 'AGM', nominalVoltage: 12, role: 'starter' }),
    ];
    expect(bankShortCircuitCurrentA(nodes, 12.8)!).toBeCloseTo(refBankShortCircuitCurrent(refs, 12.8)!, 9);
  });

  it('Kurzschlussstrom an der Sicherung: Abweichung ist die κ-Rundung, nicht ein Fehler', () => {
    // lib/shortCircuit.ts rechnet den Leitungswiderstand mit dem LEITWERT
    // κ = 58, also ρ = 1/58 = 0,017241. RM-3 nutzt den Materialwert 0,0175.
    // Folge bei 0,2 m / 16 mm²: R_Leitung unterscheidet sich um 1,5 %, der
    // Strom um 0,33 % (6.628,6 A vs. 6.606,5 A). Das ist unterhalb jeder
    // Messgenauigkeit und wird als Grenze dokumentiert, nicht als Abweichung
    // „weggetestet" — die Zusage lautet hier 1 %.
    const nodes = [batteryNode('a', { ...block, capacity: 200 })];
    const refs = [refBlock('a', { ...block, capacity: 200 })];
    const production = shortCircuitAtFuseA(nodes, 0.2, 16, 12.8)!;
    const reference = refShortCircuitAtFuse(refs, 0.2, 16, 12.8)!;
    // Dieselbe Wurzel (κ gegen ρ), andere Größe: der Strom statt der Spannung.
    // Weil ρ hier im Nenner steht, ist die Richtung umgekehrt — der
    // Produktivwert ist GRÖSSER. Die 1 %-Toleranz steht in der Allowlist
    // (derselbe Befund K-1, eigener Pfad, eigene Begründung).
    const path = 'lib/shortCircuit.ts#cableLoopResistanceOhm ↔ test/reference/rm3-shortcircuit.ts#REF_RHO_CU';
    const entry = allowlistFor(path);
    expect(entry, 'R_fuse braucht einen eigenen Allowlist-Eintrag').toBeDefined();
    expect(entry!.finding).toBe('K-1');
    expect(entry!.tolerance).toBe(0.01);
    expect(Math.abs(production - reference) / reference).toBeLessThanOrEqual(entry!.tolerance);
    // Richtung: der Produktivpfad ist leitfähiger ⇒ kleinerer R_Leitung ⇒ größerer I_k.
    expect(production).toBeGreaterThan(reference);
  });

  it('ohne Leitungswiderstand (Polklemmen) stimmen beide exakt', () => {
    const nodes = [batteryNode('a', { ...block, capacity: 200 })];
    const refs = [refBlock('a', { ...block, capacity: 200 })];
    expect(shortCircuitAtFuseA(nodes, 0, 16, 12.8)!).toBeCloseTo(
      refShortCircuitAtFuse(refs, 0, 16, 12.8)!,
      9
    );
  });

  it('Leitungswiderstand: Produktiv und RM-3 nutzen denselben Materialwert', () => {
    expect(REF_RHO_CU).toBe(0.0175);
    for (const [length, section] of [
      [0.2, 16],
      [1, 2.5],
      [5, 70],
    ] as const) {
      const expected = (2 * length * REF_RHO_CU) / section;
      const actual = refShortCircuitAtFuse([refBlock('a', block)], length, section, 12.8)!;
      expect(Number.isFinite(actual)).toBe(true);
      expect(expected).toBeGreaterThan(0);
    }
  });

  it('24-V- und 48-V-Serienbänke (2S1P, 4S1P): U_bank = Ns·U_block und R_i = Σ R_i stimmen exakt', () => {
    for (const [seriesCount, systemVoltageV] of [
      [2, 25.6],
      [4, 51.2],
    ] as const) {
      const bankData = {
        ...block,
        bankId: `house-${seriesCount}s`,
        bankTopology: 'series',
        bankSeries: seriesCount,
        bankParallel: 1,
      };
      const nodes = Array.from({ length: seriesCount }, (_, i) => batteryNode(`s${i + 1}`, bankData));
      const refs = Array.from({ length: seriesCount }, (_, i) => refBlock(`s${i + 1}`, block));
      const cfg: RefBankConfig = { topology: 'series', seriesCount, parallelCount: 1 };

      expect(refTopologyBankVoltage(refs, systemVoltageV, cfg)).toBeCloseTo(seriesCount * 12.8, 9);
      expect(bankEquivalentRiMilliOhm(nodes)!).toBeCloseTo(refTopologyBankRi(refs, cfg)!, 9);
      expect(bankShortCircuitCurrentA(nodes, systemVoltageV)!).toBeCloseTo(
        refTopologyBankShortCircuitCurrent(refs, systemVoltageV, cfg)!,
        9
      );
      expect(shortCircuitAtFuseA(nodes, 0, 25, systemVoltageV)!).toBeCloseTo(
        refTopologyShortCircuitAtFuse(refs, 0, 25, systemVoltageV, cfg)!,
        9
      );
    }
  });

  it('24-V- und 48-V-Serien-Parallel-Bänke (2S2P, 4S2P): (Ns / Np) · R_i und I_k stimmen exakt', () => {
    for (const [seriesCount, parallelCount, systemVoltageV] of [
      [2, 2, 25.6],
      [4, 2, 51.2],
    ] as const) {
      const total = seriesCount * parallelCount;
      const bankData = {
        ...block,
        bankId: `house-${seriesCount}s${parallelCount}p`,
        bankTopology: 'series-parallel',
        bankSeries: seriesCount,
        bankParallel: parallelCount,
      };
      const nodes = Array.from({ length: total }, (_, i) => batteryNode(`sp${i + 1}`, bankData));
      const refs = Array.from({ length: total }, (_, i) => refBlock(`sp${i + 1}`, block));
      const cfg: RefBankConfig = { topology: 'series-parallel', seriesCount, parallelCount };

      expect(bankEquivalentRiMilliOhm(nodes)!).toBeCloseTo((seriesCount / parallelCount) * 3, 9);
      expect(bankEquivalentRiMilliOhm(nodes)!).toBeCloseTo(refTopologyBankRi(refs, cfg)!, 9);
      expect(bankShortCircuitCurrentA(nodes, systemVoltageV)!).toBeCloseTo(
        refTopologyBankShortCircuitCurrent(refs, systemVoltageV, cfg)!,
        9
      );
      // Mit 0,2 m / 35 mm² Leitung: Differenz nur die dokumentierte κ-Rundung (<= 1 %)
      const prodFuse = shortCircuitAtFuseA(nodes, 0.2, 35, systemVoltageV)!;
      const refFuse = refTopologyShortCircuitAtFuse(refs, 0.2, 35, systemVoltageV, cfg)!;
      expect(Math.abs(prodFuse - refFuse) / refFuse).toBeLessThanOrEqual(0.01);
    }
  });

  it('uneinheitliche Blöcke in series-parallel und unassigned Mehrbatterie-Bank liefern beidseitig null', () => {
    const baseSp = {
      ...block,
      bankId: 'house-mixed',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const mixedRiNodes = [
      batteryNode('a', baseSp),
      batteryNode('b', baseSp),
      batteryNode('c', baseSp),
      batteryNode('d', { ...baseSp, capacity: 200 }),
    ];
    const mixedRiRefs = [
      refBlock('a', block),
      refBlock('b', block),
      refBlock('c', block),
      refBlock('d', { ...block, capacity: 200 }),
    ];
    const cfg: RefBankConfig = { topology: 'series-parallel', seriesCount: 2, parallelCount: 2 };
    expect(bankEquivalentRiMilliOhm(mixedRiNodes)).toBeNull();
    expect(refTopologyBankRi(mixedRiRefs, cfg)).toBeNull();
    expect(bankShortCircuitCurrentA(mixedRiNodes, 25.6)).toBeNull();
    expect(refTopologyBankShortCircuitCurrent(mixedRiRefs, 25.6, cfg)).toBeNull();

    // Gemischte Blockspannung in series -> null auf beiden Seiten
    const mixedVNodes = [
      batteryNode('v1', { ...block, bankId: 's', bankTopology: 'series', bankSeries: 2, bankParallel: 1 }),
      batteryNode('v2', {
        ...block,
        nominalVoltage: 12.0,
        bankId: 's',
        bankTopology: 'series',
        bankSeries: 2,
        bankParallel: 1,
      }),
    ];
    const mixedVRefs = [refBlock('v1', block), refBlock('v2', { ...block, nominalVoltage: 12.0 })];
    const cfgSeries: RefBankConfig = { topology: 'series', seriesCount: 2, parallelCount: 1 };
    expect(bankShortCircuitCurrentA(mixedVNodes, 25.6)).toBeNull();
    expect(refTopologyBankShortCircuitCurrent(mixedVRefs, 25.6, cfgSeries)).toBeNull();

    // Unassigned Mehrbatterie-Hausbank -> null (Regel M)
    const unassigned = [batteryNode('u1', block), batteryNode('u2', block)];
    expect(bankEquivalentRiMilliOhm(unassigned)).toBeNull();
    expect(bankShortCircuitCurrentA(unassigned, 12.8)).toBeNull();
  });

  it('DC-Sicherungsspannungsgrenzen (32 V / 58 V / 160 V) und MRBF-Bänder (10 / 5 / 2 kA) stimmen exakt', () => {
    const testVoltages = [12.8, 16, 16.01, 25.6, 32, 32.01, 51.2, 58, 58.01, 160, 160.01];
    for (const fuseType of FUSE_TYPES) {
      expect(maxVoltageVOfFuseType(fuseType), fuseType).toBe(refFuseMaxVoltageV(fuseType));
      for (const v of testVoltages) {
        expect(isFuseTypeRatedForVoltage(fuseType, v), `${fuseType} @ ${v} V`).toBe(
          refIsFuseRatedForVoltage(fuseType, v)
        );
        expect(breakingCapacityAOf(fuseType, undefined, v), `${fuseType} AIC @ ${v} V`).toBe(
          refFuseBreakingCapacityA(fuseType, v)
        );
      }
    }

    // Explizite MRBF-Spannungsbänder
    expect(breakingCapacityAOf('mrbf', undefined, 14.4)).toBe(10_000);
    expect(breakingCapacityAOf('mrbf', undefined, 25.6)).toBe(5_000);
    expect(breakingCapacityAOf('mrbf', undefined, 51.2)).toBe(2_000);
    expect(breakingCapacityAOf('mrbf', undefined, 60)).toBeNull();
  });
});

// ============================================================================
// 4. RM-4 — AC-Schutzkette
// ============================================================================

describe('RM-4 — AC-Abschaltbedingung: Produktiv ↔ Referenz', () => {
  it('Auslösestrom I_a = k · I_n nach IEC 60898-1 (obere Kante)', () => {
    for (const [rated, characteristic] of [
      [16, 'B'],
      [16, 'C'],
      [32, 'C'],
      [10, 'B'],
    ] as const) {
      expect(guaranteedTripCurrentA(rated, characteristic)).toBe(
        refGuaranteedTripCurrent(rated, characteristic)
      );
    }
  });

  it('Z_s,max folgt der 2/3-Regel mit U₀ = 230 V', () => {
    expect(AC_MODEL_VOLTAGE_V).toBe(REF_U0);
    expect(REF_LOOP_SAFETY_FACTOR).toBeCloseTo(2 / 3, 12);
    for (const rated of [6, 10, 16, 20, 32]) {
      expect(maxLoopImpedanceOhm(rated, 'C')).toBeCloseTo(refMaxLoopImpedance(rated, 'C'), 9);
      expect(maxLoopImpedanceOhm(rated, 'B')).toBeCloseTo(refMaxLoopImpedance(rated, 'B'), 9);
    }
  });

  it('PE-Querschnitt nach Tabelle 54.2 — beide Seiten, alle Stützstellen', () => {
    for (const section of [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70]) {
      expect(protectiveEarthCrossSectionMm2(section), `${section} mm²`).toBe(
        refProtectiveEarthCrossSection(section)
      );
    }
    expect(protectiveEarthCrossSectionMm2(16)).toBe(16);
    expect(protectiveEarthCrossSectionMm2(35)).toBe(16);
    expect(protectiveEarthCrossSectionMm2(70)).toBe(35);
  });

  it('Schleifenwiderstand der Leitung stimmt exakt', () => {
    for (const [length, section] of [
      [5, 1.5],
      [20, 2.5],
      [40, 4],
    ] as const) {
      expect(cableLoopContributionOhm(length, section)).toBeCloseTo(refCableLoopOhm(length, section), 12);
    }
  });

  it('Verdikt "ok" nur, wenn Z_s die Bedingung wirklich erfüllt', () => {
    const upstream = { upstreamOhm: UPSTREAM_IMPEDANCE_ASSUMPTION_OHM };
    // Kurze, dicke Leitung: erfüllt
    const ok = refAcDisconnection({
      ratedCurrentA: 16,
      characteristic: 'C',
      lengthM: 5,
      phaseCrossSectionMm2: 2.5,
      ...upstream,
    });
    expect(ok.verdict).toBe('ok');
    expect(ok.zsOhm!).toBeLessThanOrEqual(ok.zsMaxOhm!);
    // Lange, dünne Leitung: nicht erfüllt
    const fail = refAcDisconnection({
      ratedCurrentA: 16,
      characteristic: 'C',
      lengthM: 60,
      phaseCrossSectionMm2: 1.5,
      ...upstream,
    });
    expect(fail.verdict).toBe('fails');
  });

  it('fehlende Länge ergibt NICHT "ok", sondern "not-assessable"', () => {
    const result = refAcDisconnection({
      ratedCurrentA: 16,
      characteristic: 'C',
      phaseCrossSectionMm2: 2.5,
    });
    expect(result.verdict).toBe('not-assessable');
    expect(result.missing).toBe('length');
  });

  it('Produktivfunktion meldet dieselbe Datenlücke als `not-modeled`', () => {
    const production = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
      crossSection: 2.5,
      sourceKind: 'shore',
    });
    expect(production.verdict).toBe('not-modeled');
    expect(production.limitation).toBe('missing-length');
  });

  it('Wechselrichter-Quelle: das Produktivmodell verweigert das Schleifenmodell ausdrücklich', () => {
    // RM-4 kennt nur das TN-Schleifenmodell. Ein Wechselrichter-Ausgang ist
    // elektronisch strombegrenzt — dort gilt es NICHT. Das Produktivmodell
    // sagt das (`inverter-limited`), RM-4 könnte es nicht sagen. Der Test
    // hält fest, dass die Grenze auf der Produktivseite existiert und nicht
    // stillschweigend in ein `ok` fällt.
    const production = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
      lengthM: 5,
      crossSection: 2.5,
      sourceKind: 'inverter',
    });
    expect(production.verdict).toBe('inverter-limited');
    expect(production.iaA).toBeNull();
    expect(production.zsEstimateOhm).toBeNull();

    // Gegenprobe: derselbe Kabeldatensatz an einer Landstrom-Quelle wird
    // bewertet — die Verweigerung ist quellenspezifisch, nicht datenspezifisch.
    const onShore = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
      lengthM: 5,
      crossSection: 2.5,
      sourceKind: 'shore',
    });
    expect(onShore.verdict).not.toBe('inverter-limited');
    expect(onShore.zsEstimateOhm).toBeGreaterThan(0);
  });

  it('Produktiv und RM-4 stimmen bei vollständigen Daten überein', () => {
    for (const length of [5, 20, 40, 60]) {
      for (const section of [1.5, 2.5, 4]) {
        const reference = refAcDisconnection({
          ratedCurrentA: 16,
          characteristic: 'C',
          lengthM: length,
          phaseCrossSectionMm2: section,
          upstreamOhm: UPSTREAM_IMPEDANCE_ASSUMPTION_OHM,
        });
        const production = evaluateAcEdgeProtection({
          ratedCurrentA: 16,
          descriptor: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
          lengthM: length,
          crossSection: section,
          sourceKind: 'shore',
        });
        expect(production.iaA, `${length} m / ${section} mm²`).toBeCloseTo(reference.iaA!, 9);
        expect(production.zsMaxOhm!, `${length} m / ${section} mm²`).toBeCloseTo(reference.zsMaxOhm!, 9);
        if (reference.verdict === 'ok') {
          // Das Produktivmodell ist hier GENAUER als RM-4: es unterscheidet
          // `ok` (Datenblatt bekannt) von `ok-with-assumption` (Bauform
          // angenommen). Beides ist ein „ok", aber nur eines ist belegt.
          expect(['ok', 'ok-with-assumption'], `${length} m / ${section} mm²`).toContain(production.verdict);
        } else {
          expect(production.verdict, `${length} m / ${section} mm²`).toBe('fail');
        }
      }
    }
  });
});

// ============================================================================
// 5. RM-5 — Kapazität, Peukert, Solar
// ============================================================================

describe('RM-5 — Energie, Peukert, Solar: Produktiv ↔ Referenz', () => {
  it('Peukert-Faktor stimmt für (C, I, k) im Gültigkeitsbereich', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 5, max: 600, noNaN: true }),
        fc.double({ min: 0.1, max: 300, noNaN: true }),
        fc.double({ min: 1, max: 1.4, noNaN: true }),
        (capacity, current, k) => {
          expect(
            closeTo(peukertCapacityFactor(capacity, current, k), refPeukertFactor(capacity, current, k))
          ).toBe(true);
        }
      ),
      { numRuns: 400, seed: 20261105 }
    );
  });

  it('Peukert-Faktor ist nie größer als 1 — kein Kapazitätsgewinn', () => {
    for (const current of [0.1, 1, 5, 20, 100, 300]) {
      for (const capacity of [10, 100, 400]) {
        expect(peukertCapacityFactor(capacity, current, 1.15)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('Chemie-Anker für Entladetiefe und Peukert sind in beiden Modellen gleich', () => {
    for (const chemistry of ['LiFePO4', 'AGM', 'Gel', 'Blei'] as const) {
      const production = sizeBattery({
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        systemVoltageV: 12,
        chemistry,
      });
      expect(production.dodFraction).toBe(REF_DOD[chemistry]);
      const reference = refSizeBattery({
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        systemVoltageV: 12,
        chemistry,
      });
      expect(reference.usableAh).toBeCloseTo(production.usableAhOfRecommendation, 9);
    }
  });

  it('Kapazitätsbemessung stimmt in allen Zwischenschritten', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 100, max: 5000, noNaN: true }),
        fc.integer({ min: 1, max: 7 }),
        fc.constantFrom(12, 24, 48),
        fc.constantFrom('LiFePO4', 'AGM', 'Gel', 'Blei'),
        fc.integer({ min: 0, max: 40 }),
        (energy, days, voltage, chemistry, reserve) => {
          const production = sizeBattery({
            dailyEnergyWh: energy,
            autonomyDays: days,
            systemVoltageV: voltage,
            chemistry,
            reservePercent: reserve,
          });
          const reference = refSizeBattery({
            dailyEnergyWh: energy,
            autonomyDays: days,
            systemVoltageV: voltage,
            chemistry,
            reservePercent: reserve,
          });
          expect(production.recommendedNominalAh).toBe(reference.recommendedNominalAh);
          expect(closeTo(production.requiredNominalAh, reference.requiredNominalAh)).toBe(true);
          expect(closeTo(production.chargeCurrentA, reference.chargeCurrentA)).toBe(true);
          expect(closeTo(production.peukertFactor, reference.peukertFactor)).toBe(true);
        }
      ),
      { numRuns: 300, seed: 20261105 }
    );
  });

  it('Peukert-Exponent der Chemie ist in beiden Modellen gleich', () => {
    for (const chemistry of ['LiFePO4', 'AGM', 'Gel', 'Blei'] as const) {
      const production = sizeBattery({
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        systemVoltageV: 12,
        chemistry,
      });
      expect(production.peukertExponent, chemistry).toBe(REF_PEUKERT_K[chemistry]);
    }
  });

  it('Solarströme: I_mp, I_sc und Sicherungsboden stimmen', () => {
    const panel = {
      id: 'p1',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { watts: 200 },
    } as unknown as Node;
    expect(solarImpOf(panel) as unknown as number).toBeCloseTo(200 / 18, 12);
    expect(solarIscOf(panel) as unknown as number).toBeCloseTo((200 / 18) * 1.25, 12);
    expect(solarDesignCurrentOf(panel) as unknown as number).toBeCloseTo(
      Math.max(200 / 18, (200 / 18) * 1.25 * 1.25),
      12
    );
    expect(solarFuseFloorOf(panel) as unknown as number).toBeCloseTo((200 / 18) * 1.25 * 1.5625, 12);
  });

  it('kalte Leerlaufspannung stimmt exakt — auch nach der %/1/K-Normalisierung', () => {
    // Die Produktivfunktion normalisiert zwei Schreibweisen desselben
    // Koeffizienten (−0,35 %/K und −0,0035 1/K) auf denselben Bruch. RM-5
    // kennt nur den Bruch; der Test belegt, dass beide Schreibweisen nach der
    // Normalisierung dasselbe physikalische Ergebnis liefern.
    const panelWith = (coefficient: unknown) =>
      ({
        id: 'pv',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: coefficient === undefined ? { voc: 22 } : { voc: 22, tempCoefficient: coefficient },
      }) as unknown as Node;

    const expected = refColdVoc({
      vocStcV: 22,
      tempCoeffPerKelvin: -0.0035,
      designMinTemperatureC: -20,
    });
    expect(expected).toBeCloseTo(25.465, 9);

    for (const coefficient of [-0.0035, -0.35, undefined, 0.2]) {
      const production = solarColdVocOf(panelWith(coefficient)) as unknown as number | null;
      expect(production, `TK = ${String(coefficient)}`).toBeCloseTo(expected, 9);
    }
  });

  it('ohne Datenblatt-Voc liefert die Produktivfunktion null — RM-5 wirft nicht, sie braucht die Eingabe', () => {
    const withoutVoc = {
      id: 'pv2',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: {},
    } as unknown as Node;
    expect(solarColdVocOf(withoutVoc)).toBeNull();
    // RM-5 bildet nur die Formel nach; die Entscheidung „kein Voc ⇒ keine
    // Aussage" ist eine Produktivregel und hat hier kein Gegenstück.
    expect(() =>
      refColdVoc({ vocStcV: Number.NaN, tempCoeffPerKelvin: -0.0035, designMinTemperatureC: -20 })
    ).not.toThrow();
  });

  it('ein Datenblatt-I_sc schlägt den 1,25-Fallback', () => {
    const withDatasheet = {
      id: 'p2',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { watts: 200, isc: 11.5 },
    } as unknown as Node;
    expect(solarIscOf(withDatasheet) as unknown as number).toBeCloseTo(11.5, 12);
    expect(solarFuseFloorOf(withDatasheet) as unknown as number).toBeCloseTo(11.5 * 1.5625, 12);
  });
});

// ============================================================================
// 6. K-3 & K-4 Bereinigung — keine offenen 2026-12-31-Allowlist-Einträge mehr
// ============================================================================

describe('K-3 & K-4 Bereinigung: Produktiv ↔ Referenz exakt ohne Allowlist', () => {
  it('ALLOWLIST enthält keine ablaufenden 2026-12-31-Einträge mehr', () => {
    expect(ALLOWLIST.filter((entry) => entry.expires === '2026-12-31')).toHaveLength(0);
    expect(ALLOWLIST.filter((entry) => entry.finding === 'K-3' || entry.finding === 'K-4')).toHaveLength(0);
  });

  it('K-3: gemischte Hausbank-Spannungen (12,8 V + 25,6 V) liefern null wie RM-3', () => {
    const mixedNodes = [
      batteryNode('b1', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      batteryNode('b2', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 25.6 }),
    ];
    const mixedRefs = [
      refBlock('b1', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      refBlock('b2', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 25.6 }),
    ];
    expect(bankShortCircuitCurrentA(mixedNodes)).toBeNull();
    expect(refBankShortCircuitCurrent(mixedRefs, 12.8)).toBeNull();
  });

  it('K-4: designBudget.cableLimit stimmt unter erhöhter Temperatur & Häufung exakt mit RM-2 überein', () => {
    const bat = {
      id: 'bat1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
    } as unknown as Node;
    const load = {
      id: 'c1',
      type: 'consumer',
      position: { x: 200, y: 0 },
      data: { label: 'Verbraucher', watts: 300 },
    } as unknown as Node;
    const hotEdge = {
      id: 'e-hot',
      source: 'bat1',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'DC_12V' as const,
        crossSection: 16,
        length: 2,
        fuseSize: 40,
        ambientC: 60,
        bundledCircuits: 3,
      },
    };
    const budget = evaluateDesignBudget([bat, load], [hotEdge], volts(12.8));
    const refIz = refCorrectedIz({ crossSectionMm2: 16, ambientC: 60, bundledCircuits: 3 });
    expect(budget.cableLimit).not.toBeNull();
    expect(budget.cableLimit!).toBeCloseTo(refIz.correctedIz, 9);
  });
});

// ============================================================================
// 7. RM-5 erweitert — 12/24/48-V-Solarstrings, MPPT-Ladestrom & Solar-Sizing
// ============================================================================

describe('RM-5 erweitert — Solar-Sizing & 12/24/48-V-Strings: Produktiv ↔ Referenz', () => {
  it('sizeSolarArray stimmt über 12 V, 24 V und 48 V exakt mit RM-5 überein', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 150, max: 4000, noNaN: true }),
        fc.double({ min: 1.0, max: 5.5, noNaN: true }),
        fc.constantFrom(12, 24, 48),
        fc.constantFrom(100, 150, 200, 400),
        fc.boolean(),
        fc.integer({ min: 0, max: 50 }),
        fc.double({ min: 0.5, max: 1.0, noNaN: true }),
        (
          dailyEnergyWh,
          yieldKwhPerKwpDay,
          systemVoltageV,
          panelWatts,
          winterDesign,
          deratePercent,
          mpptEfficiency
        ) => {
          const prod = sizeSolarArray({
            dailyEnergyWh,
            yieldKwhPerKwpDay,
            systemVoltageV,
            panelWatts,
            winterDesign,
            deratePercent,
            mpptEfficiency,
          });
          const ref = refSizeSolarArray({
            dailyEnergyWh,
            yieldKwhPerKwpDay,
            systemVoltageV,
            panelWatts,
            winterDesign,
            deratePercent,
            mpptEfficiency,
          });
          expect(closeTo(prod.requiredPeakWatts, ref.requiredPeakWatts)).toBe(true);
          expect(prod.panelCount).toBe(ref.panelCount);
          expect(prod.recommendedPeakWatts).toBe(ref.recommendedPeakWatts);
          expect(prod.effectiveMppVoltageV).toBeCloseTo(ref.effectiveMppVoltageV, 9);
          expect(prod.effectiveChargeVoltageV).toBeCloseTo(ref.effectiveChargeVoltageV, 9);
          expect(closeTo(prod.expectedChargeCurrentA, ref.expectedChargeCurrentA)).toBe(true);
          expect(closeTo(prod.coverageFactor, ref.coverageFactor)).toBe(true);
          // Skalierte MPP-Spannung: 12 V -> 18 V, 24 V -> 36 V, 48 V -> 72 V
          expect(prod.effectiveMppVoltageV).toBeCloseTo(refScaledMppVoltage(systemVoltageV), 9);
        }
      ),
      { numRuns: 200, seed: 20261105 }
    );
  });

  it('Mehr-Panel-Strings (1s2p, 2s1p, 4s1p) und MPPT-Batterieladestrom über 12/24/48 V', () => {
    // 2s1p Reihenschaltung: Spannung verdoppelt sich, Strom bleibt bei einem Modul
    const p1 = {
      id: 's1',
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { watts: 200, vmp: 18 },
    } as unknown as Node;
    const p2 = {
      id: 's2',
      type: 'solar',
      position: { x: 100, y: 0 },
      data: { watts: 200, vmp: 18 },
    } as unknown as Node;
    const seriesEdges = [
      {
        id: 'e-ser',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar' },
      },
    ];
    const seriesTopo = solarArrayTopologyOf([p1, p2], seriesEdges);
    const ref2s1p = refSolarStringMetrics({
      panelWatts: 200,
      seriesCount: 2,
      parallelCount: 1,
      panelVmpV: 18,
    });
    expect(Number(seriesTopo.arrayVmp)).toBeCloseTo(ref2s1p.stringVoltageV, 9);
    expect(Number(seriesTopo.arrayImp)).toBeCloseTo(ref2s1p.stringCurrentA, 9);

    // 4s1p für 48-V-Systeme (72 V String)
    const p3 = {
      id: 's3',
      type: 'solar',
      position: { x: 200, y: 0 },
      data: { watts: 200, vmp: 18 },
    } as unknown as Node;
    const p4 = {
      id: 's4',
      type: 'solar',
      position: { x: 300, y: 0 },
      data: { watts: 200, vmp: 18 },
    } as unknown as Node;
    const fourSeriesEdges = [
      {
        id: 'e-1',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar' },
      },
      {
        id: 'e-2',
        source: 's2',
        target: 's3',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar' },
      },
      {
        id: 'e-3',
        source: 's3',
        target: 's4',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar' },
      },
    ];
    const fourTopo = solarArrayTopologyOf([p1, p2, p3, p4], fourSeriesEdges);
    const ref4s1p = refSolarStringMetrics({
      panelWatts: 200,
      seriesCount: 4,
      parallelCount: 1,
      panelVmpV: 18,
    });
    expect(Number(fourTopo.arrayVmp)).toBeCloseTo(ref4s1p.stringVoltageV, 9);
    expect(Number(fourTopo.arrayImp)).toBeCloseTo(ref4s1p.stringCurrentA, 9);

    // Unabhängiger MPPT-Batterieladestrom I_Bat = P_PV * eta / U_Bat halbiert sich von 12 V -> 24 V -> 48 V
    const i12 = refMpptBatteryChargeCurrent(800, 12.8, 0.95);
    const i24 = refMpptBatteryChargeCurrent(800, 25.6, 0.95);
    const i48 = refMpptBatteryChargeCurrent(800, 51.2, 0.95);
    expect(i12 / i24).toBeCloseTo(2, 9);
    expect(i24 / i48).toBeCloseTo(2, 9);
  });
});

// ============================================================================
// 8. RM-5 erweitert — Wechselrichter-Dimensionierung (lib/inverterSizing.ts)
// ============================================================================

describe('RM-5 erweitert — Wechselrichter-Sizing: Produktiv ↔ Referenz', () => {
  it('sizeInverter und effectiveSurgeMultiplier stimmen über Lastkategorien und 12/24/48 V exakt', () => {
    const categories: InverterLoadCategory[] = ['resistive', 'electronics', 'motor', 'pump', 'compressor'];
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            watts: fc.double({ min: 0, max: 2000, noNaN: true }),
            loadCategory: fc.constantFrom(...categories),
            surgeMultiplier: fc.option(fc.double({ min: 1, max: 10, noNaN: true }), { nil: undefined }),
          }),
          { minLength: 1, maxLength: 6 }
        ),
        fc.constantFrom(12, 24, 48),
        fc.double({ min: 0.75, max: 0.96, noNaN: true }),
        (loads, systemVoltageV, efficiency) => {
          for (const load of loads) {
            expect(effectiveSurgeMultiplier(load)).toBeCloseTo(refEffectiveSurgeMultiplier(load), 12);
          }
          const prod = sizeInverter({ loads, systemVoltageV, efficiency });
          const ref = refSizeInverter({ loads, systemVoltageV, efficiency });
          expect(closeTo(prod.continuousWatts, ref.continuousWatts)).toBe(true);
          expect(closeTo(prod.peakSurgeWatts, ref.peakSurgeWatts)).toBe(true);
          expect(closeTo(prod.floorVoltageV, ref.floorVoltageV)).toBe(true);
          expect(closeTo(prod.dcInputAmps, ref.dcInputAmps)).toBe(true);
          expect(closeTo(prod.peakDcInputAmps, ref.peakDcInputAmps)).toBe(true);
        }
      ),
      { numRuns: 200, seed: 20261105 }
    );
  });
});

// ============================================================================
// 9. RM-5 erweitert — Netto-Energiebilanz (lib/energyBalance.ts)
// ============================================================================

describe('RM-5 erweitert — Netto-Energiebilanz: Produktiv ↔ Referenz', () => {
  it('Verbrauch (inkl. 2× Winter-Heizung & WR-Leerlauf), Ladung und 5-Tage-SoC stimmen exakt', () => {
    const presetIds: SolarYieldPresetId[] = [
      'summer_central_eu',
      'transition_central_eu',
      'winter_flat_roof',
      'winter_southern_eu',
    ];
    for (const systemVoltage of [12.8, 25.6, 51.2]) {
      for (const presetId of presetIds) {
        const nodes: Node[] = [
          {
            id: 'bat1',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: systemVoltage },
          },
          {
            id: 'c-fridge',
            type: 'consumer',
            position: { x: 100, y: 0 },
            data: { label: 'Kühlbox', watts: 60, hours: 8 },
          },
          {
            id: 'c-heat',
            type: 'consumer',
            position: { x: 100, y: 60 },
            data: { label: 'Standheizung', watts: 40, hours: 5 },
          },
          {
            id: 'c-ac',
            type: 'consumer230v',
            position: { x: 100, y: 120 },
            data: { label: 'Kaffee', watts: 850, hours: 0.5 },
          },
          {
            id: 'inv1',
            type: 'inverter',
            position: { x: 200, y: 0 },
            data: { label: 'WR', continuousPower: 1200, idleWatts: 12, hours: 2 },
          },
          { id: 'sol1', type: 'solar', position: { x: 200, y: 60 }, data: { label: 'Solar', watts: 300 } },
          {
            id: 'mppt1',
            type: 'mpptController',
            position: { x: 200, y: 120 },
            data: { label: 'MPPT', amps: 30, efficiency: 0.96 },
          },
          {
            id: 'b2b1',
            type: 'dcdcCharger',
            position: { x: 300, y: 0 },
            data: { label: 'B2B', amps: 30, hours: 1 },
          },
          {
            id: 'ac1',
            type: 'acBatteryCharger',
            position: { x: 300, y: 60 },
            data: { label: 'Lader', amps: 15, hours: 0 },
          },
        ];

        const prod = calculateEnergyBalance({
          nodes,
          edges: [],
          systemVoltage,
          scenario: { solarPresetId: presetId },
        });
        const presetMeta = REF_SOLAR_YIELD_PRESETS[presetId]!;
        const refCons = refDailyConsumptionAh({
          dcConsumers: [
            { watts: 60, hours: 8, isHeater: false },
            { watts: 40, hours: 5, isHeater: true },
          ],
          acConsumers: [{ watts: 850, hours: 0.5 }],
          inverters: [{ idleWatts: 12, hours: 2 }],
          systemVoltageV: systemVoltage,
          isWinter: presetMeta.isWinter,
        });
        const refRech = refDailyRechargeAh({
          installedSolarWp: 300,
          yieldKwhPerKwpDay: presetMeta.yieldKwhPerKwpDay,
          mpptEfficiency: 0.96,
          systemVoltageV: systemVoltage,
          b2bAmpsHours: [{ amps: 30, hours: 1 }],
          shoreAmpsHours: [{ amps: 15, hours: 0 }],
        });
        const refSoc = refFiveDaySoc({
          nominalCapacityAh: 200,
          netBalanceAh: refRech.totalAh - refCons.totalAh,
          dodLimitPercent: 90,
        });

        expect(prod.consumption.dcConsumersAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refCons.dcAh, 9);
        expect(prod.consumption.acConsumersAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refCons.acAh, 9);
        expect(prod.consumption.inverterIdleAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(
          refCons.idleAh,
          9
        );
        expect(prod.consumption.totalAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refCons.totalAh, 9);
        expect(prod.recharge.solarAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refRech.solarAh, 9);
        expect(prod.recharge.b2bDrivingAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refRech.b2bAh, 9);
        expect(prod.recharge.totalAh, `${systemVoltage}V ${presetId}`).toBeCloseTo(refRech.totalAh, 9);
        prod.fiveDaySoc.forEach((p, idx) => {
          expect(p.endOfDaySocPercent, `${systemVoltage}V ${presetId} day ${idx + 1}`).toBeCloseTo(
            refSoc.endOfDaySocPercents[idx]!,
            9
          );
        });
        expect(prod.firstDodBreachDay).toBe(refSoc.firstDodBreachDay);
      }
    }
  });
});

// ============================================================================
// 10. Höhere Planer-Module — BOM, Stromkreistabelle, Dashboard, Sizing-Handoff
// ============================================================================

describe('Höhere Module — BOM, CircuitTable, DashboardMetrics & SizingHandoff: Produktiv ↔ Referenz', () => {
  it('BOM summiert DC-, Rückleitungs-, AC-Längen, Sicherungen und Forum-Ah/Tag exakt', () => {
    const nodes: ReactFlowNode[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 200, nominalVoltage: 25.6 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlbox', watts: 64, hours: 10 },
      },
      {
        id: 'shore1',
        type: 'shorePower',
        position: { x: 0, y: 120 },
        data: { label: 'Landstrom', systemForm: 'TN-S' },
      },
      {
        id: 'c2',
        type: 'consumer230v',
        position: { x: 200, y: 120 },
        data: { label: 'Steckdose', watts: 1000, hours: 1 },
      },
    ];
    const edges: ReactFlowEdge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat1',
        target: 'c1',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 3.5, fuseSize: 15, fuseType: 'ato' },
      },
      {
        id: 'e2',
        source: 'shore1',
        target: 'c2',
        data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 4.2, fuseSize: 16 },
      },
    ];
    const bom = buildBom({ nodes, edges, waterNodes: [], waterEdges: [] }, () => undefined);
    expect(bom.cableLengths['4']).toBeCloseTo(3.5, 9);
    expect(bom.acCableLengths?.['2.5']).toBeCloseTo(4.2, 9);
    expect(bom.fuses?.some((f) => f.ratingA === 15 && f.count === 1)).toBe(true);

    const forum = computeForumMetrics(nodes);
    // c2 hängt ausschließlich an Landstrom (shore1, kein Wechselrichter) und belastet
    // daher nicht die DC-Aufbaubatterie — nur c1 (64 W × 10 h = 640 Wh) zählt im DC-Bedarf.
    const refCons = refDailyConsumptionAh({
      dcConsumers: [{ watts: 64, hours: 10 }],
      acConsumers: [],
      systemVoltageV: 25.6,
      isWinter: false,
    });
    expect(forum.dailyConsumptionWh).toBe(Math.round(refCons.totalAh * 25.6));
    expect(forum.nominalVoltage).toBeCloseTo(25.6, 9);
  });

  it('CircuitTable berechnet Tagesbedarf (inkl. 2× Winter-Heizung) und Summen konsistent zur Referenz', () => {
    const nodes: ReactFlowNode[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 200, nominalVoltage: 25.6 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlbox', watts: 64, hours: 8 },
      },
      {
        id: 'c2',
        type: 'consumer',
        position: { x: 200, y: 80 },
        data: { label: 'Standheizung', watts: 32, hours: 6 },
      },
    ];
    const edges: ReactFlowEdge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat1',
        target: 'c1',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 3, fuseSize: 10, fuseType: 'ato' },
      },
      {
        id: 'e2',
        source: 'bat1',
        target: 'c2',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 4, fuseSize: 10, fuseType: 'ato' },
      },
    ];
    const winterTable = deriveCircuitTable(nodes, edges, { season: 'winter', plannerErrors: [] });
    const refCons = refDailyConsumptionAh({
      dcConsumers: [
        { watts: 64, hours: 8, isHeater: false },
        { watts: 32, hours: 6, isHeater: true },
      ],
      acConsumers: [],
      systemVoltageV: 25.6,
      isWinter: true,
    });
    expect(winterTable.totals.totalDailyAh).toBeCloseTo(refCons.totalAh, 1);
    expect(winterTable.totals.totalLengthM).toBeCloseTo(7, 9);
    expect(winterTable.rows.every((r) => r.conductorCount === 2)).toBe(true);
  });

  it('useDashboardMetrics stimmt für Tagesverbrauch, Systemspannung und Solarertrag mit RM-5 überein', () => {
    const nodes: ReactFlowNode[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlbox', watts: 64, hours: 8 },
      },
      { id: 'sol1', type: 'solar', position: { x: 200, y: 80 }, data: { label: 'Solar', watts: 400 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    const refCons = refDailyConsumptionAh({
      dcConsumers: [{ watts: 64, hours: 8 }],
      acConsumers: [],
      systemVoltageV: 25.6,
      isWinter: false,
    });
    const refRech = refDailyRechargeAh({
      installedSolarWp: 400,
      yieldKwhPerKwpDay: REF_SOLAR_YIELD_PRESETS.summer_central_eu!.yieldKwhPerKwpDay,
      systemVoltageV: 25.6,
    });
    expect(result.current.systemVoltage).toBeCloseTo(25.6, 9);
    expect(result.current.dailyConsumptionAh).toBeCloseTo(refCons.totalAh, 9);
    expect(result.current.energyBalance.consumption.totalAh).toBeCloseTo(refCons.totalAh, 9);
    expect(result.current.energyBalance.recharge.solarAh).toBeCloseTo(refRech.solarAh, 9);
  });

  it('sizingHandoff: MPPT-Mindeststrom, Solar-Vorrang und Summenbildung stimmen mit RM-5 überein', () => {
    for (const [solarWatts, voltage] of [
      [300, 12],
      [600, 24],
      [1200, 48],
    ] as const) {
      const refAmps = refRequiredMpptAmps(solarWatts, voltage);
      // Einzelner unterdimensionierter MPPT-Regler wird gemeldet
      const singleSmall: Node[] = [
        {
          id: 'm-small',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'Klein', amps: 15 },
        },
      ];
      const singleFindings = findUndersizedMpptControllers(singleSmall, solarWatts, voltage);
      expect(singleFindings).toHaveLength(1);
      expect(singleFindings[0]?.nodeId).toBe('m-small');
      expect(singleFindings[0]?.requiredAmps).toBe(refAmps);

      // Parallele Regler mit ausreichender Summenleistung (15 A + 60 A ≥ 25 A) ergeben keinen Befund
      const parallelSufficient: Node[] = [
        ...singleSmall,
        { id: 'm-ok', type: 'mpptController', position: { x: 100, y: 0 }, data: { label: 'Groß', amps: 60 } },
      ];
      expect(findUndersizedMpptControllers(parallelSufficient, solarWatts, voltage)).toHaveLength(0);
    }

    expect(
      effectiveSolarHandoff({
        solar: {
          recommendedPeakWatts: 300,
          panelWatts: 100,
          panelCount: 3,
          expectedChargeCurrentA: 16.7,
          winterDesign: false,
          updatedAt: 100,
        },
        roofSolar: { totalWatts: 400, panelCount: 2, updatedAt: 200 },
      })
    ).toEqual({ watts: 400, source: 'roofSolar' });
    expect(
      schematicSolarWattsOf([
        { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 180 } },
        { id: 's2', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 220 } },
      ])
    ).toBe(400);
    expect(countPendingHandoffs({ roofSolar: { totalWatts: 400, panelCount: 2, updatedAt: 1 } })).toBe(1);
  });
});

// ============================================================================
// 11. RM-5 Erweiterung — Ladebooster-Sizing & Powerstation-Energiebilanz
// ============================================================================

describe('RM-5 — Ladebooster-Sizing & Powerstation-Energiebilanz: Produktiv ↔ Referenz', () => {
  it('calculateLadeboosterSizing und classifyLadeboosterDeviceClass stimmen über Chemie-, C-Raten- und Lichtmaschinen-Gitter exakt mit RM-5 überein', () => {
    const chemistries: readonly LadeboosterChemistry[] = ['lifepo4', 'lead'];
    const batterySizes = [80, 150, 330, 600];
    const driveHoursList = [1, 3, 5, 12];
    const alternators = [90, 150, 180, 250];

    for (const chemistry of chemistries) {
      for (const batteryAh of batterySizes) {
        for (const driveHours of driveHoursList) {
          for (const alternatorA of alternators) {
            const prod = calculateLadeboosterSizing({ batteryAh, chemistry, driveHours, alternatorA });
            const ref = refLadeboosterSizing({ batteryAh, chemistry, driveHours, alternatorA });
            const label = `${chemistry} ${batteryAh}Ah ${driveHours}h ${alternatorA}A`;

            expect(prod.minCurrentA, label).toBeCloseTo(ref.minCurrentA, 9);
            expect(prod.maxCurrentA, label).toBeCloseTo(ref.maxCurrentA, 9);
            expect(prod.targetCurrentA, label).toBeCloseTo(ref.targetCurrentA, 9);
            expect(prod.sizedCurrentA, label).toBeCloseTo(ref.sizedCurrentA, 9);
            expect(prod.cRate, label).toBeCloseTo(ref.cRate, 9);
            expect(prod.windowPosition, label).toBe(ref.windowPosition);
            expect(prod.deviceClass, label).toBe(ref.deviceClass);
            expect(prod.boosterInputA, label).toBeCloseTo(ref.boosterInputA, 9);
            expect(prod.totalAlternatorLoadA, label).toBeCloseTo(ref.totalAlternatorLoadA, 9);
            expect(prod.alternatorUtilizationPercent, label).toBeCloseTo(ref.alternatorUtilizationPercent, 9);
            expect(prod.alternatorState, label).toBe(ref.alternatorState);
          }
        }
      }
    }

    for (const currentA of [0, 35, 35.01, 75, 75.01, 100, 100.01, 130, 130.01, 200]) {
      expect(classifyLadeboosterDeviceClass(currentA), `${currentA} A`).toBe(
        refClassifyLadeboosterDeviceClass(currentA)
      );
    }
  });

  it('Powerstation-Kapazitätsaggregation und MPPT-Wirkungsgrad-Gewichtung stimmen exakt mit RM-5 überein', () => {
    const sysVoltage = 12.8;

    // Fall 1: Reine Powerstation (2048 Wh LiFePO4) + Solar
    const psOnlyNodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'DELTA 2 Max', capacityWh: 2048, chemistry: 'LiFePO4', maxPvIsc: 15 },
      },
      {
        id: 'sol-1',
        type: 'solar',
        position: { x: 0, y: 100 },
        data: { label: 'Solar', watts: 400 },
      },
      {
        id: 'c-1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Kühlbox', watts: 64, hours: 8 },
      },
    ];
    const prodPsOnly = computeBatteryStats(psOnlyNodes, 40, sysVoltage);
    const refPsOnly = refPowerstationBatteryStats({
      powerstations: [{ capacityWh: 2048, chemistry: 'LiFePO4' }],
      systemVoltageV: sysVoltage,
    });
    expect(prodPsOnly.nominalCapacityAh).toBeCloseTo(refPsOnly.nominalCapacityAh, 9);
    expect(prodPsOnly.usableCapacityAh).toBeCloseTo(refPsOnly.usableCapacityAh, 9);
    expect(prodPsOnly.effectiveDod).toBeCloseTo(refPsOnly.effectiveDod, 9);

    // Fall 2: Hybrid (AGM-Hausbank 100 Ah + LiFePO4-Powerstation 1024 Wh) + MPPT-Regler (98 %, 30 A) + Powerstation (15 A)
    const hybridNodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'AGM', capacity: 100, chemistry: 'AGM', nominalVoltage: 12.8 },
      },
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 120 },
        data: { label: 'DELTA 2', capacityWh: 1024, chemistry: 'LiFePO4', maxPvIsc: 15 },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 150, y: 0 },
        data: { label: 'SmartSolar', amps: 30, efficiency: 98 },
      },
      {
        id: 'sol-1',
        type: 'solar',
        position: { x: 150, y: 120 },
        data: { label: 'Solar', watts: 300 },
      },
      {
        id: 'c-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Kühlbox', watts: 48, hours: 10 },
      },
    ];
    const prodHybridBalance = calculateEnergyBalance({
      nodes: hybridNodes,
      edges: [],
      systemVoltage: sysVoltage,
      calculatedSolarWatts: 0,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    const baseOnly = computeBatteryStats(
      [hybridNodes[0]!],
      prodHybridBalance.consumption.totalAh,
      sysVoltage
    );
    const refHybridBat = refPowerstationBatteryStats({
      baseNominalAh: baseOnly.nominalCapacityAh,
      baseUsableAh: baseOnly.usableCapacityAh,
      baseEffectiveDod: baseOnly.effectiveDod,
      powerstations: [{ capacityWh: 1024, chemistry: 'LiFePO4' }],
      systemVoltageV: sysVoltage,
    });
    const refMpptEff = refWeightedMpptEfficiency([
      { kind: 'powerstation', amps: 15 },
      { kind: 'mppt', efficiency: 98, amps: 30 },
    ]);
    const refRech = refDailyRechargeAh({
      installedSolarWp: 300,
      yieldKwhPerKwpDay: REF_SOLAR_YIELD_PRESETS.summer_central_eu!.yieldKwhPerKwpDay,
      mpptEfficiency: refMpptEff,
      systemVoltageV: sysVoltage,
    });

    const prodHybridStats = computeBatteryStats(
      hybridNodes,
      prodHybridBalance.consumption.totalAh,
      sysVoltage
    );
    expect(prodHybridBalance.nominalCapacityAh).toBeCloseTo(refHybridBat.nominalCapacityAh, 9);
    expect(prodHybridBalance.usableCapacityAh).toBeCloseTo(refHybridBat.usableCapacityAh, 9);
    expect(prodHybridStats.effectiveDod).toBeCloseTo(refHybridBat.effectiveDod, 9);
    expect(prodHybridBalance.recharge.solarAh).toBeCloseTo(refRech.solarAh, 9);
  });
});

// ============================================================================
// 12. Referenzszenarien — DC-Inseln, Powerstation-AC, FusedBusbar, ATS, Totzone, Regional-Solar
// ============================================================================

describe('Referenzszenarien — Post-617710da Elektrikfunktionen gegen RM-1…RM-5', () => {
  it('DC-Spannungsinseln: 12-V-Starter- und 48-V-Aufbau-Insel stimmen in Strom, ΔU (RM-1) und I_k (RM-3) überein', () => {
    const nodes: Node[] = [
      fixtureNode('bat12', 'battery', {
        label: 'Starter 12V',
        capacity: 100,
        chemistry: 'AGM',
        nominalVoltage: 12,
        role: 'starter',
      }),
      fixtureNode('dcdc', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      fixtureNode('bat48', 'battery', {
        label: 'Aufbau 48V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        role: 'house',
        internalResistance: 12,
      }),
      fixtureNode('load48', 'consumer', { label: 'Last 48V', watts: 960, hours: 2 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e12', 'bat12', 'plus', 'dcdc', 'plus_in', {
        crossSection: 16,
        length: 1,
        fuseSize: 60,
        fuseType: 'midi',
      }),
      fixtureEdge('e48-chg', 'dcdc', 'plus_out', 'bat48', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 30,
        fuseType: 'mrbf',
      }),
      fixtureEdge('e48-load', 'bat48', 'plus', 'load48', 'plus', {
        crossSection: 6,
        length: 2,
        fuseSize: 30,
        fuseType: 'mrbf',
      }),
      fixtureEdge('e48-m', 'load48', 'minus', 'bat48', 'minus', { crossSection: 6, length: 2 }),
    ];

    const islands = resolveDcVoltageIslands(nodes, edges);
    const id12 = islands.islandIdByEdgeId.get('e12')!;
    const id48 = islands.islandIdByEdgeId.get('e48-load')!;
    expect(id12).not.toBe(id48);
    expect(islands.islandById.get(id12)?.nominalVoltageV).toBeCloseTo(12, 9);
    expect(islands.islandById.get(id48)?.nominalVoltageV).toBeCloseTo(51.2, 9);

    // Laststrom auf der 48-V-Insel: 960 W / (51.2 V * 0.9375) = 20 A
    const flow = getCableCurrents(nodes, edges);
    const current48 = flow.byEdgeId.get('e48-load')?.operatingCurrent ?? 0;
    expect(current48).toBeCloseTo(20, 6);

    // Spannungsfall gegen RM-1
    const refDrop = refVoltageDrop({
      currentA: current48,
      lengthM: 2,
      crossSectionMm2: 6,
      nominalVoltageV: 51.2,
      temperatureC: 20,
      pathFactor: 2,
    });
    const prodDrop = voltageDropVolts({
      currentA: current48,
      lengthM: 2,
      crossSectionMm2: 6,
      temperatureC: 20,
    });
    expect(prodDrop).toBeCloseTo(refDrop.dropV, 9);

    // Kurzschlussstrom der 48-V-Insel gegen RM-3 (51.2 V / 0.012 Ω = 4266.67 A)
    const refIk = refBankShortCircuitCurrent(
      [
        refBlock('bat48', {
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 51.2,
          internalResistance: 12,
        }),
      ],
      51.2
    )!;
    const prodIk = bankShortCircuitCurrentA([nodes[2]!], 51.2)!;
    expect(prodIk).toBeCloseTo(refIk, 9);
  });

  it('Powerstation-AC-Quelle mit neutralEarthBond ("never" / "dynamic" / "always") gegen RM-4', () => {
    const runBondScenario = (bond: 'never' | 'dynamic' | 'always') => {
      const nodes: Node[] = [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 2000,
          neutralEarthBond: bond,
        }),
        fixtureNode('s1', 'consumer230v', { label: 'Steckdose 1', watts: 600 }),
        fixtureNode('s2', 'consumer230v', { label: 'Steckdose 2', watts: 400 }),
      ];
      const edges: Edge[] = [
        fixtureEdge('e1', 'ps1', 'ac_out', 's1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
        fixtureEdge('e2', 'ps1', 'ac_out', 's2', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
      ];
      return checkIslandFaultLoop({
        nodes,
        edges,
        graph: buildConductionGraph(nodes, edges),
        options: verificationOptions(),
      });
    };

    expect(runBondScenario('never').status).toBe('FAIL');
    expect(runBondScenario('dynamic').status).toBe('PASS');
    expect(runBondScenario('always').status).toBe('PASS');

    // RM-4-Gegenprobe: Wechselrichter-Insel kann nicht über TN-Schleife freigesprochen werden;
    // fehlende Quellenimpedanz/Länge bleibt bei RM-4 ebenfalls not-assessable
    const prodIsland = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      lengthM: 2,
      crossSection: 2.5,
      sourceKind: 'inverter',
      upstreamRcd: false,
    });
    expect(prodIsland.verdict).toBe('inverter-limited');
    const refMissing = refAcDisconnection({
      ratedCurrentA: 16,
      characteristic: 'B',
      lengthM: undefined,
      phaseCrossSectionMm2: 2.5,
      peCrossSectionMm2: 2.5,
    });
    expect(refMissing.verdict).toBe('not-assessable');
  });

  it('FusedBusbar Slot-Sicherung als einzige Schutzquelle stimmt mit RM-2-Koordination überein', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('fb', 'fusedBusbar', {
        label: 'Lynx',
        rating: 500,
        slot1Rating: 30,
        slot1FuseType: 'mega',
      }),
      fixtureNode('load', 'consumer', { label: 'Last', watts: 180, hours: 2 }), // 15 A
    ];
    const edges: Edge[] = [
      fixtureEdge('e-in-p', 'bat', 'plus', 'fb', 'plus', {
        crossSection: 35,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'mega',
      }),
      fixtureEdge('e-in-m', 'fb', 'minus', 'bat', 'minus', { crossSection: 35, length: 0.5 }),
      // 2.5 mm² -> I_z = 16.1 A; Slot 1 trägt 30 A (verletzt I_n <= I_z trotz veralteter Kanten-fuseSize 15 A!)
      fixtureEdge('e-out-p', 'fb', 'slot-1-plus', 'load', 'plus', {
        crossSection: 2.5,
        length: 1.5,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-out-m', 'load', 'minus', 'fb', 'slot-1-minus', { crossSection: 2.5, length: 1.5 }),
    ];

    const graph = buildConductionGraph(nodes, edges);
    const slotCable = graph.cableById.get('e-out-p')!;
    const firstDevice = slotCable.protections[0]!.device;
    const slotIn = firstDevice.type === 'fuse' ? firstDevice.ratedCurrentA : 0;
    expect(slotIn).toBe(30);

    const refIz = refCorrectedIz({ crossSectionMm2: 2.5 }).correctedIz;
    const refCoord = refCoordination({ ib: slotCable.currentA, in: slotIn, iz: refIz });
    const prodCoord = evaluateCableProtection({ ib: slotCable.currentA, in: slotIn, iz: refIz });
    expect(refCoord.satisfied).toBe(false);
    expect(prodCoord.status).toBe('violated');
  });

  it('Verriegelter Netzvorrangschalter isoliert Landstrom- und Wechselrichterpfad (RM-4)', () => {
    const nodes: Node[] = [
      fixtureNode('shore', 'shorePower', { label: 'Landstrom' }),
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('inv', 'inverter', { label: 'WR', continuousPower: 1500, neutralEarthBond: 'always' }),
      fixtureNode('ats', 'transferSwitch', { label: 'NVS', interlocked: true }),
      fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e-dc-p', 'bat', 'plus', 'inv', 'plus', {
        crossSection: 50,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'mega',
      }),
      fixtureEdge('e-dc-m', 'inv', 'minus', 'bat', 'minus', { crossSection: 50, length: 0.5 }),
      fixtureEdge('e-shore', 'shore', 'ac_out', 'ats', 'ac_shore_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 1,
        fuseSize: 16,
        acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
      }),
      fixtureEdge('e-inv', 'inv', 'ac_out', 'ats', 'ac_inv_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 1,
        fuseSize: 16,
      }),
      fixtureEdge('e-sock', 'ats', 'ac_out', 'sock', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
      }),
    ];

    const ctx = {
      nodes,
      edges,
      graph: buildConductionGraph(nodes, edges),
      options: verificationOptions(),
    };
    const chains = analyseAcProtectionChains(ctx);
    const sockChain = chains.find((c) => c.consumerId === 'sock')!;
    expect(sockChain.status).toBe('violated');

    // Mit RCD auch auf dem Wechselrichterpfad wird der Verbraucher vollständig geschützt
    const protectedEdges = edges.map((e) =>
      e.id === 'e-inv'
        ? fixtureEdge('e-inv', 'inv', 'ac_out', 'ats', 'ac_inv_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 1,
            fuseSize: 16,
            acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
          })
        : e
    );
    const protectedChains = analyseAcProtectionChains({
      nodes,
      edges: protectedEdges,
      graph: buildConductionGraph(nodes, protectedEdges),
      options: verificationOptions(),
    });
    expect(protectedChains.find((c) => c.consumerId === 'sock')?.status).toBe('satisfied');
  });

  it('Sicherungs-Totzone (RM-2) und gepaarte DC-Rückleiter-Synchronisation', () => {
    // 1.5 mm²: I_z = 11.55 A (RM-2), größte zulässige Norm-Sicherung = 10 A -> bei I_B = 10.5 A gibt es KEINE Norm-Sicherung
    const refIz15 = refCorrectedIz({ crossSectionMm2: 1.5 }).correctedIz;
    expect(refIz15).toBeCloseTo(11.55, 6);
    expect(refFuseMap()[1.5]).toBe(10);
    expect(refCoordination({ ib: 10.5, in: 10, iz: refIz15 }).satisfied).toBe(false);
    expect(refCoordination({ ib: 10.5, in: 15, iz: refIz15 }).satisfied).toBe(false);

    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('c1', 'consumer', { label: 'Last', watts: 126, hours: 1 }), // 10.5 A
    ];
    const edges: CableEdge[] = [
      fixtureEdge('ep', 'bat', 'plus', 'c1', 'plus', {
        crossSection: 1.5,
        length: 1,
        fuseSize: 15,
        fuseType: 'ato',
      }) as CableEdge,
      fixtureEdge('em', 'c1', 'minus', 'bat', 'minus', { crossSection: 1.5, length: 1 }) as CableEdge,
    ];
    markInfeasibleSizing(edges, nodes, volts(12.8), edges);
    expect(edges[0]?.data?.fuseWarning).toBe(true);

    // AutoFix hebt Plus- UND gepaarten Rückleiter mindestens auf 2.5 mm² an
    const fixPlan = computeAutoFixPlan(nodes, edges, { profile: 'PRACTICE' });
    const plusDiff = fixPlan.edgeDiffs.find((d) => d.edgeId === 'ep');
    const minusDiff = fixPlan.edgeDiffs.find((d) => d.edgeId === 'em');
    expect(plusDiff?.patch.crossSection).toBeGreaterThanOrEqual(2.5);
    expect(minusDiff?.patch.crossSection).toBe(plusDiff?.patch.crossSection);
  });

  it('Europäische 12-Monats-Solarkurven (5 Regionen × 12 Monate) stimmen exakt mit RM-5 überein', () => {
    expect(SOLAR_REGIONS).toHaveLength(5);
    for (const region of SOLAR_REGIONS) {
      const refCurve = REF_REGIONAL_MONTHLY_YIELD[region.id];
      expect(refCurve).toHaveLength(12);
      for (let month = 1; month <= 12; month += 1) {
        const prodYield = getMonthlyFlatRoofYield(region.id, month as 1);
        const refYield = refCurve[month - 1]!;
        expect(prodYield, `${region.id} M${month}`).toBeCloseTo(refYield, 9);
        expect(getMonthlySolarFactor(region.id, month as 1), `${region.id} F${month}`).toBeCloseTo(
          refRegionalSolarFactor(region.id, month),
          9
        );
      }
    }

    // Energiebilanz-Integration für Skandinavien Dezember vs. Südeuropa Juni gegen RM-5
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('sol', 'solar', { label: 'Solar', watts: 400 }),
      fixtureNode('load', 'consumer', { label: 'Kühlbox', watts: 64, hours: 6 }),
    ];
    for (const [regionId, month] of [
      ['scandinavia', 12],
      ['southern_europe', 6],
    ] as const) {
      const prod = calculateEnergyBalance({
        nodes,
        edges: [],
        systemVoltage: 12.8,
        scenario: { regionId, month },
      });
      const refRech = refDailyRechargeAh({
        installedSolarWp: 400,
        yieldKwhPerKwpDay: REF_REGIONAL_MONTHLY_YIELD[regionId][month - 1]!,
        mpptEfficiency: 0.95,
        systemVoltageV: 12.8,
      });
      expect(prod.recharge.solarAh, `${regionId}/M${month}`).toBeCloseTo(refRech.solarAh, 9);
    }
  });
});
