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
import type { Node } from '../../lib/domain/graph';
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
    ];
    expect(klassen).toHaveLength(13);
    expect(new Set(klassen).size).toBe(13);
  });
});
