import { describe, it, expect } from 'vitest';
import {
  BATTERY_RI_MILLIOHM_AT_100AH,
  FUSE_BREAKING_CAPACITY_A,
  FUSE_SPECS,
  bankEquivalentRiMilliOhm,
  bankShortCircuitCurrentA,
  batteryShortCircuitCurrentA,
  breakingCapacityAOf,
  cableLoopResistanceOhm,
  internalResistanceMilliOhmOf,
  isFuseType,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  maxCurrentAOfFuseType,
  maxVoltageVOfFuseType,
  shortCircuitAtFuseA,
  shortCircuitWithUpstreamLoopA,
  singleConductorResistanceOhm,
} from './shortCircuit';
import { VDE_SOLAR_VMP_VOLTAGE } from './vde-standards';
import type { Node } from './domain/graph';

const battery = (id: string, data: Record<string, unknown>): Node => ({
  id,
  type: 'battery',
  position: { x: 0, y: 0 },
  data,
});

describe('DOM-002 — Batterie-Innenwiderstand (Faustformel/Datenblatt)', () => {
  it('expliziter Datenblatt-Ri schlägt die Chemie-Schätzung', () => {
    expect(
      internalResistanceMilliOhmOf(
        battery('b', { capacity: 200, chemistry: 'LiFePO4', internalResistance: 2 })
      )
    ).toBe(2);
  });

  it('Faustformel: LiFePO4 100 Ah ≈ 3 mΩ (Faustregel 3 mΩ je 100 Ah)', () => {
    expect(internalResistanceMilliOhmOf(battery('b', { capacity: 100, chemistry: 'LiFePO4' }))).toBe(
      BATTERY_RI_MILLIOHM_AT_100AH['LiFePO4']
    );
  });

  it('Faustformel skaliert antiproportional zur Kapazität (200 Ah → halber Ri)', () => {
    expect(internalResistanceMilliOhmOf(battery('b', { capacity: 200, chemistry: 'LiFePO4' }))).toBeCloseTo(
      1.5,
      10
    );
    expect(internalResistanceMilliOhmOf(battery('b', { capacity: 50, chemistry: 'AGM' }))).toBeCloseTo(
      10,
      10
    );
  });

  it('Chemie-Tabelle: Gel eigener Wert, Unbekanntes fällt auf LiFePO4 zurück', () => {
    expect(internalResistanceMilliOhmOf(battery('b', { capacity: 100, chemistry: 'Gel' }))).toBe(
      BATTERY_RI_MILLIOHM_AT_100AH['Gel']
    );
    // Konservativ: unbekannte Chemie → LiFePO4-Anker (kleinstes Ri → größtes Ik)
    expect(internalResistanceMilliOhmOf(battery('b', { capacity: 100, chemistry: 'NasBatterie' }))).toBe(
      BATTERY_RI_MILLIOHM_AT_100AH['LiFePO4']
    );
  });

  it('ohne Kapazität ehrlich nicht schätzbar → null statt Default-Raten', () => {
    expect(internalResistanceMilliOhmOf(battery('b', { chemistry: 'LiFePO4' }))).toBeNull();
  });
});

describe('DOM-002 — Kurzschlussstrom Ik', () => {
  it('Eine 100-Ah-LiFePO4 (≈ 3 mΩ) liefert am Pol ≈ 4,27 kA bei 12,8 V', () => {
    // 12,8 V / 0,003 Ω = 4266,67 A — Größenordnung des ABYC-5000-A-Regimes
    expect(batteryShortCircuitCurrentA(battery('b', { capacity: 100, chemistry: 'LiFePO4' }))).toBeCloseTo(
      4266.67,
      2
    );
  });

  it('Parallelschaltung addiert Ströme (Bank-Äquivalent-Ri halbiert sich bei 2 Blöcken, 1S2P)', () => {
    const bank = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'house',
        bankTopology: 'parallel',
      }),
      battery('b2', {
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'house',
        bankTopology: 'parallel',
      }),
    ];
    expect(bankEquivalentRiMilliOhm(bank)).toBeCloseTo(1.5, 10);
    expect(bankShortCircuitCurrentA(bank)).toBeCloseTo(8533.33, 1);
  });

  it('2S1P-Serienbank (2×12,8 V 100 Ah, 4 mΩ/Block): Ri = 8 mΩ, Ik = 3200 A und 3006 A an der Sicherung', () => {
    const bank = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'house-24v',
        bankTopology: 'series',
      }),
      battery('b2', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'house-24v',
        bankTopology: 'series',
      }),
    ];
    expect(bankEquivalentRiMilliOhm(bank)).toBeCloseTo(8, 10);
    expect(bankShortCircuitCurrentA(bank, 25.6)).toBeCloseTo(3200, 6);
    // 0,15 m @ 10 mm²: R_loop = 2*0,15/(58*10) ≈ 0,0005172 Ω → 25,6 / 0,0085172 ≈ 3005,7 A
    expect(shortCircuitAtFuseA(bank, 0.15, 10, 25.6)).toBeCloseTo(3005.67, 0);
  });

  it('2S2P-Reihe-Parallel-Bank (4×12,8 V 100 Ah, 4 mΩ/Block): Ri = 4 mΩ, Ik = 6400 A', () => {
    const shared = {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      internalResistance: 4,
      bankId: 'house-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const bank = [battery('b1', shared), battery('b2', shared), battery('b3', shared), battery('b4', shared)];
    expect(bankEquivalentRiMilliOhm(bank)).toBeCloseTo(4, 10);
    expect(bankShortCircuitCurrentA(bank, 25.6)).toBeCloseTo(6400, 6);
  });

  it('4S1P-Serienbank (4×12,8 V 100 Ah, 4 mΩ/Block): Ri = 16 mΩ, Ik = 3200 A @ 51,2 V', () => {
    const shared = {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      internalResistance: 4,
      bankId: 'house-48v',
      bankTopology: 'series',
    };
    const bank = [battery('b1', shared), battery('b2', shared), battery('b3', shared), battery('b4', shared)];
    expect(bankEquivalentRiMilliOhm(bank)).toBeCloseTo(16, 10);
    expect(bankShortCircuitCurrentA(bank, 51.2)).toBeCloseTo(3200, 6);
  });

  it('undeklarierte Mehrbatterie-Hausbank (unassigned) liefert null statt still parallel zu rechnen', () => {
    const undeclared = [
      battery('b1', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, internalResistance: 4 }),
      battery('b2', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, internalResistance: 4 }),
    ];
    expect(bankEquivalentRiMilliOhm(undeclared)).toBeNull();
    expect(bankShortCircuitCurrentA(undeclared)).toBeNull();
    expect(shortCircuitAtFuseA(undeclared, 0.15, 16)).toBeNull();

    // Auch bei series-parallel ohne Strangzahlen (wird in deriveBatteryBanks zu unassigned):
    const missingCounts = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'broken',
        bankTopology: 'series-parallel',
      }),
      battery('b2', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'broken',
        bankTopology: 'series-parallel',
      }),
    ];
    expect(bankEquivalentRiMilliOhm(missingCounts)).toBeNull();
    expect(bankShortCircuitCurrentA(missingCounts)).toBeNull();
  });

  it('fehlender Innenwiderstand an einem Block einer Mehrbatterie-Bank liefert null (Regel M)', () => {
    const bank = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'house-24v',
        bankTopology: 'series',
      }),
      battery('b2', {
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'house-24v',
        bankTopology: 'series',
      }),
    ];
    expect(bankEquivalentRiMilliOhm(bank)).toBeNull();
    expect(bankShortCircuitCurrentA(bank, 25.6)).toBeNull();
  });

  it('uneinheitlicher Block-Ri in einer series-parallel-Bank liefert null (Regel M)', () => {
    const base = {
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      bankId: 'house-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const bank = [
      battery('b1', { ...base, capacity: 100, internalResistance: 4 }),
      battery('b2', { ...base, capacity: 100, internalResistance: 4 }),
      battery('b3', { ...base, capacity: 200, internalResistance: 2 }),
      battery('b4', { ...base, capacity: 200, internalResistance: 2 }),
    ];
    expect(bankEquivalentRiMilliOhm(bank)).toBeNull();
    expect(bankShortCircuitCurrentA(bank, 25.6)).toBeNull();
  });

  it('Starterbatterien (Rolle/Label) fließen in den Bank-Ik nicht ein', () => {
    const bank = [
      battery('b1', { capacity: 100, chemistry: 'LiFePO4' }),
      battery('b2', { role: 'starter', label: 'Starterbatterie', capacity: 90, chemistry: 'AGM' }),
    ];
    expect(bankShortCircuitCurrentA(bank)).toBeCloseTo(4266.67, 2);
  });

  it('gemischtspannige Hausbank ist unabhängig von der Knotenreihenfolge nicht bewertbar', () => {
    const twelveEight = battery('b12', {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
    });
    const twelve = battery('b12v', { capacity: 100, chemistry: 'AGM', nominalVoltage: 12 });

    expect(bankShortCircuitCurrentA([twelveEight, twelve])).toBeNull();
    expect(bankShortCircuitCurrentA([twelve, twelveEight])).toBeNull();
    expect(shortCircuitAtFuseA([twelveEight, twelve], 0, 16)).toBeNull();
    expect(shortCircuitAtFuseA([twelve, twelveEight], 0, 16)).toBeNull();
  });

  it('Bank ohne schätzbaren Block → null (ehrliche Leere statt Zahl)', () => {
    expect(bankShortCircuitCurrentA([battery('b1', { etiquettes: true })])).toBeNull();
  });

  it('Chemie-Referenzspannung ohne nominalVoltage: AGM/Gel/Blei rechnen mit 12,0 V statt 12,8 V', () => {
    // 80 Ah AGM ohne nominalVoltage: Ri = 5 * (100/80) = 6,25 mΩ → Ik = 12,0 / 0,00625 = 1920 A (nicht 2048 A)
    const agm80 = battery('agm-80', { capacity: 80, chemistry: 'AGM' });
    expect(internalResistanceMilliOhmOf(agm80)).toBeCloseTo(6.25, 10);
    expect(batteryShortCircuitCurrentA(agm80)).toBeCloseTo(1920, 6);
    expect(bankShortCircuitCurrentA([agm80])).toBeCloseTo(1920, 6);

    // 100 Ah Gel / Blei ohne nominalVoltage: Ri = 6 mΩ → Ik = 12,0 / 0,006 = 2000 A
    const gel100 = battery('gel-100', { capacity: 100, chemistry: 'Gel' });
    const blei100 = battery('blei-100', { capacity: 100, chemistry: 'Blei' });
    const bleiAlias = battery('blei-alias', { capacity: 100, chemistry: 'lead-acid' });
    expect(batteryShortCircuitCurrentA(gel100)).toBeCloseTo(2000, 6);
    expect(batteryShortCircuitCurrentA(blei100)).toBeCloseTo(2000, 6);
    expect(batteryShortCircuitCurrentA(bleiAlias)).toBeCloseTo(2000, 6);
  });

  it('Parallele AGM-Bank mit gemischter nominalVoltage-Deklaration (12 V + weggelassen) bleibt bewertbar', () => {
    const agmExplicit = battery('agm-1', {
      capacity: 80,
      chemistry: 'AGM',
      nominalVoltage: 12,
      bankId: 'house-agm',
      bankTopology: 'parallel',
    });
    const agmOmitted = battery('agm-2', {
      capacity: 80,
      chemistry: 'AGM',
      bankId: 'house-agm',
      bankTopology: 'parallel',
    });

    // Zwei parallele 80-Ah-AGM-Blöcke: Ri_bank = 6,25 / 2 = 3,125 mΩ → Ik = 12,0 / 0,003125 = 3840 A
    expect(bankShortCircuitCurrentA([agmExplicit, agmOmitted])).toBeCloseTo(3840, 6);
    expect(bankShortCircuitCurrentA([agmOmitted, agmExplicit])).toBeCloseTo(3840, 6);
    const ikAtFuseForward = shortCircuitAtFuseA([agmExplicit, agmOmitted], 0.3, 35);
    const ikAtFuseReverse = shortCircuitAtFuseA([agmOmitted, agmExplicit], 0.3, 35);
    expect(ikAtFuseForward).not.toBeNull();
    expect(ikAtFuseReverse).not.toBeNull();
    expect(ikAtFuseForward!).toBeCloseTo(ikAtFuseReverse!, 6);
    expect(ikAtFuseForward!).toBeLessThan(3840);
  });

  it('Unbekannte oder fehlende Chemie nutzt weiter 12,8 V; gemischte LiFePO4+AGM-Bank bleibt null (Regel M)', () => {
    // Unbekannte/fehlende Chemie: Ri = 3 mΩ (LiFePO4-Anker), U = 12,8 V → Ik = 12,8 / 0,003 ≈ 4266,67 A
    const unknownChem = battery('unk', { capacity: 100, chemistry: 'NasBatterie' });
    const missingChem = battery('none', { capacity: 100 });
    expect(batteryShortCircuitCurrentA(unknownChem)).toBeCloseTo(4266.67, 2);
    expect(batteryShortCircuitCurrentA(missingChem)).toBeCloseTo(4266.67, 2);

    // Parallele Bank aus LiFePO4 (12,8 V) und AGM (12,0 V, auch ohne nominalVoltage) → null
    const lfp = battery('lfp', {
      capacity: 100,
      chemistry: 'LiFePO4',
      bankId: 'mixed',
      bankTopology: 'parallel',
    });
    const agm = battery('agm', {
      capacity: 100,
      chemistry: 'AGM',
      bankId: 'mixed',
      bankTopology: 'parallel',
    });
    expect(bankShortCircuitCurrentA([lfp, agm])).toBeNull();
    expect(bankShortCircuitCurrentA([agm, lfp])).toBeNull();
    expect(shortCircuitAtFuseA([lfp, agm], 0.2, 35)).toBeNull();
    expect(shortCircuitAtFuseA([agm, lfp], 0.2, 35)).toBeNull();
  });
});

describe('DOM-002 — Kabeldämpfung bis zur Sicherung', () => {
  it('Kupfer-Loop: 0,5 m Hin+Rück auf 50 mm² dämpft den Ik spürbar', () => {
    // R_loop = 2 × 0,5 / (58 × 50) = 0,000345 Ω
    expect(cableLoopResistanceOhm(0.5, 50)).toBeCloseTo(0.000345, 6);
    const bank = [battery('b1', { capacity: 100, chemistry: 'LiFePO4' })];
    const ik = shortCircuitAtFuseA(bank, 0.5, 50, 12.8)!;
    // R_ges = 0,003 + 0,000345 = 0,003345 Ω → 12,8 / 0,003345 = 3826,9 A
    // 12,8 / 0,003345 = 3826,8 A
    expect(ik).toBeCloseTo(3826.8, 0);
    expect(ik).toBeLessThan(bankShortCircuitCurrentA(bank)!);
  });

  it('fehlender oder ungültiger Querschnitt nutzt konservativ I_k(0 m) ohne 16-mm²-Fallback (Regel M)', () => {
    const bank100 = [battery('b1', { capacity: 100, chemistry: 'LiFePO4' })];
    const bank100TerminalIk = bankShortCircuitCurrentA(bank100)!;
    expect(shortCircuitAtFuseA(bank100, undefined, undefined, 12.8)).toBe(bank100TerminalIk);
    expect(shortCircuitAtFuseA(bank100, 0, undefined, 12.8)).toBe(bank100TerminalIk);
    expect(shortCircuitAtFuseA(bank100, 2.5, undefined, 12.8)).toBe(bank100TerminalIk);
    expect(shortCircuitAtFuseA(bank100, 2.5, 0, 12.8)).toBe(bank100TerminalIk);
    expect(shortCircuitAtFuseA(bank100, 2.5, -6, 12.8)).toBe(bank100TerminalIk);
    expect(shortCircuitAtFuseA(bank100, 2.5, Number.NaN, 12.8)).toBe(bank100TerminalIk);

    // Reproduktionsfall: 200 Ah LiFePO4 bei 2,5 m ohne Querschnitt → 8533,33 A statt 1858,32 A (16 mm²)
    const bank200 = [battery('b200', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 })];
    const ikMissingCs = shortCircuitAtFuseA(bank200, 2.5, undefined, 12.8)!;
    expect(ikMissingCs).toBeCloseTo(8533.33, 2);
    expect(ikMissingCs).toBe(bankShortCircuitCurrentA(bank200));
  });
});

describe('DOM-002 — Abschaltvermögen der Sicherung', () => {
  it('explizites Datenblatt-Abschaltvermögen schlägt die Bauform-Tabelle', () => {
    expect(breakingCapacityAOf('ato', 3000)).toBe(3000);
  });

  it('Bauform-Tabelle spiegelt die Hersteller-Datenblattanker (VERIFIED)', () => {
    expect(breakingCapacityAOf('classT', undefined)).toBe(FUSE_BREAKING_CAPACITY_A.classT);
    // Littelfuse-Blatt: ATO 1 kA, MEGA/MIDI 2 kA @32 VDC
    expect(FUSE_BREAKING_CAPACITY_A.ato).toBe(1000);
    expect(FUSE_BREAKING_CAPACITY_A.mega).toBe(2000);
    expect(FUSE_BREAKING_CAPACITY_A.midi).toBe(2000);
    // Blue-Sea-Quick-Guide: ANL 6 kA @32 VDC, Class T 20 kA
    expect(FUSE_BREAKING_CAPACITY_A.anl).toBe(6000);
    expect(FUSE_BREAKING_CAPACITY_A.classT).toBe(20000);
  });

  it('MRBF ist spannungsabhängig (Blue-Sea-Datenblatt 10/5/2 kA je Korridor)', () => {
    expect(breakingCapacityAOf('mrbf', undefined, 12.8)).toBe(10000); // 12-V-System
    expect(breakingCapacityAOf('mrbf', undefined, 25.6)).toBe(5000); // 24-V-System
    expect(breakingCapacityAOf('mrbf', undefined, 51.2)).toBe(2000); // 48-V-System
    expect(breakingCapacityAOf('mrbf', undefined, 65)).toBeNull(); // jenseits der Bauform
    // Default ohne Systemspannung: konservativ der 12-V-Tabellenwert
    expect(breakingCapacityAOf('mrbf', undefined)).toBe(FUSE_BREAKING_CAPACITY_A.mrbf);
  });

  it('unbekannte Bauform → nicht bewertbar (null)', () => {
    expect(breakingCapacityAOf('klingeldraht', undefined)).toBeNull();
    expect(breakingCapacityAOf(undefined, undefined)).toBeNull();
  });

  it('isFuseType trennt Bauform-Strings von Freitext', () => {
    expect(isFuseType('mrbf')).toBe(true);
    expect(isFuseType('ATO')).toBe(false);
  });

  it('32-V-Bauformen (ATO/MIDI/MEGA/ANL) liefern bei 51,2 V ehrlich null und bleiben bei 12,8 V / 25,6 V unverändert', () => {
    for (const ft of ['ato', 'midi', 'mega', 'anl'] as const) {
      expect(maxVoltageVOfFuseType(ft)).toBe(32);
      expect(isFuseTypeRatedForVoltage(ft, 12.8)).toBe(true);
      expect(isFuseTypeRatedForVoltage(ft, 25.6)).toBe(true);
      expect(isFuseTypeRatedForVoltage(ft, 32)).toBe(true);
      expect(isFuseTypeRatedForVoltage(ft, 51.2)).toBe(false);
      expect(breakingCapacityAOf(ft, undefined, 12.8)).toBe(FUSE_BREAKING_CAPACITY_A[ft]);
      expect(breakingCapacityAOf(ft, undefined, 25.6)).toBe(FUSE_BREAKING_CAPACITY_A[ft]);
      expect(breakingCapacityAOf(ft, undefined, 51.2)).toBeNull();
    }
  });

  it('48-V-fähige Bauformen (MRBF bis 58 V, Class T bis 160 V) und Hilfsfunktionen verhalten sich katalogkonform', () => {
    expect(FUSE_SPECS.mrbf.maxVoltageV).toBe(58);
    expect(FUSE_SPECS.classT.maxVoltageV).toBe(160);
    expect(maxVoltageVOfFuseType('mrbf')).toBe(58);
    expect(maxVoltageVOfFuseType('classT')).toBe(160);
    expect(maxVoltageVOfFuseType('unknown')).toBeNull();

    expect(isFuseTypeRatedForVoltage('mrbf', 51.2)).toBe(true);
    expect(isFuseTypeRatedForVoltage('mrbf', 60)).toBe(false);
    expect(isFuseTypeRatedForVoltage('classT', 51.2)).toBe(true);
    expect(isFuseTypeRatedForVoltage('classT', 165)).toBe(false);
    expect(isFuseTypeRatedForVoltage('unknown', 12.8)).toBe(false);
    expect(isFuseTypeRatedForVoltage('mrbf', 0)).toBe(false);

    expect(breakingCapacityAOf('mrbf', undefined, 51.2)).toBe(2000);
    expect(breakingCapacityAOf('mrbf', undefined, 60)).toBeNull();
    expect(breakingCapacityAOf('classT', undefined, 51.2)).toBe(20000);
    expect(breakingCapacityAOf('classT', undefined, 165)).toBeNull();
    // Expliziter Datenblattwert überschreibt die Tabelle auch bei 51,2 V
    expect(breakingCapacityAOf('mega', 5000, 51.2)).toBe(5000);
  });

  it('Katalog-Nennstromgrenzen (minCurrentA/maxCurrentA) lehnen nicht existierende Bauform-Nennströme ab', () => {
    // Jede Bauform trägt gültige, geordnete Katalog-Stromgrenzen
    for (const ft of ['ato', 'midi', 'mega', 'anl', 'mrbf', 'classT'] as const) {
      expect(FUSE_SPECS[ft].minCurrentA).toBeGreaterThan(0);
      expect(FUSE_SPECS[ft].maxCurrentA).toBeGreaterThanOrEqual(FUSE_SPECS[ft].minCurrentA);
      expect(isFuseTypeRatedForCurrent(ft, FUSE_SPECS[ft].minCurrentA)).toBe(true);
      expect(isFuseTypeRatedForCurrent(ft, FUSE_SPECS[ft].maxCurrentA)).toBe(true);
      expect(isFuseTypeRatedForCurrent(ft, FUSE_SPECS[ft].maxCurrentA + 1)).toBe(false);
    }

    // Reale Fehlstempel, die früher vergeben wurden, werden strikt abgelehnt
    expect(isFuseTypeRatedForCurrent('anl', 5)).toBe(false);
    expect(isFuseTypeRatedForCurrent('anl', 10)).toBe(false);
    expect(isFuseTypeRatedForCurrent('anl', 35)).toBe(true);
    expect(isFuseTypeRatedForCurrent('mrbf', 15)).toBe(false);
    expect(isFuseTypeRatedForCurrent('mrbf', 30)).toBe(true);
    expect(isFuseTypeRatedForCurrent('mega', 25)).toBe(false);
    expect(isFuseTypeRatedForCurrent('mega', 40)).toBe(true);
    expect(isFuseTypeRatedForCurrent('midi', 20)).toBe(false);
    expect(isFuseTypeRatedForCurrent('midi', 30)).toBe(true);
    expect(isFuseTypeRatedForCurrent('ato', 40)).toBe(true);
    expect(isFuseTypeRatedForCurrent('ato', 50)).toBe(false);
    expect(isFuseTypeRatedForCurrent('classT', 15)).toBe(false);
    expect(isFuseTypeRatedForCurrent('classT', 100)).toBe(true);

    // Ungültige Eingaben
    expect(isFuseTypeRatedForCurrent('unknown', 30)).toBe(false);
    expect(isFuseTypeRatedForCurrent('ato', 0)).toBe(false);
    expect(isFuseTypeRatedForCurrent('ato', Number.NaN)).toBe(false);
  });
});

describe('DOM-002 — Regelanker begründet die Bauformwahl', () => {
  it('Class-T-Deckel (20 kA) liegt klarr über dem Ik typischer Camper-Bänke', () => {
    // 2 × 100 Ah LiFePO4 ≈ 8,5 kA am Pol — doppelt so starke Bank (4 × 200 Ah
    // ≈ 34 kA) läge über der Tabelle und ist bewusst Modellgrenze.
    const bank = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'house',
        bankTopology: 'parallel',
      }),
      battery('b2', {
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'house',
        bankTopology: 'parallel',
      }),
    ];
    expect(bankShortCircuitCurrentA(bank)!).toBeLessThan(FUSE_BREAKING_CAPACITY_A.classT);
    // … aber über dem ATO-Deckel → genau der Fall, den der Warncheck anzeigt.
    expect(bankShortCircuitCurrentA(bank)!).toBeGreaterThan(FUSE_BREAKING_CAPACITY_A.ato);
    // MRBF (10 kA @12 V) trägt die typische Zweiblock-Bank noch — erst
    // ab ~2,5 kA-Ik ist Class T der letzte Bauform-Punkt.
    expect(bankShortCircuitCurrentA(bank)!).toBeLessThan(FUSE_BREAKING_CAPACITY_A.mrbf);
  });

  it('Solar-Teilmenge dieses Tests: Vmp-Anker bleibt 18 V (ELE-007-Pin)', () => {
    expect(VDE_SOLAR_VMP_VOLTAGE).toBe(18);
  });
});

describe('Spannungsskalierung des Batterie-Innenwiderstands (24 V / 48 V)', () => {
  it('skaliert die Faustformel proportional zu nominalVoltage / chemistryReferenceVoltage', () => {
    // LiFePO4 (Ref 12,8 V, 3 mΩ @ 100 Ah): 12,8 V → 3 mΩ, 25,6 V → 6 mΩ, 51,2 V → 12 mΩ
    expect(
      internalResistanceMilliOhmOf(
        battery('lfp12', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 })
      )
    ).toBeCloseTo(3, 10);
    expect(
      internalResistanceMilliOhmOf(
        battery('lfp24', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 25.6 })
      )
    ).toBeCloseTo(6, 10);
    expect(
      internalResistanceMilliOhmOf(
        battery('lfp48', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 })
      )
    ).toBeCloseTo(12, 10);

    // AGM (Ref 12,0 V, 5 mΩ @ 100 Ah): 24 V → 10 mΩ, 48 V → 20 mΩ
    expect(
      internalResistanceMilliOhmOf(battery('agm24', { capacity: 100, chemistry: 'AGM', nominalVoltage: 24 }))
    ).toBeCloseTo(10, 10);
    expect(
      internalResistanceMilliOhmOf(battery('agm48', { capacity: 100, chemistry: 'AGM', nominalVoltage: 48 }))
    ).toBeCloseTo(20, 10);

    // Gel / Blei (Ref 12,0 V, 6 mΩ @ 100 Ah): 24 V → 12 mΩ, 48 V → 24 mΩ
    expect(
      internalResistanceMilliOhmOf(battery('gel24', { capacity: 100, chemistry: 'Gel', nominalVoltage: 24 }))
    ).toBeCloseTo(12, 10);
    expect(
      internalResistanceMilliOhmOf(
        battery('blei48', { capacity: 100, chemistry: 'Blei', nominalVoltage: 48 })
      )
    ).toBeCloseTo(24, 10);

    // Expliziter Datenblattwert schlägt auch bei 48 V die skalierte Faustformel
    expect(
      internalResistanceMilliOhmOf(
        battery('lfp48-explicit', {
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 51.2,
          internalResistance: 9.5,
        })
      )
    ).toBe(9.5);
  });

  it('nativer 51,2-V-100-Ah-LiFePO4-Block entspricht physikalisch 4× 12,8 V 100 Ah in Reihe', () => {
    const native48 = battery('renogy-48', {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 51.2,
    });
    const series4x12 = [1, 2, 3, 4].map((i) =>
      battery(`s-${i}`, {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'bank-4s',
        bankTopology: 'series',
      })
    );

    expect(internalResistanceMilliOhmOf(native48)).toBeCloseTo(12, 10);
    expect(bankEquivalentRiMilliOhm(series4x12)).toBeCloseTo(12, 10);
    expect(batteryShortCircuitCurrentA(native48)).toBeCloseTo(4266.67, 1);
    expect(bankShortCircuitCurrentA(series4x12)).toBeCloseTo(4266.67, 1);
  });

  it('2× parallele 51,2-V-100-Ah-LiFePO4-Blöcke: Ri = 6 mΩ, Ik = 8533,3 A (< 20 kA Class T)', () => {
    const parallel48 = [
      battery('b1', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        bankId: 'house-48v',
        bankTopology: 'parallel',
      }),
      battery('b2', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        bankId: 'house-48v',
        bankTopology: 'parallel',
      }),
    ];
    expect(bankEquivalentRiMilliOhm(parallel48)).toBeCloseTo(6, 10);
    const ik = bankShortCircuitCurrentA(parallel48);
    expect(ik).toBeCloseTo(8533.33, 1);
    expect(ik!).toBeLessThan(breakingCapacityAOf('classT', undefined, 51.2)!);
  });
});

describe('bank-scoped short-circuit helpers (starter & house bankId)', () => {
  it('wertet Starter- und Aufbaubank in einem Dual-Voltage-Plan unabhängig über bankId aus', () => {
    const starter = battery('starter', {
      role: 'starter',
      capacity: 80,
      chemistry: 'AGM',
      nominalVoltage: 12,
    });
    const house = battery('house', {
      role: 'house',
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 51.2,
    });
    const nodes = [starter, house];

    // Starterbank: 80 Ah AGM @ 12 V → Ri = 5 × (100/80) = 6,25 mΩ → Ik = 12 / 0,00625 = 1920 A
    expect(bankEquivalentRiMilliOhm(nodes, undefined, 'bank:starter')).toBeCloseTo(6.25, 6);
    expect(bankShortCircuitCurrentA(nodes, 12, undefined, 'bank:starter')).toBeCloseTo(1920, 4);
    expect(shortCircuitAtFuseA(nodes, 0, 16, 12, undefined, 'bank:starter')).toBeCloseTo(1920, 4);
    expect(shortCircuitAtFuseA(nodes, 0.3, 1.5, 12, undefined, 'bank:starter')!).toBeLessThan(1000);

    // Aufbaubank: 100 Ah LiFePO4 @ 51,2 V → Ri = 3 × (51,2/12,8) = 12 mΩ → Ik = 51,2 / 0,012 ≈ 4266,67 A
    expect(bankEquivalentRiMilliOhm(nodes, undefined, 'bank:house')).toBeCloseTo(12, 6);
    expect(bankShortCircuitCurrentA(nodes, 51.2, undefined, 'bank:house')).toBeCloseTo(4266.67, 1);
    // Ohne bankId bleibt die bestehende Hausbank-Semantik unverändert
    expect(bankShortCircuitCurrentA(nodes, 51.2)).toBeCloseTo(4266.67, 1);
  });

  it('liefert null für unbekannte oder unassigned bankId', () => {
    const b1 = battery('b1', { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 });
    const b2 = battery('b2', { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 });
    const nodes = [b1, b2];

    expect(bankEquivalentRiMilliOhm(nodes, undefined, 'bank:missing')).toBeNull();
    expect(bankShortCircuitCurrentA(nodes, 12.8, undefined, 'bank:missing')).toBeNull();
    expect(shortCircuitAtFuseA(nodes, 0, 16, 12.8, undefined, 'bank:missing')).toBeNull();

    // Beide Aufbaubatterien ohne gemeinsame bankId sind unassigned → null
    expect(bankEquivalentRiMilliOhm(nodes, undefined, 'bank:b1')).toBeNull();
    expect(bankShortCircuitCurrentA(nodes, 12.8, undefined, 'bank:b1')).toBeNull();
    expect(shortCircuitAtFuseA(nodes, 0, 16, 12.8, undefined, 'bank:b1')).toBeNull();
  });
});

describe('FUSE_SPECS — Nennstrom-Obergrenzen je Bauform', () => {
  it('definiert belegte Hersteller-Obergrenzen für alle Bauformen', () => {
    expect(FUSE_SPECS.ato.maxCurrentA).toBe(40);
    expect(FUSE_SPECS.midi.maxCurrentA).toBe(200);
    expect(FUSE_SPECS.mega.maxCurrentA).toBe(500);
    expect(FUSE_SPECS.anl.maxCurrentA).toBe(500);
    expect(FUSE_SPECS.mrbf.maxCurrentA).toBe(300);
    expect(FUSE_SPECS.classT.maxCurrentA).toBe(400);
  });

  it('maxCurrentAOfFuseType liefert den Katalogwert oder null bei unbekannter Bauform', () => {
    expect(maxCurrentAOfFuseType('ato')).toBe(40);
    expect(maxCurrentAOfFuseType('midi')).toBe(200);
    expect(maxCurrentAOfFuseType('mega')).toBe(500);
    expect(maxCurrentAOfFuseType('anl')).toBe(500);
    expect(maxCurrentAOfFuseType('mrbf')).toBe(300);
    expect(maxCurrentAOfFuseType('classT')).toBe(400);
    expect(maxCurrentAOfFuseType('unbekannt')).toBeNull();
    expect(maxCurrentAOfFuseType(undefined)).toBeNull();
  });

  it('belegt jede Katalog-Bauform mit einer Norm- oder Herstellerdatenblatt-Quelle', () => {
    for (const [type, spec] of Object.entries(FUSE_SPECS)) {
      expect(spec.source.trim().length, `Quelle fehlt für ${type}`).toBeGreaterThan(10);
    }
  });

  it('shortCircuitWithUpstreamLoopA dämpft I_k durch vorgeschalteten Schleifenwiderstand und stimmt bei 0 Ω mit shortCircuitAtFuseA überein', () => {
    const bank = [battery('b1', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 })];
    const atPole = shortCircuitAtFuseA(bank, 0, 35, 12.8)!;
    expect(shortCircuitWithUpstreamLoopA(bank, 0, 0, 35, 12.8)).toBeCloseTo(atPole, 6);

    // 1 m Hin- + 1 m Rückleiter 10 mm² + 1 mΩ Übergangswiderstand
    const rUpstream = singleConductorResistanceOhm(1, 10) + singleConductorResistanceOhm(1, 10) + 0.001;
    const ikDownstream = shortCircuitWithUpstreamLoopA(bank, rUpstream, 0, 2.5, 12.8)!;
    expect(ikDownstream).toBeLessThan(atPole);
    // R_ges = 0,0015 + 2/(58*10) + 0,001 = 0,005948 Ω → I_k ≈ 2152 A
    expect(ikDownstream).toBeCloseTo(12.8 / (0.0015 + rUpstream), 1);
  });
});
