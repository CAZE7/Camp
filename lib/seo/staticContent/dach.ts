/**
 * lib/seo/staticContent/dach.ts — Gemeinsame Fachdaten und SEO-Texte der
 * statischen Werkzeugseite `/tools/dach/`.
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `app/tools/dach/validation.ts`, `app/tools/dach/dachSeoTexte.ts`,
 * `app/tools/dach/DachSeoContent.tsx` und `lib/seo/llms.ts`.
 */

import { vehicleTemplates } from '../../vehicleTemplates';
import type { ContentLink, ContentSection, FaqEntry } from '../types';

export const SAFE_MARGINS = {
  front: 15, // cm
  rear: 5, // cm
  left: 5, // cm
  right: 5, // cm
} as const;

export const SAFE_MARGIN_ROWS = [
  {
    edge: 'Vorderkante (Fahrerhaus)',
    marginCm: SAFE_MARGINS.front,
    reason: 'Stärkere Dachwölbung am Übergang zur Windschutzscheibe, Windgeräusche und Fahrtwind-Auftrieb.',
  },
  {
    edge: 'Hinterkante (Heck)',
    marginCm: SAFE_MARGINS.rear,
    reason: 'Abstand zu Hecktür-Scharnieren, Regenrinne und rückwärtiger Dachkrümmung.',
  },
  {
    edge: 'Linke Seitenkante',
    marginCm: SAFE_MARGINS.left,
    reason: 'Freiraum für Dachsicken, Markisenhalter und seitliche Wasserableitung.',
  },
  {
    edge: 'Rechte Seitenkante',
    marginCm: SAFE_MARGINS.right,
    reason: 'Freiraum für Markise (Schiebetürseite), Dachreling und Kabeldurchführung.',
  },
] as const;

export const DACH_FAQ: readonly FaqEntry[] = [
  {
    question: 'Warum hält die Safe Zone vorne mehr Abstand als hinten und seitlich?',
    answer: `An der Vorderkante verlangt die Prüfung ${SAFE_MARGINS.front} cm Abstand, während hinten, links und rechts jeweils ${SAFE_MARGINS.rear} cm genügen. Grund ist die stärkere Wölbung des Fahrerhaus-Übergangs sowie die Luftströmung an der Windschutzscheibe: Zu weit vorne montierte Solarmodule oder Dachluken erzeugen Windgeräusche, bieten Angriffsfläche für Fahrtwind und lassen sich auf dem gewölbten Blech schlechter dicht verkleben.`,
  },
  {
    question: 'Welche Fahrzeuge und Dachmaße sind im Werkzeug hinterlegt?',
    answer:
      'Hinterlegt sind zwölf gängige Kastenwagen- und Bus-Vorlagen: Fiat Ducato / Peugeot Boxer / Citroën Jumper (L1H1 bis L4H2 mit 140 cm nutzbarer Dachbreite), Mercedes-Benz Sprinter 906/907 (L1 bis L4 mit 135 cm Dachbreite), Ford Transit L2H2 und L3H3 (138 cm Dachbreite) sowie VW T6/T6.1 KR und LR (125 cm Dachbreite). Alle Werte bilden die nutzbare, ebene Dachfläche innerhalb der Dachsicken ab.',
  },
  {
    question: 'Wie werden Überlappungen und ungültige Platzierungen behandelt?',
    answer:
      'Jedes platzierte Solarmodul und Dachfenster wird live gegen die Safe-Zone-Grenzen und gegen alle übrigen Elemente geprüft. Ragt ein Modul über einen Rand hinaus, wird es als ungültig markiert und seine Wattzahl aus der Gesamtleistung herausgerechnet. Überschneiden sich zwei Elemente, erscheint eine Überlappungswarnung, damit keine mechanische Kollision oder dauerhafte Teilabschattung entsteht.',
  },
  {
    question: 'Wie viele Watt Solarleistung passen typischerweise auf einen Kastenwagen?',
    answer:
      'Das hängt von der Dachlänge und der Zahl der Dachfenster ab. Auf einem kompakten L1H1-Dach (267 × 140 cm) passen neben einer 40 × 40 cm Dachluke meist ein bis zwei Module mit zusammen 200 bis 300 Wp. Auf einem L3- oder L4-Sprinter oder Ducato mit über 370 cm Dachlänge lassen sich oft 500 bis 600 Wp unterbringen, wenn Luken und Lüfter kompakt angeordnet werden.',
  },
  {
    question: 'Wie übernehme ich die geplante Solarleistung in den 12V-Schaltplan?',
    answer:
      'Alle gültig innerhalb der Safe Zone platzierten Solarmodule werden automatisch zur gesamten Solarleistung summiert. Mit einem Klick auf den Schaltplan-Button wird dieser Wert lokal im Browser an den 12V-Planer übergeben, sodass MPPT-Laderegler, Leitungsquerschnitte und Sicherungen direkt auf deine Dachbelegung abgestimmt werden können.',
  },
];

function formatCm(meters: number): string {
  return `${Math.round(meters * 100)} cm`;
}

function formatAreaM2(lengthM: number, widthM: number): string {
  return `${(lengthM * widthM).toFixed(2).replace('.', ',')} m²`;
}

export function dachLlmsContent(): {
  sections: readonly ContentSection[];
  faq: readonly FaqEntry[];
  related: readonly ContentLink[];
} {
  const safeMarginTableRows = SAFE_MARGIN_ROWS.map((row) => [row.edge, `${row.marginCm} cm`, row.reason]);

  const vehicleTableRows = vehicleTemplates.map((vehicle) => {
    const safeLengthCm = Math.round(vehicle.roofLength * 100) - SAFE_MARGINS.front - SAFE_MARGINS.rear;
    const safeWidthCm = Math.round(vehicle.roofWidth * 100) - SAFE_MARGINS.left - SAFE_MARGINS.right;
    return [
      `${vehicle.brand} ${vehicle.model}`,
      vehicle.version,
      formatCm(vehicle.roofLength),
      formatCm(vehicle.roofWidth),
      `${safeLengthCm} × ${safeWidthCm} cm`,
      formatAreaM2(vehicle.roofLength, vehicle.roofWidth),
    ];
  });

  const sections: ContentSection[] = [
    {
      id: 'dach-methodik-titel',
      heading: 'Methodik der Dachplanung: Safe Zone, Belegung und Solarleistung',
      body: [
        'Eine saubere Dachbelegung entscheidet darüber, wie viel Solarleistung ohne Verschattung auf den Kastenwagen passt und ob Dachluken, Lüfter und Kabeldurchführungen kollisionsfrei montiert werden können. Das interaktive Werkzeug bildet die nutzbare, ebene Dachfläche gängiger Kastenwagen im Maßstab ab (2 px pro Zentimeter) und prüft jede platzierte Fläche live gegen Randabstände und gegenseitige Überlappungen.',
        'Standard-Solarmodule starten im Raster mit 100 × 60 cm (200 Wp), Dachfenster mit 40 × 40 cm; beide lassen sich in Länge, Breite, Leistung und Position in 5-cm-Schritten oder per Koordinaten anpassen. Nur vollständig innerhalb der Safe Zone liegende Solarmodule fließen in die Gesamtleistung ein, die anschließend direkt an den [12V-Schaltplan](/planer/) übergeben werden kann. Zur Ermittlung des nötigen Solarertrags hilft ergänzend der [Solaranlage-Rechner](/rechner/solaranlage/).',
      ],
    },
    {
      id: 'dach-abstaende-titel',
      heading: 'Safe-Zone-Randabstände (SAFE_MARGINS)',
      body: [
        'Die Validierung zieht an allen vier Dachkanten feste Sicherheitsabstände von der nutzbaren Fläche ab. Elemente, die diese Grenzen überschreiten, werden als ungültig markiert und aus der Solar-Gesamtleistung ausgeschlossen.',
      ],
      table: {
        caption: 'Verbindliche Mindestabstände der Safe-Zone-Prüfung auf allen Fahrzeugvorlagen.',
        head: ['Dachkante', 'Mindestabstand', 'Technischer Grund'],
        rows: safeMarginTableRows,
      },
    },
    {
      id: 'dach-fahrzeuge-titel',
      heading: 'Fahrzeug-Dachmaße im Überblick',
      body: [
        `Alle zwölf hinterlegten Fahrzeug-Vorlagen mit nutzbarer Dachlänge, Dachbreite, resultierender Safe Zone (nach Abzug von ${SAFE_MARGINS.front} cm vorne, ${SAFE_MARGINS.rear} cm hinten sowie jeweils ${SAFE_MARGINS.left} cm links und rechts) und Dachfläche.`,
      ],
      table: {
        caption:
          'Referenzmaße aus dem Fahrzeugkatalog (Fiat Ducato / PSA, Mercedes-Benz Sprinter, Ford Transit, VW T6/T6.1).',
        head: ['Fahrzeug', 'Variante', 'Dachlänge', 'Dachbreite', 'Safe Zone (L × B)', 'Dachfläche'],
        rows: vehicleTableRows,
      },
    },
  ];

  const related: ContentLink[] = [
    { href: '/planer/', label: '12V-Schaltplan' },
    { href: '/rechner/solaranlage/', label: 'Solaranlage-Rechner' },
  ];

  return {
    sections,
    faq: DACH_FAQ,
    related,
  };
}
