import { describe, expect, it } from 'vitest';

import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { sizeCable } from '@/lib/cableSizing';
import { calculateMaxFuse, FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { DESCRIPTION_MAX, TITLE_MAX } from '@/scripts/seo/checks';

import { OPPORTUNITIES } from '../opportunities';
import { AUSBAU_FAHRPLAN_STEPS } from '../staticContent/ausbauFahrplan';
import { topicTrail } from '../topics';
import { EBL_INTEGRATION_CONTENT } from './ebl-integration';
import { KABELQUERSCHNITT_CONTENT } from './kabelquerschnitt';
import { KUEHLSCHRANK_12V_CONTENT, KUEHLSCHRANK_KABEL_BEISPIELE } from './kuehlschrank-12v';
import { NETZVORRANGSCHALTUNG_CONTENT } from './netzvorrangschaltung';
import { STROMVERBRAUCH_CONTENT } from './stromverbrauch';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const CRITERION_LABELS: Record<string, string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Norm-Minimum',
};

describe('KUEHLSCHRANK_12V_CONTENT', () => {
  it('berechnet alle Kabel- und Sicherungszellen direkt aus sizeCable und calculateMaxFuse', () => {
    const cableSection = KUEHLSCHRANK_12V_CONTENT.sections.find(
      (section) => section.id === 'kabelquerschnitt-tabelle'
    );
    expect(cableSection?.table).toBeDefined();

    const expectedRows = KUEHLSCHRANK_KABEL_BEISPIELE.map(({ einsatzfall, currentA, lengthM }) => {
      const sizing = sizeCable(currentA, lengthM);
      return [
        einsatzfall,
        `${currentA} A`,
        `${de(lengthM, lengthM % 1 === 0 ? 0 : 1)} m`,
        `${de(sizing.crossSectionMm2)} mm²`,
        `${de(sizing.voltageDropPercent)} %`,
        sizing.fuseA === null ? '—' : `${de(sizing.fuseA, sizing.fuseA % 1 === 0 ? 0 : 1)} A`,
        CRITERION_LABELS[sizing.criterion] ?? sizing.criterion,
      ];
    });

    expect(cableSection?.table?.rows).toEqual(expectedRows);
    expect(cableSection?.table?.note).toContain(`${Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100)} cm`);

    const fuseSection = KUEHLSCHRANK_12V_CONTENT.sections.find(
      (section) => section.id === 'sicherungsgrenzen-kuehlschrank'
    );
    expect(fuseSection?.table?.rows).toEqual(
      [1.5, 2.5, 4, 6, 10, 16].map((mm2) => [`${de(mm2)} mm²`, `${calculateMaxFuse(mm2)} A`])
    );
  });

  it('hält Titel- und Beschreibungsgrenzen ein und löst die Brotkrumenspur auf', () => {
    expect(KUEHLSCHRANK_12V_CONTENT.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(KUEHLSCHRANK_12V_CONTENT.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);

    expect(topicTrail('kuehlschrank-12v').map((topic) => topic.id)).toEqual([
      'camper-elektrik',
      'kuehlschrank-12v',
    ]);

    const crumbs = breadcrumbsFor(KUEHLSCHRANK_12V_CONTENT);
    expect(crumbs.map((crumb) => crumb.path)).toEqual([
      '/',
      '/camper-elektrik/',
      '/camper-elektrik/kuehlschrank-12v/',
    ]);
  });

  it('verlinkt auf Spannungsabfall-Rechner, Batteriekapazität-Rechner und 12V-Planer', () => {
    const serialized = JSON.stringify(KUEHLSCHRANK_12V_CONTENT);
    expect(serialized).toContain('/rechner/spannungsabfall-12v/');
    expect(serialized).toContain('/rechner/batteriekapazitaet/');
    expect(serialized).toContain('/planer/');
    expect(serialized).toContain('10,4 V');
    expect(serialized).toContain('11,1 V');
    expect(serialized).toContain('11,8 V');
    expect(serialized).toContain('E51');
  });

  it('wird von den relevanten Bestandsleitfäden und dem Ausbau-Fahrplan verlinkt', () => {
    const target = '/camper-elektrik/kuehlschrank-12v/';
    for (const page of [
      KABELQUERSCHNITT_CONTENT,
      STROMVERBRAUCH_CONTENT,
      EBL_INTEGRATION_CONTENT,
      NETZVORRANGSCHALTUNG_CONTENT,
    ]) {
      expect(JSON.stringify(page)).toContain(target);
    }

    const kuecheStep = AUSBAU_FAHRPLAN_STEPS.find((step) => step.id === 'kueche-kuehlschrank');
    expect(kuecheStep?.links?.some((link) => link.href === target)).toBe(true);
  });

  it('deckt alle vier Foren-Opportunities mit source forum-research ab', () => {
    const fridgeOpportunities = OPPORTUNITIES.filter(
      (entry) => entry.page === '/camper-elektrik/kuehlschrank-12v/'
    );
    expect(fridgeOpportunities.length).toBeGreaterThanOrEqual(4);
    for (const entry of fridgeOpportunities) {
      expect(entry.source).toBe('forum-research');
      expect(entry.coverage).toBe('abgedeckt');
      expect(entry.action).toBe('keine');
      expect(entry.gap).toBeNull();
    }
  });
});
