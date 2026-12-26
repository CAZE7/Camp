import { describe, expect, it } from 'vitest';

import { sizeCable } from '@/lib/cableSizing';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import { OPPORTUNITIES } from '../opportunities';
import { FIAT_DUCATO_CONTENT } from './fiat-ducato';
import { VW_T6_CONTENT } from './vw-t6';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

describe('Foren-gestützte Fahrzeug-Opportunities', () => {
  it('ersetzt den P3-Platzhalter durch forum-research-Einträge für Ducato, VW T6/T6.1 und Sprinter', () => {
    expect(OPPORTUNITIES.find((entry) => entry.id === 'fahrzeug-spezifisch')).toBeUndefined();

    const vehicleForumIds = new Set(['fiat-ducato-elektrik', 'vw-t6-elektrik', 'mercedes-sprinter-elektrik']);
    const forumEntries = OPPORTUNITIES.filter(
      (entry) => entry.source === 'forum-research' && vehicleForumIds.has(entry.id)
    );
    expect(forumEntries).toHaveLength(3);

    const ducato = forumEntries.find((entry) => entry.id === 'fiat-ducato-elektrik');
    expect(ducato).toMatchObject({
      page: '/camper-elektrik/fiat-ducato/',
      coverage: 'abgedeckt',
      priority: 'P1',
      action: 'keine',
      gap: null,
      source: 'forum-research',
    });

    const vwT6 = forumEntries.find((entry) => entry.id === 'vw-t6-elektrik');
    expect(vwT6).toMatchObject({
      page: '/camper-elektrik/vw-t6/',
      coverage: 'abgedeckt',
      priority: 'P1',
      action: 'keine',
      gap: null,
      source: 'forum-research',
    });

    const sprinter = forumEntries.find((entry) => entry.id === 'mercedes-sprinter-elektrik');
    expect(sprinter).toMatchObject({
      page: null,
      coverage: 'luecke',
      priority: 'P2',
      action: 'neue-seite',
      source: 'forum-research',
    });
    expect(sprinter?.gap).toBeTruthy();
  });
});

describe('Fahrzeug-Leitfäden — Datenparität mit vehicleTemplates & vehicleCableLengths', () => {
  it('spiegelt alle Ducato-Varianten (L1H1–L4H2) exakt aus vehicleTemplates und estimateVehicleCableLengths wider', () => {
    const ducatos = vehicleTemplates.filter((v) => v.id.startsWith('ducato-'));
    expect(ducatos).toHaveLength(4);

    const dimTable = FIAT_DUCATO_CONTENT.sections.find((s) => s.id === 'masse-leitungslangen')?.table;
    expect(dimTable?.rows).toEqual(
      ducatos.map((v) => [
        v.version,
        `${de(v.length, 2)} m`,
        `${de(v.width, 2)} m`,
        `${de(v.height, 2)} m`,
        `${de(v.roofLength, 2)} × ${de(v.roofWidth, 2)} m`,
      ])
    );

    const cableTable = FIAT_DUCATO_CONTENT.sections.find((s) => s.id === 'leitungstabelle')?.table;
    expect(cableTable?.rows).toEqual(
      ducatos.map((v) => {
        const lengths = estimateVehicleCableLengths(v);
        const b30 = sizeCable(30, lengths.starterToBooster);
        const b50 = sizeCable(50, lengths.starterToBooster);
        return [
          v.version,
          `${de(lengths.starterToBooster)} m`,
          `${de(lengths.solarToMppt)} m`,
          `${de(lengths.shoreToCharger)} m`,
          `${de(lengths.consumerRun)} m`,
          `${de(b30.crossSectionMm2)} / ${de(b50.crossSectionMm2)} mm²`,
        ];
      })
    );

    const warningCallout = FIAT_DUCATO_CONTENT.sections.find((s) => s.callout?.tone === 'warning')?.callout;
    expect(warningCallout?.text).toContain('Elektrofachkraft');
  });

  it('spiegelt alle VW T6/T6.1-Varianten (KR & LR) exakt aus vehicleTemplates und estimateVehicleCableLengths wider', () => {
    const t6s = vehicleTemplates.filter((v) => v.id.startsWith('vw-t6-'));
    expect(t6s).toHaveLength(2);

    const dimTable = VW_T6_CONTENT.sections.find((s) => s.id === 'masse-und-kabelwege')?.table;
    expect(dimTable?.rows).toEqual(
      t6s.map((v) => [
        v.version,
        `${de(v.length, 2)} m`,
        `${de(v.width, 2)} m`,
        `${de(v.height, 2)} m`,
        `${de(v.roofLength, 2)} × ${de(v.roofWidth, 2)} m`,
      ])
    );

    const cableTable = VW_T6_CONTENT.sections.find((s) => s.id === 'leitungstabelle-t6')?.table;
    expect(cableTable?.rows).toEqual(
      t6s.map((v) => {
        const lengths = estimateVehicleCableLengths(v);
        const b30 = sizeCable(30, lengths.starterToBooster);
        const b50 = sizeCable(50, lengths.starterToBooster);
        return [
          v.version,
          `${de(lengths.starterToBooster)} m`,
          `${de(lengths.solarToMppt)} m`,
          `${de(lengths.shoreToCharger)} m`,
          `${de(lengths.consumerRun)} m`,
          `${de(b30.crossSectionMm2)} / ${de(b50.crossSectionMm2)} mm²`,
        ];
      })
    );

    const warningCallout = VW_T6_CONTENT.sections.find((s) => s.callout?.tone === 'warning')?.callout;
    expect(warningCallout?.text).toContain('Elektrofachkraft');
  });
});
