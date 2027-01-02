/**
 * lib/seo/content/rechner-ladebooster.ts — Rechner-Seite
 * `/rechner/ladebooster/`.
 *
 * Der Rechner verwendet dieselbe reine Berechnungsfunktion
 * `calculateLadeboosterSizing` wie der Ladebooster-Vergleich und der
 * 12V-Planer (Ziel-Ladestrom mit CV-Zuschlag, C-Raten-Fenster, Geräteklasse
 * und Lichtmaschinenlast).
 */

import { DEFAULT_DCDC_EFFICIENCY, DEFAULT_VEHICLE_BASE_LOAD_AMPS } from '@/lib/alternator';
import {
  calculateLadeboosterSizing,
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_CV_PHASE_FACTOR,
  LADEBOOSTER_DEFAULTS,
} from '@/lib/ladeboosterSizing';

import type { SeoPageContent } from '../types';

const de = (value: number, digits = 0): string => value.toFixed(digits).replace('.', ',');

const EXAMPLE_330_LIFEPO4 = calculateLadeboosterSizing(LADEBOOSTER_DEFAULTS);
const EXAMPLE_100_LEAD = calculateLadeboosterSizing({
  batteryAh: 100,
  chemistry: 'lead',
  driveHours: 4,
  alternatorA: 120,
});

export const RECHNER_LADEBOOSTER_CONTENT: SeoPageContent = {
  path: '/rechner/ladebooster/',
  slug: 'rechner-ladebooster',
  topicId: 'ladebooster',
  kind: 'rechner',
  title: 'Ladebooster-Größe für den Camper berechnen',
  absoluteTitle: true,
  description:
    'Ladebooster-Rechner für LiFePO4 & Blei: Ladestrom, Geräteklasse (30–120 A) und Lichtmaschinenlast (90 % Wirkungsgrad, 80-%-Warnung) nach Fahrzeit prüfen.',
  h1: 'Ladebooster-Größe berechnen',
  lead: 'Ermittelt den nötigen Ladestrom, die passende Geräteklasse und die Lichtmaschinenlast für deine Batterie — mit denselben Formeln wie der 12V-Planer.',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.9,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'rechner',
      heading: 'Batterie, Fahrzeit und Lichtmaschine eingeben',
      body: [
        'Trage Kapazität und Chemie deiner Aufbaubatterie, die gewünschte Fahrzeit bis zur Nachladung sowie den Nennstrom deiner Lichtmaschine ein. Der Rechner ermittelt daraus den Ziel-Ladestrom im passenden C-Raten-Fenster, ordnet die Geräteklasse zu und schätzt die gesamte Lichtmaschinenlast ab.',
      ],
      calculator: 'ladebooster',
    },
    {
      id: 'c-raten',
      heading: 'C-Raten-Fenster nach Batteriechemie',
      body: [
        'Die C-Rate beschreibt den Ladestrom im Verhältnis zur Batteriekapazität: 0,3 C an einer 330-Ah-Batterie entsprechen rund 99 A. Ein zu kleiner Ladebooster verlängert die Fahrzeit unnötig, ein zu großer überschreitet die zulässige Ladestromgrenze des BMS oder überlastet die Lichtmaschine.',
      ],
      table: {
        caption: 'Typische Ladestrom-Fenster je Batteriechemie im Faustregel-Modell',
        head: ['Batteriechemie', 'C-Fenster', 'Beispielrechnung', 'Geräteklasse'],
        rows: [
          [
            'LiFePO4',
            `${de(LADEBOOSTER_C_RATE_WINDOWS.lifepo4.min, 1)}–${de(LADEBOOSTER_C_RATE_WINDOWS.lifepo4.max, 1)} C`,
            `330 Ah · 5 h → ${de(EXAMPLE_330_LIFEPO4.targetCurrentA)} A (${de(EXAMPLE_330_LIFEPO4.cRate, 2)} C)`,
            EXAMPLE_330_LIFEPO4.deviceClass,
          ],
          [
            'AGM / Gel / Blei',
            `${de(LADEBOOSTER_C_RATE_WINDOWS.lead.min, 1)}–${de(LADEBOOSTER_C_RATE_WINDOWS.lead.max, 1)} C`,
            `100 Ah · 4 h → ${de(EXAMPLE_100_LEAD.targetCurrentA)} A (${de(EXAMPLE_100_LEAD.cRate, 2)} C)`,
            EXAMPLE_100_LEAD.deviceClass,
          ],
        ],
        note: 'Richtwerte für die Vorauslegung. Der maximal zulässige Ladestrom im Datenblatt deiner Batterie und ihres BMS hat immer Vorrang.',
      },
    },
    {
      id: 'formel',
      heading: 'Wie Ladestrom und Lichtmaschinenlast gerechnet werden',
      formula: {
        expression: `I_ziel = (C_Ah / t_h) · ${de(LADEBOOSTER_CV_PHASE_FACTOR, 1)}   ·   I_lima = I_booster / ${de(DEFAULT_DCDC_EFFICIENCY, 1)} + ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A`,
        caption: `20 % Zuschlag für die Konstantspannungsphase (CV), ${Math.round(DEFAULT_DCDC_EFFICIENCY * 100)} % Booster-Wirkungsgrad und ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A Fahrzeug-Grundlast.`,
      },
      body: [
        `Im Standardbeispiel mit 330 Ah LiFePO4 und 5 Stunden Fahrzeit ergibt sich ein Zielstrom von ${de(EXAMPLE_330_LIFEPO4.targetCurrentA)} A (${de(EXAMPLE_330_LIFEPO4.cRate, 2)} C) und damit die ${EXAMPLE_330_LIFEPO4.deviceClass}. Auf das untere LiFePO4-Fenster (${de(EXAMPLE_330_LIFEPO4.sizedCurrentA)} A) bezogen entstehen rund ${de(EXAMPLE_330_LIFEPO4.boosterInputA)} A Booster-Eingangsstrom plus ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A Fahrzeuglast — insgesamt ${de(EXAMPLE_330_LIFEPO4.totalAlternatorLoadA)} A bzw. ${de(EXAMPLE_330_LIFEPO4.alternatorUtilizationPercent)} % einer 180-A-Lichtmaschine.`,
        'Liegt die rechnerische Lichtmaschinenlast über 80 %, markiert der Rechner den Wert als Prüfauftrag: Leerlaufdrehzahl, Klimaanlage, Licht und bestehende Verkabelung begrenzen die tatsächlich dauerhaft verfügbare Leistung.',
      ],
      callout: {
        tone: 'info',
        text: 'Das Ergebnis lässt sich direkt über „In den Schaltplan übernehmen“ in den [12V-Planer](/planer/) übergeben — dort prüft das Modell den DC-DC-Pfad zusammen mit Kabelquerschnitt, Sicherung und Lichtmaschine.',
      },
    },
    {
      id: 'hinweise',
      heading: 'Typische Fehler bei der Ladebooster-Auslegung',
      list: {
        items: [
          'Nur auf den Ausgangsstrom schauen und den höheren Eingangsstrom (durch Wirkungsgradverluste) plus Fahrzeug-Grundlast vergessen.',
          'Die Lichtmaschine dauerhaft über 80 % Nennstrom belasten — im Leerlauf liefert sie oft deutlich weniger als den Nennwert auf dem Typenschild.',
          'Bei Euro-6-Fahrzeugen mit intelligenter Lichtmaschine kein D+- oder Zündungsplus-Signal einplanen.',
          'Zuleitung und Absicherung zu knapp wählen — der passende Querschnitt folgt aus Strom und einfacher Leitungslänge im [Kabelquerschnitt-Rechner](/camper-elektrik/kabelquerschnitt/).',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster im Camper auslegen & vergleichen',
          description: 'Gerätevergleich von 30 bis 120 A, Einbauhinweise und Entscheidungshilfe.',
        },
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt berechnen',
          description: 'Leitung und Sicherung für den gewählten Ladebooster-Strom dimensionieren.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Welcher Ladebooster passt zu einer 100-Ah- oder 200-Ah-LiFePO4-Batterie?',
      answer:
        'Bei 100 Ah LiFePO4 liegt das 0,3–0,5-C-Fenster bei 30 bis 50 A — meist passt die 30-A- oder 60–70-A-Klasse. Bei 200 Ah liegt das Fenster bei 60 bis 100 A, sodass je nach Fahrzeit und Lichtmaschine 50 bis 90 A sinnvoll sind.',
    },
    {
      question: 'Warum rechnet der Rechner 20 % auf den Strom auf?',
      answer:
        'In der Konstantspannungsphase am Ladeende sinkt der Ladestrom ab. Der pauschale Zuschlag von 20 % bildet diesen Rückgang konservativ ab, damit die geschätzte Fahrzeit realistisch bleibt.',
    },
    {
      question: 'Ab welcher Lichtmaschinenlast sollte ich den Booster kleiner wählen?',
      answer:
        'Ab 80 % rechnerischer Auslastung gilt das Ergebnis als Prüfauftrag, keine Freigabe. Prüfe Nennstrom, Leerlaufdrehzahl und thermische Reserve der Lichtmaschine oder wähle eine kleinere Geräteklasse bzw. drossele den Booster.',
    },
  ],
  related: [
    { href: '/camper-elektrik/ladebooster/', label: 'Ladebooster im Camper auslegen & vergleichen' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/rechner/solaranlage/', label: 'Solaranlage berechnen' },
    { href: '/rechner/', label: 'Alle Rechner im Überblick' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'Wirkungsgrad und Fahrzeug-Grundlast',
      detail: `Konservative Faustregel mit ${Math.round(DEFAULT_DCDC_EFFICIENCY * 100)} % DC-DC-Wirkungsgrad, ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A Fahrzeug-Grundlast und 20 % Zuschlag für die Konstantspannungsphase.`,
    },
    {
      label: 'Herstellerdatenblätter & BMS-Grenzen',
      detail:
        'Typische C-Raten-Fenster (LiFePO4 0,3–0,5 C, AGM/Gel/Blei 0,2–0,3 C); verbindlich bleiben das Batteriedatenblatt und die Freigabe des Fahrzeugherstellers.',
    },
  ],
  assumptions: [
    `DC-DC-Wirkungsgrad ${Math.round(DEFAULT_DCDC_EFFICIENCY * 100)} %, Fahrzeug-Grundlast ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A und 20 % Zuschlag für die Konstantspannungsphase.`,
    'Die Lichtmaschinenlast wird aus dem geclampten Auslegungsstrom im Chemie-C-Fenster berechnet.',
  ],
  limits: [
    'Der Rechner ist eine bewusste Faustregel und ersetzt keine Messung mit der Stromzange.',
    'Leerlaufdrehzahl, Umgebungstemperatur, Leitungsverluste und konkrete BMS-Abschaltgrenzen sind nicht einzeln modelliert.',
  ],
};
