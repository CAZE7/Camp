/**
 * lib/seo/staticContent/camperAusbauguide.ts — Gemeinsame Kapitel, Listen,
 * Hinweise und Verweise der statischen Flaggschiff-Seite
 * `/guides/camper-ausbauguide/`.
 *
 * Reine Datenschicht unter `lib/` (kein React, kein HTML): `page.tsx` rendert
 * daraus dieselbe Seitenstruktur inkl. `<Link>`, und `lib/seo/llms.ts`
 * serialisiert denselben Inhalt über `resolveRichText` in `llms-full.txt`.
 */

import type { ContentLink, ContentSection, RichText } from '../types';

export interface GuideLabeledItem {
  readonly label: string;
  readonly text: string;
}

export interface GuideCallout {
  readonly tone: 'warning' | 'critical';
  readonly items: readonly GuideLabeledItem[];
  readonly boldText?: boolean;
}

export interface GuideToolMaterialGrid {
  readonly toolsHeading: string;
  readonly tools: readonly GuideLabeledItem[];
  readonly materialsHeading: string;
  readonly materials: readonly GuideLabeledItem[];
}

export interface GuideAsideBox {
  readonly id: string;
  readonly heading: string;
  readonly intro: string;
  readonly links: readonly { readonly href: string; readonly label: string; readonly suffix: string }[];
}

export interface GuideSubsection {
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly orderedList?: readonly GuideLabeledItem[];
  readonly unorderedList?: readonly GuideLabeledItem[];
  readonly callout?: GuideCallout;
  readonly toolMaterialGrid?: GuideToolMaterialGrid;
}

export interface GuideChapter {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly subsections?: readonly GuideSubsection[];
  readonly callout?: GuideCallout;
  readonly aside?: GuideAsideBox;
}

export const CAMPER_AUSBAUGUIDE_INTRO = {
  heading: 'Worum es in diesem Guide geht',
  paragraphs: [
    'Der Ausbau eines Kastenwagens ist eine Kette von Entscheidungen: Fahrzeug, Grundriss, Dämmung, Leitungen, Heizung, Möbel und Zulassung. Wer eine Stufe überspringt, muss später zurückbauen. Dieser Guide ordnet die Arbeit und verweist für jede Zahl auf die Seite, die sie herleitet.',
    'Die Reihenfolge ist wichtiger als das einzelne Bauteil: Kabel und Leerrohre kommen vor die Dämmung, die Dämmung vor die Wandverkleidung, die Technik vor die Möbel. Die folgenden Abschnitte erklären, was wann entschieden wird — und wo eine Fachkraft gefragt ist. Maße und Materialangaben sind Erfahrungswerte; Herstellerangaben und die eigene Messung gehen vor.',
  ],
} as const;

export const CAMPER_AUSBAUGUIDE_CHAPTERS: readonly GuideChapter[] = [
  {
    id: 'bauablauf',
    heading: '1. Bauablauf und Reihenfolge',
    paragraphs: [
      'Ein Ausbau ohne Plan ist wie eine Fahrt ohne Navi: Man kommt irgendwo an, aber selten dort, wo man hinwollte. Wer die Reihenfolge der Gewerke missachtet, baut am Ende Dinge doppelt ab.',
    ],
    subsections: [
      {
        heading: '1.1 Der Bauablauf in der richtigen Reihenfolge',
        orderedList: [
          { label: 'Planung & Fahrzeugkauf:', text: 'Budget, Grundriss, Gewichtsreserve.' },
          {
            label: 'Entkernung & Rostvorsorge:',
            text: 'Trennwand (falls zulässig), Reinigung, Rostbehandlung.',
          },
          {
            label: 'Karosseriearbeiten:',
            text: 'Fenster, Dachluken, Landstromanschluss; Schnittkanten rostschützen.',
          },
          {
            label: 'Kabel- und Rohrwege planen:',
            text: 'Leerrohre und Trassen VOR der Dämmung setzen.',
          },
          { label: 'Dämmung:', text: 'Entdröhnung, Wärmedämmung, Hohlräume.' },
          {
            label: 'Unterkonstruktion & Boden:',
            text: 'Lattung, Holme verkleiden, Bodenplatte.',
          },
          {
            label: 'Technik-Installation (Rohbau):',
            text: 'Elektrik, Wasserleitungen, Standheizung; 230 V durch eine Elektrofachkraft.',
          },
          { label: 'Innenausbau (Hülle):', text: 'Wand- und Deckenverkleidung.' },
          {
            label: 'Möbelbau & Technik-Endmontage:',
            text: 'Schränke, Bett, Anschließen der Geräte.',
          },
          {
            label: 'TÜV & Abnahme:',
            text: 'Wohnmobilzulassung, Gasprüfung, 230-V-Erstprüfung.',
          },
        ],
        callout: {
          tone: 'warning',
          items: [
            {
              label: 'Planungstipp:',
              text: 'Zeichne einen Grundriss deines Vans (zum Beispiel in SketchUp oder Vanspace3D) und plane besonders die Kabelwege und Leerrohre.',
            },
            {
              label: 'Typischer Fehler:',
              text: 'Kabel lose in der Dämmung verlegen. Später willst du einen Schrank anschrauben, triffst ein unsichtbares Kabel und musst die halbe Wand wieder öffnen. Nutze Wellrohre und befestige sie am Blech.',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'fahrzeugwahl',
    heading: '2. Fahrzeugwahl und Vorbereitung',
    subsections: [
      {
        heading: '2.1 Fahrzeuggröße und Grundriss',
        paragraphs: [
          'Die Fahrzeuggröße bestimmt Grundriss, Zuladung und Alltagstauglichkeit. Ein Kastenwagen der Größe **H2/L2** (zum Beispiel Fiat Ducato) ist ein häufiger Kompromiss: rund 5,4 m Länge und gut 1,9 m Innenhöhe im Rohzustand. Die Maße unterscheiden sich je nach Hersteller und Aufbau; miss dein Fahrzeug selbst.',
        ],
        unorderedList: [
          {
            label: 'Stehhöhe:',
            text: 'Die Innenhöhe im Rohzustand liegt bei H2 je nach Modell bei etwa 1,9 m. Nach Bodenaufbau und Deckenverkleidung bleiben davon oft 5–10 cm weniger. Prüfe die Stehhöhe an der Stelle, an der du später stehen willst.',
          },
          {
            label: 'Breite:',
            text: 'Die Innenbreite entscheidet, ob ein Querbett passt. Ducato, Boxer und Jumper gehören zu den breiteren Kastenwagen; auch Sprinter, Crafter und Transit können je nach Modell und Ausbau ein Querbett aufnehmen. Miss die nutzbare Breite zwischen den Verkleidungen und rechne die Bettlänge abzüglich Dämmung.',
          },
        ],
        callout: {
          tone: 'critical',
          items: [
            {
              label: 'Stehhöhe mit Reserve planen:',
              text: 'Dämmung, Boden und Deckenverkleidung kosten mehrere Zentimeter. Wer die Höhe knapp plant, steht später mit gebeugtem Kopf.',
            },
          ],
        },
      },
      {
        heading: '2.2 Werkzeug und Material',
        paragraphs: [
          'Für die meisten Arbeitsschritte reichen Standardwerkzeuge; für dicke Kabel, Nietmuttern und Ausschnitte lohnt Spezialwerkzeug.',
        ],
        toolMaterialGrid: {
          toolsHeading: 'Wichtige Werkzeuge',
          tools: [
            {
              label: 'Blechknabber / Nibbler:',
              text: 'Für saubere Fensterausschnitte ohne Blechverzug.',
            },
            {
              label: 'Crimpzange (hydraulisch, 16–50 mm²):',
              text: 'Unerlässlich für dicke Batteriekabel.',
            },
            {
              label: 'Crimpzange (0,5–6 mm²):',
              text: 'Für Flachsteckerhülsen; Crimpen ist bei Vibrationen die übliche Verbindung.',
            },
            {
              label: 'Nietmutternzange (M4–M8):',
              text: 'Gewinde sicher im Blech verankern.',
            },
            {
              label: 'Multimeter:',
              text: 'Für Elektrik-Checks und Fehlersuche.',
            },
          ],
          materialsHeading: 'Wichtige Materialien',
          materials: [
            {
              label: 'Holz:',
              text: 'Siebdruckplatte für den Boden, Pappelsperrholz für Möbel; Stärke nach Last und Gewicht.',
            },
            {
              label: 'Kleber:',
              text: 'Konstruktionskleber, zum Beispiel SikaFlex 552 AT oder Dekasyl MS-5.',
            },
            {
              label: 'Dichtmasse:',
              text: 'dauerelastische Dichtmasse, zum Beispiel Dekaseal 8936.',
            },
            {
              label: 'Rostschutz:',
              text: 'nach Herstellervorgabe, zum Beispiel Brantho-Korrux 3in1.',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'karosserie',
    heading: '3. Karosserie & Außenhülle',
    paragraphs: [
      'Ausschnitte in Fenster, Dach und Karosserie sind der Punkt, an dem aus dem Transporter ein Camper wird. Sie müssen sauber, rostgeschützt und dicht ausgeführt werden — ein späterer Wassereintritt ist aufwendiger zu beheben als der Ausschnitt selbst.',
    ],
    subsections: [
      {
        heading: '3.1 Fenster und Dachluken einbauen',
        unorderedList: [
          {
            label: 'Ausschnitt:',
            text: 'Position anzeichnen und abkleben, an den Ecken vorbohren, mit Stichsäge oder Blechknabber schneiden. Prüfe vorher, ob der Ausschnitt die Karosserie versteift oder einen Rahmen braucht.',
          },
          {
            label: 'Schnittkante:',
            text: 'Sofort entgraten, reinigen und mit Rostschutz behandeln.',
          },
          {
            label: 'Abdichten:',
            text: 'Eine dauerelastische Dichtmasse verwenden, zum Beispiel Dekaseal 8936. Ein Konstruktionskleber ist zum Abdichten nicht gedacht.',
          },
        ],
        callout: {
          tone: 'warning',
          items: [
            {
              label: 'Typischer Fehler:',
              text: 'Den Holzrahmen vergessen. Das Blech ist dünn, die Klemmbreite der Fensterrahmen liegt je nach Modell oft bei 26–34 mm. Prüfe die Herstellervorgabe und setze den Rahmen von innen, bevor du das Fenster verschraubst.',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'daemmung',
    heading: '4. Dämmung',
    paragraphs: [
      'Dämmung hält Wärme im Fahrzeug und reduziert Kondenswasser an kalten Blechflächen. Sie verhindert Feuchtigkeit nicht allein: Lüften, eine trockene Konstruktion und sorgfältig ausgeführte Anschlüsse gehören dazu.',
    ],
    subsections: [
      {
        heading: '4.1 Materialien und Stärken',
        unorderedList: [
          {
            label: 'Alubutyl (Entdröhnung):',
            text: 'Nimmt Schwingungen aus dem Blech. Es reicht, **30–50 %** der Flächen zu bekleben; mehr bringt akustisch oft wenig, kostet aber Gewicht.',
          },
          {
            label: 'Geschlossenzellige Dämmung (Wärme):',
            text: 'Stärke nach verfügbarem Platz und Dämmziel. Hohlräume können mit geeignetem Dämmmaterial gefüllt werden; Schafwolle braucht eine trockene Konstruktion.',
          },
          {
            label: 'Wärmebrücken:',
            text: 'Blechteile, Holme und Fensterrahmen leiten Wärme besonders gut. Unterbrich diese Wege, wo es möglich ist.',
          },
        ],
      },
    ],
  },
  {
    id: 'elektrik',
    heading: '5. Elektrik',
    subsections: [
      {
        heading: '5.1 230-V-Anlage und Sicherheit',
        paragraphs: [
          'Für 230-V-Anlagen im Fahrzeug gilt DIN VDE 0100-721. Errichtung und Prüfung gehören in die Hände einer Elektrofachkraft; der Plan allein ersetzt sie nicht.',
        ],
        unorderedList: [
          {
            label: 'FI-Schutz:',
            text: 'Erforderlich ist ein FI-Schutz mit 30 mA; ob ein zweipoliger RCBO nötig ist, legt die Elektrofachkraft nach DIN VDE 0100-721 fest.',
          },
          {
            label: 'Leitung:',
            text: 'Für die Landstromzuleitung ist H07RN-F 2,5 mm² üblich; interne Leitungen flexibel und flammwidrig ausführen. Massive NYM-Leiter sind im Fahrzeug ungeeignet.',
          },
          {
            label: 'Litzenenden:',
            text: 'Mit Aderendhülsen versehen; Verzinnen ist an Schraubklemmen nicht üblich, weil die Verbindung unter Druck nachgeben kann.',
          },
        ],
      },
      {
        heading: '5.2 Kabelquerschnitt',
        paragraphs: [
          'Der Querschnitt folgt aus Strom, Leitungslänge und zulässigem Spannungsfall. Für eine Kompressor-Kühlbox mit 4–5 A sind auf 5 m 2,5 mm² eine übliche Größe; prüfe den Wert mit dem Rechner, weil Länge und Spannungsfall die Wahl bestimmen.',
        ],
        callout: {
          tone: 'warning',
          items: [
            {
              label: 'Sicherung:',
              text: 'Sie sitzt so nah wie möglich am Batteriepol und schützt die Leitung, nicht das Gerät am Ende.',
            },
          ],
        },
      },
    ],
    aside: {
      id: 'guide-elektrik-titel',
      heading: 'Weiterlesen: Elektrik im Detail',
      intro:
        'Kabelquerschnitt, Sicherung und Spannungsfall hängen zusammen — diese Seiten rechnen sie einzeln durch, mit Formel, Normreihe und Beispiel:',
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für 12 V berechnen',
          suffix: ' — Formel, Normreihe und Rechner.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherung und Leitung richtig paaren',
          suffix: ' — Ort, Größe und Abschaltvermögen.',
        },
        {
          href: '/planer/',
          label: 'Anlage im 12V-Planer zeichnen',
          suffix: ' — jede Leitung geprüft, Stückliste inklusive.',
        },
      ],
    },
  },
  {
    id: 'klima-heizung',
    heading: '6. Klima & Heizung',
    paragraphs: [
      'Eine **Diesel-Standheizung mit 2 kW** ist für einen gut gedämmten H2/L2 oft ausreichend. Eine 4-kW-Heizung ist meist überdimensioniert und taktet häufiger; ob das die Brennkammer belastet, hängt von der Modulationsgrenze des Geräts ab. Die nötige Leistung lässt sich mit dem Heizlast-Rechner abschätzen.',
    ],
  },
  {
    id: 'innenausbau',
    heading: '7. Innenausbau (Boden, Wände, Möbel)',
    paragraphs: [
      'Für den Möbelbau ist leichtes Sperrholz üblich, oft Pappel. Verbindungen mit Taschenloch oder Alu-Profilen sind vibrationsfester als einfache Schrauben. Jedes Bauteil wird an der Unterkonstruktion befestigt; jedes Kilogramm zählt bei der Zuladung.',
    ],
  },
  {
    id: 'zulassung',
    heading: '8. Zulassung & Sicherheit',
    paragraphs: [
      'Für die Umschreibung zum Wohnmobil prüft der TÜV je nach Fahrzeug und Prüfstelle eine Reihe von Merkmalen — unter anderem Tisch, Schlafplatz, Sitzgelegenheit, Stauraum, Kochgelegenheit, Fenster und Lüftung. Eine formale Stehhöhe ist keine allgemeine Voraussetzung; einzelne Prüfer achten auf eine nutzbare Höhe. Die genauen Anforderungen stehen auf der Seite Wohnmobilzulassung; kläre sie vor dem Ausbau mit der Prüfstelle.',
    ],
    callout: {
      tone: 'critical',
      boldText: true,
      items: [
        {
          label: '',
          text: 'Die zulässige Gesamtmasse umfasst Fahrzeug, Ausbau, Wasser, Gepäck und Passagiere. Wiege den Ausbau vor der Zulassung; eine Reserve für Wasser und Gepäck bleibt nötig.',
        },
      ],
    },
  },
];

export const CAMPER_AUSBAUGUIDE_CTA = {
  heading: 'Weiter zum Ausbau-Fahrplan',
  body: 'Der Fahrplan ordnet die Gewerke; der 12V-Planer rechnet die Elektrik. Beide Seiten bauen auf denselben Annahmen auf.',
  href: '/guides/ausbau-fahrplan/',
  label: 'Weiter zum Ausbau-Fahrplan',
} as const;

function formatLabeledItem(item: GuideLabeledItem): string {
  return item.label ? `**${item.label}** ${item.text}` : item.text;
}

export function camperAusbauguideLlmsContent(): {
  sections: readonly ContentSection[];
  related: readonly ContentLink[];
} {
  const sections: ContentSection[] = [
    {
      id: 'worum-es-geht',
      heading: CAMPER_AUSBAUGUIDE_INTRO.heading,
      body: CAMPER_AUSBAUGUIDE_INTRO.paragraphs,
    },
  ];

  for (const chapter of CAMPER_AUSBAUGUIDE_CHAPTERS) {
    const subsections: { heading: string; body: readonly RichText[] }[] = [];

    for (const sub of chapter.subsections ?? []) {
      const subBody: RichText[] = [];
      if (sub.paragraphs) {
        subBody.push(...sub.paragraphs);
      }
      if (sub.orderedList) {
        subBody.push(sub.orderedList.map((item, idx) => `${idx + 1}. ${formatLabeledItem(item)}`).join('\n'));
      }
      if (sub.unorderedList) {
        subBody.push(sub.unorderedList.map((item) => `- ${formatLabeledItem(item)}`).join('\n'));
      }
      if (sub.toolMaterialGrid) {
        subBody.push(
          `**${sub.toolMaterialGrid.toolsHeading}**\n${sub.toolMaterialGrid.tools
            .map((item) => `- ${formatLabeledItem(item)}`)
            .join('\n')}`,
          `**${sub.toolMaterialGrid.materialsHeading}**\n${sub.toolMaterialGrid.materials
            .map((item) => `- ${formatLabeledItem(item)}`)
            .join('\n')}`
        );
      }
      if (sub.callout) {
        for (const item of sub.callout.items) {
          subBody.push(`> ${formatLabeledItem(item)}`);
        }
      }
      subsections.push({ heading: sub.heading, body: subBody });
    }

    const links: ContentLink[] | undefined = chapter.aside
      ? chapter.aside.links.map((link) => ({
          href: link.href,
          label: link.label,
          description: link.suffix.replace(/^\s*—\s*/, ''),
        }))
      : undefined;

    const callout = chapter.callout
      ? {
          tone: 'warning' as const,
          text: chapter.callout.items.map(formatLabeledItem).join(' '),
        }
      : undefined;

    sections.push({
      id: chapter.id,
      heading: chapter.heading,
      ...(chapter.paragraphs ? { body: chapter.paragraphs } : {}),
      ...(subsections.length > 0 ? { subsections } : {}),
      ...(callout ? { callout } : {}),
      ...(links ? { links } : {}),
    });
  }

  const related: ContentLink[] = [
    { href: '/guides/', label: 'Alle Guides' },
    {
      href: CAMPER_AUSBAUGUIDE_CTA.href,
      label: CAMPER_AUSBAUGUIDE_CTA.label,
      description: CAMPER_AUSBAUGUIDE_CTA.body,
    },
  ];

  return { sections, related };
}
