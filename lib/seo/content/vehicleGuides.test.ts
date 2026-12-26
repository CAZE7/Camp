import { describe, expect, it } from 'vitest';

import { sizeCable } from '@/lib/cableSizing';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import { OPPORTUNITIES } from '../opportunities';
import { FIAT_DUCATO_CONTENT } from './fiat-ducato';
import { FORD_TRANSIT_CRAFTER_CONTENT } from './ford-transit-crafter';
import { MERCEDES_SPRINTER_CONTENT } from './mercedes-sprinter';
import { VW_T6_CONTENT } from './vw-t6';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

describe('Foren-gestützte Fahrzeug-Opportunities', () => {
  it('deckt alle fünf forum-research-Einträge (Ducato, VW T6/T6.1, Sprinter, Transit, Crafter/MAN TGE) ab', () => {
    expect(OPPORTUNITIES.find((entry) => entry.id === 'fahrzeug-spezifisch')).toBeUndefined();

    const vehicleForumIds = new Set([
      'fiat-ducato-elektrik',
      'vw-t6-elektrik',
      'mercedes-sprinter-elektrik',
      'ford-transit-elektrik',
      'vw-crafter-man-tge-elektrik',
    ]);
    const forumEntries = OPPORTUNITIES.filter(
      (entry) => entry.source === 'forum-research' && vehicleForumIds.has(entry.id)
    );
    expect(forumEntries).toHaveLength(5);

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
      page: '/camper-elektrik/mercedes-sprinter/',
      coverage: 'abgedeckt',
      priority: 'P2',
      action: 'keine',
      gap: null,
      source: 'forum-research',
    });

    const transit = forumEntries.find((entry) => entry.id === 'ford-transit-elektrik');
    expect(transit).toMatchObject({
      page: '/camper-elektrik/ford-transit-crafter/',
      coverage: 'abgedeckt',
      priority: 'P2',
      action: 'keine',
      gap: null,
      source: 'forum-research',
    });

    const crafter = forumEntries.find((entry) => entry.id === 'vw-crafter-man-tge-elektrik');
    expect(crafter).toMatchObject({
      page: '/camper-elektrik/ford-transit-crafter/',
      coverage: 'abgedeckt',
      priority: 'P2',
      action: 'keine',
      gap: null,
      source: 'forum-research',
    });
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

  it('spiegelt alle Mercedes-Sprinter-Varianten (L1–L4) exakt aus vehicleTemplates und estimateVehicleCableLengths wider', () => {
    const sprinters = vehicleTemplates.filter((v) => v.id.startsWith('sprinter-'));
    expect(sprinters).toHaveLength(4);

    const dimTable = MERCEDES_SPRINTER_CONTENT.sections.find(
      (s) => s.id === 'masse-leitungslangen-sprinter'
    )?.table;
    expect(dimTable?.rows).toEqual(
      sprinters.map((v) => [
        v.version,
        `${de(v.length, 2)} m`,
        `${de(v.width, 2)} m`,
        `${de(v.height, 2)} m`,
        `${de(v.roofLength, 2)} × ${de(v.roofWidth, 2)} m`,
      ])
    );

    const cableTable = MERCEDES_SPRINTER_CONTENT.sections.find(
      (s) => s.id === 'leitungstabelle-sprinter'
    )?.table;
    expect(cableTable?.rows).toEqual(
      sprinters.map((v) => {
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

    const warningCallout = MERCEDES_SPRINTER_CONTENT.sections.find(
      (s) => s.callout?.tone === 'warning'
    )?.callout;
    expect(warningCallout?.text).toContain('Elektrofachkraft');
    expect(warningCallout?.text).toContain('DIN VDE 0100-600');
    expect(warningCallout?.text).toContain('DIN VDE 0100-721');
  });

  it('spiegelt alle Ford-Transit-Varianten (L2H2 & L3H3) exakt wider und trennt VW Crafter / MAN TGE sauber ab', () => {
    const transits = vehicleTemplates.filter((v) => v.id.startsWith('transit-'));
    expect(transits).toHaveLength(2);

    const dimTable = FORD_TRANSIT_CRAFTER_CONTENT.sections.find((s) => s.id === 'ford-transit-masse')?.table;
    expect(dimTable?.rows).toEqual(
      transits.map((v) => [
        v.version,
        `${de(v.length, 2)} m`,
        `${de(v.width, 2)} m`,
        `${de(v.height, 2)} m`,
        `${de(v.roofLength, 2)} × ${de(v.roofWidth, 2)} m`,
      ])
    );

    const cableTable = FORD_TRANSIT_CRAFTER_CONTENT.sections.find(
      (s) => s.id === 'ford-transit-leitungstabelle'
    )?.table;
    expect(cableTable?.rows).toEqual(
      transits.map((v) => {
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

    const crafterSection = FORD_TRANSIT_CRAFTER_CONTENT.sections.find(
      (s) => s.id === 'vw-crafter-man-tge-batterie'
    );
    expect(crafterSection?.table).toBeUndefined();
    expect(crafterSection?.list?.items.join(' ')).toContain('keine eigenen Fahrzeugvorlagen');

    const warningCallout = FORD_TRANSIT_CRAFTER_CONTENT.sections.find(
      (s) => s.callout?.tone === 'warning'
    )?.callout;
    expect(warningCallout?.text).toContain('Elektrofachkraft');
    expect(warningCallout?.text).toContain('DIN VDE 0100-600');
    expect(warningCallout?.text).toContain('DIN VDE 0100-721');
  });
});
