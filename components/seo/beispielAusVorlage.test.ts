import { describe, expect, it } from 'vitest';

import { verifyPlan } from '@/lib/verify';
import { AUTARKER_KASTENWAGEN_CONTENT } from '@/lib/seo/content/beispiele/autarker-kastenwagen';
import { BEISPIELE_HUB } from '@/lib/seo/content/beispiele/hub';
import { GROSSES_AUTARK_CONTENT } from '@/lib/seo/content/beispiele/grosses-autark-setup';
import { WOCHENEND_CAMPER_CONTENT } from '@/lib/seo/content/beispiele/wochenend-camper';

import { PLANNER_TEMPLATES, TEMPLATES_DICT } from '../planner/templates';
import { bauteilTabelle, leitungsTabelle, mitVorlagenTabellen, tagesenergieWh } from './beispielAusVorlage';

describe('Beispielseiten aus den Planer-Vorlagen', () => {
  it('rechnet die Tagesenergie als Watt mal Stunden der Verbraucher', () => {
    expect(tagesenergieWh('minimalist')).toBe(512);
    expect(tagesenergieWh('kastenwagen')).toBe(880);
    expect(tagesenergieWh('autark')).toBe(1010);
  });

  it('übernimmt Länge, Querschnitt und Sicherung aus dem Graphen', () => {
    const wochenende = leitungsTabelle('minimalist');
    expect(wochenende.rows[0]).toEqual(['Batterie + → Sicherungskasten', '0,2 m', '16 mm²', '25 A Class T']);

    const kasten = bauteilTabelle('kastenwagen');
    expect(kasten.rows[0]?.[0]).toBe('Bordbatterie');
    expect(kasten.rows.find((row) => row[0] === 'Sicherungskasten')?.[1]).toBe('40 A Class T');
    expect(
      leitungsTabelle('kastenwagen').rows.find((row) => {
        const label = row[0];
        return typeof label === 'string' && label.includes('Wechselrichter +');
      })?.[3]
    ).toBe('60 A Class T');

    const autark = leitungsTabelle('autark');
    expect(autark.rows.find((row) => row[0] === 'Landstrom → Wechselrichter')?.[3]).toBe(
      'FI/LS (RCBO) B16, Typ B, 6 kA'
    );
    expect(autark.rows.find((row) => row[0] === 'Wechselrichter → 230-V-Verbraucher')?.[3]).toBe(
      'FI/LS (RCBO) B10, Typ B, 6 kA'
    );
  });

  it('setzt die Tagesenergie in den sichtbaren Text und lässt keinen Platzhalter stehen', () => {
    const page = mitVorlagenTabellen(GROSSES_AUTARK_CONTENT, 'autark');
    const text = JSON.stringify(page);
    expect(text).toContain('1.010 Wh');
    expect(text).toContain('70,5 A');
    expect(text).not.toContain('92,7');
    expect(text).not.toContain('{{tagesWh}}');
    expect(page.faq?.find((entry) => entry.question.startsWith('Wie groß'))?.answer).toContain('1.010 Wh');
  });

  it('verlinkt jede Karte mit dem href der Vorlage', () => {
    const hub = JSON.stringify(BEISPIELE_HUB);
    for (const template of PLANNER_TEMPLATES) {
      expect(hub).toContain(template.href);
    }
    expect(
      WOCHENEND_CAMPER_CONTENT.sections.find((section) => section.id === 'oeffnen')?.links?.[0]?.href
    ).toBe(PLANNER_TEMPLATES.find((template) => template.id === 'minimalist')?.href);
    expect(
      AUTARKER_KASTENWAGEN_CONTENT.sections.find((section) => section.id === 'oeffnen')?.links?.[0]?.href
    ).toBe(PLANNER_TEMPLATES.find((template) => template.id === 'kastenwagen')?.href);
    expect(
      GROSSES_AUTARK_CONTENT.sections.find((section) => section.id === 'oeffnen')?.links?.[0]?.href
    ).toBe(PLANNER_TEMPLATES.find((template) => template.id === 'autark')?.href);
  });

  it('behauptet keinen geprüften Aufbau, solange eine Vorlage Fehlschläge hätte', () => {
    for (const id of ['minimalist', 'kastenwagen', 'autark'] as const) {
      const template = TEMPLATES_DICT[id]!;
      const report = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(report.verdict, id).not.toBe('NON_COMPLIANT');
      expect(report.coverage.failed, id).toBe(0);
    }
    const sichtbar = JSON.stringify([
      BEISPIELE_HUB,
      WOCHENEND_CAMPER_CONTENT,
      AUTARKER_KASTENWAGEN_CONTENT,
      GROSSES_AUTARK_CONTENT,
    ]);
    expect(sichtbar).not.toContain('geprüfter Aufbau');
    expect(sichtbar).not.toContain('ohne Befund');
  });
});
