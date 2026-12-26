/**
 * lib/seo/staticContent/ausbauFahrplan.ts — Gemeinsame Ausbauphasen der
 * statischen Flaggschiff-Seite `/guides/ausbau-fahrplan/`.
 */

import type { ContentLink, ContentSection, RichText } from '../types';

export interface AusbauFahrplanStep {
  id: string;
  title: string;
  ziel: string;
  warumJetzt: string;
  werkzeugMaterial: string[];
  schrittFuerSchritt: string[];
  typischeFehler: string;
  kaufhilfe?: string;
  zusatzInfo?: string;
  comparison?: {
    title: string;
    items: {
      name: string;
      description: string;
    }[];
  };
  links?: readonly ContentLink[];
}

export const AUSBAU_FAHRPLAN_LEAD =
  'Planung, Rostschutz, Fenster, Kabel, Dämmung, Boden, Wände, Möbel, Küche.';

export const AUSBAU_FAHRPLAN_STEPS: readonly AusbauFahrplanStep[] = [
  {
    id: 'planung',
    title: '1. Planung',
    ziel: 'Einen detaillierten Grundriss und eine realistische Budgetkalkulation erstellen.',
    warumJetzt:
      'Fehler in der Planung sind später teuer und schwer zu korrigieren. Die Basis für jeden Ausbau.',
    werkzeugMaterial: ['Papier & Stift', 'Maßband', 'Klebeband (um den Grundriss im Transporter abzukleben)'],
    schrittFuerSchritt: [
      'Ausmessen des leeren Kastenwagens',
      'Erstellen eines Grundrisses',
      'Festlegen der wichtigsten Komponenten (Bett, Küche, Bad)',
      'Budgetplan aufstellen',
    ],
    typischeFehler:
      'Zu eng kalkuliert! Das Bett ist zu kurz oder wichtige Komponenten passen nicht nebeneinander.',
    kaufhilfe: 'Nutze eine 3D-Software oder Online-Planer für präzise Skizzen.',
  },
  {
    id: 'rostschutz',
    title: '2. Rostschutz & Hohlraumversiegelung',
    ziel: 'Das Blech vor zukünftigem Rost schützen, besonders an schwer zugänglichen Stellen.',
    warumJetzt: 'Später sind die Hohlräume von der Dämmung und Verkleidung verdeckt.',
    werkzeugMaterial: [
      'Rostumwandler',
      'Hohlraumversiegelung (z.B. Fluid Film)',
      'Schleifpapier',
      'Bremsenreiniger',
    ],
    schrittFuerSchritt: [
      'Komplette Reinigung des Innenraums',
      'Abschleifen von vorhandenem Rost',
      'Rostumwandler auftragen',
      'Hohlräume großzügig versiegeln',
    ],
    typischeFehler: 'Schlechte Vorreinigung, sodass die Versiegelung nicht richtig haftet.',
    kaufhilfe: 'Fluid Film oder Mike Sanders sind bewährte Produkte für den Camper-Ausbau.',
  },
  {
    id: 'fenster',
    title: '3. Fenster & Dachluken',
    ziel: 'Mehr Licht und Luft in den Camper bringen, ohne dass Feuchtigkeit eindringt.',
    warumJetzt: 'Metallspäne fallen an, die man vor der Dämmung leichter wegsaugen kann.',
    werkzeugMaterial: [
      'Stichsäge mit feinem Metallblatt',
      'Sikaflex/Dekaseal',
      'Rostschutzgrundierung',
      'Feile',
    ],
    schrittFuerSchritt: [
      'Position anzeichnen und abkleben',
      'Ausschnitt sägen (Schutzbrille tragen!)',
      'Schnittkante entgratet, gereinigt und mit Rostschutz behandelt werden',
      'Holzrahmen innen anfertigen',
      'Fenster/Dachluke lückenlos abdichten und einsetzen',
    ],
    typischeFehler:
      'Falsches Dichtmittel: Dekaseal 8936 bleibt dauerelastisch; Sikaflex 252 ist ein Kleber und für eine lösbare Fensterdichtung nicht gedacht.',
    zusatzInfo:
      'Beim Fenstereinbau muss die Schnittkante entgratet, gereinigt und mit Rostschutz behandelt werden. Die Dichtung muss lückenlos sitzen, damit weder Zugluft noch Feuchtigkeit eindringen.',
    comparison: {
      title: 'Vergleich: Fenster & Lüftung',
      items: [
        {
          name: 'Fenster',
          description:
            'Doppelt verglaste Camperfenster mit sauberer Rahmenmontage; Schnittkanten rostschützen und vollständig abdichten.',
        },
        {
          name: 'Lüftung',
          description:
            'Fenstergrößen und Positionen so planen, dass Durchzug möglich ist; über der Kochstelle ist eine Dachluke sinnvoll (häufige Größe: 40 × 40 cm).',
        },
      ],
    },
  },
  {
    id: 'elektrik',
    title: '4. Elektrik-Vorbereitung',
    ziel: 'Alle Kabel und Leerrohre an die richtigen Stellen im Camper legen.',
    warumJetzt: 'Vor der Dämmung und der Wandverkleidung; danach ist das unsichtbare Verlegen unmöglich.',
    werkzeugMaterial: ['Wellrohre', 'Kabelzange', 'Kabel in passenden Querschnitten', 'Kabelbinder'],
    schrittFuerSchritt: [
      'Verbraucher-Positionen festlegen (Licht, USB, Kühlschrank)',
      'Leerrohre verlegen',
      'Kabel einziehen',
      'Ausreichend Kabellänge als Reserve lassen',
    ],
    typischeFehler:
      'Zu dünne Kabelquerschnitte gewählt: Der Spannungsfall steigt, und eine unzureichend geschützte Leitung kann sich erwärmen. Querschnitt nach Strom und Länge dimensionieren und die Sicherung auf die Leitung abstimmen.',
    kaufhilfe:
      'Nutze den 12V-Planer, um Kabelquerschnitte und Komponenten für deine Verbraucher zu bestimmen.',
  },
  {
    id: 'daemmung',
    title: '5. Dämmung',
    ziel: 'Kondenswasser vermeiden und angenehme Temperaturen im Sommer sowie Winter schaffen.',
    warumJetzt: 'Nachdem Kabel und Leerrohre liegen, wird das Blech gedämmt.',
    werkzeugMaterial: [
      'Armaflex/Kautschuk',
      'Schere/Cutter',
      'Bremsenreiniger zum Entfetten',
      'Alubutyl (optional zur Schalldämmung)',
    ],
    schrittFuerSchritt: [
      'Blech entfetten',
      'Optional: Alubutyl gegen Dröhnen kleben',
      'Dämmung vollflächig aufkleben',
      'Stöße und Kanten abkleben',
    ],
    typischeFehler: 'Luftblasen unter der Dämmung, wo sich Kondenswasser sammeln und Rost bilden kann.',
    comparison: {
      title: 'Vergleich: Dämmstoffe',
      items: [
        {
          name: 'Armaflex/Kautschuk',
          description:
            'Standardempfehlung für Wände und Dach. Leicht zu verarbeiten und geschlossenzellig (nimmt keine Feuchtigkeit auf).',
        },
        {
          name: 'Mineralwolle',
          description:
            'Nur mit luftdicht ausgeführter Dampfbremse verwenden; sonst kann Feuchte im Aufbau kondensieren.',
        },
        {
          name: 'Schafwolle',
          description:
            'Naturmaterial, das Feuchtigkeit aufnehmen und wieder abgeben kann. Es braucht eine trockene Konstruktion und sorgfältige Verarbeitung.',
        },
      ],
    },
  },
  {
    id: 'boden',
    title: '6. Boden',
    ziel: 'Einen geraden, stabilen und isolierten Untergrund für Möbel schaffen.',
    warumJetzt: 'Die Basis für den restlichen Aufbau; Möbel müssen gerade stehen.',
    werkzeugMaterial: [
      'XPS/EPS Platten',
      'OSB oder Siebdruckplatten',
      'Bodenbelag (z.B. PVC)',
      'Holzleisten',
    ],
    schrittFuerSchritt: [
      'Lattengerüst auf das Bodenblech kleben',
      'Zwischenräume dämmen',
      'Bodenplatte zuschneiden und verschrauben',
      'Bodenbelag verlegen',
    ],
    typischeFehler:
      'Bodenplatte knarrt, weil die Unterkonstruktion nicht ordentlich verklebt/verschraubt ist.',
  },
  {
    id: 'wand-decke',
    title: '7. Wand- und Deckenverkleidung',
    ziel: 'Den Wohnraum optisch ansprechend und wohnlich gestalten.',
    warumJetzt: 'Der Rohbau ist abgeschlossen, jetzt wird es gemütlich.',
    werkzeugMaterial: ['Profilholz/Sperrholz', 'Akkuschrauber', 'Stichsäge', 'Holzlasur'],
    schrittFuerSchritt: [
      'Unterkonstruktion (Latten) anbringen',
      'Kabeldurchführungen markieren',
      'Holzpaneele zuschneiden und anschrauben/nageln',
      'Holz behandeln (Ölen/Lasieren)',
    ],
    typischeFehler:
      'Keine Dehnungsfugen gelassen! Holz arbeitet und kann sich wellen, wenn es zu eng verlegt wird.',
  },
  {
    id: 'moebelbau',
    title: '8. Möbelbau',
    ziel: 'Stauraum, Bett und Küche nach den eigenen Bedürfnissen bauen.',
    warumJetzt: 'Die Hülle ist fertig, jetzt kommt die Einrichtung.',
    werkzeugMaterial: ['Pappelsperrholz (leicht!)', 'Scharniere/Auszüge', 'Holzleim', 'Winkel'],
    schrittFuerSchritt: [
      'Gerüst aus Konstruktionsholz bauen',
      'Verkleidung mit leichtem Holz',
      'Türen und Schubladen einpassen',
      'Möbel fest mit der Karosserie (Unterkonstruktion) verschrauben',
    ],
    typischeFehler: 'Möbel aus schwerem MDF oder Spanplatten gebaut – das kostet viel Zuladung.',
    kaufhilfe: 'Pappelsperrholz (12–15 mm) ist der Standard im Camperbau, da es leicht ist.',
  },
  {
    id: 'kueche-kuehlschrank',
    title: '9. Küche & Kühlschrank',
    ziel: 'Lebensmittel kühlen und kochen können.',
    warumJetzt: 'Der letzte große Schritt, bevor es an die Details geht.',
    werkzeugMaterial: ['Wasserkanister', 'Spülbecken', 'Kühlschrank', 'Gaskocher/Induktion'],
    schrittFuerSchritt: [
      'Spülbecken in Arbeitsplatte einlassen',
      'Frisch- und Abwasserkanister anschließen',
      'Kühlschrank anschließen',
      'Kochfeld installieren',
    ],
    typischeFehler:
      'Kühlschrank ohne ausreichende Hinterlüftung eingebaut, was zu Hitzestau und hohem Stromverbrauch führt.',
    comparison: {
      title: 'Vergleich: Kühlschrank-Systeme',
      items: [
        {
          name: 'Kompressor',
          description:
            'Beste Allround-Lösung für starke Kühlung ohne Karosserie-Lüftungsöffnungen. Benötigt meist 12 V Strom.',
        },
        {
          name: 'Absorber',
          description:
            'Gute Budget-/Gas-Lösung mit 230 V, 12 V und Gasbetrieb. Kühlt aber bei hohen Außentemperaturen schlechter.',
        },
      ],
    },
    links: [
      {
        href: '/camper-elektrik/kuehlschrank-12v/',
        label: '12-V-Kühlschrank im Camper verkabeln & absichern',
        description:
          'Kompressor vs. Absorber, Kabelquerschnitte, Unterspannungs-Diagnose, AES/D+ und Umrüstung.',
      },
    ],
  },
];

export function ausbauFahrplanLlmsContent(): {
  lead: RichText;
  sections: readonly ContentSection[];
  related: readonly ContentLink[];
} {
  const sections: ContentSection[] = AUSBAU_FAHRPLAN_STEPS.map((step) => {
    const definitions: { term: string; description: RichText }[] = [
      { term: 'Ziel', description: step.ziel },
      { term: 'Warum jetzt?', description: step.warumJetzt },
      { term: 'Werkzeug & Material', description: step.werkzeugMaterial.join(', ') },
    ];
    if (step.zusatzInfo) {
      definitions.push({ term: 'Zusatzinfo', description: step.zusatzInfo });
    }
    if (step.kaufhilfe) {
      definitions.push({ term: 'Kaufhilfe', description: step.kaufhilfe });
    }

    const subsections = step.comparison
      ? [
          {
            heading: step.comparison.title,
            body: step.comparison.items.map((item) => `**${item.name}:** ${item.description}`),
          },
        ]
      : undefined;

    return {
      id: step.id,
      heading: step.title,
      definitions,
      list: { ordered: true, items: step.schrittFuerSchritt },
      callout: { tone: 'warning', text: `Typische Fehler: ${step.typischeFehler}` },
      ...(subsections ? { subsections } : {}),
      ...(step.links ? { links: step.links } : {}),
    };
  });

  const related: ContentLink[] = [
    { href: '/guides/', label: 'Alle Guides' },
    { href: '/guides/holzausbau/', label: 'Holzausbau' },
    { href: '/planer/', label: 'Schaltplan zeichnen' },
  ];

  return {
    lead: AUSBAU_FAHRPLAN_LEAD,
    sections,
    related,
  };
}
