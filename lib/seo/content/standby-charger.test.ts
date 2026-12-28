import { describe, expect, it } from 'vitest';

import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { sizeCable } from '@/lib/cableSizing';
import { calculateMaxFuse, FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { DESCRIPTION_MAX, TITLE_MAX } from '@/scripts/seo/checks';

import { topicTrail } from '../topics';
import { STANDBY_CABLE_CASES, STANDBY_CHARGER_CONTENT } from './standby-charger';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const CRITERION_LABELS: Record<string, string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Norm-Minimum',
};

describe('STANDBY_CHARGER_CONTENT', () => {
  it('berechnet alle Kabel- und Sicherungszellen direkt aus sizeCable und calculateMaxFuse', () => {
    const section = STANDBY_CHARGER_CONTENT.sections.find((entry) => entry.id === 'kabelquerschnitt-tabelle');
    expect(section?.table).toBeDefined();

    const expectedRows = STANDBY_CABLE_CASES.map(({ currentA, lengthM }) => {
      const sizing = sizeCable(currentA, lengthM);
      return [
        `${currentA} A`,
        `${de(lengthM, 0)} m`,
        `${de(sizing.crossSectionMm2)} mm²`,
        `${de(sizing.voltageDropPercent)} %`,
        sizing.fuseA === null ? '—' : `${sizing.fuseA} A`,
        CRITERION_LABELS[sizing.criterion] ?? sizing.criterion,
      ];
    });

    expect(section?.table?.rows).toEqual(expectedRows);

    // Niedrige Ströme (2 A bis 5 A auf kurzen Strecken) werden vom 1,5-mm²-Norm-Minimum bestimmt.
    const criterionColumn = section?.table?.rows.map((row) => row[5]) ?? [];
    expect(criterionColumn).toContain('Norm-Minimum');
    expect(criterionColumn).toContain('Spannungsfall');

    // Tabellenhinweis enthält die Modell-Obergrenzen aus calculateMaxFuse und die 20-cm-Regel.
    expect(section?.table?.note).toContain(`${calculateMaxFuse(1.5)} A`);
    expect(section?.table?.note).toContain(`${calculateMaxFuse(2.5)} A`);
    expect(section?.table?.note).toContain(`${Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100)} cm`);
  });

  it('hält Titel- und Beschreibungsgrenzen ein', () => {
    expect(STANDBY_CHARGER_CONTENT.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(STANDBY_CHARGER_CONTENT.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    // Auch mit dem Markenzusatz " | 12V-Planer" (13 Zeichen) bleibt der Titel im Rahmen.
    expect(STANDBY_CHARGER_CONTENT.title.length + ' | 12V-Planer'.length).toBeLessThanOrEqual(TITLE_MAX);
  });

  it('löst die Brotkrumenspur start -> camper-elektrik -> laden -> standby-charger auf', () => {
    expect(topicTrail('standby-charger').map((topic) => topic.id)).toEqual([
      'camper-elektrik',
      'laden',
      'standby-charger',
    ]);

    const crumbs = breadcrumbsFor(STANDBY_CHARGER_CONTENT);
    expect(crumbs.map((crumb) => crumb.path)).toEqual([
      '/',
      '/camper-elektrik/',
      '/camper-elektrik/laden/',
      '/camper-elektrik/standby-charger/',
    ]);
  });
});
