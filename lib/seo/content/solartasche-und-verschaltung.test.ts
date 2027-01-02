import { describe, expect, it } from 'vitest';

import { sizeCable } from '@/lib/cableSizing';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2 } from '@/lib/materials';
import {
  SOLAR_CABLE_ISC_FACTOR,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  SOLAR_FUSE_ISC_FACTOR,
  solarArrayTopologyOf,
} from '@/lib/solar';
import { amps, dropPercent, meters, mm2, toNumber, volts, voltageDrop } from '@/lib/units';

import { CONTENT_PAGES } from './index';
import { MPPT_CONTENT } from './mppt';
import { SOLAR_CONTENT } from './solar';
import { SOLARTASCHE_UND_VERSCHALTUNG_CONTENT } from './solartasche-und-verschaltung';
import { pageByPath, SITEMAP_ROUTES } from '../inventory';
import { topicTrail } from '../topics';
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, TITLE_MIN } from '../../../scripts/seo/checks';

describe('SOLARTASCHE_UND_VERSCHALTUNG_CONTENT', () => {
  it('erfüllt Pfad-, Titel-, Beschreibungs- und Themenbaum-Verträge', () => {
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.path).toBe('/camper-elektrik/solartasche-und-verschaltung/');
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.slug).toBe('solartasche-und-verschaltung');
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.topicId).toBe('solartasche-und-verschaltung');
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.title.length).toBeGreaterThanOrEqual(TITLE_MIN);
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.description.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);

    expect(CONTENT_PAGES).toContain(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT);
    expect(pageByPath('/camper-elektrik/solartasche-und-verschaltung/')).toBeDefined();
    expect(
      SITEMAP_ROUTES.some((route) => route.path === '/camper-elektrik/solartasche-und-verschaltung/')
    ).toBe(true);

    const trailLabels = topicTrail('solartasche-und-verschaltung').map((topic) => topic.label);
    expect(trailLabels).toEqual(['Camper-Elektrik', 'Solar', 'Solartasche & Verschaltung']);
  });

  it('leitet die 2s1p-vs-1s2p-Tabelle direkt aus solarArrayTopologyOf ab', () => {
    const nodes = [
      {
        id: 'p1',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: { watts: 100, voc: 22, vmp: 18, amps: 5.5 },
      },
      {
        id: 'p2',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: { watts: 100, voc: 22, vmp: 18, amps: 5.5 },
      },
      { id: 'm1', type: 'mpptController', position: { x: 0, y: 0 }, data: {} },
    ];
    const seriesTopo = solarArrayTopologyOf(
      nodes,
      [
        { id: 's1', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2', source: 'p2', target: 'm1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
      ],
      SOLAR_DESIGN_MIN_TEMPERATURE_C
    ).byMpptId.get('m1')!;
    const parallelTopo = solarArrayTopologyOf(
      nodes,
      [
        { id: 'p1e', source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
        { id: 'p2e', source: 'p2', target: 'm1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
      ],
      SOLAR_DESIGN_MIN_TEMPERATURE_C
    ).byMpptId.get('m1')!;

    const topologySection = SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.sections.find(
      (section) => section.id === 'reihe-oder-parallel'
    );
    expect(topologySection?.table).toBeDefined();
    const flatCells = topologySection!
      .table!.rows.flat()
      .map((cell) => (typeof cell === 'string' ? cell : cell.text))
      .join(' | ');

    expect(flatCells).toContain('2s1p');
    expect(flatCells).toContain('1s2p');
    expect(flatCells).toContain(`${toNumber(seriesTopo.operatingVmp).toFixed(1).replace('.', ',')} V`);
    expect(flatCells).toContain(`${toNumber(parallelTopo.operatingVmp).toFixed(1).replace('.', ',')} V`);
    expect(flatCells).toContain(`${toNumber(seriesTopo.maxColdVoc).toFixed(1).replace('.', ',')} V`);
    expect(flatCells).toContain(`${toNumber(parallelTopo.maxColdVoc).toFixed(1).replace('.', ',')} V`);
    expect(flatCells).toContain(
      `${(toNumber(seriesTopo.combinedIsc) * SOLAR_CABLE_ISC_FACTOR).toFixed(2).replace('.', ',')} A`
    );
    expect(flatCells).toContain(
      `${(toNumber(parallelTopo.combinedIsc) * SOLAR_FUSE_ISC_FACTOR).toFixed(1).replace('.', ',')} A`
    );
    expect(flatCells).toContain(`Vbat + ${toNumber(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET).toFixed(0)} V`);
  });

  it('leitet die Solartaschen-Kabeltabelle für 5 m und 10 m aus sizeCable und voltageDrop ab', () => {
    const portableSection = SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.sections.find(
      (section) => section.id === 'solartasche-anschliessen'
    );
    expect(portableSection?.table).toBeDefined();
    const flatCells = portableSection!
      .table!.rows.flat()
      .map((cell) => (typeof cell === 'string' ? cell : cell.text))
      .join(' | ');

    const expected200Wp10m = sizeCable(11, 10, 18);
    const expectedThinDrop = voltageDrop(amps(11), meters(10), mm2(2.5), COPPER_CONDUCTIVITY_70C_MS_PER_MM2);
    const expectedThinPct = dropPercent(expectedThinDrop, volts(18));

    expect(flatCells).toContain(`${expected200Wp10m.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`);
    expect(flatCells).toContain(`${expected200Wp10m.voltageDropV.toFixed(2).replace('.', ',')} V`);
    expect(flatCells).toContain(`${toNumber(expectedThinDrop).toFixed(2).replace('.', ',')} V`);
    expect(flatCells).toContain(`${expectedThinPct.toFixed(1).replace('.', ',')} %`);
  });

  it('enthält FAQs für FAQPage-Schema sowie bidirektionale Verweise zu Solar und MPPT', () => {
    expect(SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.faq?.length).toBeGreaterThanOrEqual(3);

    const entry = pageByPath('/camper-elektrik/solartasche-und-verschaltung/');
    expect(entry?.structuredData).toContain('FAQPage');

    const relatedHrefs = SOLARTASCHE_UND_VERSCHALTUNG_CONTENT.related.map((link) => link.href);
    expect(relatedHrefs).toContain('/camper-elektrik/solar/');
    expect(relatedHrefs).toContain('/camper-elektrik/mppt/');

    expect(
      SOLAR_CONTENT.related.some((link) => link.href === '/camper-elektrik/solartasche-und-verschaltung/')
    ).toBe(true);
    expect(
      MPPT_CONTENT.related.some((link) => link.href === '/camper-elektrik/solartasche-und-verschaltung/')
    ).toBe(true);
  });
});
