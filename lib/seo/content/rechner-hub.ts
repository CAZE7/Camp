/**
 * lib/seo/content/rechner-hub.ts — Übersicht `/rechner/`.
 *
 * Die Übersicht führt ALLE Rechenwerkzeuge der Auslieferung zusammen, auch die
 * bestehenden (`/elektrik-planung/`, `/tools/heizung/`, `/tools/dach/`). Damit
 * gibt es genau eine Seite, die „welche Rechner gibt es?" beantwortet — eine
 * zweite Liste wäre eine zweite Wahrheit.
 */

import type { ContentSection, SeoPageContent } from '../types';
import { itemListFromSections } from './itemListFromSections';

const RECHNER_HUB_SECTIONS: readonly ContentSection[] = [
  {
    id: 'elektrik',
    heading: 'Elektrik: Kabel, Spannung, Batterie, Solar, Wechselrichter, Ladebooster',
    body: [
      'Die sechs elektrischen Rechner bauen aufeinander auf: Der Kabelquerschnitt folgt aus Strom und Länge, der Spannungsabfall bewertet eine gewählte Leitung, die Batterie folgt aus dem Tagesbedarf, die Solarinsel aus demselben Bedarf und dem Ertrag, der Wechselrichter-Rechner prüft Dauerleistung, Anlaufspitzen und DC-Eingangsstrom, und der Ladebooster-Rechner bestimmt Ladestrom, Geräteklasse und Lichtmaschinenlast.',
    ],
    definitions: [
      {
        term: 'Kabelquerschnitt',
        description:
          'Wählt den Querschnitt nach Spannungsfall und Strombelastbarkeit und nennt die passende Sicherung. Auf der Themenseite mit Formel, Normreihe und Beispielen.',
      },
      {
        term: 'Spannungsabfall',
        description:
          'Bewertet eine vorhandene Leitung in Volt und Prozent — mit Tabelle, wie weit welcher Querschnitt trägt.',
      },
      {
        term: 'Batteriekapazität',
        description:
          'Rechnet Tagesbedarf, Autarkietage und Entladetiefe in eine Nennkapazität um — inklusive Peukert-Effekt.',
      },
      {
        term: 'Solaranlage',
        description:
          'Ermittelt Modulleistung und Panelanzahl aus Tagesbedarf, Ertrag und Jahreszeit — mit getrennter Winterrechnung.',
      },
      {
        term: 'Wechselrichter',
        description:
          'Berechnet Dauerleistung, Anlaufspitze (1× bis 5× je Lastkategorie) und DC-Eingangsstrom für 12 V, 24 V und 48 V.',
      },
      {
        term: 'Ladebooster',
        description:
          'Ermittelt Ziel-Ladestrom, passende Geräteklasse (30 bis 120 A) und Lichtmaschinenlast aus Batteriekapazität, Chemie und Fahrzeit.',
      },
    ],
    links: [
      { href: '/camper-elektrik/kabelquerschnitt/', label: '12V-Kabelquerschnitt berechnen' },
      { href: '/rechner/spannungsabfall-12v/', label: 'Spannungsabfall-Rechner öffnen' },
      { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall bei 12 V verstehen' },
      { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
      { href: '/rechner/solaranlage/', label: 'Solaranlage berechnen' },
      { href: '/rechner/wechselrichter/', label: 'Wechselrichter-Größe berechnen' },
      { href: '/rechner/ladebooster/', label: 'Ladebooster-Größe berechnen' },
    ],
  },
  {
    id: 'waerme-und-dach',
    heading: 'Wärme und Dach',
    definitions: [
      {
        term: 'Heizlast',
        description:
          'Leitet die nötige Heizleistung aus Fahrzeuggröße, Dämmung und Wunschtemperatur ab und ordnet sie gängigen Heizgeräten zu.',
      },
      {
        term: 'Dachbelegung',
        description:
          'Platziert Panels und Dachluken auf der Dachfläche und summiert die Solarleistung — die mechanische Prüfung zur Solarrechnung.',
      },
    ],
    links: [
      { href: '/tools/heizung/', label: 'Heizlast-Rechner öffnen' },
      { href: '/tools/dach/', label: 'Dach-Planer öffnen' },
    ],
  },
  {
    id: 'planer',
    heading: 'Der Planer rechnet das ganze System',
    body: [
      'Einzelrechner beantworten Einzelfragen. Der 12V-Planer verbindet sie: Bauteile setzen, verdrahten lassen — Querschnitt, Sicherung, Spannungsfall und Energiebilanz werden je Leitung geprüft, die Stückliste entsteht aus dem Plan.',
    ],
    links: [
      { href: '/planer/', label: 'Kostenlosen Camper-Schaltplan erstellen' },
      { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan zeichnen: Aufbau und Prüfung' },
    ],
    callout: {
      tone: 'info',
      text: 'Alle Rechner laufen im Browser, ohne Anmeldung. Über „In den Schaltplan übernehmen“ gibst du berechnete Werte direkt aus jedem Rechner in den 12V-Planer weiter — ohne manuelles Abtippen.',
    },
  },
  {
    id: 'methodik',
    heading: 'Woher die Zahlen kommen',
    body: [
      'Die Rechner und der Planer benutzen dasselbe Modell: Kupfer-Leitfähigkeit κ = 58 m/(Ω·mm²) bei 20 °C, Strombelastbarkeiten nach DIN VDE 0298-4 (Verlegeart B2) mit Derating 0,7 als Modellannahme, Entladetiefen und Peukert-Exponenten je Chemie sowie die Solar- und Wechselrichter-Kennwerte der Auslieferung. Wo eine Größe eine Annahme ist, steht sie als Annahme in der Rechnung und als Eingabe im Rechner — nicht im Kleingedruckten.',
    ],
    links: [
      { href: '/ueber-12v-planer/', label: 'Über 12V-Planer: Methodik, Quellen und Grenzen' },
      { href: '/camper-elektrik/', label: 'Camper-Elektrik planen: der Weg durch das Thema' },
    ],
  },
];

export const RECHNER_HUB_CONTENT: SeoPageContent = {
  path: '/rechner/',
  slug: 'rechner',
  topicId: 'rechner',
  kind: 'rechner',
  title: 'Rechner für Camper-Elektrik, Solar und Heizlast',
  absoluteTitle: true,
  description:
    '8 kostenlose Camper-Rechner für 12V, 24V & 48V: Kabelquerschnitt (1,5–185 mm²), Spannungsabfall, Batterie, Solar, Wechselrichter, Ladebooster & Heizlast.',
  h1: 'Rechner für den Camper-Ausbau',
  lead: 'Acht Rechenwerkzeuge für die häufigsten Fragen beim Ausbau — vom Kabelquerschnitt über Ladebooster und Wechselrichter bis zur Heizlast. Jeder Rechner nennt seine Formel, seine Annahmen und die Grenzen seines Modells; die Zahlen sind dieselben, die der 12V-Planer verwendet.',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.9,
  contentRevision: '2026-12',
  itemList: itemListFromSections(
    RECHNER_HUB_SECTIONS.filter((section) => section.id === 'elektrik' || section.id === 'waerme-und-dach'),
    (link) => link.href !== '/camper-elektrik/spannungsabfall/'
  ),
  sections: RECHNER_HUB_SECTIONS,
  faq: [
    {
      question: 'Welcher Rechner zuerst?',
      answer:
        'Mit dem Tagesbedarf anfangen: Er ist die Eingabe für Batterie und Solar. Danach die Leitungen — der Kabelquerschnitt folgt aus dem Strom der Verbraucher. Die Heizlast ist davon unabhängig und lässt sich parallel rechnen.',
    },
    {
      question: 'Sind die Rechner kostenlos?',
      answer:
        'Ja, ohne Anmeldung und ohne Registrierung. Die Rechner laufen vollständig im Browser; es werden keine Eingaben an einen Server übertragen.',
    },
    {
      question: 'Ersetzen die Rechner eine Fachkraft?',
      answer:
        'Nein. Die Rechner prüfen rechnerische Zusammenhänge — Spannungsfall, Strombelastbarkeit, Absicherung, Energiebilanz. Die 230-V-Anlage braucht eine Elektrofachkraft für Aufbau und Abnahme, und mechanische Fragen (Verlegung, Scheuerschutz, Brandverhalten) sind keine Rechengrößen.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/rechner/solaranlage/', label: 'Solaranlage berechnen' },
    { href: '/rechner/wechselrichter/', label: 'Wechselrichter-Größe berechnen' },
    { href: '/rechner/ladebooster/', label: 'Ladebooster-Größe berechnen' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall berechnen' },
    { href: '/tools/heizung/', label: 'Heizlast-Rechner' },
    { href: '/tools/dach/', label: 'Dach-Planer' },
    { href: '/planer/', label: 'kostenlosen Camper-Schaltplan erstellen' },
  ],
  sources: [
    {
      label: 'Modell der Auslieferung',
      detail:
        'Alle Rechner verwenden dieselben Modellwerte, die der Planer prüft: Leitungsbemessung (DIN VDE 0298-4, Derating 0,7), Batterie, Solar, Peukert-Effekt und die hinterlegten Normbezüge.',
      normId: 'din-vde-0298-4',
    },
  ],
  assumptions: ['Jeder Rechner nennt seine Annahmen auf seiner Seite; die Übersicht wiederholt sie nicht.'],
  limits: [
    'Die Rechner ersetzen keine Abnahme und keine mechanische Beurteilung.',
    'Kein Rechner kennt das konkrete Bauteil: Datenblattwerte des Herstellers gehen den Modellwerten vor.',
  ],
};
