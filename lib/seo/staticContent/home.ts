/**
 * lib/seo/staticContent/home.ts — Gemeinsame Fachdaten und strukturierte
 * Inhalte der Startseite (`/`).
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `app/page.tsx` und `lib/seo/llms.ts` (über `staticContent/index.ts`).
 */

import { SYSTEM_VOLTAGES } from '../../cableSizing';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '../../verify/acScope';
import { formatHyphenatedVoltageList } from '../../voltageFormat';
import { RECHNER_LEISTE, RECHNER_LEISTE_HEADING, RECHNER_LEISTE_SUBTITLE } from '../rechnerLeiste';
import type { ContentLink, ContentSection, RichText } from '../types';

const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');

function formatGermanList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} und ${items[items.length - 1]}`;
}

const RECHNER_OVERVIEW_DESCRIPTION = `${formatGermanList(RECHNER_LEISTE.map((rechner) => rechner.label))}.`;

export type HomeToolIconId = 'zap' | 'sun' | 'flame' | 'calendarCheck';

export interface HomeToolCard {
  readonly title: string;
  readonly body: string;
  readonly href: string;
  readonly iconId: HomeToolIconId;
  readonly cta: string;
  readonly primary?: boolean;
  readonly recommended?: boolean;
}

export interface HomeGuideCard {
  readonly title: string;
  readonly body: string;
  readonly href: string;
  readonly meta: string;
  readonly facts: readonly string[];
}

export const HOME_LEAD =
  '12V-Planer ist dein Camper-Elektroplaner: Dach, Elektrik, Heizung und Sicherheit an einem Ort. Werkzeuge und Guides helfen dir beim strukturierten Ausbau.';

export const HOME_SUBLEAD =
  'Rechnerwerte unterstützen die Vorbereitung; fachliche Prüfung und Abnahme bleiben separat.';

export const HOME_RECOMMENDED_ORDER =
  'Empfohlene Reihenfolge: Fahrplan lesen → Dach planen → Schaltplan zeichnen → Heizlast prüfen.';

export const HOME_AC_SCOPE_LABEL = '230 V nur als Planungshilfe:';

export const HOME_GUIDES_LEAD =
  'Leitfäden zu Reihenfolge, Ausbau, Heizung und Zulassung — in der Reihenfolge, in der du sie brauchst.';

export const HOME_TOOLS: readonly HomeToolCard[] = [
  {
    title: 'Schaltplan',
    body: `${ALL_SYSTEM_HYPHEN_UND}Anlagen zeichnen, verkabeln, Stückliste erzeugen.`,
    href: '/planer/',
    iconId: 'zap',
    cta: 'Planer öffnen',
    primary: true,
  },
  {
    title: 'Dach-Planer',
    body: 'Solarpanels und Dachluken auf dem Fahrzeug platzieren, Gesamt-Watt ablesen.',
    href: '/tools/dach/',
    iconId: 'sun',
    cta: 'Dach planen',
  },
  {
    title: 'Heizlast',
    body: 'Benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur.',
    href: '/tools/heizung/',
    iconId: 'flame',
    cta: 'Heizlast prüfen',
  },
  {
    title: 'Ausbau-Fahrplan',
    body: 'Reihenfolge und Meilensteine für den Ausbau. Starte hier, wenn du keinen Plan hast.',
    href: '/guides/ausbau-fahrplan/',
    iconId: 'calendarCheck',
    cta: 'Fahrplan lesen',
    recommended: true,
  },
];

export const HOME_GUIDES: readonly HomeGuideCard[] = [
  {
    title: 'Camper-Ausbauguide',
    body: 'Wissen: Karosserie, Dämmung, Elektrik, Gas und TÜV — mit Normbezug und Praxiswerten.',
    href: '/guides/camper-ausbauguide/',
    meta: 'Technik',
    facts: ['Karosserie', 'Dämmung', '12 V', 'TÜV'],
  },
  {
    title: 'Ausbau-Fahrplan',
    body: 'Die Reihenfolge der Gewerke: was kommt wann, und welche Fehler dich zwei Schritte zurückwerfen.',
    href: '/guides/ausbau-fahrplan/',
    meta: 'Reihenfolge',
    facts: ['Vom Entkernen zum Möbelbau'],
  },
  {
    title: 'Holzausbau in sechs Schritten',
    body: 'Sechs Schritte für den Möbelbau.',
    href: '/guides/holzausbau/',
    meta: 'Möbelbau',
    facts: ['6 Schritte'],
  },
  {
    title: 'Ausbau-Dokumentation',
    body: 'Der eigene Camper: Elektrik-Schritte, Tabelle, Rechenbeispiel.',
    href: '/camper-ausbau/',
    meta: 'Praxis',
    facts: ['Rechenbeispiel'],
  },
];

export type HomeCollectionItem = {
  readonly name: string;
  readonly path: string;
};

/**
 * Deduplizierte geordnete Liste aller auf der Startseite sichtbaren Werkzeuge,
 * Schnellrechner und Leitfäden für `ItemList`-JSON-LD (`HOME_TOOLS`,
 * `RECHNER_LEISTE`, `HOME_GUIDES`). Bei Mehrfachnennung bleibt der erste
 * sichtbare Eintrag maßgeblich.
 */
export function homeCollectionItems(): readonly HomeCollectionItem[] {
  const candidates: readonly HomeCollectionItem[] = [
    ...HOME_TOOLS.map((tool) => ({ name: tool.title, path: tool.href })),
    ...RECHNER_LEISTE.map((rechner) => ({ name: rechner.label, path: rechner.href })),
    ...HOME_GUIDES.map((guide) => ({ name: guide.title, path: guide.href })),
  ];
  const seen = new Set<string>();
  const unique: HomeCollectionItem[] = [];
  for (const item of candidates) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    unique.push(item);
  }
  return unique;
}

export function homeLlmsContent(): {
  lead: RichText;
  sections: readonly ContentSection[];
  related: readonly ContentLink[];
} {
  const sections: ContentSection[] = [
    {
      id: 'werkzeuge',
      heading: 'Fokus-Themen',
      body: [HOME_RECOMMENDED_ORDER],
      links: HOME_TOOLS.map((tool) => ({
        href: tool.href,
        label: tool.title,
        description: tool.recommended ? `${tool.body} (Starte hier)` : tool.body,
      })),
      callout: {
        tone: 'warning',
        text: `${HOME_AC_SCOPE_LABEL} ${AC_230V_PRODUCT_SCOPE_NOTE}`,
      },
    },
    {
      id: 'rechner',
      heading: RECHNER_LEISTE_HEADING,
      body: [RECHNER_LEISTE_SUBTITLE],
      links: RECHNER_LEISTE.map((rechner) => ({
        href: rechner.href,
        label: rechner.label,
        description: rechner.detail,
      })),
    },
    {
      id: 'guides',
      heading: 'Wissen für den Ausbau',
      body: [HOME_GUIDES_LEAD],
      links: [
        ...HOME_GUIDES.map((guide) => ({
          href: guide.href,
          label: guide.title,
          description: `${guide.body} (${guide.meta}: ${guide.facts.join(', ')})`,
        })),
        {
          href: '/guides/',
          label: 'Zur Guides-Übersicht',
          description: 'Alle Leitfäden gesammelt in der empfohlenen Reihenfolge.',
        },
      ],
    },
  ];

  const related: ContentLink[] = [
    {
      href: '/planer/',
      label: 'Planer öffnen',
      description: 'Vom Überblick zum eigenen Schaltplan — Bauteile verbinden und Stückliste dokumentieren.',
    },
    {
      href: '/rechner/',
      label: 'Alle Rechner im Überblick',
      description: RECHNER_OVERVIEW_DESCRIPTION,
    },
    {
      href: '/guides/',
      label: 'Guides für den Camper-Ausbau',
      description: 'Leitfäden zu Reihenfolge, Technik mit Normbezug und Möbelbau.',
    },
  ];

  return {
    lead: `${HOME_LEAD} ${HOME_SUBLEAD}`,
    sections,
    related,
  };
}
