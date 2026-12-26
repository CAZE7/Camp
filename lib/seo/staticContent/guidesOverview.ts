/**
 * lib/seo/staticContent/guidesOverview.ts — Gemeinsame Fachdaten und
 * strukturierte Inhalte der Guides-Übersicht (`/guides/`).
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `app/guides/page.tsx` und `lib/seo/llms.ts` (über
 * `staticContent/index.ts`).
 */

import type { ContentLink, ContentSection, RichText } from '../types';

export type GuidesTopicIconId = 'zap' | 'ruler' | 'flame' | 'shieldCheck';

export interface GuidesOverviewItem {
  readonly href: string;
  readonly title: string;
  readonly body: string;
  readonly index: string;
  readonly meta: string;
  readonly facts: readonly string[];
  readonly featured?: boolean;
}

export interface GuidesOverviewTopic {
  readonly href: string;
  readonly title: string;
  readonly body: string;
  readonly iconId: GuidesTopicIconId;
}

export interface GuidesOverviewPrinciple {
  readonly heading: string;
  readonly body: string;
}

export const GUIDES_OVERVIEW_LEAD =
  'Drei Leitfäden für den Selbstausbau — in der Reihenfolge, in der du sie brauchst. Sie ordnen die Arbeit, bevor sie ins Detail gehen: erst wann etwas passiert, dann wie.';

export const GUIDES_OVERVIEW_DISCLAIMER =
  'Alle Angaben bereiten die Entscheidung vor. Sie ersetzen keine Planung durch eine Elektrofachkraft.';

export const GUIDES_OVERVIEW_ORDER_LEAD =
  'Fahrplan zuerst: Wer die Reihenfolge kennt, stellt die Detailfragen zum richtigen Zeitpunkt — nicht mittendrin.';

export const GUIDES_OVERVIEW_TOPICS_LEAD =
  'Jeder Leitfaden endet an einer Stelle, an der es weitergeht — in ein Thema, einen Rechner oder ein Werkzeug.';

export const GUIDES_OVERVIEW_ITEMS: readonly GuidesOverviewItem[] = [
  {
    href: '/guides/ausbau-fahrplan/',
    title: 'Ausbau-Fahrplan',
    body: 'Vom Entkernen bis zum Möbelbau: die Reihenfolge der Gewerke, mit den Fehlern, die dich sonst zwei Schritte zurückwerfen. Der Einstieg, wenn du noch keinen Plan hast.',
    index: '01',
    meta: 'Reihenfolge',
    facts: ['Vom Entkernen zum Möbelbau', 'Meilensteine'],
    featured: true,
  },
  {
    href: '/guides/camper-ausbauguide/',
    title: 'Camper-Ausbauguide',
    body: 'Wissen für den Ausbau: Karosserie, Dämmung, 12-V-Elektrik, Gas und TÜV — verständlich erklärt, mit Normbezug und Praxiswerten.',
    index: '02',
    meta: 'Technik',
    facts: ['Karosserie', 'Dämmung', '12 V', 'TÜV'],
  },
  {
    href: '/guides/holzausbau/',
    title: 'Holzausbau im Camper',
    body: 'Möbelbau in sechs Schritten: Unterkonstruktion, Wandverkleidung, Stauraum, Befestigung und Oberflächen — mit Materialwahl.',
    index: '03',
    meta: 'Möbelbau',
    facts: ['6 Schritte', 'Materialwahl'],
  },
];

/** Wohin es nach den Leitfäden geht — dieselben Ziele wie im Fuß. */
export const GUIDES_OVERVIEW_TOPICS: readonly GuidesOverviewTopic[] = [
  {
    href: '/camper-elektrik/',
    title: 'Camper-Elektrik',
    body: 'Das Thema von der Leitung bis zur Absicherung, Seite für Seite.',
    iconId: 'zap',
  },
  {
    href: '/camper-ausbau/',
    title: 'Ausbau dokumentieren',
    body: 'Ein realer Ausbau: Elektrik-Schritte, Tabelle und Rechenbeispiel.',
    iconId: 'ruler',
  },
  {
    href: '/heizung-daemmung/',
    title: 'Heizung & Dämmung',
    body: 'Heizlast, Dämmung und Heizsysteme — welche Leistung passt?',
    iconId: 'flame',
  },
  {
    href: '/wohnmobilzulassung/',
    title: 'Wohnmobilzulassung',
    body: 'TÜV, Nachweise für die 230-V-Anlage und Dokumente für die Abnahme.',
    iconId: 'shieldCheck',
  },
];

export const GUIDES_OVERVIEW_RECHNER_LINK: ContentLink = {
  href: '/rechner/',
  label: 'Zu den Rechnern',
  description: 'Zahlen statt Prosa: alle Einzelrechner für Elektrik, Heizlast und Dachbelegung.',
};

export const GUIDES_OVERVIEW_PRINCIPLES: readonly GuidesOverviewPrinciple[] = [
  {
    heading: 'Reihenfolge vor Detail.',
    body: 'Ein Ausbau scheitert selten an einer fehlenden Zahl, sondern an einem Schritt, der zu früh kam: Die Verkleidung ist zu, bevor die Leitung liegt. Die Guides nennen deshalb zuerst die Ordnung der Arbeit und erklären das einzelne Gewerk danach.',
  },
  {
    heading: 'Konservativ gerechnet.',
    body: 'Wo eine Annahme nötig ist, steht die vorsichtige: lieber ein Querschnitt mehr als einer zu wenig, lieber eine Sicherung unter der Kabelgrenze als darüber. Die Rechner im Werkzeugteil zeigen dieselbe Haltung — und nennen die Annahme, die sie treffen.',
  },
  {
    heading: 'Mit klarer Grenze.',
    body: 'Diese Seiten bereiten Entscheidungen vor, sie treffen sie nicht. Für Landstrom-Anlagen (230 V) gehören Errichtung und Prüfung in die Hände einer Elektrofachkraft; die Errichtung folgt DIN VDE 0100-721, die Erstprüfung DIN VDE 0100-600. Die Berechnungen hier sind Näherungen und ersetzen diese Prüfung nicht.',
  },
];

export function guidesOverviewLlmsContent(): {
  lead: RichText;
  sections: readonly ContentSection[];
  related: readonly ContentLink[];
} {
  const sections: ContentSection[] = [
    {
      id: 'reihenfolge',
      heading: 'In dieser Reihenfolge',
      body: [GUIDES_OVERVIEW_ORDER_LEAD],
      links: GUIDES_OVERVIEW_ITEMS.map((guide) => ({
        href: guide.href,
        label: `${guide.index} ${guide.title}`,
        description: `${guide.body} (${guide.meta}: ${guide.facts.join(', ')})`,
      })),
    },
    {
      id: 'vertiefung',
      heading: 'Wohin die Guides führen',
      body: [GUIDES_OVERVIEW_TOPICS_LEAD],
      links: [
        ...GUIDES_OVERVIEW_TOPICS.map((topic) => ({
          href: topic.href,
          label: topic.title,
          description: topic.body,
        })),
        GUIDES_OVERVIEW_RECHNER_LINK,
      ],
    },
    {
      id: 'haltung',
      heading: 'Wie diese Guides geschrieben sind',
      definitions: GUIDES_OVERVIEW_PRINCIPLES.map((principle) => ({
        term: principle.heading.replace(/\.$/, ''),
        description: principle.body,
      })),
    },
  ];

  const related: ContentLink[] = [
    {
      href: '/planer/',
      label: 'Planer öffnen',
      description:
        'Den Fahrplan in einen Schaltplan übersetzen: Bauteile verbinden und Querschnitt, Absicherung und Stückliste ablesen.',
    },
    {
      href: '/guides/ausbau-fahrplan/',
      label: 'Fahrplan lesen',
      description: 'Der Einstieg in die Reihenfolge der Gewerke.',
    },
  ];

  return {
    lead: `${GUIDES_OVERVIEW_LEAD} ${GUIDES_OVERVIEW_DISCLAIMER}`,
    sections,
    related,
  };
}
