import { describe, expect, it } from 'vitest';

import { isFuseType, isFuseTypeRatedForCurrent, type FuseType } from '@/lib/shortCircuit';
import { verifyPlan } from '@/lib/verify';
import { AUTARK_24V_CONTENT } from '@/lib/seo/content/beispiele/autark-24v';
import { AUTARKER_KASTENWAGEN_CONTENT } from '@/lib/seo/content/beispiele/autarker-kastenwagen';
import { EBL_NACHRUESTUNG_CONTENT } from '@/lib/seo/content/beispiele/ebl-nachruestung';
import { EXPEDITION_48V_CONTENT } from '@/lib/seo/content/beispiele/expedition-48v';
import { BEISPIELE_HUB } from '@/lib/seo/content/beispiele/hub';
import { GROSSES_AUTARK_CONTENT } from '@/lib/seo/content/beispiele/grosses-autark-setup';
import { KABELQUERSCHNITT_CONTENT } from '@/lib/seo/content/kabelquerschnitt';
import { NETZVORRANGSCHALTUNG_230V_CONTENT } from '@/lib/seo/content/beispiele/netzvorrangschaltung-230v';
import { POWERSTATION_HYBRID_CONTENT } from '@/lib/seo/content/beispiele/powerstation-hybrid';
import { WOCHENEND_CAMPER_CONTENT } from '@/lib/seo/content/beispiele/wochenend-camper';
import type { SeoPageContent } from '@/lib/seo/types';

import { PLANNER_TEMPLATES, TEMPLATES_DICT } from '../planner/templates';
import {
  bauteilTabelle,
  hydrateBeispielPage,
  leitungsTabelle,
  mitVorlagenTabellen,
  tagesenergieWh,
  vorlagenKennwerte,
  vorlagenVergleichsTabelle,
  type BeispielVorlageId,
} from './beispielAusVorlage';

const ALLE_DETAILSEITEN: readonly { id: BeispielVorlageId; page: SeoPageContent }[] = [
  { id: 'minimalist', page: WOCHENEND_CAMPER_CONTENT },
  { id: 'kastenwagen', page: AUTARKER_KASTENWAGEN_CONTENT },
  { id: 'autark', page: GROSSES_AUTARK_CONTENT },
  { id: 'autark-24v', page: AUTARK_24V_CONTENT },
  { id: 'autark-48v', page: EXPEDITION_48V_CONTENT },
  { id: 'nvs-230v', page: NETZVORRANGSCHALTUNG_230V_CONTENT },
  { id: 'ebl-retrofit', page: EBL_NACHRUESTUNG_CONTENT },
  { id: 'powerstation-hybrid', page: POWERSTATION_HYBRID_CONTENT },
];

describe('Beispielseiten aus den Planer-Vorlagen', () => {
  it('rechnet die Tagesenergie als Watt mal Stunden der Verbraucher für alle 8 Vorlagen', () => {
    expect(tagesenergieWh('minimalist')).toBe(512);
    expect(tagesenergieWh('kastenwagen')).toBe(880);
    expect(tagesenergieWh('autark')).toBe(1010);
    expect(tagesenergieWh('autark-24v')).toBe(1260);
    expect(tagesenergieWh('autark-48v')).toBe(1660);
    expect(tagesenergieWh('nvs-230v')).toBe(500);
    expect(tagesenergieWh('ebl-retrofit')).toBe(780);
    expect(tagesenergieWh('powerstation-hybrid')).toBe(810);
  });

  it('übernimmt Länge, Querschnitt und Sicherung aus dem Graphen für alle 7 Vorlagen', () => {
    const wochenende = leitungsTabelle('minimalist');
    expect(wochenende.rows[0]).toEqual([
      'Batterie + → Sicherungskasten',
      '0,2 m',
      '16 mm²',
      '25 A (Datenblatt, 10 kA)',
    ]);

    const kasten = bauteilTabelle('kastenwagen');
    expect(kasten.rows[0]?.[0]).toBe('Bordbatterie');
    expect(kasten.rows.find((row) => row[0] === 'Sicherungskasten')?.[1]).toBe('40 A MRBF');
    expect(
      leitungsTabelle('kastenwagen').rows.find((row) => {
        const label = row[0];
        return typeof label === 'string' && label.includes('Wechselrichter +');
      })?.[3]
    ).toBe('60 A MRBF');

    const autark = leitungsTabelle('autark');
    expect(autark.rows.find((row) => row[0] === 'Landstrom → Wechselrichter')?.[3]).toBe(
      'LS-Schalter (MCB) B16, 2-polig, 6 kA'
    );
    expect(autark.rows.find((row) => row[0] === 'Wechselrichter → 230-V-Verbraucher')?.[3]).toBe(
      'FI/LS (RCBO) B10, Typ B, 6 kA'
    );

    const nvs = leitungsTabelle('nvs-230v');
    expect(nvs.rows.find((row) => row[0] === 'Landstrom → Netzvorrangschaltung (NVS)')?.[3]).toBe(
      'LS-Schalter (MCB) B16, 2-polig, 6 kA'
    );
    expect(nvs.rows.find((row) => row[0] === 'Bordbatterie − → Minus-Sammelschiene')?.[2]).toBe('70 mm²');

    const ebl = bauteilTabelle('ebl-retrofit');
    expect(ebl.rows.find((row) => row[0] === 'Elektroblock (EBL)')?.[1]).toContain('Trennrelais deaktiviert');

    for (const { id } of ALLE_DETAILSEITEN) {
      expect(bauteilTabelle(id).rows.length, id).toBeGreaterThan(0);
      expect(leitungsTabelle(id).rows.length, id).toBeGreaterThan(0);
      expect(vorlagenKennwerte(id).dailyEnergyWh, id).toBe(tagesenergieWh(id));
    }
  });

  it('setzt die Tagesenergie in den sichtbaren Text aller 7 Detailseiten und lässt keinen Platzhalter stehen', () => {
    const autarkPage = mitVorlagenTabellen(GROSSES_AUTARK_CONTENT, 'autark');
    const autarkText = JSON.stringify(autarkPage);
    expect(autarkText).toContain('1.010 Wh');
    expect(autarkText).toContain('70,5 A');
    expect(autarkText).not.toContain('92,7');
    expect(autarkPage.faq?.find((entry) => entry.question.startsWith('Wie groß'))?.answer).toContain(
      '1.010 Wh'
    );

    for (const { id, page } of ALLE_DETAILSEITEN) {
      const rendered = mitVorlagenTabellen(page, id);
      expect(JSON.stringify(rendered), id).not.toContain('{{tagesWh}}');
      expect(rendered.sections.find((s) => s.id === 'bauteile')?.table?.rows.length, id).toBeGreaterThan(0);
      expect(rendered.sections.find((s) => s.id === 'verkabelung')?.table?.rows.length, id).toBeGreaterThan(
        0
      );
      expect(hydrateBeispielPage(page), id).toEqual(rendered);
    }

    const hydratedHub = hydrateBeispielPage(BEISPIELE_HUB);
    const hubTable = hydratedHub.sections.find((s) => s.id === 'karten')?.table;
    expect(hubTable?.rows).toHaveLength(PLANNER_TEMPLATES.length);
    expect(hubTable?.rows).toEqual(vorlagenVergleichsTabelle().rows);
    expect(JSON.stringify(hydratedHub)).toContain('2.400 W WR');
    expect(hydrateBeispielPage(KABELQUERSCHNITT_CONTENT)).toBe(KABELQUERSCHNITT_CONTENT);
  });

  it('verlinkt jede Karte und Detailseite mit href, detailPath und primärem Planer-Button', () => {
    const hub = JSON.stringify(BEISPIELE_HUB);
    for (const template of PLANNER_TEMPLATES) {
      expect(hub).toContain(template.href);
      expect(template.detailPath, template.id).toBeDefined();
      expect(hub).toContain(template.detailPath!);
    }

    for (const { id, page } of ALLE_DETAILSEITEN) {
      const template = PLANNER_TEMPLATES.find((entry) => entry.id === id);
      expect(template, id).toBeDefined();
      expect(page.path, id).toBe(template?.detailPath);
      const openLink = page.sections.find((section) => section.id === 'oeffnen')?.links?.[0];
      expect(openLink?.href, id).toBe(template?.href);
      expect(openLink?.variant, id).toBe('primary');
    }
  });

  it('behauptet keinen geprüften Aufbau, solange eine Vorlage Fehlschläge hätte', () => {
    for (const { id } of ALLE_DETAILSEITEN) {
      const template = TEMPLATES_DICT[id]!;
      const report = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(report.verdict, id).not.toBe('NON_COMPLIANT');
      expect(report.coverage.failed, id).toBe(0);
    }
    const sichtbar = JSON.stringify([BEISPIELE_HUB, ...ALLE_DETAILSEITEN.map((entry) => entry.page)]);
    expect(sichtbar).not.toContain('geprüfter Aufbau');
    expect(sichtbar).not.toContain('ohne Befund');
  });

  it('hält Prosa in allen 8 Beispielseiten konsistent zu TEMPLATES_DICT und FUSE_SPECS', () => {
    for (const { id, page } of ALLE_DETAILSEITEN) {
      expect(findProseParityViolations(page, id), id).toEqual([]);
    }
  });

  it('meldet unzulässige Class-T-Sicherungen unter 100 A, vorlagenfremde Bauformen und Querschnitt-Abweichungen in der Prosa', () => {
    const illegalClassTPage: SeoPageContent = {
      ...GROSSES_AUTARK_CONTENT,
      lead: `${GROSSES_AUTARK_CONTENT.lead} Testweise mit 60 A Class T abgesichert.`,
    };
    const illegalClassTViolations = findProseParityViolations(illegalClassTPage, 'autark');
    expect(illegalClassTViolations.some((msg) => msg.includes('60 A Class T'))).toBe(true);
    expect(illegalClassTViolations.some((msg) => msg.includes('FUSE_SPECS'))).toBe(true);

    const foreignFusePage: SeoPageContent = {
      ...WOCHENEND_CAMPER_CONTENT,
      faq: [
        ...(WOCHENEND_CAMPER_CONTENT.faq ?? []),
        {
          question: 'Test',
          answer: 'Testweise mit 40 A MIDI in dieser Vorlage.',
        },
      ],
    };
    const foreignFuseViolations = findProseParityViolations(foreignFusePage, 'minimalist');
    expect(foreignFuseViolations.some((msg) => msg.includes('40 A MIDI'))).toBe(true);

    const wrongGaugePage: SeoPageContent = {
      ...AUTARKER_KASTENWAGEN_CONTENT,
      description: 'Testweise 16 mm² mit 40 A MRBF zwischen Starterbatterie und Booster.',
    };
    const wrongGaugeViolations = findProseParityViolations(wrongGaugePage, 'kastenwagen');
    expect(wrongGaugeViolations.some((msg) => msg.includes('16 mm²') && msg.includes('40 A MRBF'))).toBe(
      true
    );
  });
});

type FuseMention = {
  ratingA: number;
  fuseType: FuseType | null;
  raw: string;
  index: number;
  end: number;
};

const FUSE_LABEL_TO_TYPE: Record<string, FuseType> = {
  classt: 'classT',
  mrbf: 'mrbf',
  midi: 'midi',
  mega: 'mega',
  anl: 'anl',
  ato: 'ato',
};

function parseGermanNumber(raw: string): number {
  return Number(raw.replace(',', '.'));
}

function normalizeFuseTypeLabel(label: string): FuseType | null {
  const key = label.toLowerCase().replaceAll(/[\s-]+/g, '');
  return FUSE_LABEL_TO_TYPE[key] ?? null;
}

function collectProseEntries(page: SeoPageContent): Array<{ source: string; text: string }> {
  const entries: Array<{ source: string; text: string }> = [
    { source: 'description', text: page.description },
    { source: 'lead', text: page.lead },
  ];
  for (const section of page.sections) {
    for (const [idx, paragraph] of (section.body ?? []).entries()) {
      entries.push({ source: `sections[${section.id}].body[${idx}]`, text: paragraph });
    }
    for (const [idx, item] of (section.list?.items ?? []).entries()) {
      entries.push({ source: `sections[${section.id}].list.items[${idx}]`, text: item });
    }
  }
  for (const [idx, faq] of (page.faq ?? []).entries()) {
    entries.push({ source: `faq[${idx}].answer`, text: faq.answer });
  }
  return entries;
}

function extractExplicitFuseMentions(text: string): Array<FuseMention & { fuseType: FuseType }> {
  const mentions: Array<FuseMention & { fuseType: FuseType }> = [];
  const singlePattern = /\b(\d+(?:,\d+)?)(?:\s+A\s+|\s*-\s*A\s*-\s*)(Class[\s-]T|MRBF|MIDI|MEGA|ANL|ATO)\b/gi;
  for (const match of text.matchAll(singlePattern)) {
    const ratingA = parseGermanNumber(match[1]!);
    const fuseType = normalizeFuseTypeLabel(match[2]!);
    if (!fuseType || !Number.isFinite(ratingA)) continue;
    const index = match.index ?? 0;
    mentions.push({ ratingA, fuseType, raw: match[0], index, end: index + match[0].length });
  }

  const compoundPattern =
    /\b(\d+(?:,\d+)?)\s+A\s+(?:und|bzw\.)\s+\d+(?:,\d+)?\s+A\s+(Class[\s-]T|MRBF|MIDI|MEGA|ANL|ATO)\b/gi;
  for (const match of text.matchAll(compoundPattern)) {
    const ratingA = parseGermanNumber(match[1]!);
    const fuseType = normalizeFuseTypeLabel(match[2]!);
    if (!fuseType || !Number.isFinite(ratingA)) continue;
    const index = match.index ?? 0;
    mentions.push({
      ratingA,
      fuseType,
      raw: `${match[1]} A ${match[2]}`,
      index,
      end: index + match[0].length,
    });
  }
  return mentions;
}

function extractFuseMentionsForGaugePairing(sentence: string): FuseMention[] {
  const mentions: FuseMention[] = [...extractExplicitFuseMentions(sentence)];
  const overlapsExisting = (start: number, end: number) =>
    mentions.some((existing) => start < existing.end && end > existing.index);

  const untypedPatterns = [
    /\b(\d+(?:,\d+)?)\s+A\s*(?:\(\s*Datenblatt\b|nach\s+Datenblatt\b)/gi,
    /\b(\d+(?:,\d+)?)-A-(?:Haupt)?sicherung\b/gi,
    /\b(?:FI\/LS|LS-Schalter)[^.;,]*?\bB(\d+)\b/gi,
  ];
  for (const pattern of untypedPatterns) {
    for (const match of sentence.matchAll(pattern)) {
      const ratingA = parseGermanNumber(match[1]!);
      if (!Number.isFinite(ratingA)) continue;
      const index = match.index ?? 0;
      const end = index + match[0].length;
      if (overlapsExisting(index, end)) continue;
      mentions.push({ ratingA, fuseType: null, raw: match[0], index, end });
    }
  }
  return mentions;
}

function findProseParityViolations(page: SeoPageContent, templateId: BeispielVorlageId): string[] {
  const template = TEMPLATES_DICT[templateId];
  if (!template) return [`Vorlage ${templateId} fehlt in TEMPLATES_DICT`];

  const typedFuses = new Set<string>();
  const liveEdges: Array<{ crossSection: number; fuseSize: number; fuseType: FuseType | null }> = [];

  for (const edge of template.edges) {
    const data = edge.data;
    if (!data || typeof data.fuseSize !== 'number') continue;
    const fuseType = isFuseType(data.fuseType) ? data.fuseType : null;
    if (fuseType) typedFuses.add(`${data.fuseSize}:${fuseType}`);
    if (typeof data.crossSection === 'number') {
      liveEdges.push({ crossSection: data.crossSection, fuseSize: data.fuseSize, fuseType });
    }
  }

  for (const node of template.nodes) {
    const data = (node.data ?? {}) as Record<string, unknown>;
    const isFuseNode = node.type === 'fuse' || (node.type === 'busbar' && data.fused === true);
    if (!isFuseNode) continue;
    if (typeof data.rating === 'number' && isFuseType(data.fuseType)) {
      typedFuses.add(`${data.rating}:${data.fuseType}`);
    }
  }

  const hydrated = mitVorlagenTabellen(page, templateId);
  const violations: string[] = [];

  for (const { source, text } of collectProseEntries(hydrated)) {
    for (const mention of extractExplicitFuseMentions(text)) {
      if (!isFuseTypeRatedForCurrent(mention.fuseType, mention.ratingA)) {
        violations.push(
          `${templateId} (${source}): "${mention.raw}" verstößt gegen FUSE_SPECS (${mention.fuseType}, ${mention.ratingA} A)`
        );
      }
      if (!typedFuses.has(`${mention.ratingA}:${mention.fuseType}`)) {
        violations.push(
          `${templateId} (${source}): "${mention.raw}" existiert nicht in TEMPLATES_DICT[${templateId}]`
        );
      }
    }

    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const gauges = Array.from(sentence.matchAll(/\b(\d+(?:,\d+)?)(?:\s+|-)?mm²/gi)).map((match) => ({
        gaugeMm2: parseGermanNumber(match[1]!),
        raw: match[0],
        index: match.index ?? 0,
      }));
      if (gauges.length === 0) continue;

      const fuses = extractFuseMentionsForGaugePairing(sentence);
      if (fuses.length === 0) continue;

      for (const gauge of gauges) {
        let nearest = fuses[0]!;
        let bestDist = Math.abs(nearest.index - gauge.index);
        for (const candidate of fuses.slice(1)) {
          const dist = Math.abs(candidate.index - gauge.index);
          if (dist < bestDist) {
            nearest = candidate;
            bestDist = dist;
          }
        }
        const matched = liveEdges.some(
          (edge) =>
            edge.crossSection === gauge.gaugeMm2 &&
            edge.fuseSize === nearest.ratingA &&
            (nearest.fuseType === null || edge.fuseType === nearest.fuseType)
        );
        if (!matched) {
          violations.push(
            `${templateId} (${source}): Querschnitt "${gauge.raw}" mit Sicherung "${nearest.raw}" passt zu keiner Kante in TEMPLATES_DICT[${templateId}]`
          );
        }
      }
    }
  }

  return violations;
}
