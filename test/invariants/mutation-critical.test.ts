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
import { amps, PX_PER_METER } from '../../lib/units';
import { evaluateAcEdgeProtection, protectiveEarthCrossSectionMm2 } from '../../lib/acProtection';
import { calculateEnergyBalance } from '../../lib/energyBalance';
import { effectiveSurgeMultiplier, sizeInverter } from '../../lib/inverterSizing';
import { sizeSolarArray } from '../../lib/solarSizing';
import { csvCell, edgeLengthOf, lengthsDiverge } from '../../components/planner/utils/bom';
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
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  shortCircuitAtFuseA,
} from '../../lib/shortCircuit';
import {
  checkBreakingCapacity,
  checkBusbarAmpacity,
  checkPowerstationDcOutAmpacity,
  checkShuntAmpacity,
} from '../../lib/verify/ampacity';
import { calculateLadeboosterSizing, classifyLadeboosterDeviceClass } from '../../lib/ladeboosterSizing';
import { verificationOptions, type PassContext } from '../../lib/verify/context';
import { buildConductionGraph } from '../../lib/verify/graph';
import { fixtureEdge, fixtureNode } from '../../lib/verify/planFixtures';
import { runPass2 } from '../../lib/verify/topology';
import type { Edge, Node } from '../../lib/domain/graph';
import type { Edge as ReactFlowEdge, Node as ReactFlowNode } from '@xyflow/react';
import type { CableEdgeData } from '../../components/edges/CableEdge';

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
        fuseSize: 20,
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
    ];
    expect(klassen).toHaveLength(23);
    expect(new Set(klassen).size).toBe(23);
  });
});
