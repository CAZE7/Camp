/**
 * lib/seo/content/kuehlschrank-12v.ts — Themenseite `/camper-elektrik/kuehlschrank-12v/`.
 *
 * Praxis- und Diagnoseleitfaden für 12-V-Kühlschränke und Kühlboxen im Camper:
 * Kompressor vs. Absorber, Unterspannungsabschaltung (Batteriewächter & Anlaufstrom),
 * gerechnete Kabelquerschnitte und Sicherungsgrenzen, AES/D+-Steuerung (EBL, Victron MPPT,
 * 230-V-NVS-Trennung) sowie Umrüstung von Absorber auf Kompressor.
 *
 * Alle Querschnitte, Spannungsfälle und Sicherungsgrenzen in Tabellen, Fließtext
 * und FAQ stammen direkt aus `lib/cableSizing.ts` und `lib/electrical.ts`.
 */

import { sizeCable } from '@/lib/cableSizing';
import {
  DERATE_FACTOR,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  calculateMaxFuse,
} from '@/lib/electrical';

import type { SeoPageContent } from '../types';

/** Deutsche Schreibweise für Zahlen im Fließtext und in Tabellenzellen. */
const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

/** Derating als Text — abgeleitet aus der Modellkonstante. */
const DERATING_DE = DERATE_FACTOR.toFixed(1).replace('.', ',');

/** Maximal zulässiger ungeschützter Abstand ab Batteriepol in cm (Modellwert). */
const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

/** Beschriftung des bestimmenden Kriteriums aus `sizeCable`. */
const CRITERION_LABELS: Record<string, string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Norm-Minimum',
};

/**
 * Typische 12-V-Kühlschrank-Leitungen (einfache Länge, 12 V Nennspannung):
 * - Kompressor-Kühlboxen / -Kühlschränke (4–6 A Dauerbetrieb)
 * - Absorber-Kühlschränke im 12-V-Fahrbetrieb (10–15 A Heizpatrone)
 */
export const KUEHLSCHRANK_KABEL_BEISPIELE: readonly {
  einsatzfall: string;
  currentA: number;
  lengthM: number;
}[] = [
  { einsatzfall: 'Kompressor-Kühlbox (4 A, kurzer Weg im Sitzkasten)', currentA: 4, lengthM: 2 },
  { einsatzfall: 'Kompressor-Kühlbox / -Schrank (5 A, mittlere Strecke)', currentA: 5, lengthM: 4 },
  { einsatzfall: 'Kompressor-Kühlschrank (6 A, Küche im Heck)', currentA: 6, lengthM: 6 },
  { einsatzfall: 'Kompressor-Kühlschrank (6 A, langer Kastenwagen L3/L4)', currentA: 6, lengthM: 7.5 },
  { einsatzfall: 'Absorber 12-V-Heizpatrone (10 A, ca. 120 W, D+-Zweig)', currentA: 10, lengthM: 4 },
  { einsatzfall: 'Absorber 12-V-Heizpatrone (12 A, ca. 145 W, mittlere Strecke)', currentA: 12, lengthM: 5 },
  { einsatzfall: 'Großer Absorber (15 A, ca. 180 W, langer Weg zum EBL)', currentA: 15, lengthM: 7.5 },
];

/** Sicherungswert im deutschen Format (z. B. 7,5 A statt 7.5 A). */
const formatFuse = (fuseA: number | null): string =>
  fuseA === null ? '—' : `${de(fuseA, fuseA % 1 === 0 ? 0 : 1)} A`;

const KUEHLSCHRANK_KABEL_ROWS = KUEHLSCHRANK_KABEL_BEISPIELE.map(({ einsatzfall, currentA, lengthM }) => {
  const sizing = sizeCable(currentA, lengthM);
  return [
    einsatzfall,
    `${currentA} A`,
    `${de(lengthM, lengthM % 1 === 0 ? 0 : 1)} m`,
    `${de(sizing.crossSectionMm2)} mm²`,
    `${de(sizing.voltageDropPercent)} %`,
    formatFuse(sizing.fuseA),
    CRITERION_LABELS[sizing.criterion] ?? sizing.criterion,
  ];
});

/** Größte zulässige Sicherung je Querschnitt — direkt aus `calculateMaxFuse`. */
const maxSicherung = (crossSectionMm2: number): string => `${calculateMaxFuse(crossSectionMm2)} A`;

const FUSE_LIMIT_ROWS = [1.5, 2.5, 4, 6, 10, 16].map((sectionMm2) => [
  `${de(sectionMm2)} mm²`,
  maxSicherung(sectionMm2),
]);

const KOMPRESSOR_5A_4M = sizeCable(5, 4);
const KOMPRESSOR_6A_6M = sizeCable(6, 6);
const ABSORBER_12A_5M = sizeCable(12, 5);
const ABSORBER_15A_7_5M = sizeCable(15, 7.5);

/** Typische Batteriewächter-Stufen gängiger 12-V-Kompressorgeräte (Beispielwerte; Datenblatt maßgeblich). */
const BATTERIEWAECHTER_ROWS: readonly (readonly string[])[] = [
  [
    'Low (niedrig)',
    'ca. 10,4 V',
    'ca. 11,7 V',
    'Oft für reine Aufbaubatterien (LiFePO4 / AGM) genutzt, damit kurze Anlaufspitzen nicht sofort abschalten',
  ],
  [
    'Med (mittel)',
    'ca. 11,1 V',
    'ca. 12,2 V',
    'Standard-Kompromiss für AGM-Aufbaubatterien mit moderater Entladetiefe',
  ],
  [
    'High (hoch)',
    'ca. 11,8 V',
    'ca. 12,6 V',
    'Schutz für Starterbatterien — an dünnen Leitungen häufige Ursache für sporadische Abschaltungen',
  ],
];

const VERGLEICH_KOMPRESSOR_ABSORBER_ROWS: readonly (readonly string[])[] = [
  [
    '12-V-Versorgungszweig',
    'Dauerplus über eigene Sicherung direkt von der Aufbaubatterie bzw. 12-V-Verteilung',
    'Geschalteter 12-V-Fahrbetrieb über D+-Relais (EBL oder Trennrelais), nur bei laufendem Motor',
  ],
  [
    'Typischer 12-V-Betriebsstrom',
    'ca. 3,5–6 A im Lauf, getaktet (Einschaltdauer ca. 30–50 % je nach Umgebungstemperatur)',
    'ca. 10–15 A Dauerstrom (120–180 W Heizpatrone) ohne Taktung im 12-V-Betrieb',
  ],
  [
    'Anlaufstrom / Einschaltspitze',
    'Kurzzeitig das 3- bis 5-Fache des Nennstroms beim Kompressorstart',
    'Rein ohmsche Heizpatrone ohne nennenswerte Anlaufspitze',
  ],
  [
    'Autarker Standbetrieb',
    'Ideal über LiFePO4 und Solar (ca. 350–550 Wh/Tag als Richtwert im Sommer)',
    'Im Stand über Gas oder 230-V-Landstrom; 12-V-Betrieb im Stand entlädt Batterien extrem schnell',
  ],
];

const FAQ_KABELQUERSCHNITT =
  `Im Modell dieser Seite gelten ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Spannungsfall (einfache Länge intern ` +
  `für Hin- und Rückleitung verdoppelt) und DIN VDE 0298-4 mit Derating ${DERATING_DE}. Für einen ` +
  `Kompressor-Kühlschrank mit 5 A über 4 m einfache Länge ergibt das ` +
  `${de(KOMPRESSOR_5A_4M.crossSectionMm2)} mm² (${de(KOMPRESSOR_5A_4M.voltageDropPercent)} % ` +
  `Spannungsfall, Sicherung ${KOMPRESSOR_5A_4M.fuseA ?? '—'} A), bei 6 A über 6 m ` +
  `${de(KOMPRESSOR_6A_6M.crossSectionMm2)} mm². Ein Absorber mit 12 A über 5 m verlangt ` +
  `${de(ABSORBER_12A_5M.crossSectionMm2)} mm² (${de(ABSORBER_12A_5M.voltageDropPercent)} % ` +
  `Spannungsfall, Sicherung ${ABSORBER_12A_5M.fuseA ?? '—'} A), bei 15 A über 7,5 m ` +
  `${de(ABSORBER_15A_7_5M.crossSectionMm2)} mm².`;

export const KUEHLSCHRANK_12V_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/kuehlschrank-12v/',
  slug: 'kuehlschrank-12v',
  topicId: 'kuehlschrank-12v',
  kind: 'cluster',
  title: '12-V-Kühlschrank im Camper: Kabel, Unterspannung & AES/D+',
  absoluteTitle: true,
  description:
    '12-V-Kühlschrank im Camper verkabeln: Kompressor vs. Absorber, gerechnete Kabeltabelle, Batteriewächter-Diagnose (10,4–11,8 V), AES/D+ und Umrüstung.',
  h1: '12-V-Kühlschrank im Camper: Verkabelung, Diagnose und AES/D+',
  lead: 'Ein Kühlschrank ist im Camper einer der wichtigsten und zugleich empfindlichsten 12-V-Verbraucher. Kompressor-Geräte schalten bei zu dünner Leitung im Anlaufmoment ab, Absorber heizen während der Fahrt nur mit intaktem D+-Relais und sauberem Querschnitt — und bei der Umrüstung von Absorber auf Kompressor muss der gesamte 12-V-Zweig umgeklemmt werden.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'kompressor-vs-absorber',
      heading: 'Kompressor vs. Absorber: grundlegend verschiedene 12-V-Verkabelung',
      body: [
        'In Foren und im Selbstausbau werden Kompressor- und Absorber-Kühlschränke elektrisch oft in einen Topf geworfen — dabei verlangen sie völlig unterschiedliche Stromkreise. Ein 12-V-Kompressor-Kühlschrank (oder eine Kompressor-Kühlbox) hängt dauerhaft und einzeln abgesichert an der Aufbaubatterie. Sein Motor läuft getaktet, zieht im Betrieb meist 3,5 bis 6 A, erzeugt beim Anlaufen aber eine kurze Stromspitze.',
        'Ein klassischer Absorber-Kühlschrank (etwa Thetford oder Dometic) nutzt auf 12 V eine ohmsche Heizpatrone mit 120 bis 180 W (rund 10 bis 15 A Dauerstrom). Weil diese Heizpatrone eine Aufbaubatterie im Stand binnen weniger Stunden leeren würde, wird der 12-V-Leistungszweig eines Absorbers fast immer über ein D+-gesteuertes Relais im Elektroblock (EBL) nur bei laufendem Motor freigegeben.',
      ],
      table: {
        caption: 'Elektrische Unterschiede zwischen Kompressor- und Absorber-Kühlschrank im 12-V-Bordnetz',
        head: ['Merkmal', '12-V-Kompressor-Kühlschrank / Kühlbox', 'Absorber-Kühlschrank (12-V-Betrieb)'],
        rows: VERGLEICH_KOMPRESSOR_ABSORBER_ROWS,
        note: 'Richtwerte zur Einordnung; verbindlich sind immer Typenschild und Einbauanleitung des konkreten Geräts.',
      },
      links: [
        {
          href: '/camper-elektrik/stromverbrauch/',
          label: 'Stromverbrauch im Camper berechnen',
          description: 'Kühlbox und weitere 12-V-Verbraucher in der Tagesenergiebilanz.',
        },
        {
          href: '/rechner/batteriekapazitaet/',
          label: 'Batteriekapazität für den Kühlschrank berechnen',
          description: 'Tagesbedarf in Ah und Wh für LiFePO4 oder AGM bestimmen.',
        },
      ],
    },
    {
      id: 'unterspannung-diagnose',
      heading: 'Kompressor schaltet sporadisch ab: Batteriewächter & Anlaufstrom',
      body: [
        'Eines der häufigsten Probleme bei Kompressor-Kühlschränken und -Kühlboxen: Die Batterie zeigt am Monitor noch 12,6 V oder mehr, trotzdem blinkt die Störungs-LED und der Kompressor bricht den Startvorgang ab. Fast immer ist nicht die Batterie defekt, sondern die Spannung an den Geräteklemmen bricht im Einschaltmoment unter die Schwelle des internen Batteriewächters ein.',
        'Beim Anlaufen zieht ein 12-V-Kompressor für Bruchteile einer Sekunde das 3- bis 5-Fache seines Nennstroms. Über eine zu dünne oder zu lange Leitung, schlechte Crimpstellen oder eine 12-V-Zigarettenanzünder-Steckdose entsteht dabei ein hoher kurzzeitiger Spannungsabfall. Steht der Batteriewächter zusätzlich auf „High“ (typisch ca. 11,8 V), reicht schon ein kurzer Einbruch von 0,8 V aus, um den Start abzubrechen.',
      ],
      table: {
        caption: 'Typische Abschalt- und Wiedereinschaltschwellen von 12-V-Batteriewächtern (Richtwerte)',
        head: ['Stufe', 'Abschaltspannung', 'Wiedereinschaltspannung', 'Typische Verwendung'],
        rows: BATTERIEWAECHTER_ROWS,
        note: 'Beispielwerte gängiger Kompressor-Steuerungen (z. B. Danfoss/Secop BD35F). Die exakten Schwellen und Blinkcodes stehen im Datenblatt des jeweiligen Geräts.',
      },
      list: {
        ordered: true,
        items: [
          'Spannung direkt an den Anschlussklemmen des Kühlschranks messen — nicht an der Batterie — und genau im Moment des Kompressor-Anlaufs beobachten.',
          'Zigarettenanzünder-Stecker entfernen: Federkontakte und dünne Gerätezuleitungen erzeugen hohe Übergangswiderstände. Stattdessen fest verdrahten oder eine hochstromfähige Steckverbindung (z. B. Anderson / verschraubte Klemme) nutzen.',
          'Sicherungshalter, Massepunkt und Crimpverbindungen auf Erwärmung, Oxidation oder lose Steckzungen prüfen.',
          'Kabelquerschnitt und einfache Leitungslänge (Batterie → Verteiler → Kühlschrank und zurück) im [12-V-Spannungsabfall-Rechner](/rechner/spannungsabfall-12v/) nachrechnen — für Kompressor-Geräte nach Möglichkeit unter 2 % im Nennbetrieb bleiben, damit im Anlaufmoment Reserve bleibt.',
          'Batteriewächter-Stufe prüfen: An einer eigenen Aufbaubatterie ist „High“ (ca. 11,8 V) oft zu empfindlich; „Med“ oder „Low“ gemäß Batterie- und Gerätehandbuch einstellen.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Prüfe deine bestehende Leitung direkt im [Spannungsabfall-Rechner 12 V](/rechner/spannungsabfall-12v/): Schon der Schritt von 1,5 mm² auf den nächstgrößeren Normquerschnitt halbiert den Spannungsabfall im Anlaufmoment nahezu.',
      },
      links: [
        {
          href: '/rechner/spannungsabfall-12v/',
          label: 'Spannungsabfall der Kühlschrank-Leitung berechnen',
          description: 'Strom, einfache Länge und vorhandenen Querschnitt sofort prüfen.',
        },
        {
          href: '/camper-elektrik/spannungsabfall/',
          label: 'Spannungsabfall bei 12 V verstehen',
          description: 'Warum 3 % Planungsgrenze und 2 % Reserve bei empfindlichen Geräten zählen.',
        },
      ],
    },
    {
      id: 'kabelquerschnitt-tabelle',
      heading: 'Kabelquerschnitt und Sicherung für 12-V-Kühlschränke (gerechnet)',
      body: [
        `Alle Querschnitte, Spannungsfälle und Sicherungsvorschläge in der Tabelle unten werden direkt aus dem Rechenmodell dieser Seite bestimmt (${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Planungsgrenze für den Spannungsfall bei 12 V, einfache Leitungslänge intern für Hin- und Rückleiter verdoppelt, Strombelastbarkeit nach DIN VDE 0298-4 Verlegeart B2 mit Derating ${DERATING_DE}).`,
        `Im Vergleich zeigt sich sofort der Unterschied zwischen beiden Gerätetypen: Für einen Kompressor-Kühlschrank mit 5 A über 4 m einfache Strecke genügen rechnerisch ${de(KOMPRESSOR_5A_4M.crossSectionMm2)} mm² (${de(KOMPRESSOR_5A_4M.voltageDropPercent)} % Spannungsfall, Sicherung ${KOMPRESSOR_5A_4M.fuseA ?? '—'} A), während ein Absorber mit 12 A über 5 m bereits ${de(ABSORBER_12A_5M.crossSectionMm2)} mm² (${de(ABSORBER_12A_5M.voltageDropPercent)} % Spannungsfall, Sicherung ${ABSORBER_12A_5M.fuseA ?? '—'} A) und ein großer Absorber mit 15 A über 7,5 m sogar ${de(ABSORBER_15A_7_5M.crossSectionMm2)} mm² benötigt.`,
      ],
      table: {
        caption:
          'Gerechnete 12-V-Kühlschrankleitungen (einfache Länge, 12 V Nennspannung, 3-%-Planungsgrenze)',
        head: [
          'Einsatzfall',
          'Strom',
          'Länge',
          'Querschnitt',
          'Spannungsfall',
          'Sicherung',
          'Bestimmt durch',
        ],
        rows: KUEHLSCHRANK_KABEL_ROWS,
        note: `Die Sicherung schützt immer die Leitung (I_B ≤ I_n ≤ I_z), nicht das Gerät, und sitzt nah an der Batterie bzw. Sammelschiene (max. ${MAX_UNPROTECTED_CM} cm ungeschützte Leitung als planerinterne Planungsvorgabe). Bei Kompressoren mit langer Strecke lohnt für die Anlaufspitze oft eine Normstufe über dem 3-%-Minimum.`,
      },
      subsections: [
        {
          heading: 'Maximale Leitungssicherung je Querschnitt (Modellwerte)',
          body: [
            `Für die häufigsten Kühlschrank-Querschnitte gelten im Modell mit Derating ${DERATING_DE} folgende Sicherungsobergrenzen: 1,5 mm² bis ${maxSicherung(1.5)}, 2,5 mm² bis ${maxSicherung(2.5)}, 4,0 mm² bis ${maxSicherung(4)}, 6,0 mm² bis ${maxSicherung(6)}, 10,0 mm² bis ${maxSicherung(10)} und 16,0 mm² bis ${maxSicherung(16)}. Eine kleinere Sicherung passend zum Betriebsstrom (z. B. 10 A oder 15 A bei 4 mm²) ist zulässig und schützt die Leitung zusätzlich.`,
          ],
        },
      ],
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt-Tabelle 12 V (10 bis 150 A)',
          description: 'Formel, Normreihe und interaktiver Kabelquerschnitt-Rechner.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen im Camper richtig dimensionieren',
          description: 'Schutzkette I_B ≤ I_n ≤ I_z, Bauformen und Position am Pol.',
        },
      ],
    },
    {
      id: 'sicherungsgrenzen-kuehlschrank',
      heading: 'Sicherungsgrenzen für typische Kühlschrank-Leitungen',
      body: [
        'Wer eine bestehende Kühlschrank-Zuleitung im Serienfahrzeug überprüft oder beim Umbau von Absorber auf Kompressor weiterverwendet, muss Querschnitt und Sicherung gegeneinander abgleichen. Die Übersicht nennt die maximale zulässige Leitungssicherung je Normquerschnitt aus dem Modell.',
      ],
      table: {
        caption: 'Größte zulässige Sicherung je Kupferquerschnitt (DIN VDE 0298-4 B2 mit Derating)',
        head: ['Querschnitt', 'Größte zulässige Sicherung'],
        rows: FUSE_LIMIT_ROWS,
        note: `Modellwerte mit Derating ${DERATING_DE}. Maßgeblich für die Gerätesicherung bleibt zusätzlich die Herstellerangabe im Handbuch — niemals größer absichern, als der kleinste Querschnitt im Stromkreis erlaubt.`,
      },
    },
    {
      id: 'aes-dplus-ebl',
      heading: 'AES, D+-Steuerung, EBL-Relais und 230-V-Trennung beim Absorber',
      body: [
        'Bei Absorber-Kühlschränken mit automatischer Energiewahl (AES) und in Serien-Wohnmobilen mit Elektroblock (Schaudt EBL, CBE DS300, Nordelettronica) fällt der 12-V-Betrieb während der Fahrt häufig aus, obwohl Gas und 230 V funktionieren. Ursache sind fast immer vier Stellen: ein fehlendes D+-Signal, ein abgebranntes oder hängendes Kühlschrank-Relais im EBL, eine ausgelöste 15-A- bzw. 20-A-Flachsicherung im 12-V-Leistungszweig oder angeschmorte Steckkontakte am EBL-Block.',
        'Wichtig ist die Trennung von Steuer- und Leistungskreis: Viele AES-Kühlschränke besitzen einen dünnen Dauerplus-Anschluss für Elektronik, Anzeige und Gaszündung, einen kräftigen 12-V-Leistungsanschluss für die Heizpatrone sowie einen separaten D+- bzw. S+-Signaleingang.',
      ],
      definitions: [
        {
          term: 'D+-Signal und EBL-Kühlschrankrelais',
          description:
            'Das D+-Signal meldet „Motor läuft / Lichtmaschine lädt“. Im EBL schließt es das interne Kühlschrankrelais, das die 12-V-Heizpatrone mit der Starter- oder Aufbaubatterie verbindet. Bei modernen Euro-6-Fahrzeugen mit intelligenter Lichtmaschine fehlt oft ein klassisches D+ — dann kommt ein D+-Simulator oder ein Steuerausgang des Ladeboosters zum Einsatz.',
        },
        {
          term: 'Victron MPPT AES-Ausgang (S+ / Solar-Überschuss)',
          description:
            'Manche AES-Kühlschränke besitzen einen S+-Eingang, über den sie bei voller Batterie und Solarüberschuss automatisch auf 12 V umschalten. Laderegler wie Victron SmartSolar mit programmierbarem Last- oder Relaisausgang können dieses Signal liefern — Voraussetzung ist ein ausreichend dimensionierter 12-V-Leistungszweig, da sonst die Batterie trotz Solar entladen wird.',
        },
        {
          term: '230-V-Anschluss vor der Netzvorrangschaltung (NVS)',
          description:
            'Wird ein Wechselrichter mit Netzvorrangschaltung nachgerüstet, muss der 230-V-Zweig eines Absorber-Kühlschranks konsequent VOR der NVS direkt am Landstrom-Eingang abgezweigt werden. Hängt er hinter der NVS, erkennt die AES-Automatik bei laufendem Wechselrichter „230 V vorhanden“ und heizt den Absorber mit hohem Verlust aus der eigenen Batterie.',
        },
      ],
      links: [
        {
          href: '/camper-elektrik/ebl-integration/',
          label: 'Elektroblock (EBL) erweitern: LiFePO4, Booster und Relais',
          description: 'Wie EBL-Kühlschrankzweig, Booster-Bypass und Sammelschiene zusammenspielen.',
        },
        {
          href: '/camper-elektrik/netzvorrangschaltung/',
          label: 'Netzvorrangschaltung (NVS): Ladegerät und Kühlschrank trennen',
          description: 'Warum reine Landstrom-Verbraucher vor der NVS abgegriffen werden.',
        },
      ],
    },
    {
      id: 'absorber-auf-kompressor',
      heading: 'Umrüstung: Absorber durch 12-V-Kompressor-Kühlschrank ersetzen',
      body: [
        'Beim Wechsel vom Gas-/Absorber-Kühlschrank auf einen 12-V-Kompressor-Kühlschrank reicht es nicht, das neue Gerät einfach an die alten 12-V-Kabel anzuklemmen. Der bisherige 12-V-Leistungszweig liegt im Serienfahrzeug meist auf dem D+-geschalteten EBL-Ausgang — der Kompressor würde dann nur während der Fahrt laufen und im Stand sofort ausgehen.',
      ],
      list: {
        ordered: true,
        items: [
          'Versorgung auf Dauerplus der Aufbaubatterie umklemmen: Den neuen Kompressor über eine eigene, polnah abgesicherte Leitung direkt an die 12-V-Hauptverteilung bzw. Plus-Sammelschiene der Aufbaubatterie anschließen (nicht an den D+-geschalteten Absorber-Ausgang).',
          'Vorhandenen Kabelquerschnitt und Kontaktstellen prüfen: Liegt bereits eine unbeschädigte Leitung mit ausreichendem Querschnitt (siehe Tabelle oben), kann sie nach dem Umklemmen auf Dauerplus weiterverwendet werden; angeschmorte EBL-Stecker und alte Verbinder vollständig ersetzen.',
          'D+- und 230-V-Zuleitung des alten Absorbers fachgerecht stilllegen: Nicht mehr benötigte 12-V-Steuerleitungen isolieren und beschriften; Änderungen an der 230-V-Installation ausschließlich durch eine Elektrofachkraft ausführen lassen.',
          'Gaszuleitung durch einen zertifizierten Gasfachbetrieb (G 607) fachgerecht verschließen, prüfen und in der Gasprüfbescheinigung dokumentieren lassen.',
          'Hinterlüftung und Energiebilanz anpassen: Kompressor-Kühlschränke brauchen freie Luftzirkulation am Verflüssiger, sonst steigt die Einschaltdauer stark an. Batterie- und Solarreserve (oft 150–200 Ah LiFePO4 und 300–400 Wp Solar für mehrtägige Autarkie) vorab im [Batteriekapazität-Rechner](/rechner/batteriekapazitaet/) und im [12V-Planer](/planer/) gegenprüfen.',
        ],
      },
      links: [
        {
          href: '/rechner/batteriekapazitaet/',
          label: 'Batteriekapazität für den Kompressor-Umbau berechnen',
          description: 'LiFePO4-Kapazität und Autarkietage mit dem neuen Tagesverbrauch prüfen.',
        },
        {
          href: '/planer/',
          label: 'Kühlschrank-Stromkreis im 12V-Planer zeichnen',
          description:
            'Leitungslänge, Querschnitt, Sicherung und Batteriebilanz direkt im Schaltplan prüfen.',
        },
      ],
    },
    {
      id: 'grenzen-fehlercodes',
      heading: 'Herstellerspezifische Fehlercodes, Gas- und 230-V-Grenzen',
      body: [
        'Zeigt das Bedienfeld eines Kühlschranks einen gerätespezifischen Fehlercode an — etwa Fehler E51 („Fehler im Leistungsmodul“) bei Dometic-Baureihen oder Thetford-Störungscodes für Heizpatrone, Fühler oder Gasventil — reicht eine reine Kabelprüfung nicht aus. Solche Meldungen können auf ein defektes Leistungsmodul, einen unterbrochenen Temperatursensor oder eine Sicherheitsabschaltung hindeuten und müssen anhand des jeweiligen Hersteller-Datenblatts bzw. durch den Kundendienst geklärt werden.',
      ],
      callout: {
        tone: 'warning',
        text: 'Herstellerspezifische Fehlercodes (z. B. Dometic E51) immer im Original-Datenblatt oder über den Werkskundendienst abklären. Eingriffe an der Gasanlage (Abklemmen, Verschließen, Dichtheitsprüfung nach DVGW G 607) gehören ausschließlich in einen zertifizierten Gasfachbetrieb; Arbeiten an 230-V-Anschlüssen und Netzvorrangschaltungen ausschließlich in die Hände einer Elektrofachkraft nach DIN VDE 0100-721.',
      },
    },
  ],
  faq: [
    {
      question: 'Welchen Kabelquerschnitt braucht ein 12-V-Kühlschrank im Camper?',
      answer: FAQ_KABELQUERSCHNITT,
    },
    {
      question:
        'Warum schaltet mein Kompressor-Kühlschrank auf 12 V sporadisch ab, obwohl die Batterie voll ist?',
      answer:
        'Meist bricht die Spannung im Anlaufmoment (3- bis 5-facher Nennstrom) über eine zu dünne Leitung, einen 12-V-Zigarettenanzünder-Stecker oder korrodierte Kontakte kurz unter die Schwelle des Batteriewächters ein — besonders auf Stufe „High“ (ca. 11,8 V). Spannung direkt an den Kühlschrankklemmen beim Start messen, Steckverbindungen durch feste Crimpanschlüsse ersetzen und den Querschnitt im Spannungsabfall-Rechner prüfen.',
    },
    {
      question: 'Warum kühlt mein Absorber-Kühlschrank während der Fahrt nicht auf 12 V?',
      answer:
        'Typische Ursachen sind eine ausgelöste 15- oder 20-A-Sicherung im 12-V-Kühlschrankzweig, ein fehlendes D+-Signal (häufig bei Euro-6-Lichtmaschinen ohne D+-Simulator), ein defektes oder verbranntes Kühlschrankrelais im EBL oder zu dünne Zuleitungen mit hohem Spannungsabfall. Erst D+-Ansteuerung und Spannung direkt am 12-V-Heizelement-Anschluss bei laufendem Motor prüfen.',
    },
    {
      question: 'Was muss ich beim Umbau von Absorber auf 12-V-Kompressor elektrisch ändern?',
      answer:
        'Der Kompressor darf nicht am D+-geschalteten Absorber-Ausgang bleiben, weil er dort im Stand keinen Strom bekommt. Er braucht eine eigene, polnah abgesicherte Dauerplus-Zuleitung von der Aufbaubatterie bzw. Hauptverteilung mit ausreichendem Querschnitt. Zudem müssen die stillgelegte Gasleitung durch einen G-607-Fachbetrieb verschlossen und Batterie- sowie Solarkapazität auf den neuen Dauerverbrauch ausgelegt werden.',
    },
    {
      question: 'Was bedeutet ein Fehlercode wie Dometic E51 am Kühlschrank?',
      answer:
        'Herstellerspezifische Fehlercodes wie Dometic E51 weisen auf interne Modul- oder Kommunikationsfehler (z. B. Leistungsmodul) hin. Neben der Prüfung der Versorgungsspannung direkt am Gerät ist hier immer das Original-Handbuch oder ein autorisierter Fachbetrieb bzw. Werkskundendienst maßgeblich — niemals das Leistungsmodul ohne Herstellerunterlagen überbrücken.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    {
      href: '/rechner/spannungsabfall-12v/',
      label: 'Spannungsabfall-Rechner 12 V',
      description: 'Kühlschrank-Leitung direkt auf Volt- und Prozentverlust prüfen.',
    },
    {
      href: '/rechner/batteriekapazitaet/',
      label: 'Batteriekapazität berechnen',
      description: 'LiFePO4- und AGM-Größe für den Kompressor-Kühlschrank auslegen.',
    },
    {
      href: '/camper-elektrik/ebl-integration/',
      label: 'EBL im Wohnmobil erweitern',
      description: 'Elektroblock, Kühlschrankrelais, Ladebooster und Smart Shunt.',
    },
    {
      href: '/camper-elektrik/netzvorrangschaltung/',
      label: 'Netzvorrangschaltung (NVS) im Camper',
      description: '230-V-Kühlschrankzweig und Ladegerät sauber vor der NVS trennen.',
    },
    {
      href: '/planer/',
      label: '12V-Planer öffnen',
      description: 'Kühlschrank-Stromkreis mit Kabel, Sicherung und Batterie im Schaltplan prüfen.',
    },
  ],
  sources: [
    {
      label: 'DIN VDE 0298-4',
      detail:
        'Strombelastbarkeit isolierter Leitungen (Verlegeart B2, 30 °C, zwei belastete Adern) — Grundlage der berechneten Tabelle mit Modell-Derating 0,7.',
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-430 & DIN VDE 0100-520',
      detail: 'Schutz bei Überstrom (I_B ≤ I_n ≤ I_z) und Spannungsfall-Auslegung im 12-V-Verbraucherkreis.',
      normId: ['din-vde-0100-430', 'din-vde-0100-520'],
    },
    {
      label: 'DIN VDE 0100-721 & DIN EN 1648-1/-2',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans: Mindestquerschnitt 1,5 mm², flexible Leiter und Fachkraft-Vorbehalt für 230-V-Kreise.',
      normId: ['din-vde-0100-721', 'din-en-1648'],
    },
    {
      label: 'ISO 13297:2020 Clause 12.1',
      detail:
        'Polnahe Absicherung im DC-Kreis (175 mm in Small Craft; die im Planer angesetzten 20 cm sind eine planerinterne Planungsvorgabe in Anlehnung an die zurückgezogene ISO 10133:2000 §8.1).',
      normId: 'iso-13297-2020',
    },
  ],
  assumptions: [
    'Alle berechneten Querschnitte, Spannungsfälle und Sicherungen gelten für 12 V Nennspannung, Kupfer (κ ≈ 47,76 m/(Ω·mm²) bei 70 °C Betriebstemperatur), Derating 0,7 und 3 % Spannungsfall-Planungsgrenze.',
    'Leitungslängen in der Tabelle sind einfache Strecken; das Modell verdoppelt sie intern für Hin- und Rückleitung.',
    'Die genannten Batteriewächter-Schwellen (10,4 / 11,1 / 11,8 V) und Anlaufstromfaktoren (3× bis 5×) sind typische Praxis-Richtwerte, keine gerätespezifischen Messwerte.',
  ],
  limits: [
    'Herstellerspezifische Fehlercodes (z. B. Dometic E51), Pinbelegungen einzelner EBL-Baureihen und konkrete Batteriewächter-Schwellen ersetzt diese Seite nicht — verbindlich ist immer das Original-Gerätehandbuch.',
    'Übergangswiderstände an Steckverbindern, Sicherungshaltern und Massepunkten sind im reinen Leitungsmodell nicht enthalten und müssen vor Ort geprüft werden.',
    'Arbeiten an Flüssiggasanlagen (G 607) und an 230-V-Stromkreisen (DIN VDE 0100-721) dürfen ausschließlich durch zertifizierte Fachbetriebe bzw. Elektrofachkräfte ausgeführt und geprüft werden.',
  ],
};
