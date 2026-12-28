import { describe, expect, it } from 'vitest';

import { sizeBattery } from '@/lib/batterySizing';
import { sizeCable, voltageDropFor } from '@/lib/cableSizing';

import { KABELQUERSCHNITT_CONTENT } from './kabelquerschnitt';
import { POWERSTATION_ODER_FESTVERBAU_CONTENT } from './powerstation-oder-festverbau';
import { SICHERUNGEN_CONTENT } from './sicherungen';
import { STROMVERBRAUCH_CONTENT } from './stromverbrauch';

describe('geprüfte Modellbeispiele in SEO-Inhalten', () => {
  it('hält Ampere × Leitungslänge-Tabelle und Sonderzellen am Rechenmodell fest', () => {
    const table = KABELQUERSCHNITT_CONTENT.sections.find((section) => section.id === 'ampere-tabelle')?.table;

    expect(table?.rows).toEqual([
      ['10 A', '1,5*', '2,5', '4', '6', '10', '10'],
      ['15 A', '2,5*', '4', '6', '10', '16', '16'],
      ['20 A', '4*', '4', '6', '10', '16', '25'],
      ['25 A', '6*', '6', '10', '16', '25', '25'],
      ['32 A', '10*', '10', '10', '16', '25', '35'],
      ['40 A', '16*', '16*', '16', '25', '35', '50'],
      ['50 A', '25*', '25*', '25*', '25', '50', '50'],
      ['63 A', '25*', '25*', '25', '35', '50', '70'],
      ['80 A', '50*', '50*', '50*', '50', '70', '95'],
      ['100 A', '70*', '70*', '70*', '70*', '95', '120'],
      ['150 A', '120*', '120*', '120*', '120*', '120', '150'],
    ]);
    expect(table?.rowIds).toContain('40-ampere');
    expect(table?.rowIds).toContain('150-ampere');

    const with95mm = voltageDropFor(100, 10, 95);
    expect(with95mm.dropV).toBeCloseTo(0.363, 3);
    expect(Math.round(with95mm.dropPercent * 100) / 100).toBe(3.02);
    expect(with95mm.verdict).toBe('verstoss');
    expect(table?.rows.find((row) => row[0] === '100 A')?.[6]).toBe('120');
    expect(table?.rows.find((row) => row[0] === '80 A')?.[6]).toBe('95');
    expect(table?.rows.find((row) => row[0] === '100 A')?.[5]).toBe('95');
    expect(table?.rows.find((row) => row[0] === '150 A')?.[6]).toBe('150');
    expect(table?.note).toContain('205,8 A');
    expect(table?.note).toContain('185 mm²');
  });

  it('hält Sicherungsbeispiele an den Modell-Normwerten fest', () => {
    const table = SICHERUNGEN_CONTENT.sections.find(
      (section) => section.id === 'berechnungsbeispiele'
    )?.table;

    expect(table?.rows).toEqual([
      ['4 A', '5 A', '1,5 mm²'],
      ['8 A', '10 A', '1,5 mm²'],
      ['12 A', '15 A', '2,5 mm²'],
      ['18 A', '20 A', '4,0 mm²'],
      ['22 A', '25 A', '6,0 mm²'],
      ['28 A', '30 A', '10,0 mm²'],
      ['35 A', '40 A', '16,0 mm²'],
      ['45 A', '50 A', '25,0 mm²'],
    ]);
  });

  it('hält Stromverbrauchs-Szenarien bei den expliziten Modellwerten', () => {
    const table = STROMVERBRAUCH_CONTENT.sections.find((section) => section.id === 'kernantwort')?.table;

    expect(table?.rows).toEqual([
      ['Winter, Standheizung 8 h (Beispielhaushalt)', '450 + 60 + 24 + 260 + 280', '1.074', '89,5'],
      ['Winter, Heizung nachts auf niedriger Stufe', '1.074 − rund 140 (laut Seite)', '≈ 934', '≈ 78'],
      ['Sommer, ohne Standheizung', '1.074 − 280', '794', '≈ 66'],
      ['Sommer, ohne Heizung und ohne Laptop', '794 − 260', '534', '44,5'],
    ]);
    expect(table?.note).toContain('keine Messwerte');
  });

  it('hält Powerstation-vs-Festverbau-Tabellen an sizeBattery und sizeCable fest', () => {
    const batteryTable = POWERSTATION_ODER_FESTVERBAU_CONTENT.sections.find(
      (section) => section.id === 'energie-und-kosten'
    )?.table;
    const lfp1000 = sizeBattery({
      dailyEnergyWh: 1000,
      autonomyDays: 1,
      systemVoltageV: 12,
      chemistry: 'LiFePO4',
    });
    expect(batteryTable?.rows[0]?.[3]).toBe(`${lfp1000.recommendedNominalAh} Ah`);

    const inverterTable = POWERSTATION_ODER_FESTVERBAU_CONTENT.sections.find(
      (section) => section.id === 'wechselrichter-stroeme'
    )?.table;
    // 1.800 W (176 A) überschreitet FUSE_MAP[150] = 160 A → 185,0 mm² mit 200-A-Sicherung.
    expect(inverterTable?.rows.find((row) => row[0] === '1.800 W')?.[2]).toBe('185,0 mm²');

    const chargingTable = POWERSTATION_ODER_FESTVERBAU_CONTENT.sections.find(
      (section) => section.id === 'laden-im-fahrzeug'
    )?.table;
    const booster30 = sizeCable(30, 4, 12);
    expect(chargingTable?.rows[1]?.[2]).toContain(
      `${booster30.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`
    );

    expect(POWERSTATION_ODER_FESTVERBAU_CONTENT.faq?.length).toBeGreaterThanOrEqual(4);
    expect(POWERSTATION_ODER_FESTVERBAU_CONTENT.related.map((link) => link.href)).toEqual(
      expect.arrayContaining(['/camper-elektrik/', '/rechner/batteriekapazitaet/', '/planer/'])
    );
  });
});
