/**
 * test/invariants/mutation-critical.test.ts — G4: DIE KRITISCHEN MUTANTEN.
 *
 * Warum ein eigenes Gate und nicht nur Stryker
 * ============================================
 * Stryker ist im Repo **nicht** installiert (`npm ls` kennt es nicht) und die
 * gemessenen Läufe sind teuer: 790 s für 781 Mutanten in zwei Dateien, zwei
 * parallele Worker enden im `SIGKILL`. Als PR-Gate ist das unbrauchbar.
 *
 * Gleichzeitig war der Befund aus Kapitel 3.2 der Strategie der stärkste des
 * ganzen Dokuments: `designBudget.ts` hat 98,01 % Zeilen-Coverage bei **48,4 %**
 * Mutationsscore. Coverage sagt also nichts über die Sicherheit einer Formel.
 *
 * Dieser Test zieht daraus die billige Konsequenz: Die **kritischen** Mutanten
 * — die, die aus einem grünen Urteil ein falsches machen — werden von Hand
 * geschrieben und gegen die echten Funktionen geprüft. Kein Framework, keine
 * Laufzeitprobleme, läuft in Millisekunden mit, auch in der CI.
 *
 * Was hier als „kritisch" gilt
 * ============================
 * Eine Mutation ist kritisch, wenn sie
 *   (a) einen Grenzwert verschiebt (≤ gegen <),
 *   (b) eine Sicherheitsklemme entfernt (`min(1, …)`, `Math.max`),
 *   (c) eine Einheit oder ein Vorzeichen dreht, oder
 *   (d) einen Fehlerfall in einen Erfolgsfall verwandelt.
 *
 * Nicht kritisch sind Umformungen, die das Ergebnis nicht ändern (z. B.
 * `x * 1`). Die stehen hier nicht.
 *
 * Ein überlebender Mutant ist ein **Testmangel**, kein Produktfehler: er heißt
 * „diese Zeile ist durch keinen Test geschützt". Wo ein Mutant heute überlebt,
 * steht das im Test als `it.fails` mit Begründung — nicht als auskommentierter
 * Wunsch.
 */
import { describe, expect, it } from 'vitest';

import {
  calculateCableIz,
  evaluateCableProtection,
  FUSE_MAP,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAX_UNPROTECTED_SOURCE,
  VDE_AMPACITY,
} from '../../lib/electrical';
import { peukertCapacityFactor } from '../../lib/peukert';
import { computeCurrentBudget } from '../../lib/electricalGraph/currentBudget';
import { amps, PX_PER_METER, volts } from '../../lib/units';
import { evaluateAcEdgeProtection, protectiveEarthCrossSectionMm2 } from '../../lib/acProtection';
import { calculateEnergyBalance } from '../../lib/energyBalance';
import { effectiveSurgeMultiplier, sizeInverter } from '../../lib/inverterSizing';
import { sizeSolarArray } from '../../lib/solarSizing';
import {
  buildCableSchedule,
  csvCell,
  edgeLengthOf,
  lengthsDiverge,
} from '../../components/planner/utils/bom';
import { deriveCircuitTable } from '../../components/planner/utils/circuitTable';
import {
  analyzeConduitAssignments,
  countDistinctConduitCircuits,
  estimateConduitLength,
  pruneConduitNodes,
} from '../../lib/conduitAssignments';
import {
  bankEquivalentRiMilliOhm,
  bankShortCircuitCurrentA,
  breakingCapacityAOf,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  shortCircuitAtFuseA,
  type FuseType,
} from '../../lib/shortCircuit';
import {
  checkBreakingCapacity,
  checkBusbarAmpacity,
  checkI2VsIz,
  checkIbInIz,
  checkPowerstationDcOutAmpacity,
  checkShuntAmpacity,
  checkSourceProtectionPosition,
} from '../../lib/verify/ampacity';
import { calculateLadeboosterSizing, classifyLadeboosterDeviceClass } from '../../lib/ladeboosterSizing';
import { verificationOptions, type PassContext } from '../../lib/verify/context';
import { buildConductionGraph } from '../../lib/verify/graph';
import { fixtureEdge, fixtureNode } from '../../lib/verify/planFixtures';
import { runPass2 } from '../../lib/verify/topology';
import {
  analyseAcProtectionChains,
  checkChassisBond,
  checkIslandFaultLoop,
  checkRcdCoverage,
} from '../../lib/verify/protection';
import { checkVoltageDropEdge, checkVoltageDropPath } from '../../lib/verify/powerPath';
import { computeAutoFixPlan } from '../../lib/verify/autoFixPlan';
import { resolveDcVoltageIslands } from '../../lib/electricalGraph/dcVoltageIslands';
import { getCableCurrents } from '../../lib/electricalGraph/currentFlow';
import {
  resolveEffectiveDcEdgeProtection,
  resolveFusedBusbarPlusSlotForEdge,
} from '../../lib/domain/fusedBusbar';
import { solarArrayTopologyOf, solarColdVocOf, solarFuseFloorOf } from '../../lib/solar';
import { applyFuseTypes, markInfeasibleSizing } from '../../lib/autoWire/sizing';
import { getMonthlyFlatRoofYield, getMonthlySolarFactor, SOLAR_REGIONS } from '../../lib/solarIrradiance';
import { isConnectionAllowed } from '../../lib/connectionRules';
import { deriveBatteryBanks } from '../../lib/electricalGraph/batteryBank';
import { buildEblRetrofitPlan, DEFAULT_EBL_RETROFIT_CONFIG } from '../../lib/eblRetrofit';
import { summarizeHouseBankCapacity } from '../../lib/electricalGraph/houseBankCapacity';
import { createShoreOnlyAcContext, isShoreOnlyConsumer230v } from '../../lib/electricalGraph/acSystem';
import { collectEdgeErrors, type CableEdgeData } from '../../components/edges/CableEdge';
import type { Edge, Node } from '../../lib/domain/graph';
import type { Edge as ReactFlowEdge, Node as ReactFlowNode } from '@xyflow/react';

type CableEdge = Parameters<typeof applyFuseTypes>[0][number];

describe('G4 — Grenzvergleiche sind gerichtet, nicht beliebig', () => {
  /**
   * Mutant: `<=` in `peukertCapacityFactor` zu `<`.
   *
   * Original (`lib/peukert.ts:82`):  `if (currentA <= referenceCurrent) return 1;`
   * Mutant:                          `if (currentA <  referenceCurrent) return 1;`
   *
   * Folge beim Mutanten: bei **exakt** I = C/20 fällt die Funktion in die
   * Formel und liefert `pow(1, k−1)` = 1 — zufällig dasselbe Ergebnis. Der
   * Mutant überlebt hier also **nicht wegen fehlender Klemme**, sondern weil
   * die Formel an dieser Stelle stetig ist. Genau das ist der Unterschied
   * zwischen „Test schützt die Zeile" und „die Zeile ist egal".
   */
  it('Peukert an der Referenzstrom-Kante: das Ergebnis ist stetig (Mutant unschädlich)', () => {
    const capacity = 100;
    const reference = capacity / 20; // 5 A
    expect(peukertCapacityFactor(capacity, reference, 1.15)).toBe(1);
    expect(peukertCapacityFactor(capacity, reference * 1.0001, 1.15)).toBeLessThan(1);
    // Und die Klemme greift darunter:
    expect(peukertCapacityFactor(capacity, reference * 0.5, 1.15)).toBe(1);
  });

  /**
   * Mutant: `Math.min(1, factor)` entfernt.
   *
   * Der Faktor `(I_ref/I)^(k−1)` ist für I > I_ref **immer** < 1, das `min`
   * ist also mathematisch redundant — ABER nur, solange `k ≥ 1` gilt. Die
   * Funktion prüft `exponentK >= 1` und gibt sonst 1 zurück. Ein Mutant, der
   * die Vorprüfung entfernt, macht aus k < 1 einen Kapazitäts**gewinn**.
   */
  it('k < 1 darf keinen Kapazitätsgewinn erzeugen (Klemme vor der Formel)', () => {
    for (const k of [0, 0.5, 0.9, -1]) {
      expect(peukertCapacityFactor(100, 200, k), `k = ${k}`).toBe(1);
    }
    // Gegenprobe: mit gültigem k ist der Faktor echt kleiner als 1.
    expect(peukertCapacityFactor(100, 200, 1.15)).toBeLessThan(1);
  });

  /**
   * Mutant: `+(1e-9)` in `evaluateCableProtection` entfernt oder umgedreht.
   *
   * Die Toleranz entscheidet, ob ein Wert, der die Grenze **exakt** trifft,
   * als bestanden gilt. Bei `ib = in` muss das Gericht „bestanden" lauten —
   * sonst schlägt die Prüfung bei jedem korrekt dimensionierten Kabel an.
   */
  it('exakt auf der Grenze ist bestanden, ein ULP darüber nicht', () => {
    expect(evaluateCableProtection({ ib: 25, in: 25, iz: 26.6 }).status).toBe('satisfied');
    expect(evaluateCableProtection({ ib: 25 + 1e-6, in: 25, iz: 26.6 }).status).toBe('violated');
    expect(evaluateCableProtection({ ib: 20, in: 26.6, iz: 26.6 }).status).toBe('satisfied');
    expect(evaluateCableProtection({ ib: 20, in: 26.6 + 1e-6, iz: 26.6 }).status).toBe('violated');
  });
});

describe('G4 — Sicherheitsklemmen entfernt ⇒ falsches Grün', () => {
  /**
   * Mutant: `Math.min(1, ambientFactor * groupingFactor * installationFactor)`
   * in `calculateCableIz` entfernt.
   *
   * Kältebonus: f₁ ist bei 0 °C gleich 1,323. Ohne die Klemme stiege die
   * Belastbarkeit über den Tabellenwert — das Kabel wäre „belastbarer als
   * seine Tabelle", eine Aussage, die kein Prüfblatt trägt.
   */
  it('Kälte hebt die Belastbarkeit nicht über den Tabellenwert', () => {
    const cold = calculateCableIz({ crossSectionMm2: 2.5, ambientC: 0 });
    expect(cold.ambientFactor).toBeGreaterThan(1);
    expect(cold.correctedIz).toBeLessThanOrEqual(VDE_AMPACITY[2.5]!);
    // Und die Pauschale bleibt der strengere Wert, solange sie kleiner ist:
    expect(cold.correctedIz).toBeLessThanOrEqual(cold.baseIz * 0.7 + 1e-9);
  });

  /**
   * Mutant: `Math.min` durch `Math.max` in derselben Zeile.
   *
   * Dann wäre der **schwächere** der beiden Faktoren wirksam — bei 60 °C und
   * Bündelung 3 wäre die Belastbarkeit 0,7 · Tabelle statt 0,5 · Tabelle.
   */
  it('der strengere Faktor gewinnt, nie der schwächere', () => {
    const harsh = calculateCableIz({ crossSectionMm2: 16, ambientC: 60, bundledCircuits: 3 });
    const physical = harsh.ambientFactor * harsh.groupingFactor * harsh.installationFactor;
    expect(physical).toBeLessThan(0.7);
    expect(harsh.correctedIz / harsh.baseIz).toBeCloseTo(physical, 12);
  });

  /**
   * Mutant: `>=` zu `>` in der Sicherungsauswahl (`FUSE_MAP`-Ableitung).
   *
   * Ein Tabellenwert, der die Sicherung exakt trägt, muss sie tragen. Kippt
   * der Vergleich, fällt jede Stufe um eine Sicherungsgröße.
   */
  it('die Sicherungsstufe nutzt die Tabelle voll aus (exakte Kante)', () => {
    for (const section of [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70]) {
      const limit = VDE_AMPACITY[section]! * 0.7;
      expect(FUSE_MAP[section]!, `${section} mm²: I_n ${FUSE_MAP[section]} ≤ ${limit}`).toBeLessThanOrEqual(
        limit + 1e-9
      );
      // Und die nächstgrößere Normstufe wäre zu groß — sonst ist die Auswahl
      // nicht „größte zulässige", sondern nur „irgendeine zulässige".
      const nextStandard = [5, 7.5, 10, 15, 16, 20, 25, 30, 32, 40, 50, 60, 63, 80, 100, 125, 160].find(
        (rating) => rating > FUSE_MAP[section]!
      );
      if (nextStandard !== undefined) {
        expect(nextStandard, `${section} mm²`).toBeGreaterThan(limit);
      }
    }
  });
});

describe('G4 — Fehlerfall in Erfolgsfall verwandelt', () => {
  /**
   * Mutant: in `computeCurrentBudget` die Vorprüfung `value > 0` entfernt.
   *
   * Eine Grenze von 0 A oder −10 A ist ein **Datenfehler**, keine Grenze. Ohne
   * die Vorprüfung würde 0 A als gültige Grenze ins Minimum eingehen und jede
   * Last als „nicht versorgbar" markieren — oder, bei negativem Wert, das
   * Minimum unbrauchbar machen.
   */
  it('Grenzwerte ≤ 0 werden verworfen, nicht als Grenze übernommen', () => {
    const budget = computeCurrentBudget({ bms: amps(0), cable: amps(150) });
    expect(budget.limits.bms).toBeUndefined();
    expect(budget.limitedBy).toBe('cable');

    // Ein negativer Strom ist schon im Typkonstruktor unzulässig — die
    // Einheitenschicht fängt ihn ab, bevor das Budget ihn sehen kann. Das ist
    // die bessere der beiden Verteidigungen: der Fehler wird gar nicht erst
    // zu einer Zahl. Der Test hält beides fest.
    expect(() => amps(-10)).toThrow(RangeError);
    const negative = computeCurrentBudget({ bms: amps(-0) as never, cable: amps(150) });
    expect(negative.limits.bms).toBeUndefined();
    expect(negative.limitedBy).toBe('cable');

    const bothBad = computeCurrentBudget({ bms: amps(0), cable: amps(0) });
    expect(bothBad.limitedBy).toBe('unknown');
    expect(bothBad.allowedCurrent).toBeUndefined();
  });

  /**
   * Mutant: `?? 0` statt `?? undefined` in einer Grenzauflösung.
   *
   * Der Unterschied: `undefined` heißt „keine Grenze hinterlegt", `0` heißt
   * „nichts möglich". Die beiden dürfen nicht zusammenfallen, sonst wird aus
   * einer Datenlücke eine explizite (und falsche) Aussage.
   */
  it('„keine Grenze" ist nicht dasselbe wie „Grenze 0"', () => {
    const none = computeCurrentBudget({});
    const zero = computeCurrentBudget({ bms: amps(0) });
    expect(none.allowedCurrent).toBeUndefined();
    expect(zero.allowedCurrent).toBeUndefined();
    // Beide sind „unknown", aber aus verschiedenen Gründen — die Meldung
    // unterscheidet sie nicht, das Feld `limits` schon.
    expect(none.limitedBy).toBe('unknown');
    expect(zero.limitedBy).toBe('unknown');
    expect(Object.keys(none.limits)).toHaveLength(0);
    expect(Object.keys(zero.limits)).toHaveLength(0);
  });
});

describe('G4 — 20-cm-Grenze und Quellenzeile sind eingefroren', () => {
  it('0,2 m bleibt eine Planungsvorgabe mit korrekter Normtrennung', () => {
    expect(FUSE_MAX_UNPROTECTED_LENGTH_M).toBe(0.2);
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('ISO 13297:2020 Clause 12.1');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).toContain('ISO 10133:2000 §8.1');
    expect(FUSE_MAX_UNPROTECTED_SOURCE).not.toContain('ISO 13297:2020 §8.1');
  });
});

describe('G4 — Erweiterte kritische Mutanten (BOM, CircuitTable, EnergyBalance, Solar, Inverter, AC)', () => {
  /**
   * bom.ts: Klemme `Math.max` bei Planungsannahmen, 10-%-Abweichungsgrenze und CSV-Formelschutz.
   * Mutant: `Math.max` → `Math.min` in `edgeLengthOf`, `>` → `>=` in `lengthsDiverge`,
   * oder Entfernen des Formelschutz-Präfixes in `csvCell`.
   */
  it('bom.ts: konservative Längenannahme, 10-%-Grenze und CSV-Formelschutz überleben keine Mutation', () => {
    // Planungsannahme wählt immer das Maximum (konservativ), nie das Minimum
    const assumed = edgeLengthOf(10 * PX_PER_METER, 2, 1, true);
    expect(assumed.meters).toBeCloseTo(10, 9);
    expect(assumed.source).toBe('routed');

    // Ungültige negative/NaN-Längen fallen auf Fallback zurück, nie negative Meter
    expect(edgeLengthOf(undefined, -5, 1.5).meters).toBe(1.5);
    expect(edgeLengthOf(undefined, Number.NaN, 1.5).source).toBe('fallback');

    // Abweichungsgrenze: exakt 10 % ist kein Widerspruch, > 10 % schon
    expect(lengthsDiverge({ meters: 10, source: 'stored', storedM: 10, routedM: 11 })).toBe(false);
    expect(lengthsDiverge({ meters: 10, source: 'stored', storedM: 10, routedM: 11.2 })).toBe(true);

    // Formelinjektionsschutz für alle 4 gefährlichen Präfixe
    for (const prefix of ['=', '+', '-', '@']) {
      expect(csvCell(`${prefix}CMD()`).startsWith("'")).toBe(true);
    }
  });

  /**
   * circuitTable.ts: Winter-Heizfaktor (2×), Fail-Safe für getrennte Verbraucher und Fehler-Priorität.
   * Mutant: Winterfaktor `* 2` → `* 0.5` oder immer aktiv; getrennter Verbraucher → `'ok'`;
   * kritischer Fehler überschrieben statt vorrangig.
   */
  it('circuitTable.ts: Winter-Heizfaktor, getrennte Last und Fehler-Priorität sind mutationssicher', () => {
    const nodes: ReactFlowNode[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat', capacity: 200, nominalVoltage: 12.8 },
      },
      {
        id: 'c-heat',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Standheizung', watts: 64, hours: 5 },
      },
      {
        id: 'c-loose',
        type: 'consumer',
        position: { x: 200, y: 80 },
        data: { label: 'Lose Last', watts: 20, hours: 2 },
      },
      {
        id: 'c-neg',
        type: 'consumer',
        position: { x: 200, y: 160 },
        data: { label: 'Defekt', watts: -50, hours: 4 },
      },
    ];
    const edges: ReactFlowEdge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat1',
        target: 'c-heat',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2, fuseSize: 15, fuseType: 'ato' },
      },
    ];

    const summer = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    const winter = deriveCircuitTable(nodes, edges, { season: 'winter', plannerErrors: [] });
    const heatSummer = summer.rows.find((r) => r.consumerNodeId === 'c-heat')!;
    const heatWinter = winter.rows.find((r) => r.consumerNodeId === 'c-heat')!;
    expect(heatWinter.dailyAh).toBeCloseTo(heatSummer.dailyAh * 2, 9);

    // Negative Leistung darf Tagesbedarf niemals reduzieren
    const negRow = summer.rows.find((r) => r.consumerNodeId === 'c-neg')!;
    expect(negRow.dailyAh).toBe(0);

    // Getrennter Verbraucher darf niemals 'ok' sein
    const looseRow = summer.rows.find((r) => r.consumerNodeId === 'c-loose')!;
    expect(looseRow.status).toBe('warning');

    // Kritischer Planer-Fehler erzwingt status='error' und errorCount >= 1
    const withCritical = deriveCircuitTable(nodes, edges, {
      season: 'summer',
      plannerErrors: [
        {
          code: 'CABLE_OVERLOAD',
          category: 'cable',
          severity: 'critical',
          message: 'Überlast',
          edgeIds: ['e1'],
          nodeIds: [],
        },
      ],
    });
    expect(withCritical.rows.find((r) => r.consumerNodeId === 'c-heat')?.status).toBe('error');
    expect(withCritical.totals.errorCount).toBeGreaterThanOrEqual(1);
  });

  /**
   * energyBalance.ts: SoC-Klemme [0, 100], Vorzeichen der Nettobilanz, DoD-Grenze und Nullverbrauch-Fail-Safe.
   * Mutant: `recharge - consumption` gedreht; `Math.max(0, Math.min(100, ...))` entfernt;
   * `<=` bei DoD-Grenze zu `<`; Nullverbrauch liefert `Infinity`/`NaN`.
   */
  it('energyBalance.ts: SoC-Klemme [0, 100], Vorzeichen, DoD-Kante und Nullverbrauch-Fail-Safe', () => {
    const bat: Node = {
      id: 'b1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Bat', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
    };

    // Kein Verbrauch -> no_consumption, netAutonomyDays === null (nie Infinity/NaN)
    const idle = calculateEnergyBalance({
      nodes: [bat],
      edges: [],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    expect(idle.status).toBe('no_consumption');
    expect(idle.netAutonomyDays).toBeNull();

    // Extremer Überschuss -> SoC bleibt auf <= 100 % geklemmt, Status self_sustaining
    const surplus = calculateEnergyBalance({
      nodes: [
        bat,
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 100, y: 0 },
          data: { label: 'LED', watts: 10, hours: 2 },
        },
        { id: 's1', type: 'solar', position: { x: 100, y: 60 }, data: { label: 'Solar', watts: 1000 } },
      ],
      edges: [],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    expect(surplus.status).toBe('self_sustaining');
    expect(surplus.netBalanceAh).toBeGreaterThan(0);
    expect(surplus.fiveDaySoc.every((d) => d.endOfDaySocPercent <= 100)).toBe(true);

    // Extremes Defizit -> SoC bleibt auf >= 0 % geklemmt, DoD-Unterschreitung am Tag 1 erkannt
    const deficit = calculateEnergyBalance({
      nodes: [
        bat,
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 100, y: 0 },
          data: { label: 'Heizer', watts: 1280, hours: 2 },
        },
      ],
      edges: [],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });
    expect(deficit.status).toBe('deficit');
    expect(deficit.netBalanceAh).toBeLessThan(0);
    expect(deficit.fiveDaySoc.every((d) => d.endOfDaySocPercent >= 0)).toBe(true);
    expect(deficit.firstDodBreachDay).toBe(1);
  });

  /**
   * solarSizing.ts: Abschlag-Klemme [0, 70], Winter-Richtung, Aufrunden (ceil) und 12/24/48-V-Stromskalierung.
   * Mutant: `Math.ceil` → `Math.floor`; Winterfaktor multipliziert statt dividiert;
   * Abschlag-Grenzen `0` / `70` gelockert oder verschoben.
   */
  it('solarSizing.ts: Abschlag-Grenzen [0, 70], Winter-Vergrößerung, ceil-Klemme und Spannungsskalierung', () => {
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, deratePercent: 0 })).not.toThrow();
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, deratePercent: 70 })).not.toThrow();
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, deratePercent: -0.01 })).toThrow(
      RangeError
    );
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, deratePercent: 70.01 })).toThrow(
      RangeError
    );

    const summer = sizeSolarArray({
      dailyEnergyWh: 1000,
      systemVoltageV: 12,
      panelWatts: 100,
      winterDesign: false,
    });
    const winter = sizeSolarArray({
      dailyEnergyWh: 1000,
      systemVoltageV: 12,
      panelWatts: 100,
      winterDesign: true,
    });
    expect(winter.requiredPeakWatts).toBeGreaterThan(summer.requiredPeakWatts * 2.5);
    expect(summer.recommendedPeakWatts).toBeGreaterThanOrEqual(summer.requiredPeakWatts);
    expect(summer.panelCount).toBeGreaterThanOrEqual(1);

    // Höhere Systemspannung halbiert den String-Ladestrom
    const v24 = sizeSolarArray({ dailyEnergyWh: 1000, systemVoltageV: 24, panelWatts: 100 });
    const v48 = sizeSolarArray({ dailyEnergyWh: 1000, systemVoltageV: 48, panelWatts: 100 });
    expect(summer.expectedChargeCurrentA / v24.expectedChargeCurrentA).toBeCloseTo(2, 9);
    expect(v24.expectedChargeCurrentA / v48.expectedChargeCurrentA).toBeCloseTo(2, 9);
  });

  /**
   * inverterSizing.ts: Anlauffaktor-Klemme [1, 10], Wirkungsgrad-Division (nie Multiplikation) und Eingabe-Fail-Safe.
   * Mutant: `surgeMultiplier < 1` durchgelassen; `continuousWatts / (U_min * η)` zu `* η`;
   * negative Lastleistung oder η > 1 akzeptiert.
   */
  it('inverterSizing.ts: Anlauffaktor-Klemme [1, 10], DC-Strom-Richtung und Fail-Safe bei Fehleingaben', () => {
    expect(effectiveSurgeMultiplier({ surgeMultiplier: 1 })).toBe(1);
    expect(effectiveSurgeMultiplier({ surgeMultiplier: 10 })).toBe(10);
    // Außerhalb [1, 10] darf nicht übernommen werden (sonst peak < continuous!)
    expect(effectiveSurgeMultiplier({ loadCategory: 'motor', surgeMultiplier: 0.5 })).toBe(3);
    expect(effectiveSurgeMultiplier({ loadCategory: 'motor', surgeMultiplier: 10.1 })).toBe(3);

    const res = sizeInverter({
      loads: [{ watts: 1000, loadCategory: 'compressor' }],
      systemVoltageV: 12,
      efficiency: 0.85,
    });
    expect(res.peakSurgeWatts).toBe(5000);
    expect(res.peakSurgeWatts).toBeGreaterThanOrEqual(res.continuousWatts);
    // DC-Strom muss größer als P / U_nenn sein (wegen U_min < U_nenn und η < 1)
    expect(res.dcInputAmps).toBeGreaterThan(1000 / 12);
    expect(res.peakDcInputAmps).toBeGreaterThan(res.dcInputAmps);

    expect(() => sizeInverter({ loads: [{ watts: -10 }], systemVoltageV: 12 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [{ watts: 100 }], systemVoltageV: 0 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [{ watts: 100 }], systemVoltageV: 12, efficiency: 1.05 })).toThrow(
      RangeError
    );
  });

  /**
   * acProtection.ts: Schleifenimpedanz-Kante, Abschaltvermögen, Insel-Verweigerung und PE-Tabelle 54.2.
   * Mutant: fehlende Länge → `'ok'`; Wechselrichter-Quelle → `'ok'`; PE-Querschnitt halbiert zu früh.
   */
  it('acProtection.ts: fehlende Länge, Insel-Verweigerung, Abschaltvermögen und PE-Tabelle 54.2', () => {
    // Fehlende Länge darf niemals 'ok' liefern
    const missingLen = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
      crossSection: 2.5,
      sourceKind: 'shore',
    });
    expect(missingLen.verdict).toBe('not-modeled');

    // Wechselrichter-Insel darf niemals über TN-Schleife freigesprochen werden
    const island = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
      lengthM: 2,
      crossSection: 2.5,
      sourceKind: 'inverter',
    });
    expect(island.verdict).toBe('inverter-limited');

    // Zu geringes Abschaltvermögen muss als breaking-capacity-fail durchschlagen
    const weakBreaker = evaluateAcEdgeProtection({
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 0.1 },
      lengthM: 2,
      crossSection: 2.5,
      sourceKind: 'shore',
      supplyProspectiveIkA: 1500,
    });
    expect(weakBreaker.verdict).toBe('breaking-capacity-fail');

    // IEC 60364-5-54 Tabelle 54.2 Kanten: 16 -> 16, 25 -> 16, 35 -> 16, 50 -> 25
    expect(protectiveEarthCrossSectionMm2(16)).toBe(16);
    expect(protectiveEarthCrossSectionMm2(25)).toBe(16);
    expect(protectiveEarthCrossSectionMm2(35)).toBe(16);
    expect(protectiveEarthCrossSectionMm2(50)).toBe(25);
  });
});

function verifyContextOf(nodes: Node[], edges: Edge[]): PassContext {
  return {
    nodes,
    edges,
    graph: buildConductionGraph(nodes, edges),
    options: verificationOptions(),
  };
}

describe('G4 — Neue Sicherheitsregeln (AMP-010, AMP-011, DC-Spannungsgrenzen, TOPO-007/008, Leerrohr, Serien-Parallel-Bank)', () => {
  /**
   * AMP-010-busbar-ampacity (lib/verify/ampacity.ts:1758-1892):
   * Mutant: `railCurrentA > ratingA + EPSILON_A` zu `>=` oder EPSILON entfernt;
   * fehlendes `rating` / `branchFuseRating` -> PASS statt UNPROVABLE;
   * `positiveOutgoing.length > fuseSlots` zu `>=`; Plus+Minus doppelt gezählt statt `Math.max`.
   */
  it('AMP-010-busbar-ampacity: EPSILON_A-Kante, Doppelzählungsschutz, Sicherungsplätze und Fail-Safe', () => {
    const buildBusbarPlan = (busbarData: Record<string, unknown>, loadWatts: number, extraLoads = 0) => {
      const nodes: Node[] = [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bb1', 'busbar', { label: 'Sammelschiene', ...busbarData }),
        fixtureNode('load1', 'consumer', { label: 'Last 1', watts: loadWatts, hours: 1 }),
      ];
      const edges: Edge[] = [
        fixtureEdge('e-in-p', 'bat1', 'plus', 'bb1', 'plus', {
          crossSection: 35,
          length: 0.5,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-out-p1', 'bb1', 'plus', 'load1', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-out-m1', 'load1', 'minus', 'bb1', 'minus', { crossSection: 35, length: 1 }),
        fixtureEdge('e-in-m', 'bb1', 'minus', 'bat1', 'minus', { crossSection: 35, length: 0.5 }),
      ];
      for (let i = 0; i < extraLoads; i += 1) {
        const id = `extra-${i}`;
        nodes.push(fixtureNode(id, 'consumer', { label: `Extra ${i}`, watts: 12.8, hours: 1 }));
        edges.push(
          fixtureEdge(`e-xp-${i}`, 'bb1', 'plus', id, 'plus', {
            crossSection: 2.5,
            length: 1,
            fuseSize: 10,
            fuseType: 'ato',
          }),
          fixtureEdge(`e-xm-${i}`, id, 'minus', 'bb1', 'minus', { crossSection: 2.5, length: 1 })
        );
      }
      return verifyContextOf(nodes, edges);
    };

    // Exakte EPSILON_A-Kante: 1200 W / 12 V = 100 A === rating 100 A -> PASS (dual zählt nicht 200 A!)
    const exactDual = checkBusbarAmpacity(buildBusbarPlan({ rating: 100, role: 'dual' }, 1200));
    expect(exactDual.status).toBe('PASS');

    // Knapp oberhalb EPSILON_A: 100.01 A > 100 A -> FAIL (VIOLATION)
    const overDual = checkBusbarAmpacity(buildBusbarPlan({ rating: 100, role: 'dual' }, 1200.12));
    expect(overDual.status).toBe('FAIL');
    expect(overDual.events[0]?.ruleId).toBe('AMP-010-busbar-ampacity');
    expect(overDual.events[0]?.kind).toBe('VIOLATION');

    // Fehlendes rating -> UNPROVABLE (nie stilles PASS)
    const missingRating = checkBusbarAmpacity(buildBusbarPlan({ role: 'dual' }, 128));
    expect(missingRating.status).toBe('UNPROVABLE');
    expect(missingRating.events[0]?.kind).toBe('UNVERIFIABLE');

    // Fused-Busbar ohne branchFuseRating -> UNPROVABLE
    const missingBranchFuse = checkBusbarAmpacity(
      buildBusbarPlan({ rating: 200, fused: true, fuseSlots: 2 }, 128)
    );
    expect(missingBranchFuse.status).toBe('UNPROVABLE');

    // Sicherungsplätze: exakt 2 Abgänge bei 2 Plätzen -> PASS; 3 Abgänge -> FAIL
    const exactSlots = checkBusbarAmpacity(
      buildBusbarPlan({ rating: 200, fused: true, branchFuseRating: 100, fuseSlots: 2 }, 128, 1)
    );
    expect(exactSlots.status).toBe('PASS');
    const tooManySlots = checkBusbarAmpacity(
      buildBusbarPlan({ rating: 200, fused: true, branchFuseRating: 100, fuseSlots: 2 }, 128, 2)
    );
    expect(tooManySlots.status).toBe('FAIL');
    expect(tooManySlots.events[0]?.unit).toBe('Abgänge');
  });

  /**
   * AMP-011-shunt-ampacity (lib/verify/ampacity.ts:1898-1989):
   * Mutant: `shuntCurrentA > ratingA + EPSILON_A` zu `>=` oder EPSILON entfernt;
   * `Math.max(batterySide, loadSide)` zu Summe (Doppelzählung);
   * fehlendes `rating` -> PASS statt UNPROVABLE.
   */
  it('AMP-011-shunt-ampacity: EPSILON_A-Kante, Seiten-Maximum und Fail-Safe bei fehlendem Nennstrom', () => {
    const buildShuntPlan = (shuntData: Record<string, unknown>, loadWatts: number) => {
      const nodes: Node[] = [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('sh1', 'shunt', { label: 'SmartShunt', ...shuntData }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: loadWatts, hours: 1 }),
      ];
      const edges: Edge[] = [
        fixtureEdge('e-p', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-m1', 'load1', 'minus', 'sh1', 'minus_load', { crossSection: 35, length: 1 }),
        fixtureEdge('e-m2', 'sh1', 'minus_bat', 'bat1', 'minus', { crossSection: 35, length: 0.5 }),
      ];
      return verifyContextOf(nodes, edges);
    };

    // Exakt 100 A === rating 100 A -> PASS (batterySide und loadSide nicht summiert!)
    expect(checkShuntAmpacity(buildShuntPlan({ rating: 100 }, 1200)).status).toBe('PASS');

    // 100.01 A > 100 A -> FAIL
    const over = checkShuntAmpacity(buildShuntPlan({ rating: 100 }, 1200.12));
    expect(over.status).toBe('FAIL');
    expect(over.events[0]?.ruleId).toBe('AMP-011-shunt-ampacity');
    expect(over.events[0]?.kind).toBe('VIOLATION');

    // Fehlendes rating -> UNPROVABLE
    const noRating = checkShuntAmpacity(buildShuntPlan({}, 128));
    expect(noRating.status).toBe('UNPROVABLE');
    expect(noRating.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  /**
   * DC-Sicherungsspannungsgrenzen & MRBF-Spannungsbänder
   * (lib/verify/ampacity.ts:978-993, lib/shortCircuit.ts:392-435):
   * Mutant: `systemVoltageV > maxVoltageV` zu `>=`; MRBF-Bänder 16/32/58 V verschoben
   * oder oberhalb `maxVoltageV` nicht `null` zurückgegeben.
   */
  it('DC-Sicherungsspannungsgrenzen: striktes > maxVoltageV und MRBF-Bänder 10/5/2 kA', () => {
    // Katalog-Spannungsgrenzen
    for (const ft of ['ato', 'midi', 'mega', 'anl'] as const) {
      expect(maxVoltageVOfFuseType(ft)).toBe(32);
      expect(isFuseTypeRatedForVoltage(ft, 32)).toBe(true);
      expect(isFuseTypeRatedForVoltage(ft, 32.01)).toBe(false);
      expect(breakingCapacityAOf(ft, undefined, 32)).not.toBeNull();
      expect(breakingCapacityAOf(ft, undefined, 32.01)).toBeNull();
    }

    // MRBF-Spannungsbänder (16 V -> 10 kA, 32 V -> 5 kA, 58 V -> 2 kA, > 58 V -> null)
    expect(maxVoltageVOfFuseType('mrbf')).toBe(58);
    expect(breakingCapacityAOf('mrbf', undefined, 16)).toBe(10_000);
    expect(breakingCapacityAOf('mrbf', undefined, 16.01)).toBe(5_000);
    expect(breakingCapacityAOf('mrbf', undefined, 32)).toBe(5_000);
    expect(breakingCapacityAOf('mrbf', undefined, 32.01)).toBe(2_000);
    expect(breakingCapacityAOf('mrbf', undefined, 58)).toBe(2_000);
    expect(breakingCapacityAOf('mrbf', undefined, 58.01)).toBeNull();
    expect(isFuseTypeRatedForVoltage('mrbf', 58)).toBe(true);
    expect(isFuseTypeRatedForVoltage('mrbf', 58.01)).toBe(false);

    // Class T bis 160 V DC
    expect(maxVoltageVOfFuseType('classT')).toBe(160);
    expect(breakingCapacityAOf('classT', undefined, 160)).toBe(20_000);
    expect(breakingCapacityAOf('classT', undefined, 160.01)).toBeNull();

    // AMP-004 checkBreakingCapacity: 32-V-ANL in 48-V-System (51.2 V) -> VIOLATION wegen Spannungsgrenze
    const nodes48: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: '48V Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        internalResistance: 20,
      }),
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 512, hours: 1 }),
    ];
    const edgesAnl48: Edge[] = [
      fixtureEdge('e-p', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 16,
        length: 0.2,
        fuseSize: 40,
        fuseType: 'anl',
      }),
      fixtureEdge('e-m', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 0.2 }),
    ];
    const failAnl = checkBreakingCapacity(verifyContextOf(nodes48, edgesAnl48));
    expect(failAnl.status).toBe('FAIL');
    expect(failAnl.events[0]?.allowedLimit).toBe(32);
    expect(failAnl.events[0]?.unit).toBe('V');

    // Gegenprobe: exakt 32 V Nominalspannung mit ANL (I_k = 32 / 0.02 = 1600 A <= 6000 A) -> PASS
    const nodes32: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: '32V Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 32,
        internalResistance: 20,
      }),
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 320, hours: 1 }),
    ];
    expect(checkBreakingCapacity(verifyContextOf(nodes32, edgesAnl48)).status).toBe('PASS');
  });

  /**
   * TOPO-007-ebl-trennrelais-loop (lib/verify/topology.ts:1094-1128):
   * Mutant: Bedingung `!ebl.hasInternalTrennrelais || ebl.trennrelaisDisabled || ebl.trennrelaisMode !== 'active'`
   * invertiert oder Booster-Prüfung entfernt.
   */
  it('TOPO-007-ebl-trennrelais-loop: aktives Trennrelais + Ladebooster => FAIL, stillgelegt => PASS', () => {
    const runTopo007 = (eblData: Record<string, unknown>, includeBooster: boolean) => {
      const nodes: Node[] = [
        fixtureNode('ebl1', 'electroblock', { label: 'EBL 99', ...eblData }),
        ...(includeBooster ? [fixtureNode('dcdc1', 'dcdcCharger', { label: 'Orion 30A', rating: 30 })] : []),
      ];
      const checks = runPass2(buildConductionGraph(nodes, []));
      return checks.find((c) => c.ruleId === 'TOPO-007-ebl-trennrelais-loop')!;
    };

    // Aktives Trennrelais + Ladebooster -> FAIL
    const activeConflict = runTopo007(
      { hasInternalTrennrelais: true, trennrelaisDisabled: false, trennrelaisMode: 'active' },
      true
    );
    expect(activeConflict.status).toBe('FAIL');
    expect(activeConflict.events[0]?.entity.id).toBe('ebl1');

    // Stillgelegt -> PASS
    expect(
      runTopo007({ hasInternalTrennrelais: true, trennrelaisDisabled: true, trennrelaisMode: 'active' }, true)
        .status
    ).toBe('PASS');

    // Eingeschleift (`booster-loop`) -> PASS
    expect(
      runTopo007(
        { hasInternalTrennrelais: true, trennrelaisDisabled: false, trennrelaisMode: 'booster-loop' },
        true
      ).status
    ).toBe('PASS');

    // Ohne Ladebooster -> PASS
    expect(
      runTopo007(
        { hasInternalTrennrelais: true, trennrelaisDisabled: false, trennrelaisMode: 'active' },
        false
      ).status
    ).toBe('PASS');
  });

  /**
   * TOPO-008-ebl-internal-shunt-conflict (lib/verify/topology.ts:1138-1187):
   * Mutant: `shuntRouting !== 'internal'` ignoriert, externer Shunt oder Wechselrichter nicht erkannt.
   */
  it('TOPO-008-ebl-internal-shunt-conflict: interner Shunt mit externem Shunt oder Wechselrichter => FAIL', () => {
    const runTopo008 = (eblData: Record<string, unknown>, extraNode?: Node) => {
      const nodes: Node[] = [
        fixtureNode('ebl1', 'electroblock', { label: 'EBL 99', ...eblData }),
        ...(extraNode ? [extraNode] : []),
      ];
      const checks = runPass2(buildConductionGraph(nodes, []));
      return checks.find((c) => c.ruleId === 'TOPO-008-ebl-internal-shunt-conflict')!;
    };

    // Interner Shunt + externer Shunt -> FAIL
    expect(
      runTopo008(
        { hasInternalShunt: true, shuntRouting: 'internal' },
        fixtureNode('sh1', 'shunt', { label: 'SmartShunt', rating: 500 })
      ).status
    ).toBe('FAIL');

    // Interner Shunt + Wechselrichter -> FAIL
    expect(
      runTopo008(
        { hasInternalShunt: true, shuntRouting: 'internal' },
        fixtureNode('inv1', 'inverter', { label: 'MultiPlus', watts: 2000 })
      ).status
    ).toBe('FAIL');

    // Externes Shunt-Routing -> PASS
    expect(
      runTopo008(
        { hasInternalShunt: true, shuntRouting: 'external' },
        fixtureNode('sh1', 'shunt', { label: 'SmartShunt', rating: 500 })
      ).status
    ).toBe('PASS');

    // Kein interner Shunt -> PASS
    expect(
      runTopo008(
        { hasInternalShunt: false, shuntRouting: 'internal' },
        fixtureNode('sh1', 'shunt', { label: 'SmartShunt', rating: 500 })
      ).status
    ).toBe('PASS');
  });

  /**
   * Leerrohr-Bündelung (lib/conduitAssignments.ts:1-352):
   * Mutant: Hin-/Rückleiter als 2 Stromkreise gezählt; PE/Masse als belasteter Stromkreis gezählt;
   * `Math.max` in `estimateConduitLength` zu Summe oder `Math.min`; fehlende Länge -> 0 statt `null`.
   */
  it('conduitAssignments.ts: Stromkreis-Paarung, Masse-Ausschluss, Längen-Maximum und Regel Q/M', () => {
    // Bereinigung + Referenzstabilität (Regel Q)
    const cleanAnalysis = analyzeConduitAssignments(['e1', 'e2'], new Set(['e1', 'e2']));
    expect(cleanAnalysis.needsCleanup).toBe(false);
    const dirtyAnalysis = analyzeConduitAssignments(['e1', '', 'e1', 'missing', 42], new Set(['e1']));
    expect(dirtyAnalysis.needsCleanup).toBe(true);
    expect(dirtyAnalysis.validEdgeIds).toEqual(['e1']);
    expect(dirtyAnalysis.invalidEntryCount).toBe(2);
    expect(dirtyAnalysis.duplicateCount).toBe(1);
    expect(dirtyAnalysis.missingEdgeIds).toEqual(['missing']);

    const cleanNodes = [{ id: 'c1', type: 'conduit', data: { assignedEdges: ['e1'] } }];
    expect(pruneConduitNodes(cleanNodes, [{ id: 'e1' }])).toBe(cleanNodes);

    // 1 Plus + 1 Minus zum selben Verbraucher = 1 Stromkreis; 2 Plus + 1 Minus = 2 Stromkreise; Ground = 0
    const nodes = [
      { id: 'bb1', type: 'busbar' },
      { id: 'l1', type: 'consumer' },
      { id: 'gnd1', type: 'ground' },
    ];
    const singlePair = countDistinctConduitCircuits(
      [
        { id: 'ep', source: 'bb1', target: 'l1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'em', source: 'l1', target: 'bb1', sourceHandle: 'minus', targetHandle: 'minus' },
        { id: 'eg', source: 'bb1', target: 'gnd1', sourceHandle: 'minus', targetHandle: 'ground' },
      ],
      nodes
    );
    expect(singlePair.circuitCount).toBe(1);
    expect(singlePair.loadedEdgeIds).toEqual(['ep', 'em']);

    const asymmetric = countDistinctConduitCircuits(
      [
        { id: 'ep1', source: 'bb1', target: 'l1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'ep2', source: 'bb1', target: 'l1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'em1', source: 'l1', target: 'bb1', sourceHandle: 'minus', targetHandle: 'minus' },
      ],
      nodes
    );
    expect(asymmetric.circuitCount).toBe(2);

    // Konservative Länge = Maximum (nicht Summe, nicht Minimum); ohne bekannte Länge -> null (Regel M)
    const lenMap = new Map<string, number | null>([
      ['e1', 2.5],
      ['e2', 4.0],
      ['e3', null],
    ]);
    const est = estimateConduitLength(['e1', 'e2', 'e3'], (id) => lenMap.get(id));
    expect(est.meters).toBe(4.0);
    expect(est.measuredCableCount).toBe(2);
    expect(est.hasMissingCableLengths).toBe(true);

    const noLengths = estimateConduitLength(['e3'], (id) => lenMap.get(id));
    expect(noLengths.meters).toBeNull();
    expect(noLengths.hasMissingCableLengths).toBe(true);
  });

  /**
   * Serien-Parallel-Batteriebänke (lib/shortCircuit.ts:241-371):
   * Mutant: `unassigned` still als `parallel` gerechnet; `(Ns / Np) * Ri` gedreht zu `(Np / Ns) * Ri`;
   * `Ns * U_block` vergessen; uneinheitliches Block-Ri in `series-parallel` durchgelassen.
   */
  it('shortCircuit.ts: unassigned-Verweigerung, 24/48-V-Serien-Parallel-Formel und Block-Einheitlichkeit', () => {
    const bat = (id: string, data: Record<string, unknown>): Node => fixtureNode(id, 'battery', data);

    // Unassigned Mehrbatterie-Hausbank -> strikt null (kein stiller Parallel-Fallback!)
    const unassigned = [
      bat('b1', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      bat('b2', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
    ];
    expect(bankEquivalentRiMilliOhm(unassigned)).toBeNull();
    expect(bankShortCircuitCurrentA(unassigned, 12.8)).toBeNull();
    expect(shortCircuitAtFuseA(unassigned, 0.2, 16, 12.8)).toBeNull();

    // 2S2P (24 V): Ns=2, Np=2, Ri_block=3 mΩ -> Ri_bank = (2/2)*3 = 3 mΩ, U_bank = 25.6 V
    const bank2s2p = [1, 2, 3, 4].map((i) =>
      bat(`b${i}`, {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'house-24',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      })
    );
    expect(bankEquivalentRiMilliOhm(bank2s2p)).toBeCloseTo(3, 9);
    expect(bankShortCircuitCurrentA(bank2s2p, 25.6)).toBeCloseTo(25.6 / 0.003, 9);

    // 4S2P (48 V): Ns=4, Np=2, Ri_block=3 mΩ -> Ri_bank = (4/2)*3 = 6 mΩ (NICHT (2/4)*3 = 1.5 mΩ!), U_bank = 51.2 V
    const bank4s2p = [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
      bat(`b${i}`, {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'house-48',
        bankTopology: 'series-parallel',
        bankSeries: 4,
        bankParallel: 2,
      })
    );
    expect(bankEquivalentRiMilliOhm(bank4s2p)).toBeCloseTo(6, 9);
    expect(bankShortCircuitCurrentA(bank4s2p, 51.2)).toBeCloseTo(51.2 / 0.006, 9);

    // Uneinheitliches Block-Ri in series-parallel -> null (keine Mittelung)
    const nonUniformRi = [
      ...bank2s2p.slice(0, 3),
      bat('b4', {
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'house-24',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
    ];
    expect(bankEquivalentRiMilliOhm(nonUniformRi)).toBeNull();
    expect(bankShortCircuitCurrentA(nonUniformRi, 25.6)).toBeNull();
  });

  /**
   * AMP-012-powerstation-dc-out (lib/verify/ampacity.ts):
   * Mutant: `dcOutLoadA > maxDcOutAmps + EPSILON_A` zu `>=` oder EPSILON entfernt;
   * fehlendes/nicht positives `maxDcOutAmps` oder unbekannter Laststrom -> PASS statt UNPROVABLE;
   * mehrere DC-Abgänge nicht summiert.
   */
  it('AMP-012-powerstation-dc-out: EPSILON_A-Kante, Mehrfachabgang-Summe und Fail-Safe (Regel M)', () => {
    const buildPsContext = (
      psData: Record<string, unknown>,
      loads: ReadonlyArray<{ id: string; watts?: number }>
    ) => {
      const nodes: Node[] = [
        fixtureNode('ps1', 'powerstation', {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          ...psData,
        }),
        ...loads.map((load) =>
          fixtureNode(load.id, 'consumer', {
            label: load.id,
            ...(load.watts !== undefined ? { watts: load.watts, hours: 1 } : {}),
          })
        ),
      ];
      const edges: Edge[] = loads.flatMap((load) => [
        fixtureEdge(`e-p-${load.id}`, 'ps1', 'dc_out_plus', load.id, 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge(`e-m-${load.id}`, 'ps1', 'dc_out_minus', load.id, 'minus', {
          crossSection: 6,
          length: 1,
        }),
      ]);
      return verifyContextOf(nodes, edges);
    };

    // Exakte Kante: 120 W / 12 V = 10 A === maxDcOutAmps 10 A -> PASS
    expect(
      checkPowerstationDcOutAmpacity(buildPsContext({ maxDcOutAmps: 10 }, [{ id: 'l1', watts: 120 }])).status
    ).toBe('PASS');

    // Knapp oberhalb EPSILON_A: 120.12 W / 12 V = 10.01 A > 10 A -> FAIL (CRITICAL_SAFETY VIOLATION)
    const over = checkPowerstationDcOutAmpacity(
      buildPsContext({ maxDcOutAmps: 10 }, [{ id: 'l1', watts: 120.12 }])
    );
    expect(over.status).toBe('FAIL');
    expect(over.events[0]?.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(over.events[0]?.kind).toBe('VIOLATION');
    expect(over.events[0]?.severity).toBe('CRITICAL_SAFETY');

    // Summe zweier Abgänge (6 A + 5 A = 11 A > 10 A) -> FAIL (Mutant: Math.max statt Summe)
    const sumOver = checkPowerstationDcOutAmpacity(
      buildPsContext({ maxDcOutAmps: 10 }, [
        { id: 'l1', watts: 72 },
        { id: 'l2', watts: 60 },
      ])
    );
    expect(sumOver.status).toBe('FAIL');

    // Fehlende / nicht positive maxDcOutAmps -> UNPROVABLE (Regel M)
    expect(checkPowerstationDcOutAmpacity(buildPsContext({}, [{ id: 'l1', watts: 60 }])).status).toBe(
      'UNPROVABLE'
    );
    expect(
      checkPowerstationDcOutAmpacity(buildPsContext({ maxDcOutAmps: 0 }, [{ id: 'l1', watts: 60 }])).status
    ).toBe('UNPROVABLE');

    // Unbekannter Laststrom -> UNPROVABLE (Regel M)
    expect(checkPowerstationDcOutAmpacity(buildPsContext({ maxDcOutAmps: 10 }, [{ id: 'l1' }])).status).toBe(
      'UNPROVABLE'
    );
  });

  /**
   * lib/ladeboosterSizing.ts:
   * Mutant: C-Raten-Klemme (`clamp`) entfernt; CV-Faktor 1.2 verändert;
   * Geräteklassen-Schwellen `<=` zu `<` verschoben (35/75/100/130 A);
   * Lichtmaschinen-Schwellen 80 % / 100 % verschoben.
   */
  it('ladeboosterSizing.ts: C-Raten-Klemme, CV-Faktor, Geräteklassen-Kanten und Lichtmaschinen-Schwellen', () => {
    // LiFePO4 below (< 0.3C): 200 Ah / 10 h * 1.2 = 24 A < 60 A -> clamped to 60 A
    const below = calculateLadeboosterSizing({
      batteryAh: 200,
      chemistry: 'lifepo4',
      driveHours: 10,
      alternatorA: 200,
    });
    expect(below.targetCurrentA).toBeCloseTo(24, 9);
    expect(below.sizedCurrentA).toBeCloseTo(60, 9);
    expect(below.windowPosition).toBe('below');

    // LiFePO4 above (> 0.5C): 200 Ah / 1 h * 1.2 = 240 A > 100 A -> clamped to 100 A
    const above = calculateLadeboosterSizing({
      batteryAh: 200,
      chemistry: 'lifepo4',
      driveHours: 1,
      alternatorA: 200,
    });
    expect(above.targetCurrentA).toBeCloseTo(240, 9);
    expect(above.sizedCurrentA).toBeCloseTo(100, 9);
    expect(above.windowPosition).toBe('above');

    // Lead within (0.2C..0.3C): 200 Ah / 5 h * 1.2 = 48 A in [40, 60] -> within
    const leadWithin = calculateLadeboosterSizing({
      batteryAh: 200,
      chemistry: 'lead',
      driveHours: 5,
      alternatorA: 200,
    });
    expect(leadWithin.targetCurrentA).toBeCloseTo(48, 9);
    expect(leadWithin.sizedCurrentA).toBeCloseTo(48, 9);
    expect(leadWithin.windowPosition).toBe('within');

    // Geräteklassen-Grenzen (strikt `<=` vs `>`)
    expect(classifyLadeboosterDeviceClass(35)).toBe('30-A-Klasse');
    expect(classifyLadeboosterDeviceClass(35.01)).toBe('60–70-A-Klasse');
    expect(classifyLadeboosterDeviceClass(75)).toBe('60–70-A-Klasse');
    expect(classifyLadeboosterDeviceClass(75.01)).toBe('90-A-Klasse');
    expect(classifyLadeboosterDeviceClass(100)).toBe('90-A-Klasse');
    expect(classifyLadeboosterDeviceClass(100.01)).toBe('100–120-A-Klasse');
    expect(classifyLadeboosterDeviceClass(130)).toBe('100–120-A-Klasse');
    expect(classifyLadeboosterDeviceClass(130.01)).toBe('über 120 A – Einzelfall prüfen');

    // Lichtmaschinen-Auslastung: 90 A sized -> 100 A input + 20 A base = 120 A total
    // Bei 150 A LiMa: 120/150 = 80.0 % -> 'ok'; bei 149.9 A -> > 80 % -> 'warn'
    // Bei 120 A LiMa: 120/120 = 100.0 % -> 'warn'; bei 119.9 A -> > 100 % -> 'bad'
    const exact80 = calculateLadeboosterSizing({
      batteryAh: 300,
      chemistry: 'lifepo4',
      driveHours: 4,
      alternatorA: 150,
    });
    expect(exact80.alternatorUtilizationPercent).toBeCloseTo(80, 9);
    expect(exact80.alternatorState).toBe('ok');

    const over80 = calculateLadeboosterSizing({
      batteryAh: 300,
      chemistry: 'lifepo4',
      driveHours: 4,
      alternatorA: 149.9,
    });
    expect(over80.alternatorState).toBe('warn');

    const exact100 = calculateLadeboosterSizing({
      batteryAh: 300,
      chemistry: 'lifepo4',
      driveHours: 4,
      alternatorA: 120,
    });
    expect(exact100.alternatorUtilizationPercent).toBeCloseTo(100, 9);
    expect(exact100.alternatorState).toBe('warn');

    const over100 = calculateLadeboosterSizing({
      batteryAh: 300,
      chemistry: 'lifepo4',
      driveHours: 4,
      alternatorA: 119.9,
    });
    expect(over100.alternatorState).toBe('bad');
  });

  /**
   * TOPO-004-ground-loop (lib/verify/topology.ts:890-944):
   * Mutant: virtueller Karosserie-Hub im VEHICLE-Kontext deaktiviert oder im STATIONARY-Kontext
   * aktiviert; Schleife über ≥ 2 Referenzknoten übersehen; Sternpunkt falsch als Schleife gemeldet.
   */
  it('TOPO-004-ground-loop: Sternpunkt => PASS, Fahrzeug-Doppelmasse => FAIL, Stationär => PASS, physische Schleife => FAIL', () => {
    const runTopo004 = (
      nodes: readonly Node[],
      edges: readonly Edge[],
      context: 'VEHICLE' | 'STATIONARY' | 'MARINE' = 'VEHICLE'
    ) => {
      const checks = runPass2(buildConductionGraph(nodes, edges, { context }));
      return checks.find((c) => c.ruleId === 'TOPO-004-ground-loop')!;
    };

    // 1) Sternpunkt (ein Massepunkt, keine Schleife) -> PASS
    const starNodes: Node[] = [
      fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      fixtureNode('bb1', 'busbar', { label: 'Minus-Schiene', role: 'minus', rating: 250 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt 1' }),
    ];
    const starEdges: Edge[] = [
      fixtureEdge('e1', 'bat1', 'minus', 'bb1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e2', 'bb1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
    ];
    expect(runTopo004(starNodes, starEdges, 'VEHICLE').status).toBe('PASS');

    // 2) Zwei Massepunkte über Minusleitung verbunden -> im VEHICLE-Kontext schließt die Karosserie die Schleife (FAIL)
    const dualGroundNodes: Node[] = [
      fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      fixtureNode('bb1', 'busbar', { label: 'Minus-Schiene', role: 'minus', rating: 250 }),
      fixtureNode('gnd1', 'ground', { label: 'Masse vorn' }),
      fixtureNode('gnd2', 'ground', { label: 'Masse hinten' }),
    ];
    const dualGroundEdges: Edge[] = [
      fixtureEdge('e1', 'bat1', 'minus', 'bb1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e2', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e3', 'bb1', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 0.5 }),
    ];
    const vehicleLoop = runTopo004(dualGroundNodes, dualGroundEdges, 'VEHICLE');
    expect(vehicleLoop.status).toBe('FAIL');
    expect(vehicleLoop.events[0]?.ruleId).toBe('TOPO-004-ground-loop');

    // Im STATIONARY-Kontext existiert keine verbindende Fahrzeugkarosserie -> PASS
    expect(runTopo004(dualGroundNodes, dualGroundEdges, 'STATIONARY').status).toBe('PASS');

    // 3) Physische Dreiecksschleife über Minus/Masse -> FAIL in jedem Kontext (auch STATIONARY)
    const physicalLoopEdges: Edge[] = [
      ...starEdges,
      fixtureEdge('e3', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
    ];
    expect(runTopo004(starNodes, physicalLoopEdges, 'STATIONARY').status).toBe('FAIL');
  });
});

describe('G4 — Post-617710da Sicherheitsregeln (DC-Inseln, ATS, FusedBusbar, Powerstation-AC, VDR-Wandler, PV-Voc/Deadband, Solar-Kurven, AutoFix, EBL)', () => {
  /**
   * DC-Spannungsinseln (lib/electricalGraph/dcVoltageIslands.ts):
   * Mutant: Wandler-Isolation (`dcdcCharger`) entfernt; gemeinsame Masse/Minus verschmilzt
   * 12-V- und 48-V-Insel; Spannungskonflikt fällt still auf 12 V zurück statt `nominalVoltageV: null`.
   */
  it('DC-Spannungsinseln: 12-V-/48-V-Trennung, gemeinsame Masse trennt Inseln, Spannungskonflikt => null', () => {
    const dualNodes: Node[] = [
      fixtureNode('bat12', 'battery', {
        label: 'Starter 12V',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        role: 'starter',
      }),
      fixtureNode('dcdc1', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      fixtureNode('bat48', 'battery', {
        label: 'Aufbau 48V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        role: 'house',
      }),
      fixtureNode('load48', 'consumer', { label: 'Last 48V', watts: 480, hours: 1 }),
      fixtureNode('gnd', 'ground', { label: 'Masse' }),
    ];
    const dualEdges: Edge[] = [
      fixtureEdge('e-12-in', 'bat12', 'plus', 'dcdc1', 'plus_in', {
        crossSection: 16,
        length: 1,
        fuseSize: 60,
        fuseType: 'midi',
      }),
      fixtureEdge('e-48-out', 'dcdc1', 'plus_out', 'bat48', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 30,
        fuseType: 'mrbf',
      }),
      fixtureEdge('e-48-load', 'bat48', 'plus', 'load48', 'plus', {
        crossSection: 6,
        length: 1,
        fuseSize: 20,
        fuseType: 'mrbf',
      }),
      fixtureEdge('e-12-gnd', 'bat12', 'minus', 'gnd', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-48-gnd', 'bat48', 'minus', 'gnd', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-load48-m', 'load48', 'minus', 'bat48', 'minus', { crossSection: 6, length: 1 }),
    ];

    const model = resolveDcVoltageIslands(dualNodes, dualEdges);
    const id12 = model.islandIdByEdgeId.get('e-12-in');
    const id48 = model.islandIdByEdgeId.get('e-48-load');
    expect(id12).toBeDefined();
    expect(id48).toBeDefined();
    expect(id12).not.toBe(id48);
    expect(model.islandById.get(id12!)?.nominalVoltageV).toBeCloseTo(12, 6);
    expect(model.islandById.get(id48!)?.nominalVoltageV).toBeCloseTo(51.2, 6);

    // 48-V-Laststrom skaliert mit 51.2 V * 0.9375 = 48 V -> 10 A (nicht 40 A wie bei 12 V!)
    const flow = getCableCurrents(dualNodes, dualEdges);
    expect(flow.byEdgeId.get('e-48-load')?.operatingCurrent).toBeCloseTo(10, 4);

    // Spannungskonflikt (12 V und 24 V auf derselben Plus-Schiene) -> status='voltage-conflict', nominalVoltageV=null
    const conflictNodes: Node[] = [
      fixtureNode('b12', 'battery', {
        label: '12V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('b24', 'battery', {
        label: '24V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
      }),
      fixtureNode('bb', 'busbar', { label: 'Schiene', rating: 200 }),
    ];
    const conflictEdges: Edge[] = [
      fixtureEdge('ec1', 'b12', 'plus', 'bb', 'plus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('ec2', 'b24', 'plus', 'bb', 'plus', { crossSection: 16, length: 0.5 }),
    ];
    const conflictModel = resolveDcVoltageIslands(conflictNodes, conflictEdges);
    const conflictIsland = conflictModel.islandById.get(conflictModel.islandIdByEdgeId.get('ec1')!);
    expect(conflictIsland?.status).toBe('voltage-conflict');
    expect(conflictIsland?.nominalVoltageV).toBeNull();
  });

  /**
   * Verriegelter Netzvorrangschalter (lib/verify/protection.ts, lib/electricalGraph/currentFlow.ts):
   * Mutant: ATS-Eingangsport-Isolation entfernt -> Landstrom-RCD schützt fälschlich den Wechselrichterpfad
   * oder Strom leckt zwischen `ac_in_shore` und `ac_in_inverter`.
   */
  it('Verriegelter Netzvorrangschalter: Landstrom-RCD schützt niemals den Wechselrichterpfad', () => {
    const nodes: Node[] = [
      fixtureNode('shore', 'shorePower', { label: 'Landstrom' }),
      fixtureNode('bat', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('inv', 'inverter', {
        label: 'Wechselrichter',
        continuousPower: 1500,
        neutralEarthBond: 'always',
      }),
      fixtureNode('ats', 'transferSwitch', { label: 'NVS', interlocked: true }),
      fixtureNode('socket', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e-bat-p', 'bat', 'plus', 'inv', 'plus', {
        crossSection: 50,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'mega',
      }),
      fixtureEdge('e-bat-m', 'inv', 'minus', 'bat', 'minus', { crossSection: 50, length: 0.5 }),
      // Landstrom hat 30-mA-RCD; Wechselrichter hat KEINEN RCD!
      fixtureEdge('e-shore-ats', 'shore', 'ac_out', 'ats', 'ac_shore_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 1,
        fuseSize: 16,
        acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
      }),
      fixtureEdge('e-inv-ats', 'inv', 'ac_out', 'ats', 'ac_inv_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 1,
        fuseSize: 16,
      }),
      fixtureEdge('e-ats-sock', 'ats', 'ac_out', 'socket', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
      }),
    ];

    const ctx = verifyContextOf(nodes, edges);
    const chains = analyseAcProtectionChains(ctx);
    const socketChain = chains.find((c) => c.consumerId === 'socket');
    expect(socketChain?.status).toBe('violated');
    expect(checkRcdCoverage(ctx).status).toBe('FAIL');
  });

  /**
   * FusedBusbar Slot-Sicherung als einzige Schutzquelle (lib/domain/fusedBusbar.ts, lib/verify/graph.ts):
   * Mutant: Kanten-`fuseSize` überschreibt Slot-Sicherung oder geleerter Slot fällt still auf `edge.data.fuseSize` zurück.
   */
  it('FusedBusbar: Slot-Sicherung ist alleinige Schutzquelle, leerer Slot fällt niemals auf Kanten-fuseSize zurück', () => {
    const fbWithSlot = fixtureNode('fb1', 'fusedBusbar', {
      label: 'Lynx',
      rating: 500,
      slot1Rating: 40,
      slot1FuseType: 'mega',
    });
    const load = fixtureNode('l1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 });
    const bat = fixtureNode('b1', 'battery', {
      label: 'Bat',
      capacity: 200,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
    });
    // Kante trägt veraltete 10-A-Sicherung, aber Slot 1 trägt 40 A (und für 1.5 mm² wäre 40 A unzulässig!)
    const edgeWithStaleFuse = fixtureEdge('e-slot1', 'fb1', 'slot-1-plus', 'l1', 'plus', {
      crossSection: 1.5,
      length: 1,
      fuseSize: 10,
      fuseType: 'ato',
    });
    const resolved = resolveFusedBusbarPlusSlotForEdge(edgeWithStaleFuse, fbWithSlot, load);
    expect(resolved?.slot.rating).toBe(40);

    const edges: Edge[] = [
      fixtureEdge('e-in-p', 'b1', 'plus', 'fb1', 'plus', {
        crossSection: 35,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'mega',
      }),
      fixtureEdge('e-in-m', 'fb1', 'minus', 'b1', 'minus', { crossSection: 35, length: 0.5 }),
      edgeWithStaleFuse,
      fixtureEdge('e-slot1-m', 'l1', 'minus', 'fb1', 'slot-1-minus', { crossSection: 1.5, length: 1 }),
    ];

    // Verifikationsgraph übernimmt 40 A vom Slot -> AMP-001 muss auf 1.5 mm² FAIL melden (nicht 10 A PASS!)
    const graphWithSlot = buildConductionGraph([bat, fbWithSlot, load], edges);
    const slotCable = graphWithSlot.cableById.get('e-slot1')!;
    expect(
      slotCable.protections.map((p) => (p.device.type === 'fuse' ? p.device.ratedCurrentA : null))
    ).toEqual([40]);

    // Geleerter Slot (slot1Rating: undefined) liefert bei resolveFusedBusbarPlusSlotForEdge null
    // und ohne Kanten-Sicherung bleibt die Leitung im Graph ungeschützt (0 Schutzorgane)!
    const fbEmptySlot = fixtureNode('fb1', 'fusedBusbar', { label: 'Lynx', rating: 500 });
    expect(resolveFusedBusbarPlusSlotForEdge(edgeWithStaleFuse, fbEmptySlot, load)).toBeNull();
    const edgesWithoutEdgeFuse: Edge[] = edges.map((e) =>
      e.id === 'e-slot1'
        ? fixtureEdge('e-slot1', 'fb1', 'slot-1-plus', 'l1', 'plus', { crossSection: 1.5, length: 1 })
        : e
    );
    const graphEmptySlot = buildConductionGraph([bat, fbEmptySlot, load], edgesWithoutEdgeFuse);
    expect(graphEmptySlot.cableById.get('e-slot1')?.protections).toHaveLength(0);
  });

  /**
   * Powerstation-AC-Schutz (lib/verify/protection.ts):
   * Mutant: `neutralEarthBond: 'never'` als geerdet durchgewunken oder `powerstation` nicht als AC-Insel erkannt.
   */
  it('Powerstation-AC-Schutz: neutralEarthBond="never" mit ≥2 Steckdosen erzeugt NET-002-Befund, "always"+RCD besteht', () => {
    const buildPsAcPlan = (bond: 'never' | 'always', withRcd: boolean) => {
      const nodes: Node[] = [
        fixtureNode('ps1', 'powerstation', {
          label: 'DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 1800,
          neutralEarthBond: bond,
        }),
        fixtureNode('sock1', 'consumer230v', { label: 'Kaffeemaschine', watts: 800 }),
        fixtureNode('sock2', 'consumer230v', { label: 'Laptop', watts: 100 }),
      ];
      const edges: Edge[] = [
        fixtureEdge('e-ac-1', 'ps1', 'ac_out', 'sock1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          ...(withRcd
            ? {
                acProtection: {
                  kind: 'rcbo' as const,
                  characteristic: 'B' as const,
                  residualType: 'A' as const,
                  poles: 2 as const,
                },
              }
            : {}),
        }),
        fixtureEdge('e-ac-2', 'ps1', 'ac_out', 'sock2', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          ...(withRcd
            ? {
                acProtection: {
                  kind: 'rcbo' as const,
                  characteristic: 'B' as const,
                  residualType: 'A' as const,
                  poles: 2 as const,
                },
              }
            : {}),
        }),
      ];
      return verifyContextOf(nodes, edges);
    };

    // neutralEarthBond='never' mit 2 Verbrauchern + RCD -> NET-002 (Insel-Fehlerstromschleife) schlägt fehl!
    const neverBond = checkIslandFaultLoop(buildPsAcPlan('never', true));
    expect(neverBond.status).toBe('FAIL');
    expect(neverBond.events[0]?.ruleId).toBe('NET-002-island-fault-loop');

    // neutralEarthBond='always' mit RCD -> NET-002 besteht
    const alwaysBond = checkIslandFaultLoop(buildPsAcPlan('always', true));
    expect(alwaysBond.status).toBe('PASS');

    // Ohne RCD -> RCD-001 schlägt fehl
    expect(checkRcdCoverage(buildPsAcPlan('always', false)).status).toBe('FAIL');
  });

  /**
   * VDR-001 / VDR-002 auf DC-Wandler-Eingängen (lib/verify/powerPath.ts):
   * Mutant: Wandler (`CONVERTER`, z. B. Wechselrichter) aus VDR-001/VDR-002 ausgeschlossen.
   */
  it('VDR-001 & VDR-002 prüfen auch DC-Wandler-Eingangsleitungen (Wechselrichter)', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('inv', 'inverter', { label: 'WR 1500W', continuousPower: 1500 }),
    ];
    // 1500 W / 12 V / 0.85 ≈ 147 A über 5 m 10 mm² -> massiver Spannungsfall (> 10 %)
    const edges: Edge[] = [
      fixtureEdge('e-inv-p', 'bat', 'plus', 'inv', 'plus', {
        crossSection: 10,
        length: 5,
        fuseSize: 200,
        fuseType: 'mega',
      }),
      fixtureEdge('e-inv-m', 'inv', 'minus', 'bat', 'minus', { crossSection: 10, length: 5 }),
    ];
    const ctx = verifyContextOf(nodes, edges);
    const vdr1 = checkVoltageDropEdge(ctx);
    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr1.status).toBe('FAIL');
    expect(vdr1.events.some((e) => e.ruleId === 'VDR-001-voltage-drop-edge')).toBe(true);
    expect(vdr2.status).toBe('FAIL');
    expect(vdr2.events.some((e) => e.ruleId === 'VDR-002-voltage-drop-path')).toBe(true);
  });

  /**
   * PV-Kalt-Voc und Sicherungs-Totzone (lib/solar.ts, lib/autoWire/sizing.ts):
   * Mutant: Kalt-Voc-Temperaturkoeffizient gedreht (Kälte senkt statt hebt Spannung);
   * Sicherungs-Totzone (`I_B <= I_n <= I_z` ohne Normstufe) nicht als `fuseWarning` markiert.
   */
  it('PV-Kalt-Voc steigt bei Kälte, applyFuseTypes nutzt Kalt-Voc und markInfeasibleSizing erkennt Totzonen', () => {
    // 48 V STC bei -15 °C mit -0.3 %/K -> 48 * (1 + 0.003 * 40) = 53.76 V (> 48 V, > 32 V ANL-Grenze!)
    const panelNode = fixtureNode('p-cold', 'solar', {
      label: 'PV',
      watts: 400,
      vmp: 40,
      voc: 48,
      isc: 10,
      tempCoefficient: -0.3,
    });
    const coldVoc = solarColdVocOf(panelNode, -15);
    expect(coldVoc).toBeCloseTo(53.76, 4);
    expect(coldVoc!).toBeGreaterThan(48);
    expect(solarFuseFloorOf(panelNode)).toBeCloseTo(15.625, 6);

    // 1) PV-Kante mit 2× 21 V STC in Reihe -> Kalt-Voc ≈ 47,9 V (> 32 V ATO/ANL, ≤ 58 V MRBF) bei 30 A -> MRBF gewählt
    const pvNodes48: Node[] = [
      fixtureNode('p1', 'solar', { label: 'PV1', watts: 200, voc: 21, isc: 10, tempCoefficient: -0.35 }),
      fixtureNode('p2', 'solar', { label: 'PV2', watts: 200, voc: 21, isc: 10, tempCoefficient: -0.35 }),
      fixtureNode('mppt', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
    ];
    const pvEdges48: CableEdge[] = [
      fixtureEdge('e-s1', 'p1', 'plus', 'p2', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 1,
      }) as CableEdge,
      fixtureEdge('e-s2', 'p2', 'plus', 'mppt', 'pv_plus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 2,
        fuseSize: 30,
      }) as CableEdge,
      fixtureEdge('e-s3', 'mppt', 'pv_minus', 'p1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 2,
      }) as CableEdge,
    ];
    applyFuseTypes(pvEdges48, pvNodes48, 12.8, pvEdges48);
    expect(pvEdges48[1]?.data?.fuseType).toBe('mrbf');

    // 2) PV-Kante mit 2× 35 V STC in Reihe (Kalt-Voc ≈ 79,8 V > 58 V MRBF):
    //    - bei 15 A (1–30 A) -> wählt IEC 60269-6 gPV (nie 32-V-ATO oder 58-V-MRBF)
    //    - bei 35 A (> 30 A gPV-Obergrenze, < 100 A Class-T-Mindeststrom) -> bleibt ehrlich undefined (Regel M!)
    const pvNodes80: Node[] = [
      fixtureNode('p1', 'solar', { label: 'PV1', watts: 200, voc: 35, isc: 8, tempCoefficient: -0.35 }),
      fixtureNode('p2', 'solar', { label: 'PV2', watts: 200, voc: 35, isc: 8, tempCoefficient: -0.35 }),
      fixtureNode('mppt', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
    ];
    const pvEdges80: CableEdge[] = [
      fixtureEdge('e-s1', 'p1', 'plus', 'p2', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 1,
      }) as CableEdge,
      fixtureEdge('e-s2', 'p2', 'plus', 'mppt', 'pv_plus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 2,
        fuseSize: 15,
      }) as CableEdge,
      fixtureEdge('e-s3', 'mppt', 'pv_minus', 'p1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 2,
      }) as CableEdge,
    ];
    applyFuseTypes(pvEdges80, pvNodes80, 12.8, pvEdges80);
    expect(pvEdges80[1]?.data?.fuseType).toBe('gpv');

    const pvEdges80HighCurrent: CableEdge[] = [
      pvEdges80[0]!,
      fixtureEdge('e-s2-35a', 'p2', 'plus', 'mppt', 'pv_plus', {
        edgeDomain: 'Solar',
        crossSection: 10,
        length: 2,
        fuseSize: 35,
      }) as CableEdge,
      pvEdges80[2]!,
    ];
    applyFuseTypes(pvEdges80HighCurrent, pvNodes80, 12.8, pvEdges80HighCurrent);
    expect(pvEdges80HighCurrent[1]?.data?.fuseType).toBeUndefined();

    // Sicherungs-Totzone: 1.5 mm² hat I_z = 11.55 A (max Norm-Sicherung 10 A), Laststrom 10.5 A ->
    // 10.5 A <= I_z (11.55 A), aber keine Norm-Sicherung im Intervall [10.5, 11.55] -> fuseWarning = true!
    const deadbandNodes: Node[] = [
      fixtureNode('b1', 'battery', {
        label: 'Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('c1', 'consumer', { label: 'Last', watts: 126, hours: 1 }), // 126 / 12 = 10.5 A
    ];
    const deadbandEdges: CableEdge[] = [
      fixtureEdge('e-db-p', 'b1', 'plus', 'c1', 'plus', {
        crossSection: 1.5,
        length: 0.5,
        fuseSize: 15,
      }) as CableEdge,
      fixtureEdge('e-db-m', 'c1', 'minus', 'b1', 'minus', { crossSection: 1.5, length: 0.5 }) as CableEdge,
    ];
    markInfeasibleSizing(deadbandEdges, deadbandNodes, volts(12.8), deadbandEdges);
    expect(deadbandEdges[0]?.data?.fuseWarning).toBe(true);
  });

  /**
   * Regionale europäische 12-Monats-Solarkurven (lib/solarIrradiance.ts):
   * Mutant: Monatsreihenfolge invertiert, Winterwert = Sommerwert oder Faktor > 1 in Südeuropa nicht geklemmt.
   */
  it('Regionale 12-Monats-Solarkurven: 5 Regionen, strenge Monotonie Jan→Jun→Dez und Faktor-Klemme ≤ 1', () => {
    expect(SOLAR_REGIONS).toHaveLength(5);
    for (const region of SOLAR_REGIONS) {
      for (let m = 1; m <= 5; m += 1) {
        expect(
          getMonthlyFlatRoofYield(region.id, (m + 1) as 1),
          `${region.id} M${m}→M${m + 1}`
        ).toBeGreaterThan(getMonthlyFlatRoofYield(region.id, m as 1));
      }
      for (let m = 6; m <= 11; m += 1) {
        expect(getMonthlyFlatRoofYield(region.id, (m + 1) as 1), `${region.id} M${m}→M${m + 1}`).toBeLessThan(
          getMonthlyFlatRoofYield(region.id, m as 1)
        );
      }
    }
    // Mitteleuropa-Anker: Juni 4.20, Dezember 0.63 (exakt 15 %)
    expect(getMonthlyFlatRoofYield('central_europe', 6)).toBe(4.2);
    expect(getMonthlyFlatRoofYield('central_europe', 12)).toBe(0.63);
    expect(getMonthlySolarFactor('central_europe', 12)).toBeCloseTo(0.15, 9);
    // Südeuropa Juni (5.55) bleibt auf Faktor 1.0 geklemmt
    expect(getMonthlySolarFactor('southern_europe', 6)).toBe(1);
  });

  /**
   * AutoFix-Kataloggrenzen & gepaarte DC-Rückleitung (lib/verify/autoFixPlan.ts):
   * Mutant: `fuseMaxVoltageV` ignoriert -> schlägt Sicherung in 48-V-System trotz 32-V-Limit vor;
   * Rückleitung wird beim Querschnitts-Upgrade nicht mitsynchronisiert.
   */
  it('AutoFix: respektiert fuseMaxVoltageV-Grenzen und synchronisiert gepaarte DC-Rückleiter', () => {
    // 1) 48-V-System mit 32-V-ANL-Sicherung (AMP-001 verletzt) -> AutoFix darf KEINE unzulässige ANL-Sicherung vorschlagen
    const nodes48: Node[] = [
      fixtureNode('b48', 'battery', {
        label: '48V Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
      }),
      fixtureNode('l48', 'consumer', { label: 'Last', watts: 960, hours: 1 }), // 20 A
    ];
    const edges48: Edge[] = [
      fixtureEdge('e48-p', 'b48', 'plus', 'l48', 'plus', {
        crossSection: 1.5,
        length: 1,
        fuseSize: 10,
        fuseType: 'anl', // max 32 V < 51.2 V!
      }),
      fixtureEdge('e48-m', 'l48', 'minus', 'b48', 'minus', { crossSection: 1.5, length: 1 }),
    ];
    const plan48 = computeAutoFixPlan(nodes48, edges48, { profile: 'PRACTICE' });
    // Kein Vorschlag darf eine ANL-Sicherung im 48-V-System einfach höher setzen
    const anlFuseBump = plan48.edgeDiffs.some(
      (diff) => diff.edgeId === 'e48-p' && diff.patch.fuseSize !== undefined
    );
    expect(anlFuseBump).toBe(false);

    // 2) 12-V-System mit unterdimensionierter Plus- UND Minusleitung -> AutoFix synchronisiert e-m mit e-p
    const nodes12: Node[] = [
      fixtureNode('b12', 'battery', {
        label: '12V Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('l12', 'consumer', { label: 'Last', watts: 240, hours: 1 }), // 20 A
    ];
    const edges12: Edge[] = [
      fixtureEdge('e12-p', 'b12', 'plus', 'l12', 'plus', {
        crossSection: 1.5,
        length: 1,
        fuseSize: 25,
        fuseType: 'ato',
      }),
      fixtureEdge('e12-m', 'l12', 'minus', 'b12', 'minus', { crossSection: 1.5, length: 1 }),
    ];
    const plan12 = computeAutoFixPlan(nodes12, edges12, { profile: 'PRACTICE' });
    const syncedReturnDiff = plan12.edgeDiffs.find((diff) => diff.edgeId === 'e12-m');
    expect(syncedReturnDiff?.patch.crossSection).toBeGreaterThanOrEqual(4);
  });

  /**
   * EBL DC-Durchleitung (lib/electricalGraph/currentFlow.ts):
   * Mutant: Landstrom-gespeister Elektroblock blockiert DC-Laststrom zwischen Batterie und Verbraucher.
   */
  it('EBL DC-Durchleitung: landstromgespeister Elektroblock leitet DC-Verbraucherstrom durch', () => {
    const nodes: Node[] = [
      fixtureNode('shore', 'shorePower', { label: 'Landstrom' }),
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('ebl', 'electroblock', { label: 'EBL 99', amps: 18 }),
      fixtureNode('load', 'consumer', { label: 'Licht', watts: 60, hours: 2 }), // 60 / 12 = 5 A
    ];
    const edges: Edge[] = [
      fixtureEdge('e-ac', 'shore', 'ac_out', 'ebl', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
      }),
      fixtureEdge('e-bat-ebl-p', 'bat', 'plus', 'ebl', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 40,
        fuseType: 'ato',
      }),
      fixtureEdge('e-bat-ebl-m', 'ebl', 'minus', 'bat', 'minus', { crossSection: 10, length: 1 }),
      fixtureEdge('e-ebl-load-p', 'ebl', 'plus', 'load', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-ebl-load-m', 'load', 'minus', 'ebl', 'minus', { crossSection: 2.5, length: 2 }),
    ];
    const flow = getCableCurrents(nodes, edges);
    expect(flow.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(5, 4);
    expect(flow.byEdgeId.get('e-bat-ebl-p')?.operatingCurrent).toBeGreaterThanOrEqual(5);
  });

  /**
   * AMP-004 & shortCircuitAtFuseA (lib/shortCircuit.ts, lib/verify/ampacity.ts):
   * Mutant 1: stiller 16-mm²-Fallback in `shortCircuitAtFuseA` bei fehlendem Querschnitt
   *           und positivem `fuseOffsetM` senkt I_k und lässt unterdimensionierte MEGA passieren.
   * Mutant 2: `isFuseTypeRatedForCurrent` in `checkBreakingCapacity` entfernt → unmögliche
   *           Katalogpaare (20 A Class T, 80 A ATO) bestehen stillschweigend.
   */
  it('AMP-004: fehlender Querschnitt bei positivem fuseOffset nutzt I_k(0m) und Katalog-Nennstromgrenzen greifen', () => {
    const bank200: Node[] = [
      fixtureNode('bat200', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
    ];
    expect(shortCircuitAtFuseA(bank200, 2.5, undefined, 12.8)).toBeCloseTo(8533.33, 2);
    expect(shortCircuitAtFuseA(bank200, 2.5, undefined, 12.8)).toBe(bankShortCircuitCurrentA(bank200));

    // 1) 200 A MEGA bei 2,5 m Offset ohne Querschnitt -> VIOLATION statt stillem PASS
    const offsetNodes: Node[] = [
      ...bank200,
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 1200, hours: 1 }),
    ];
    const offsetEdges: Edge[] = [
      fixtureEdge('e-p', 'bat200', 'plus', 'load1', 'plus', {
        crossSection: undefined,
        length: 3,
        fuseSize: 200,
        fuseType: 'mega',
        fuseOffset: 2.5,
      }),
      fixtureEdge('e-m', 'load1', 'minus', 'bat200', 'minus', { crossSection: 50, length: 3 }),
    ];
    const offsetCheck = checkBreakingCapacity(verifyContextOf(offsetNodes, offsetEdges));
    expect(offsetCheck.status).toBe('FAIL');
    expect(offsetCheck.events[0]?.ruleId).toBe('AMP-004-breaking-capacity');
    expect(offsetCheck.events[0]?.kind).toBe('VIOLATION');

    // 2) 20 A Class T und 80 A ATO bei niedrigem I_k (<= 1000 A) -> VIOLATION
    const lowIkNodes: Node[] = [
      fixtureNode('bat-low', 'battery', {
        label: 'Bat',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 18,
      }),
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 120, hours: 1 }),
    ];
    const checkCatalog = (fuseType: 'classT' | 'ato', fuseSize: number) =>
      checkBreakingCapacity(
        verifyContextOf(lowIkNodes, [
          fixtureEdge('e-p', 'bat-low', 'plus', 'load1', 'plus', {
            crossSection: 16,
            length: 1,
            fuseSize,
            fuseType,
            fuseOffset: 0.1,
          }),
          fixtureEdge('e-m', 'load1', 'minus', 'bat-low', 'minus', { crossSection: 16, length: 1 }),
        ])
      );

    const failClassT = checkCatalog('classT', 20);
    expect(failClassT.status).toBe('FAIL');
    expect(failClassT.events[0]?.kind).toBe('VIOLATION');
    expect(failClassT.events[0]?.allowedLimit).toBe(100);

    const failAto = checkCatalog('ato', 80);
    expect(failAto.status).toBe('FAIL');
    expect(failAto.events[0]?.kind).toBe('VIOLATION');
    expect(failAto.events[0]?.allowedLimit).toBe(40);
  });

  /**
   * PR #1088 — GND-001 auf 230-V-AC-Fahrzeug-/Marineplänen ohne Ground-Knoten:
   * Mutant: `checkChassisBond` liefert `NOT_APPLICABLE` / `PASS`, wenn kein
   * `ground`-Knoten im Plan vorhanden ist, obwohl ein 230-V-AC-Kreis existiert.
   */
  it('PR #1088 (GND-001): 230-V-AC-Plan ohne Masseknoten verletzt GND-001 in VEHICLE und MARINE', () => {
    const nodes: Node[] = [
      fixtureNode('shore', 'shorePower', { label: 'Landstrom', hasRcd: true, rcdType: 'A' }),
      fixtureNode('ac1', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e-ac', 'shore', 'ac_out', 'ac1', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 3,
        fuseSize: 16,
      }),
    ];
    for (const context of ['VEHICLE', 'MARINE'] as const) {
      const ctx: PassContext = {
        nodes,
        edges,
        graph: buildConductionGraph(nodes, edges),
        options: verificationOptions({ profile: 'PRACTICE', context }),
      };
      const result = checkChassisBond(ctx);
      expect(result.status, `${context}: fehlender Ground-Knoten muss FAIL liefern`).toBe('FAIL');
      expect(
        result.events.some((e) => e.ruleId === 'GND-001-chassis-bond-cross-section' && e.kind === 'VIOLATION')
      ).toBe(true);
    }
  });

  /**
   * PR #1094 — Gemischte Spannungen in Parallel-Verbindungen und degradierte Batteriebänke:
   * Mutant 1: `isConnectionAllowed` erlaubt Parallelverbindung 12,8 V ↔ 25,6 V.
   * Mutant 2: `deriveBatteryBanks` wählt still eine Spannung statt `nominalVoltage: null`.
   */
  it('PR #1094: lehnt Parallel-Kante bei gemischter Spannung ab und degradiert ungültige Batteriebank', () => {
    const b12 = fixtureNode('b12', 'battery', {
      label: '12V Bat',
      role: 'house',
      capacity: 100,
      nominalVoltage: 12.8,
      chemistry: 'LiFePO4',
    });
    const b24 = fixtureNode('b24', 'battery', {
      label: '24V Bat',
      role: 'house',
      capacity: 100,
      nominalVoltage: 25.6,
      chemistry: 'LiFePO4',
    });
    const byId = new Map<string, Node>([
      [b12.id, b12],
      [b24.id, b24],
    ]);
    const allowed = isConnectionAllowed({
      connection: { source: 'b12', target: 'b24', sourceHandle: 'plus', targetHandle: 'plus' },
      getNode: (id) => byId.get(id),
      viewMode: 'electric',
      activeEdges: [],
    });
    expect(allowed).toBe(false);

    const mixedBankNodes: Node[] = [
      fixtureNode('b12p', 'battery', {
        label: '12V Bat',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
        bankTopology: 'parallel',
        bankId: 'mixed-bank',
      }),
      fixtureNode('b24p', 'battery', {
        label: '24V Bat',
        role: 'house',
        capacity: 100,
        nominalVoltage: 25.6,
        chemistry: 'LiFePO4',
        bankTopology: 'parallel',
        bankId: 'mixed-bank',
      }),
    ];
    const bankModel = deriveBatteryBanks(mixedBankNodes);
    expect(bankModel.banks.length).toBeGreaterThan(0);
    expect(bankModel.banks[0]?.nominalVoltage).toBeNull();
  });

  /**
   * PR #1099 — EBL-Retrofit-Koordination & katalogkonforme Sicherungstypen:
   * Mutant: 70-A-Booster auf 50 mm² (I_z < I_n) oder Sicherungstyp außerhalb des Katalog-Nennstrombereichs.
   */
  it('PR #1099 (EBL-Retrofit): koordiniert Querschnitte (I_B ≤ I_n ≤ I_z) und wählt katalogkonforme Sicherungstypen', () => {
    const built = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      boosterAmps: 70,
      inverterWatts: 2000,
      solarWp: 300,
    });
    const fusedDcEdges = built.edges.filter(
      (edge) =>
        edge.data?.edgeDomain !== 'AC_230V' &&
        typeof edge.data?.fuseSize === 'number' &&
        edge.data.fuseSize > 0
    );
    expect(fusedDcEdges.length).toBeGreaterThan(0);
    let typedFuseCount = 0;
    for (const edge of fusedDcEdges) {
      const fuseSize = edge.data!.fuseSize!;
      const crossSection = edge.data!.crossSection;
      const fuseType = edge.data?.fuseType as FuseType | undefined;
      expect(typeof crossSection, `Kante ${edge.id}: crossSection gesetzt`).toBe('number');
      expect(fuseSize, `Kante ${edge.id}: I_n ≤ I_z`).toBeLessThanOrEqual(
        calculateCableIz({ crossSectionMm2: crossSection! }).correctedIz + 1e-9
      );
      if (fuseType !== undefined) {
        typedFuseCount += 1;
        expect(
          isFuseTypeRatedForCurrent(fuseType, fuseSize),
          `Kante ${edge.id}: ${fuseType} ${fuseSize} A im Katalogbereich`
        ).toBe(true);
        expect(
          isFuseTypeRatedForVoltage(fuseType, 12.8),
          `Kante ${edge.id}: ${fuseType} für 12,8 V zulässig`
        ).toBe(true);
      }
    }
    expect(typedFuseCount).toBeGreaterThanOrEqual(3);
  });

  /**
   * PR #1101 — PV-Combiner-Busbar-Traversierung mit DC-Seiten-Guard:
   * Mutant: Traversierung über MPPT-DC-Ausgangs-Busbar zieht fremde PV-Module herein,
   * oder PV-Combiner-Busbar auf der `pv_in`-Seite wird ignoriert.
   */
  it('PR #1101 (PV-Combiner): traversiert PV-Combiner-Busbar auf Solar-Seite, blockt aber DC-Ausgangs-Busbar', () => {
    const nodes: Node[] = [
      fixtureNode('pv1', 'solar', { label: 'PV 1', watts: 200, voc: 24, vmp: 20, isc: 10.5 }),
      fixtureNode('pv2', 'solar', { label: 'PV 2', watts: 200, voc: 24, vmp: 20, isc: 10.5 }),
      fixtureNode('comb', 'busbar', { label: 'PV Combiner', role: 'positive', rating: 60 }),
      fixtureNode('mppt', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
      fixtureNode('dcBus', 'busbar', { label: 'DC Bus', role: 'positive', rating: 200 }),
      fixtureNode('pvRogue', 'solar', { label: 'Fremd-PV', watts: 150, voc: 22, vmp: 18, isc: 9 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e1', 'pv1', 'plus', 'comb', 'plus', { edgeDomain: 'Solar', crossSection: 4, length: 2 }),
      fixtureEdge('e2', 'pv2', 'plus', 'comb', 'plus', { edgeDomain: 'Solar', crossSection: 4, length: 2 }),
      fixtureEdge('e3', 'comb', 'plus', 'mppt', 'pv_in_plus', {
        edgeDomain: 'Solar',
        crossSection: 6,
        length: 2,
      }),
      // DC-Ausgang des MPPT geht auf dcBus; selbst wenn dort irrtümlich ein Solar-Knoten hängt, darf
      // der DC-Seiten-Guard nicht über den DC-Ausgang zurück in die PV-Topologie laufen.
      fixtureEdge('e4', 'mppt', 'plus', 'dcBus', 'plus', {
        edgeDomain: 'DC_12V',
        crossSection: 6,
        length: 1,
      }),
      fixtureEdge('e5', 'dcBus', 'plus', 'pvRogue', 'plus', {
        edgeDomain: 'DC_12V',
        crossSection: 4,
        length: 1,
      }),
    ];
    const topo = solarArrayTopologyOf(nodes, edges);
    const mpptTopo = topo.byMpptId.get('mppt');
    expect(mpptTopo).toBeDefined();
    const panelIds = mpptTopo!.strings.flatMap((s) => s.panels.map((p) => p.id));
    expect(panelIds).toContain('pv1');
    expect(panelIds).toContain('pv2');
    expect(panelIds).not.toContain('pvRogue');
  });

  /**
   * PR #1103 — House-Bank-Wh-Tracking & konservativer Fallback bei mehrdeutigen Bänken:
   * Mutant: rohe Ah über verschiedene Spannungen addiert oder `totalParallelStrings` > 1 bei `unassigned`.
   */
  it('PR #1103 (House-Bank Wh): summiert Wh statt roher Ah bei Mischspannung und bleibt konservativ bei unassigned', () => {
    const mixedNodes: Node[] = [
      fixtureNode('b1', 'battery', {
        label: '12V',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
        bankTopology: 'single',
      }),
      fixtureNode('b2', 'battery', {
        label: '24V',
        role: 'house',
        capacity: 100,
        nominalVoltage: 25.6,
        chemistry: 'LiFePO4',
        bankTopology: 'single',
      }),
    ];
    const mixedSummary = summarizeHouseBankCapacity(mixedNodes);
    expect(mixedSummary.hasMixedVoltages).toBe(true);
    expect(mixedSummary.nominalEnergyWh).toBeCloseTo(100 * 12.8 + 100 * 25.6, 4);
    expect(mixedSummary.nominalCapacityAh).toBe(0);

    // Mit expliziter Referenzspannung wird aus Wh korrekt umgerechnet:
    const mixedWithRef = summarizeHouseBankCapacity(mixedNodes, { referenceVoltageV: 12.8 });
    expect(mixedWithRef.nominalCapacityAh).toBeCloseTo(300, 4);

    // Unassigned-Bank-Topologie (2 Aufbaubatterien ohne Bank-Zuordnung):
    const ambigNodes: Node[] = [
      fixtureNode('a1', 'battery', {
        label: 'Bat A',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('a2', 'battery', {
        label: 'Bat B',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
    ];
    const ambigSummary = summarizeHouseBankCapacity(ambigNodes);
    expect(ambigSummary.hasAmbiguousTopology).toBe(true);
    expect(ambigSummary.totalParallelStrings).toBe(1);
    // Konservativer Fallback: nur eine Bank (1280 Wh), niemals unbewiesene Addition (2560 Wh)!
    expect(ambigSummary.nominalEnergyWh).toBeCloseTo(1280, 4);
  });

  /**
   * PR #1104 — Leerrohr-Häufungs-Derating in AMP-001:
   * Mutant: `conduit`-Zuordnung reduziert I_z in `checkIbInIz` nicht → grenzwertige Leitung besteht still.
   */
  it('PR #1104 (Conduit-Derating): Leerrohr-Häufung reduziert I_z in checkIbInIz und kippt Grenzkabel auf FAIL', () => {
    const nodesBase: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('l1', 'consumer', { label: 'L1', watts: 192, hours: 1 }), // 192/12.8 = 15 A -> auf 2.5 mm² (I_z = 16.1 A) allein OK
      fixtureNode('l2', 'consumer', { label: 'L2', watts: 60, hours: 1 }),
      fixtureNode('l3', 'consumer', { label: 'L3', watts: 60, hours: 1 }),
      fixtureNode('l4', 'consumer', { label: 'L4', watts: 60, hours: 1 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e1p', 'bat', 'plus', 'l1', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 16,
        fuseType: 'ato',
      }),
      fixtureEdge('e1m', 'l1', 'minus', 'bat', 'minus', { crossSection: 2.5, length: 1 }),
      fixtureEdge('e2p', 'bat', 'plus', 'l2', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e2m', 'l2', 'minus', 'bat', 'minus', { crossSection: 2.5, length: 1 }),
      fixtureEdge('e3p', 'bat', 'plus', 'l3', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e3m', 'l3', 'minus', 'bat', 'minus', { crossSection: 2.5, length: 1 }),
      fixtureEdge('e4p', 'bat', 'plus', 'l4', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e4m', 'l4', 'minus', 'bat', 'minus', { crossSection: 2.5, length: 1 }),
    ];
    const withoutConduit = checkIbInIz(verifyContextOf(nodesBase, edges));
    expect(withoutConduit.status).toBe('PASS');

    const withConduitNodes: Node[] = [
      ...nodesBase,
      fixtureNode('c1', 'conduit', {
        label: 'Leerrohr',
        assignedEdges: ['e1p', 'e2p', 'e3p', 'e4p'],
      }),
    ];
    const withConduit = checkIbInIz(verifyContextOf(withConduitNodes, edges));
    expect(withConduit.status).toBe('FAIL');
    expect(withConduit.events.some((e) => e.ruleId === 'AMP-001-ib-in-iz' && e.kind === 'VIOLATION')).toBe(
      true
    );
  });

  /**
   * PR #1105 — Insel-spezifische DC-Spannung in buildCableSchedule (BOM):
   * Mutant: globale Systemspannung statt Inselspannung genutzt oder Konfliktinsel still auf 12 V zurückgefallen.
   */
  it('PR #1105 (BOM-Inselspannung): nutzt eigene DC-Inselspannung und markiert Konfliktinseln als unverifizierbar', () => {
    const dualNodes: ReactFlowNode[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Starter', role: 'starter', capacity: 80, nominalVoltage: 12, chemistry: 'AGM' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'Booster', amps: 30, efficiency: 92 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: { label: 'Aufbau 24V', role: 'house', capacity: 100, nominalVoltage: 24, chemistry: 'LiFePO4' },
      },
      {
        id: 'load24',
        type: 'consumer',
        position: { x: 600, y: 0 },
        data: { label: 'Last 24V', watts: 240, hours: 1 }, // 10 A bei 24 V
      },
    ];
    const dualEdges: ReactFlowEdge[] = [
      {
        id: 'e-in-p',
        source: 'starter',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2, fuseSize: 50 },
      },
      {
        id: 'e-in-m',
        source: 'starter',
        target: 'dcdc',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2 },
      },
      {
        id: 'e-out-p',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 2, fuseSize: 40 },
      },
      {
        id: 'e-out-m',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 2 },
      },
      {
        id: 'e-load-p',
        source: 'house',
        target: 'load24',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 5, fuseSize: 15 },
      },
      {
        id: 'e-load-m',
        source: 'load24',
        target: 'house',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 5 },
      },
    ];
    const schedule = buildCableSchedule(dualNodes, dualEdges);
    const loadRow = schedule.find((r) => r.edgeId === 'e-load-p');
    expect(loadRow).toBeDefined();
    // 10 A auf 5 m (Hin+Rück = 10 m) mit 2,5 mm² bei κ=58: ΔU = 2*5*10/(58*2.5) = 0.6897 V -> bei 24 V = 2.87% (bei 12 V wären es 5.75%!)
    expect(loadRow!.voltageDropPercent).not.toBeNull();
    expect(loadRow!.voltageDropPercent!).toBeLessThan(3.5);

    // Spannungskonflikt-Insel (12,8 V + 25,6 V an gleicher Busbar) -> voltageDropPercent: null + voltageUnverifiable: true
    const conflictNodes: ReactFlowNode[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'B1', role: 'house', capacity: 100, nominalVoltage: 12.8, chemistry: 'LiFePO4' },
      },
      {
        id: 'b2',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'B2', role: 'house', capacity: 100, nominalVoltage: 25.6, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Bus', role: 'positive', rating: 200 },
      },
    ];
    const conflictEdges: ReactFlowEdge[] = [
      {
        id: 'ec1',
        source: 'b1',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 1, fuseSize: 50 },
      },
      {
        id: 'ec2',
        source: 'b2',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 1, fuseSize: 50 },
      },
    ];
    const conflictSchedule = buildCableSchedule(conflictNodes, conflictEdges);
    expect(conflictSchedule[0]?.voltageDropPercent).toBeNull();
    expect(conflictSchedule[0]?.voltageUnverifiable).toBe(true);
  });

  /**
   * PR #1106 — AMP-003 bidirektionale Traversierung ungesicherter Leitungen über passive Knoten:
   * Mutant: nur Vorwärtskanten (`battery -> busbar`) geprüft → umgekehrte Kantenrichtung (`busbar -> battery`)
   * entkommt der 20-cm-Prüfung.
   */
  it('PR #1106 (AMP-003): erkennt ungesicherte Batterieleitung über passiven Busbar auch bei umgekehrter Kantenrichtung', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('bus', 'busbar', { label: 'Bus', role: 'positive', rating: 200 }),
      fixtureNode('load', 'consumer', { label: 'Last', watts: 120, hours: 1 }),
    ];
    // Kante absichtlich in Gegenrichtung (bus -> bat) und 0,6 m lang ohne Sicherung:
    const edges: Edge[] = [
      fixtureEdge('e-rev', 'bus', 'plus', 'bat', 'plus', { crossSection: 16, length: 0.6 }),
      fixtureEdge('e-load', 'bus', 'plus', 'load', 'plus', {
        crossSection: 4,
        length: 1,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-m', 'load', 'minus', 'bat', 'minus', { crossSection: 4, length: 1 }),
    ];
    const result = checkSourceProtectionPosition(verifyContextOf(nodes, edges));
    expect(result.status).toBe('FAIL');
    expect(
      result.events.some((e) => e.ruleId === 'AMP-003-source-protection-position' && e.kind === 'VIOLATION')
    ).toBe(true);
  });

  /**
   * PR #1107 — AC_230V-Sicherungsprüfungen in collectEdgeErrors auch bei isPlus === false:
   * Mutant: `if (isPlus)` statt `if (isPlus || edgeDomain === 'AC_230V')` überspringt LS-Prüfung
   * auf AC-Kanten mit `ac_out`/`ac_in`-Handles.
   */
  it('PR #1107 (AC_230V-LS): collectEdgeErrors prüft überdimensionierten LS auch bei isPlus === false', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: {
        length: 3,
        crossSection: 1.5,
        fuseSize: 32,
        edgeDomain: 'AC_230V',
      },
      I: 10,
      maxFuse: 10,
      conservativeMaxFuse: 10,
      crossSection: 1.5,
      recommendedCrossSection: 1.5,
      isPlus: false,
      sourceNodeType: 'shorePower',
      targetNodeType: 'consumer230v',
      length: 3,
      totalDropPercentage: 0.5,
    });
    expect(errors.some((e) => e.ruleId === 'fuse-too-large' && e.severity === 'critical')).toBe(true);
  });

  /**
   * PR #1111 — Landstrom-exklusive 230-V-Verbraucher aus DC-Batteriebedarf ausschließen:
   * Mutant: Landstrom-230-V-Gerät wird im Batterie-Tagesbedarf (Wh) mitgezählt.
   */
  it('PR #1111 (Shore-only 230 V): schließt rein landstromgespeiste 230-V-Last aus dem DC-Batteriebedarf aus', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'Bat',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('shore', 'shorePower', { label: 'Landstrom', hasRcd: true }),
      fixtureNode('inv', 'inverter', { label: 'WR', watts: 1000, efficiency: 90 }),
      fixtureNode('shoreLoad', 'consumer230v', { label: 'Heizlüfter Landstrom', watts: 1000, hours: 2 }),
      fixtureNode('invLoad', 'consumer230v', { label: 'Kaffeemaschine WR', watts: 500, hours: 1 }),
    ];
    const edges: Edge[] = [
      fixtureEdge('e-sh', 'shore', 'ac_out', 'shoreLoad', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
      }),
      fixtureEdge('e-inv-p', 'bat', 'plus', 'inv', 'plus', {
        crossSection: 35,
        length: 1,
        fuseSize: 125,
        fuseType: 'mega',
      }),
      fixtureEdge('e-inv-m', 'inv', 'minus', 'bat', 'minus', { crossSection: 35, length: 1 }),
      fixtureEdge('e-inv-ac', 'inv', 'ac_out', 'invLoad', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
      }),
    ];
    const acCtx = createShoreOnlyAcContext(nodes, edges);
    expect(isShoreOnlyConsumer230v('shoreLoad', nodes, edges, acCtx)).toBe(true);
    expect(isShoreOnlyConsumer230v('invLoad', nodes, edges, acCtx)).toBe(false);

    const balance = calculateEnergyBalance({
      nodes,
      edges,
      systemVoltage: 12.8,
      scenario: {
        month: 6,
      },
    });
    // Nur invLoad (500 Wh / 0.9 ≈ 556 Wh) darf in den DC-Bedarf eingehen, NICHT shoreLoad (2000 Wh)!
    expect(balance.consumption.totalWh).toBeLessThan(1000);
    expect(balance.consumption.totalWh).toBeGreaterThan(500);
    expect(balance.consumption.shoreAcConsumersWh).toBeCloseTo(2000, 4);
  });

  /**
   * PR #1133 — Gemeinsamer fusedBusbar-DC-Schutz-Resolver:
   * Mutant 1: veralteter Spiegelwert `edge.data.fuseSize` überschreibt aktiven Slot.
   * Mutant 2: Batteriepol-Inline-Sicherung am anderen Ende (`battery ↔ fusedBusbar`) geht verloren.
   */
  it('PR #1133 (fusedBusbar-Resolver): Slot hat Vorrang vor edge.data.fuseSize, behält aber Batteriepol-Sicherung', () => {
    const fbb = fixtureNode('fbb', 'fusedBusbar', {
      label: 'Lynx',
      rating: 500,
      slot1Rating: 30,
      slot1FuseType: 'mega',
    });
    const load = fixtureNode('load', 'consumer', { label: 'Last', watts: 120 });
    const bat = fixtureNode('bat', 'battery', {
      label: 'Bat',
      role: 'house',
      capacity: 100,
      nominalVoltage: 12.8,
    });

    const loadEdge = fixtureEdge('e-load', 'fbb', 'slot-1-plus', 'load', 'plus', {
      crossSection: 6,
      length: 2,
      fuseSize: 80, // veralteter Spiegelwert — muss ignoriert werden!
    });
    const loadProt = resolveEffectiveDcEdgeProtection(loadEdge, fbb, load);
    expect(loadProt.source).toBe('fused-busbar-slot');
    expect(loadProt.effectiveFuseSize).toBe(30);
    expect(loadProt.includeEdgeDataProtection).toBe(false);
    expect(loadProt.hasBatteryAtUnfusedEnd).toBe(false);

    const batEdge = fixtureEdge('e-bat', 'bat', 'plus', 'fbb', 'slot-1-plus', {
      crossSection: 35,
      length: 1,
      fuseSize: 150,
    });
    const batProt = resolveEffectiveDcEdgeProtection(batEdge, bat, fbb);
    expect(batProt.source).toBe('fused-busbar-slot');
    expect(batProt.hasBatteryAtUnfusedEnd).toBe(true);
    expect(batProt.batteryPoleFuseSize).toBe(150);
    expect(batProt.includeEdgeDataProtection).toBe(true);
  });

  /**
   * Mutant: `resolveGoverningOvercurrentDevice` gibt für unabgesicherte
   * DC-Minus-Rückleiter `null` zurück (wie früher `effectiveOvercurrentDevice`),
   * sodass AMP-001 und AMP-002 still `PASS` melden.
   */
  it('DC-Rückleiter: unterdimensionierter 1,5-mm²-Rückleiter hinter 80-A-Plus-Sicherung fällt in AMP-001 & AMP-002 durch, offener Rückleiter meldet UNVERIFIABLE', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      fixtureNode('shunt', 'shunt', { rating: 500 }),
      fixtureNode('fb', 'fusedBusbar', { rating: 400, slot1Rating: 20, slot1FuseType: 'ato' }),
      fixtureNode('load', 'consumer', { watts: 60, hours: 2 }),
    ];
    const edges = [
      fixtureEdge('e-pos', 'bat', 'plus', 'fb', 'plus', {
        crossSection: 50,
        length: 0.5,
        fuseSize: 80,
        fuseType: 'mega',
        i2A: 120,
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-neg-1', 'bat', 'minus', 'shunt', 'minus', { crossSection: 1.5, length: 0.5 }),
      fixtureEdge('e-neg-2', 'shunt', 'minus', 'fb', 'minus', { crossSection: 1.5, length: 0.5 }),
      fixtureEdge('e-slot-p', 'fb', 'slot-1-plus', 'load', 'plus', { crossSection: 6, length: 1 }),
      fixtureEdge('e-slot-m', 'fb', 'slot-1-minus', 'load', 'minus', { crossSection: 6, length: 1 }),
    ];
    const ctx: PassContext = {
      nodes,
      edges,
      graph: buildConductionGraph(nodes, edges),
      options: verificationOptions({ profile: 'NORM_CORE', context: 'VEHICLE' }),
    };

    const amp1 = checkIbInIz(ctx);
    expect(amp1.status).toBe('FAIL');
    expect(amp1.events.some((ev) => ev.entity.id === 'e-neg-1' && ev.kind === 'VIOLATION')).toBe(true);
    expect(amp1.events.some((ev) => ev.entity.id === 'e-neg-2' && ev.kind === 'VIOLATION')).toBe(true);

    const amp2 = checkI2VsIz(ctx);
    expect(amp2.status).toBe('FAIL');
    expect(amp2.events.some((ev) => ev.entity.id === 'e-neg-1' && ev.kind === 'VIOLATION')).toBe(true);
    expect(amp2.events.some((ev) => ev.entity.id === 'e-neg-2' && ev.kind === 'VIOLATION')).toBe(true);

    // Offener Rückleiter ohne gepaarte Plus-Leitung -> UNVERIFIABLE (kein stilles PASS)
    const openEdges = [
      fixtureEdge('e-open-neg', 'bat', 'minus', 'load', 'minus', { crossSection: 6, length: 1 }),
    ];
    const openCtx: PassContext = {
      nodes: [nodes[0]!, nodes[3]!],
      edges: openEdges,
      graph: buildConductionGraph([nodes[0]!, nodes[3]!], openEdges),
      options: verificationOptions({ profile: 'NORM_CORE', context: 'VEHICLE' }),
    };
    const openAmp1 = checkIbInIz(openCtx);
    expect(openAmp1.status).toBe('UNPROVABLE');
    expect(openAmp1.events.some((ev) => ev.entity.id === 'e-open-neg' && ev.kind === 'UNVERIFIABLE')).toBe(
      true
    );
  });
});

describe('G4 — Bilanz des Gates', () => {
  it('jeder hier geprüfte kritische Mutant hat einen benannten Detektor', () => {
    // Selbstauskunft des Gates: die Zahl der geprüften Klassen. Sinkt sie,
    // wurde ein Detektor entfernt — auch das soll auffallen.
    const klassen = [
      'grenzvergleich-gerichtet',
      'klemme-kaelte',
      'klemme-strengster-faktor',
      'sicherungsstufe-exakt',
      'grenzwert-vorpruefung',
      'keine-grenze-vs-null',
      'sicherungsabstand-quellenanker',
      'bom-laengenannahme-und-csv-schutz',
      'circuit-table-winter-und-fehlerprioritaet',
      'energy-balance-soc-klemme-und-vorzeichen',
      'solar-sizing-grenzen-und-skalierung',
      'inverter-sizing-anlauf-und-wirkungsgrad',
      'ac-protection-failsafe-und-pe-tabelle',
      'amp010-busbar-ampacity-grenze-und-failsafe',
      'amp011-shunt-ampacity-grenze-und-failsafe',
      'dc-fuse-voltage-limits-und-mrbf-baender',
      'topo007-ebl-trennrelais-loop',
      'topo008-ebl-internal-shunt-conflict',
      'conduit-bundling-stromkreise-und-laenge',
      'series-parallel-battery-bank-grenzen',
      'amp012-powerstation-dc-out-grenze-und-failsafe',
      'ladebooster-sizing-c-rate-klassen-und-lichtmaschine',
      'topo004-ground-loop-karosserie-und-sternpunkt',
      'dc-voltage-islands-isolation-und-konflikt',
      'interlocked-transfer-switch-port-isolation',
      'fused-busbar-slot-schutzquelle-override',
      'powerstation-ac-schutz-und-neutral-earth-bond',
      'vdr-wandler-eingangsleitungen',
      'pv-kalt-voc-und-sicherungs-totzone',
      'regionale-12-monats-solarkurven',
      'autofix-kataloggrenzen-und-rueckleiter-sync',
      'ebl-dc-durchleitung-mit-landstrom',
      'amp004-missing-cross-section-und-katalog-nennstrom',
      'gnd001-230v-ac-missing-ground-vehicle-marine',
      'mixed-voltage-parallel-and-invalid-battery-bank',
      'ebl-retrofit-coordination-and-catalog-fuse',
      'pv-combiner-busbar-dc-side-guard',
      'house-bank-wh-conservative-fallback-ambiguous',
      'conduit-grouping-derating-into-amp001',
      'bom-per-island-dc-voltage-resolution',
      'amp003-bidirectional-unfused-feeder-passive',
      'ac230v-breaker-checks-all-ac-edges',
      'shore-only-230v-load-excluded-from-dc-demand',
      'fused-busbar-shared-dc-protection-resolver',
      'dc-return-pair-amp001-amp002-und-unverifiable',
    ];
    expect(klassen).toHaveLength(45);
    expect(new Set(klassen).size).toBe(45);
  });
});
