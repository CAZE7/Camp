import { describe, expect, it, vi } from 'vitest';
import type { Node } from '../domain/graph';
import * as batteryBank from './batteryBank';
import { summarizeHouseBankCapacity } from './houseBankCapacity';

const mkBattery = (id: string, data: Record<string, unknown> = {}): Node => ({
  id,
  type: 'battery',
  position: { x: 0, y: 0 },
  data: {
    role: 'house',
    capacity: 100,
    chemistry: 'LiFePO4',
    nominalVoltage: 12.8,
    ...data,
  },
});

describe('lib/electricalGraph/houseBankCapacity', () => {
  it('liefert 0 Ah und „Keine Aufbaubatterie“, wenn keine Aufbaubatterie vorhanden ist oder nur Starterbatterien existieren', () => {
    const empty = summarizeHouseBankCapacity([]);
    expect(empty.houseBankCount).toBe(0);
    expect(empty.nominalCapacityAh).toBe(0);
    expect(empty.usableCapacityAh).toBe(0);
    expect(empty.totalParallelStrings).toBe(0);
    expect(empty.perStringCurrentA).toBe(0);
    expect(empty.batterySummary).toBe('Keine Aufbaubatterie');

    const starterOnly = summarizeHouseBankCapacity([
      mkBattery('s1', { role: 'starter', label: 'Starterbatterie', capacity: 95, chemistry: 'AGM' }),
    ]);
    expect(starterOnly.houseBankCount).toBe(0);
    expect(starterOnly.nominalCapacityAh).toBe(0);
    expect(starterOnly.usableCapacityAh).toBe(0);
    expect(starterOnly.batterySummary).toBe('Keine Aufbaubatterie');
  });

  it('berechnet 2S 24 V 100 Ah Bank mit 100 Ah Nennkapazität und vollem Strangstrom für Peukert', () => {
    const nodes: Node[] = [
      mkBattery('b1', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-2s', bankTopology: 'series' }),
      mkBattery('b2', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-2s', bankTopology: 'series' }),
    ];

    const summary = summarizeHouseBankCapacity(nodes, { averageSystemCurrentA: 10 });
    expect(summary.houseBankCount).toBe(1);
    expect(summary.nominalCapacityAh).toBe(100);
    expect(summary.totalParallelStrings).toBe(1);
    expect(summary.perStringCurrentA).toBe(10);
    expect(summary.effectiveDod).toBeCloseTo(0.5, 4);
    expect(summary.maxPeukertExponent).toBeCloseTo(1.12, 4);
    // C20 = 5 A, I = 10 A → 100 * 0.5 * (5/10)^(1.12 - 1) ≈ 46.008 Ah
    expect(summary.usableCapacityAh).toBeCloseTo(50 * Math.pow(0.5, 0.12), 4);
    expect(summary.batterySummary).toBe('100 Ah AGM');
  });

  it('berechnet 4S 48 V 100 Ah LiFePO4 Bank mit 100 Ah statt 400 Ah und schließt Starterbatterien aus', () => {
    const nodes: Node[] = [
      mkBattery('b1', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBattery('b2', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBattery('b3', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBattery('b4', { bankId: 'bank-4s', bankTopology: 'series' }),
      mkBattery('starter', { role: 'starter', capacity: 110, chemistry: 'AGM' }),
    ];

    const summary = summarizeHouseBankCapacity(nodes, { averageSystemCurrentA: 5 });
    expect(summary.houseBankCount).toBe(1);
    expect(summary.nominalCapacityAh).toBe(100);
    expect(summary.totalParallelStrings).toBe(1);
    expect(summary.perStringCurrentA).toBe(5);
    expect(summary.usableCapacityAh).toBeCloseTo(90, 4);
    expect(summary.batterySummary).toBe('100 Ah LiFePO4');
  });

  it('berechnet 2S2P 24 V 100 Ah Bank mit 200 Ah und teilt den Peukert-Strom auf 2 parallele Stränge', () => {
    const sp = {
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const nodes: Node[] = [
      mkBattery('b1', sp),
      mkBattery('b2', sp),
      mkBattery('b3', sp),
      mkBattery('b4', sp),
    ];

    // 10 A Systemstrom / 2 parallele Stränge = 5 A je 100-Ah-Strang (= C20 → Faktor 1,0)
    const summary = summarizeHouseBankCapacity(nodes, { averageSystemCurrentA: 10 });
    expect(summary.nominalCapacityAh).toBe(200);
    expect(summary.totalParallelStrings).toBe(2);
    expect(summary.perStringCurrentA).toBe(5);
    expect(summary.usableCapacityAh).toBeCloseTo(180, 4);
    expect(summary.batterySummary).toBe('200 Ah LiFePO4');
  });

  it('berechnet 4S 48 V 100 Ah AGM Bank bei 20 A mit vollem 20-A-Strangstrom im Peukert-Modell', () => {
    const agm4s = {
      chemistry: 'AGM',
      nominalVoltage: 12,
      bankId: 'bank-4s-agm',
      bankTopology: 'series',
    };
    const nodes: Node[] = [
      mkBattery('b1', agm4s),
      mkBattery('b2', agm4s),
      mkBattery('b3', agm4s),
      mkBattery('b4', agm4s),
    ];

    const summary = summarizeHouseBankCapacity(nodes, { averageSystemCurrentA: 20 });
    expect(summary.nominalCapacityAh).toBe(100);
    expect(summary.totalParallelStrings).toBe(1);
    expect(summary.perStringCurrentA).toBe(20);
    // 100 * 0.5 * (5/20)^0.12 ≈ 42.337 Ah → ~2,12 h bei 20 A
    expect(summary.usableCapacityAh).toBeCloseTo(50 * Math.pow(5 / 20, 0.12), 4);
    expect(summary.usableCapacityAh / 20).toBeCloseTo(2.12, 1);
  });

  it('bewahrt bei unentschiedener Mehr-Batterie-Bank (unassigned) den konservativen Fallback der kleinsten Einzelbatterie', () => {
    const nodes: Node[] = [
      mkBattery('b1', { bankId: 'unklar', capacity: 80 }),
      mkBattery('b2', { bankId: 'unklar', capacity: 120 }),
    ];

    const summary = summarizeHouseBankCapacity(nodes, { averageSystemCurrentA: 4 });
    expect(summary.houseBankCount).toBe(1);
    expect(summary.nominalCapacityAh).toBe(80);
    expect(summary.totalParallelStrings).toBe(1);
    expect(summary.usableCapacityAh).toBeCloseTo(72, 4);
  });

  it('verwendet ein vorab abgeleitetes BatteryBankModel ohne deriveBatteryBanks erneut aufzurufen', () => {
    const nodes: Node[] = [
      mkBattery('b1', { bankId: 'bank-2p', bankTopology: 'parallel' }),
      mkBattery('b2', { bankId: 'bank-2p', bankTopology: 'parallel' }),
    ];
    const prederived = batteryBank.deriveBatteryBanks(nodes);
    const spy = vi.spyOn(batteryBank, 'deriveBatteryBanks');

    try {
      const summary = summarizeHouseBankCapacity(nodes, {
        bankModel: prederived,
        averageSystemCurrentA: 10,
      });
      expect(spy).not.toHaveBeenCalled();
      expect(summary.nominalCapacityAh).toBe(200);
      expect(summary.totalParallelStrings).toBe(2);
      expect(summary.perStringCurrentA).toBe(5);
      expect(summary.usableCapacityAh).toBeCloseTo(180, 4);
    } finally {
      spy.mockRestore();
    }
  });
});
