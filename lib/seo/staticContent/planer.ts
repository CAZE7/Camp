/**
 * lib/seo/staticContent/planer.ts — Gemeinsame Fachdaten und SEO-Texte der
 * statischen Flaggschiff-Seite `/planer/`.
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `components/planner/planerSeoTexte.ts` (Re-Export) und
 * `lib/seo/llms.ts`.
 */

import { formatCrossSectionRange } from '../../ampacityFormat';
import { SYSTEM_VOLTAGES } from '../../cableSizing';
import {
  formatAllowedVoltageDropList,
  formatHyphenatedVoltageList,
  formatVoltageList,
} from '../../voltageFormat';
import { PLANNER_CAPABILITY_STATIC_DESCRIPTIONS } from '../plannerCapabilities';
import type { ContentLink, ContentSection, FaqEntry, RichText } from '../types';

const DC_HYPHEN_UND = formatHyphenatedVoltageList(SYSTEM_VOLTAGES, 'und');
const DC_VOLTAGES_ODER = formatVoltageList(SYSTEM_VOLTAGES, 'oder');
const ALLOWED_VOLTAGE_DROPS = formatAllowedVoltageDropList(SYSTEM_VOLTAGES);
const CROSS_SECTION_RANGE = formatCrossSectionRange();

/** So funktioniert der Planer — die drei Schritte unter der Zeichenfläche. */
export const PLANER_SCHRITTE: readonly { titel: string; text: string }[] = [
  {
    titel: 'Bauteile, Batteriebänke, Powerstations oder Wassermodus anlegen',
    text: 'LiFePO4-, AGM- oder Gel-Batterien (auch als Einzel-, Reihen-, Parallel- oder Reihen-Parallel-Bank), tragbare Powerstations (z. B. im Hybrid-Setup mit Solar, Alternator-Charger und 12-V-Verteilung), Ladebooster, MPPT-Solarregler, Wechselrichter, Sicherungskasten und Verbraucher aus dem Bauteilkatalog auf die Fläche ziehen — oder in den Wassermodus mit Frischwasser-, Grauwassertank, Druckpumpe, Ausgleichsbehälter und Vorfilter wechseln.',
  },
  {
    titel: 'Verkabeln, Kabelplan pflegen und live prüfen',
    text: 'Bauteile verbinden oder „Automatisch verbinden“ wählen: Der Planer verdrahtet Batterie, Shunt, Sammelschienen und Sicherungskasten, trennt getrennte DC-Spannungsinseln (z. B. 12-V-Starter- und 24-V-/48-V-Aufbaubank über Ladebooster), berücksichtigt gemeinsame Karosseriemasse-Rückleiterpfade, blockiert unverriegelte 230-V-Doppeleinspeisungen (AC-Backfeed-Wächter) und berechnet Querschnitt, Sicherung sowie die regionale 12-Monats-Solar-Energiebilanz. Im synchronisierten Kabelplan-Drawer filterst, sortierst und bearbeitest du Leitungslängen direkt.',
  },
  {
    titel: 'Stückliste, Kabelschuh-Liste und Druckpaket exportieren',
    text: 'Stückliste mit endbezogener Kabelschuh-Liste öffnen, strukturierte Daten als JSON, CSV oder Foren-Markdown exportieren, das Werkstatt-Druckpaket mit Schaltplan, Punkt-zu-Punkt-Kabelplan-Tabelle und beidseitigen Kabelmarkern zum Ausschneiden als PDF drucken oder den Plan als PNG und Link teilen — ohne Konto, lokal im Browser.',
  },
];

/**
 * Abschnitt zur Dokumentation für den Prüfer. Kein FAQ-Eintrag: Neue Fragen
 * würden sonst als `FAQPage` mit ausgeliefert. Nur Funktionen, die der Planer
 * wirklich hat (`exportPlanImage`, `printReport`, Landstrom, Wechselrichter).
 */
export const PLANER_PRUEFUNG = {
  id: 'tuv-plan',
  heading: '12 V und 230 V im Plan: Unterlagen für den Prüfer',
  paragraphs: [
    'Du zeichnest die 12-V-, 24-V- oder 48-V-Anlage (inklusive Einzel-, Reihen-, Parallel- und Reihen-Parallel-Batteriebänken sowie gemeinsamer Karosseriemasse-Leitung) und die 230-V-Seite im selben Plan. Landstrom, Wechselrichter, automatische Netzvorrangschaltung (ATS) und 230-V-Verbraucher sind eigene Bauteile; ein AC-Rückspeisungsschutz (Backfeed-Wächter) verhindert und meldet unverriegelte Doppeleinspeisungen.',
    'Querschnitt und Sicherung jeder DC-Leitung kommen aus dem Modell: Strombelastbarkeit nach DIN VDE 0298-4 mit dem Faktor 0,7 und Spannungsfall mit 3 % der Nennspannung. Stückliste, Kabelplan-Drawer und Exporte (JSON, CSV, Foren-Markdown) führen Bauteile, Querschnitte, Sicherungen, 230-V-Mantelleitungen und die endbezogene Kabelschuh-Liste aus derselben Quelle.',
    'Das Werkstatt-Druckpaket (Druckbericht) öffnest du aus der Stückliste oder dem Kabelplan-Drawer. Es enthält den Schaltplan ohne das Foren-Wasserzeichen, die Stückliste, die Punkt-zu-Punkt-Kabelplan-Tabelle, beidseitige Kabelmarker zum Ausschneiden und die Prüfbefunde. Im Druckdialog des Browsers speicherst du es als PDF. „Plan als Bild exportieren“ schreibt ein PNG mit dem Hinweis „Erstellt mit 12v-planer.de“. Einen SVG-Export gibt es nicht.',
    'Die 230-V-Anlage nach DIN VDE 0100-721 führt und nimmt eine Elektrofachkraft ab. Der Planer ist Planung und Dokumentation. Er ersetzt diese Abnahme nicht.',
  ],
  points: [
    'Landstrom: Anschlusswert in Ampere, Netzform und FI 30 mA, ja oder nein.',
    'Wechselrichter & ATS: Dauerleistung, FI am 230-V-Ausgang und Schutz gegen unverriegelte Rückspeisung (AC-Backfeed-Wächter).',
    '230-V-Leitung: Leitungsschutzschalter oder FI/LS, wenn du sie im Plan angibst. Was fehlt, bleibt im Prüfbericht offen.',
    'DC-Kreise & Werkstattpaket: Querschnitt, Sicherung, gemeinsame Karosseriemasse, Punkt-zu-Punkt-Kabelplan, Kabelschuh-Liste und beidseitige Kabelmarker aus demselben Modell.',
  ],
} as const;

export const PLANER_FUNKTIONEN: readonly string[] = PLANNER_CAPABILITY_STATIC_DESCRIPTIONS;

/** Die vier Wissensseiten, die zu den Fragen unter der Zeichenfläche passen. */
export const PLANER_WISSENSLINKS: readonly ContentLink[] = [
  {
    href: '/camper-elektrik/kabelquerschnitt/',
    label: 'Kabelquerschnitt im Camper richtig wählen',
    description: 'warum Strom und Länge gemeinsam den Querschnitt bestimmen.',
  },
  {
    href: '/camper-elektrik/sicherungen/',
    label: 'Sicherungen und Schutzorgane im 12-V-Kreis',
    description: 'welche Sicherung zu welcher Leitung gehört — und wo sie sitzt.',
  },
  {
    href: '/camper-elektrik/ladebooster/',
    label: 'Ladebooster im Camper auslegen',
    description: 'Ladung aus der Lichtmaschine: Trennrelais oder DC-DC, 30 A oder 50 A.',
  },
  {
    href: '/camper-elektrik/schaltplan/',
    label: 'Camper-Schaltplan aufbauen und prüfen',
    description: 'die Reihenfolge vom Batteriepol bis zum Verbraucher.',
  },
];

/**
 * Die häufigsten Fragen — sichtbar unter dem Planer und als `FAQPage`.
 * Die fachlichen Werte sind die des Modells (3 % Spannungsfall, κ = 58,
 * Schutzorgan ≤ 0,2 m ab der Quelle), wie auf `/elektrik-planung/`.
 */
export const PLANER_FAQ: readonly FaqEntry[] = [
  {
    question: 'Gibt es ein kostenloses Programm für den Camper-Schaltplan?',
    answer:
      'Ja — dieser 12V-Planer läuft direkt im Browser, kostet nichts und braucht kein Konto. Bauteile wie LiFePO4-Batterie, Ladebooster, MPPT-Regler und Sicherungskasten auf die Zeichenfläche ziehen, verbinden: Kabelquerschnitte, Sicherungen und Spannungsabfall werden automatisch berechnet, die Stückliste entsteht aus dem Plan. Der Unterschied zu einem Zeichenprogramm ist, dass der Planer elektrisch mitrechnet statt nur zu malen. Welche anderen kostenlosen Programme sich eignen, steht im [Vergleich der Camper-Schaltplan-Programme](/camper-elektrik/schaltplan-programme/).',
  },
  {
    question: 'Muss ich das Programm installieren oder herunterladen?',
    answer:
      'Nein. Der Planer ist eine Web-Anwendung: Er öffnet sich im Browser, es gibt nichts zu installieren und keine Datei herunterzuladen. Der Plan wird lokal im Browser gespeichert (localStorage) und überlebt einen Neustart; ein Konto oder eine Anmeldung ist nicht nötig. Auch die Rechner auf den Themenseiten laufen vollständig im Browser — es werden keine Eingaben an einen Server übertragen.',
  },
  {
    question: 'Wie berechnet der Planer den Kabelquerschnitt?',
    answer: `Für jede Leitung aus zwei Grenzen und nimmt die strengere: der Strombelastbarkeit nach DIN VDE 0298-4 (im Modell mit 70 % Derating) und dem Spannungsabfall mit 3 % der Nennspannung als Zielmarke (${ALLOWED_VOLTAGE_DROPS}). Gerechnet wird mit A = (2 · L · I) / (κ · ΔU) und κ ≈ 47,76 m/(Ω·mm²) für Kupfer bei 70 °C Betriebstemperatur; das Ergebnis ist immer die nächste Normgröße von ${CROSS_SECTION_RANGE}. Lange Leitungen zu Kühlschrank oder Wechselrichter werden dadurch sichtbar dicker als kurze — genau das übersieht eine reine Zeichenfläche.`,
  },
  {
    question: 'Trennrelais oder Ladebooster — was gehört in den Schaltplan?',
    answer:
      'Für LiFePO4-Bordbatterien der Ladebooster (DC-DC-Lader): Er lädt mit geregelter Kennlinie und begrenztem Strom, was ein Trennrelais nicht kann — es verbindet Starter- und Bordbatterie nur direkt und überlässt den Ladestrom dem Zufall. Im Planer gibt es den Ladebooster als eigenes Bauteil zwischen Starterbatterie und Sammelschiene; ein Trennrelais ist bewusst kein Bauteil. Wann sich welcher Ladestrom lohnt und welcher Querschnitt dazugehört, steht unter [Ladebooster im Camper auslegen](/camper-elektrik/ladebooster/).',
  },
  {
    question: 'Welche Sicherungen und Massepunkte brauche ich im 12V-Schaltplan?',
    answer:
      'Jede Plusleitung wird unmittelbar an ihrer Quelle abgesichert — die Hauptsicherung sitzt höchstens 0,2 m hinter dem Batteriepol (planerinterne Planungsvorgabe; historisch ISO 10133:2000 §8.1 = 200 mm, aktuell ISO 13297:2020 Clause 12.1 = 175 mm für Small Craft), danach schützt der Sicherungskasten die einzelnen Verbraucherkreise. Die Sicherungsgröße folgt immer der Belastbarkeit der Leitung, nicht dem Verbraucher. Alle Minusleitungen laufen über eine Minus-Sammelschiene (Busbar) und einen zentralen Massepunkt zurück zur Batterie; der Planer verdrahtet diese Rückwege bei „Automatisch verbinden“ gleich mit.',
  },
  {
    question: 'Für welche Fahrzeuge und Spannungen passt der Planer?',
    answer: `Für Kastenwagen, Wohnmobile, Busse und Selbstausbauten mit ${DC_VOLTAGES_ODER} — also für die Bordnetzspannungen, mit denen im Fahrzeug tatsächlich gearbeitet wird. Der Planer kennt Bauteile und Rechenregeln, keine Fahrzeugdaten: Du gibst an, was du einbaust (Batteriekapazität, Ladeleistung, Verbraucher) und wo die Leitung liegt (Länge), nicht das Fahrzeugmodell. Fahrzeugspezifische Details wie Steckerbelegungen, D+-Signal oder Anschlussorte sind deshalb nicht Teil des Planers — dafür gilt die Werkstattliteratur des Herstellers.`,
  },
  {
    question: 'Bleibt mein Schaltplan privat, und was kostet der Planer?',
    answer:
      'Der Planer ist kostenlos und ohne Konto nutzbar. Mehrere Fahrzeugpläne werden nur lokal in deinem Browser gespeichert (IndexedDB-Projektbibliothek mit Fallback auf localStorage) — es gibt keinen Server, auf den sie hochgeladen werden. Weitergeben kannst du einen Plan trotzdem: als PNG-Bild oder 1000×1500-Pinterest-Pin für Foren und Gruppen oder standardmäßig als schreibgeschützten Link im Adress-Hash (#plan=...&view=ro) samt kopierbarem Foren-Markdown, der in isolierter Ansicht öffnet und deine eigenen lokalen Projekte nicht überschreibt.',
  },
];

export function planerLlmsContent(): {
  lead: RichText;
  sections: readonly ContentSection[];
  faq: readonly FaqEntry[];
  related: readonly ContentLink[];
} {
  const sections: ContentSection[] = [
    {
      id: 'planer-anleitung',
      heading: 'Camper-Schaltplan online zeichnen — so funktioniert der 12V-Planer',
      subsections: PLANER_SCHRITTE.map((schritt, index) => ({
        heading: `Schritt ${index + 1}: ${schritt.titel}`,
        body: [schritt.text],
      })),
    },
    {
      id: PLANER_PRUEFUNG.id,
      heading: PLANER_PRUEFUNG.heading,
      body: PLANER_PRUEFUNG.paragraphs,
      list: { items: PLANER_PRUEFUNG.points },
      links: [
        {
          href: '/wohnmobilzulassung/',
          label: 'Wohnmobilzulassung',
          description: 'welche Unterlagen eine Prüfstelle sonst noch sehen will.',
        },
      ],
    },
    {
      id: 'planer-funktionen',
      heading: 'Was der Planer berechnet und zeichnet',
      list: { items: PLANER_FUNKTIONEN },
      body: [
        'Herleitung, Normgrenzen und Einzelrechner zu Querschnitt, Batteriekapazität und Solar stehen auf der Seite [Camper-Elektrik berechnen](/elektrik-planung/) — der Planer oben wendet dieselben Regeln auf die ganze Anlage an.',
      ],
    },
  ];

  const related: ContentLink[] = [
    ...PLANER_WISSENSLINKS,
    { href: '/beispiele/', label: 'Alle Beispiele ansehen' },
    { href: '/elektrik-planung/', label: 'Camper-Elektrik berechnen' },
  ];

  return {
    lead: `Ein kostenloses Programm für den Camper-Schaltplan ist dieser 12V-Planer: Er zeichnet die komplette ${DC_HYPHEN_UND}Anlage deines Campers als Schaltplan und rechnet dabei elektrisch mit. Jede Leitung bekommt ihren Kabelquerschnitt aus Spannungsabfall und Strombelastbarkeit, jede Quelle ihre Sicherung, jede Batterie ihre Energiebilanz. Die [Kabelquerschnitt-Tabelle 12 V](/camper-elektrik/kabelquerschnitt/) listet die Normgröße nach Ampere und Länge. Ohne Konto, ohne Installation, ohne Download — der Plan bleibt lokal in deinem Browser.`,
    sections,
    faq: PLANER_FAQ,
    related,
  };
}
