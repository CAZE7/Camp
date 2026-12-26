/**
 * lib/seo/inventory.ts — das Seiteninventar der Auslieferung.
 *
 * Es beantwortet die Frage „welche Seiten existieren und welche Suchintention
 * bedienen sie?" maschinenlesbar (§4) und ist die EINZIGE Quelle dafür:
 *
 *   - `app/sitemap.ts` leitet die Sitemap daraus ab,
 *   - `scripts/seo/auditExport.ts` prüft den gebauten Export dagegen,
 *   - `scripts/seo/report.ts` erzeugt daraus die Inventardokumentation,
 *   - die Prüfungen für Thin Content, Verlinkung und Intent-Abdeckung lesen es.
 *
 * Warum bestehende Seiten hier ausdrücklich stehen und nicht aus dem Export
 * abgeleitet werden: Eine Prüfung, die ihre Erwartung aus dem Prüfling zieht,
 * prüft nichts. Dieses Inventar ist auch die Quelle der Metadaten für die
 * bestehenden statischen Routen; datengetriebene Inhalte übernehmen dieselben
 * Felder aus `content/`. Der Export wird dagegen geprüft, nie als Wahrheit
 * verwendet.
 */

import { SYSTEM_VOLTAGES } from '../cableSizing';
import { CONTENT_PAGES } from './content';
import { queriesForPage } from './opportunities';
import { STATIC_CONTENT_REVISIONS } from './staticRevisions';
import { topicOf } from './topics';
import type { CalculatorId, PageEntry, StructuredDataType, WebApplicationCapabilities } from './types';

const DEFAULT_BROWSER_REQUIREMENTS = 'HTML5, JavaScript';

/** Formatiert Systemspannungen als lesbare Liste (`12 V, 24 V und 48 V`). */
function formatVoltageList(voltages: readonly number[], conjunction: 'und' | 'oder' = 'und'): string {
  if (voltages.length === 0) return '';
  if (voltages.length === 1) return `${voltages[0]} V`;
  const head = voltages
    .slice(0, -1)
    .map((voltage) => `${voltage} V`)
    .join(', ');
  return `${head} ${conjunction} ${voltages[voltages.length - 1]} V`;
}

/** Formatiert Systemspannungen als gekoppelte Vorsilbe (`12-V-, 24-V- und 48-V-`). */
function formatHyphenatedVoltageList(
  voltages: readonly number[],
  conjunction: 'und' | 'oder' = 'und'
): string {
  if (voltages.length === 0) return '';
  if (voltages.length === 1) return `${voltages[0]}-V-`;
  const head = voltages
    .slice(0, -1)
    .map((voltage) => `${voltage}-V-`)
    .join(', ');
  return `${head} ${conjunction} ${voltages[voltages.length - 1]}-V-`;
}

const DC_VOLTAGES_UND = formatVoltageList(SYSTEM_VOLTAGES, 'und');
const DC_VOLTAGES_ODER = formatVoltageList(SYSTEM_VOLTAGES, 'oder');
const DC_HYPHEN_UND = formatHyphenatedVoltageList(SYSTEM_VOLTAGES, 'und');
const DC_HYPHEN_ODER = formatHyphenatedVoltageList(SYSTEM_VOLTAGES, 'oder');
const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');

/**
 * Fähigkeitsangaben je eingebettetem Rechner — maschinenlesbare Grundlage für
 * `WebApplication.featureList` und `browserRequirements`. Jeder Eintrag spiegelt
 * Funktionen wider, die der jeweilige Rechner tatsächlich im Browser anbietet.
 */
const CALCULATOR_WEB_APPLICATIONS: Record<CalculatorId, WebApplicationCapabilities> = {
  kabelquerschnitt: {
    browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
    features: [
      `Kabelquerschnitt für ${DC_HYPHEN_UND}Kupferleitungen berechnen`,
      'Spannungsfall-Grenze und Strombelastbarkeit nach DIN VDE 0298-4 abgleichen',
      'Auf die nächste genormte Leitungsgröße (1,5 bis 70 mm²) aufrunden',
      'Passende maximale Sicherungsgröße zur gewählten Leitung bestimmen',
    ],
  },
  spannungsabfall: {
    browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
    features: [
      'Spannungsabfall in Volt und Prozent für Hin- und Rückleitung berechnen',
      'Leistungsverlust über die Leitung in Watt ausweisen',
      `Bewertung gegen die 3-%-Planungsgrenze bei ${DC_VOLTAGES_UND}`,
      'Nächstgrößeren Normquerschnitt bei Grenzwertüberschreitung vorschlagen',
    ],
  },
  batteriekapazitaet: {
    browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
    features: [
      'Nötige Batteriekapazität in Ah aus Tagesverbrauch und Autarkietagen berechnen',
      'Entladetiefe je Batteriechemie (LiFePO4, AGM, Gel, Nassblei) berücksichtigen',
      'Temperatur- und Sicherheitsreserve in die Auslegung einbeziehen',
      `Nutzbare Kapazität und benötigte Nennkapazität bei ${DC_VOLTAGES_ODER} vergleichen`,
    ],
  },
  solaranlage: {
    browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
    features: [
      'Erforderliche Solarleistung in Wp aus Tagesverbrauch und Jahreszeit berechnen',
      'Systemverluste für Regler, Leitungen und Erwärmung einrechnen',
      'Erwarteten Tagesertrag in Wh und Ah je Standort- und Saisonannahme abschätzen',
      'Passenden MPPT-Laderegler-Strom für die Modulleistung ableiten',
    ],
  },
  wechselrichter: {
    browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
    features: [
      '230-V-Verbraucherliste mit Dauerleistung und Anlaufstrom zusammenstellen',
      'Empfohlene Wechselrichter-Dauerleistung inklusive Wirkungsgrad berechnen',
      `Benötigten DC-Eingangsstrom auf der ${DC_HYPHEN_ODER}Seite bestimmen`,
      'Kabelquerschnitt und Absicherung für die Zuleitung zum Wechselrichter prüfen',
    ],
  },
};

/** Liefert die typisierten WebApplication-Fähigkeiten eines eingebauten Rechners. */
export function webApplicationForCalculator(calculatorId: CalculatorId): WebApplicationCapabilities {
  return CALCULATOR_WEB_APPLICATIONS[calculatorId];
}

/**
 * Fähigkeitsangaben für den eingebetteten Ladestrom-Rechner auf
 * `/camper-elektrik/ladebooster/` (`LadeboosterVergleich`).
 */
const LADEBOOSTER_WEB_APPLICATION: WebApplicationCapabilities = {
  browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
  features: [
    'Benötigten Ladestrom aus Batteriekapazität, Batteriechemie (LiFePO4 oder AGM/Gel/Blei) und gewünschter Fahrzeit berechnen',
    'Passende Ladebooster-Geräteklasse (30 A, 60 A oder 90 A) im passenden C-Fenster einordnen',
    'Lichtmaschinenlast inklusive 90-%-Wirkungsgrad, 20-A-Fahrzeuglast und Konstantspannungszuschlag abschätzen',
    'Warnhinweis bei Lichtmaschinenlast über 80 % ausgeben',
  ],
};

/** Open-Graph-Typ einer Seite — abgeleitet aus ihren deklarierten Schema-Typen. */
export function expectedOgTypeFor(entry: Pick<PageEntry, 'structuredData'>): 'website' | 'article' {
  return entry.structuredData.includes('TechArticle') || entry.structuredData.includes('HowTo')
    ? 'article'
    : 'website';
}

/** Bestehende Route, deren vollständige Kopfdaten hier definiert werden. */
type LegacyPage = Omit<PageEntry, 'targetQueries'>;

/**
 * Bestehende Seiten der Auslieferung. `source` nennt die Datei, in der Titel,
 * Beschreibung und Abschnitte stehen — damit eine Änderung dort nicht
 * unbemerkt am Inventar vorbeiläuft.
 */
const EXISTING_PAGES: readonly LegacyPage[] = [
  {
    path: '/',
    label: 'Startseite',
    kind: 'start',
    indexability: 'index',
    h1: 'Camper planen — erst der Plan, dann das Blech.',
    title: 'Camper-Ausbau planen: Elektrik, Dach und Heizlast',
    absoluteTitle: true,
    description:
      'Werkstatt für den Camper-Ausbau: Schaltplan mit Kabelquerschnitt und Absicherung, Dachbelegung, Heizlast und die Reihenfolge der Gewerke.',
    searchIntent: 'Überblick: welche Werkzeuge und Wissensseiten es für den Camper-Ausbau gibt.',
    topicId: 'start',
    priority: 'P0',
    structuredData: ['WebPage'],
    sitemap: { changeFrequency: 'monthly', priority: 1 },
    contentRevision: STATIC_CONTENT_REVISIONS['/'],
    source: 'app/page.tsx',
  },
  {
    path: '/elektrik-planung/',
    label: '12V-Planer',
    kind: 'werkzeug',
    indexability: 'index',
    h1: 'Camper-Elektrik berechnen',
    title: 'Camper-Elektrik berechnen: 12V-Kabelquerschnitt & Batterie',
    absoluteTitle: true,
    description:
      'Wohnmobil-Elektrik präzise dimensionieren: Leitungsquerschnitt nach DIN berechnen, Batteriekapazität bestimmen und autarkes 12V-System sicher planen.',
    searchIntent: 'eine 12-V-Leitung berechnen und die gesamte Anlage als Schaltplan zeichnen.',
    topicId: 'camper-elektrik',
    priority: 'P0',
    structuredData: ['WebPage', 'BreadcrumbList', 'WebApplication', 'FAQPage'],
    calculators: ['kabelquerschnitt'],
    webApplication: {
      browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
      features: [
        'Leitungsquerschnitt nach Spannungsfall und Strombelastbarkeit berechnen',
        `Schaltplan für ${ALL_SYSTEM_HYPHEN_UND}Kreise inkl. Kombi-Wechselrichter/Ladegerät und automatischer Netzvorrangschaltung (ATS) zeichnen und automatisch verdrahten`,
        'Leitungen automatisch absichern und gegen Überlast prüfen',
        'Stückliste mit Kabelquerschnitten, Sicherungen und Längen erzeugen',
        'Batterie- und Verbraucherbilanz für autarke Standzeiten abschätzen',
      ],
    },
    ogImage: {
      path: '/og/elektrik-planung.png',
      width: 1200,
      height: 630,
      alt: '12V-Planer — Camper-Elektrik berechnen und 12-V-Anlage sicher dimensionieren',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.9 },
    contentRevision: STATIC_CONTENT_REVISIONS['/elektrik-planung/'],
    source: 'app/elektrik-planung/page.tsx',
  },
  {
    /**
     * Die Zeichenanwendung selbst — eine eigene Route, damit sie das ganze
     * Browserfenster bekommt.
     *
     * Warum nicht weiterhin `/elektrik-planung/#planer`: Der Planer führt feste
     * Spaltenbreiten und eine eigene Anwendungsshell (Menüleiste, Werkzeugleiste,
     * Statuszeile) und stand dort als `h-dvh`-Block zwischen Rechner, Normtext
     * und Fragen — unter der 48-px-Kopfleiste der Website und über dem Seitenfuß.
     * Zwei Anwendungen (Dokument und Editor) teilten sich ein Scroll-Dokument.
     * Auf eigener Route füllt der Editor den ersten Bildschirm: kein Text
     * davor, kein Versatz, die Zeichenfläche beginnt bei y = 0. Darunter —
     * erst nach einem Bildschirm Scrollen — steht der statische Erklärtext
     * mit FAQ (`PlanerSeoContent`), damit Crawler mehr sehen als den
     * Ladezustand der Client-Anwendung.
     *
     * `/elektrik-planung/` bleibt die Wissens- und Rechnerseite des Themas und
     * verweist kontextuell hierher (Linkgraph-Regel `kontextuelle-verwaiste-seite`).
     *
     * Titel und Beschreibung bedienen ausdrücklich die Anfrage nach einem
     * kostenlosen Programme: „Programm" ist das Wort, mit dem in Deutschland
     * nach Software gesucht wird, „kostenlos" die Bedingung, unter der die
     * Zielgruppe überhaupt sucht. Der Wortlaut steht sowohl im Titel als auch
     * in der Hauptüberschrift (`PlanerSeoContent`), damit Überschrift und
     * Snippet dasselbe Versprechen geben.
     */
    path: '/planer/',
    label: '12V-Planer (Vollbild)',
    kind: 'werkzeug',
    indexability: 'index',
    h1: 'Camper-Schaltplan kostenlos erstellen',
    title: 'Kostenloses Programm: Camper-Schaltplan',
    description:
      'Kostenloses Programm für den Camper-Schaltplan: Bauteile setzen, verdrahten lassen und Querschnitt, Sicherung und Spannungsfall prüfen — ohne Anmeldung.',
    searchIntent:
      'ein kostenloses Programm für den Camper-Schaltplan finden und die ganze Anlage damit zeichnen lassen.',
    topicId: 'camper-elektrik',
    priority: 'P0',
    // FAQPage + BreadcrumbList: Die Fragen stehen sichtbar unter der
    // Anwendung (`PlanerSeoContent`), die Brotkrumen beschreiben den Weg
    // Startseite → Planer. Ohne sichtbare Entsprechung kein Schema.
    structuredData: ['WebPage', 'BreadcrumbList', 'WebApplication', 'FAQPage'],
    webApplication: {
      browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
      features: [
        `${ALL_SYSTEM_HYPHEN_UND}Schaltplan interaktiv im Browser zeichnen`,
        'Kuratierte Hardware-Presets mit Datenblattwerten für Victron Energy, Renogy, Ective, Seaflo und Shurflo',
        'Kombi-Wechselrichter/Ladegerät und automatische Netzvorrangschaltung (ATS) konfigurieren und verdrahten',
        'Automatische Verdrahtung von Batterie, Shunt, Sammelschienen und Sicherungskasten',
        'Kabelquerschnitt und Sicherung nach DIN VDE 0298-4 und Spannungsfall berechnen',
        'Live-Prüfung auf Überlast, Absicherung, Leerrohr-Füllgrad und RCD-Schutz',
        'Stückliste mit Bauteilen, Querschnitten und Leitungslängen erstellen',
        'Schaltplan als PNG-Bild exportieren oder lokal im Browser speichern',
      ],
    },
    ogImage: {
      path: '/og/elektrik-planung.png',
      width: 1200,
      height: 630,
      alt: '12V-Planer — Schaltplan im Vollbild mit Bauteilkatalog und Zeichenfläche',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.9 },
    contentRevision: STATIC_CONTENT_REVISIONS['/planer/'],
    source: 'app/planer/page.tsx',
  },
  {
    path: '/tools/dach/',
    label: 'Dach-Planer',
    kind: 'werkzeug',
    indexability: 'index',
    h1: 'Dach-Planer',
    title: 'Dach-Planer: Solar & Dachluken platzieren',
    description:
      'Solarpanels, Dachluken und Kabeldurchlässe auf der Dachfläche platzieren, Belegung prüfen und die Gesamtleistung in Watt ablesen.',
    searchIntent: 'Solarpanels und Dachluken auf der Dachfläche platzieren und die Gesamtleistung ablesen.',
    topicId: 'dachplanung',
    priority: 'P1',
    structuredData: ['WebPage', 'BreadcrumbList', 'WebApplication', 'FAQPage'],
    webApplication: {
      browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
      features: [
        'Fahrzeugvorlagen für gängige Kastenwagen-Dachmaße auswählen',
        'Solarpanels und Dachluken maßstabsgetreu auf der Dachfläche platzieren',
        'Randabstände (Safe Zone) und Überschneidungen live prüfen',
        'Installierte Solar-Gesamtleistung in Watt direkt ablesen',
        'Ergebnis zur weiteren Elektroplanung an den 12V-Planer übergeben',
      ],
    },
    ogImage: {
      path: '/og/dach.png',
      width: 1200,
      height: 630,
      alt: 'Solarpanels auf dem Dach eines Campers',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.8 },
    contentRevision: STATIC_CONTENT_REVISIONS['/tools/dach/'],
    source: 'app/tools/dach/layout.tsx',
  },
  {
    path: '/tools/heizung/',
    label: 'Heizlastrechner Camper: 2 kW oder 4 kW?',
    kind: 'werkzeug',
    indexability: 'index',
    h1: 'Heizlast-Rechner',
    title: 'Heizlastrechner Camper: 2 kW oder 4 kW?',
    description:
      'Heizlast für Camper berechnen: Fahrzeug, Dämmung und Temperaturen eingeben und sehen, ob eine 2-kW- oder 4-kW-Standheizung (z. B. Autoterm) reicht.',
    searchIntent: 'die nötige Heizleistung berechnen und zwischen einer 2-kW- und 4-kW-Standheizung wählen.',
    topicId: 'heizlast',
    priority: 'P1',
    structuredData: ['WebPage', 'BreadcrumbList', 'WebApplication', 'FAQPage'],
    webApplication: {
      browserRequirements: DEFAULT_BROWSER_REQUIREMENTS,
      features: [
        'Heizlast aus Fahrzeugmaßen, Dämmstärke und Temperaturdifferenz berechnen',
        'Transmissions- und Lüftungswärmeverluste getrennt ausweisen',
        '2-kW- und 4-kW-Standheizungen anhand der berechneten Heizlast vergleichen',
        'Heizgeräte-Katalog mit Leistungsbereichen und Auslastung prüfen',
        'Gewählte Heizung an den 12V-Planer zur Strombedarfsplanung übergeben',
      ],
    },
    ogImage: {
      path: '/og/heizung.png',
      width: 1200,
      height: 630,
      alt: 'Heizlastrechner Camper: 2 kW oder 4 kW?',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.8 },
    contentRevision: STATIC_CONTENT_REVISIONS['/tools/heizung/'],
    source: 'app/tools/heizung/layout.tsx',
  },
  {
    path: '/guides/ausbau-fahrplan/',
    label: 'Ausbau-Fahrplan',
    kind: 'ratgeber',
    indexability: 'index',
    h1: 'Ausbau-Fahrplan',
    title: 'Ausbau-Fahrplan: Reihenfolge der Gewerke',
    description:
      'Vom Entkernen bis zum Möbelbau: die Reihenfolge für den Camper-Ausbau, mit den Fehlern, die dich sonst zwei Schritte zurückwerfen.',
    searchIntent: 'die Reihenfolge der Gewerke beim Camper-Ausbau kennen.',
    topicId: 'ausbau',
    priority: 'P2',
    structuredData: ['WebPage', 'BreadcrumbList', 'HowTo'],
    ogImage: {
      path: '/og/ausbau-fahrplan.png',
      width: 1200,
      height: 630,
      alt: 'Ausbau-Fahrplan: Reihenfolge der Gewerke',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.6 },
    contentRevision: STATIC_CONTENT_REVISIONS['/guides/ausbau-fahrplan/'],
    source: 'app/guides/ausbau-fahrplan/page.tsx',
  },
  {
    path: '/guides/camper-ausbauguide/',
    label: 'Camper-Ausbauguide',
    kind: 'ratgeber',
    indexability: 'index',
    h1: 'Camper-Ausbau: Planung, Technik und Zulassung',
    title: 'Camper-Ausbau: Technik, Normen und Zulassung',
    description:
      'Der Camper-Ausbau in der richtigen Reihenfolge: Fahrzeugwahl, Karosserie, Dämmung, 12-V-Elektrik, Heizung und Zulassung — mit Normbezug und Grenzen.',
    searchIntent: 'den Camper-Ausbau von der Planung bis zur Zulassung strukturiert durchgehen.',
    topicId: 'ausbau',
    priority: 'P1',
    structuredData: ['WebPage', 'BreadcrumbList', 'TechArticle'],
    ogImage: {
      path: '/og/camper-guide.png',
      width: 1200,
      height: 630,
      alt: 'Camper-Ausbauguide: Technik, Normen und Praxis',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.6 },
    contentRevision: STATIC_CONTENT_REVISIONS['/guides/camper-ausbauguide/'],
    source: 'app/guides/camper-ausbauguide/page.tsx',
  },
  {
    path: '/guides/holzausbau/',
    label: 'Holzausbau',
    kind: 'ratgeber',
    indexability: 'index',
    h1: 'Holzausbau im Camper: sechs Schritte',
    title: 'Holzausbau im Camper: sechs Schritte',
    description:
      'Möbelbau im Camper in sechs Schritten: Unterkonstruktion, Wandverkleidung, Stauraum, Befestigung und Oberflächen — mit Materialwahl.',
    searchIntent: 'Möbelbau im Camper in sechs Schritten umsetzen.',
    topicId: 'ausbau',
    priority: 'P3',
    structuredData: ['WebPage', 'BreadcrumbList', 'HowTo'],
    ogImage: {
      path: '/og/holzausbau.png',
      width: 1200,
      height: 630,
      alt: 'Holzausbau im Camper: sechs Schritte',
    },
    sitemap: { changeFrequency: 'monthly', priority: 0.5 },
    contentRevision: STATIC_CONTENT_REVISIONS['/guides/holzausbau/'],
    source: 'app/guides/holzausbau/page.tsx',
  },
  {
    path: '/guides/',
    label: 'Guides',
    kind: 'pillar',
    indexability: 'index',
    h1: 'Guides für den Camper-Ausbau',
    title: 'Guides für den Camper-Ausbau: Reihenfolge',
    description:
      'Alle Leitfäden für den Camper-Ausbau: Reihenfolge der Gewerke, Technik mit Normbezug und Möbelbau — in der Reihenfolge, in der du sie brauchst.',
    searchIntent: 'die passenden Leitfäden für den Camper-Ausbau finden.',
    topicId: 'ausbau',
    priority: 'P1',
    structuredData: ['CollectionPage', 'BreadcrumbList', 'ItemList'],
    sitemap: { changeFrequency: 'monthly', priority: 0.7 },
    contentRevision: STATIC_CONTENT_REVISIONS['/guides/'],
    source: 'app/guides/page.tsx',
  },
  {
    path: '/impressum/',
    label: 'Impressum',
    kind: 'rechtliches',
    indexability: 'index',
    h1: 'Impressum',
    title: 'Impressum',
    description: 'Anbieterkennzeichnung nach § 5 DDG: Anbieter, Anschrift und Kontakt dieser Seite.',
    searchIntent: 'Anbieterkennzeichnung und Kontaktweg finden.',
    topicId: 'rechtliches',
    priority: 'P3',
    structuredData: ['WebPage'],
    sitemap: { changeFrequency: 'yearly', priority: 0.3 },
    contentRevision: STATIC_CONTENT_REVISIONS['/impressum/'],
    source: 'app/impressum/page.tsx',
  },
  {
    path: '/datenschutz/',
    label: 'Datenschutz',
    kind: 'rechtliches',
    indexability: 'index',
    h1: 'Datenschutz',
    title: 'Datenschutz',
    description:
      'Welche Daten diese Seite verarbeitet, wo sie gespeichert werden und welche Rechte du nach DSGVO hast.',
    searchIntent: 'nachlesen, welche Daten die Seite verarbeitet.',
    topicId: 'rechtliches',
    priority: 'P3',
    structuredData: ['WebPage'],
    sitemap: { changeFrequency: 'yearly', priority: 0.3 },
    contentRevision: STATIC_CONTENT_REVISIONS['/datenschutz/'],
    source: 'app/datenschutz/page.tsx',
  },
  {
    /**
     * Älteste Adresse der Vertrauensseite (`/ueber-werft/`).
     *
     * Die Route antwortet mit einem Meta-Refresh auf die aktuelle Adresse
     * `/ueber-12v-planer/` und setzt zusätzlich deren Canonical. Sie bleibt
     * deshalb aus der Sitemap, erhält aber kein widersprüchliches `noindex`.
     */
    path: '/ueber-werft/',
    canonicalPath: '/ueber-12v-planer/',
    label: 'Weiterleitung: Über 12V-Planer',
    kind: 'ansicht',
    indexability: 'index',
    h1: 'Weiterleitung: Über 12V-Planer',
    title: 'Über 12V-Planer — Weiterleitung',
    absoluteTitle: true,
    description:
      'Die Adresse /ueber-werft/ ist umgezogen: Die Vertrauensseite liegt jetzt unter /ueber-12v-planer/.',
    searchIntent: 'älteste Adresse der Vertrauensseite — führt weiter, kein Inhalt für Ergebnislisten.',
    topicId: 'vertrauen',
    priority: 'P3',
    structuredData: [],
    source: 'app/ueber-werft/page.tsx',
  },
  {
    /**
     * Frühere Adresse der Vertrauensseite (`/ueber-elektroplaner/`).
     *
     * Die Route antwortet mit einem Meta-Refresh auf `/ueber-12v-planer/` und
     * setzt zusätzlich den Canonical aufs Ziel. Sie bleibt aus der Sitemap,
     * erhält aber kein widersprüchliches `noindex`.
     */
    path: '/ueber-elektroplaner/',
    canonicalPath: '/ueber-12v-planer/',
    label: 'Weiterleitung: Über 12V-Planer',
    kind: 'ansicht',
    indexability: 'index',
    h1: 'Weiterleitung: Über 12V-Planer',
    title: 'Über 12V-Planer — frühere Adresse',
    absoluteTitle: true,
    description:
      'Die Adresse /ueber-elektroplaner/ ist umgezogen: Die Vertrauensseite liegt jetzt unter /ueber-12v-planer/.',
    searchIntent: 'frühere Adresse der Vertrauensseite — führt weiter, kein Inhalt für Ergebnislisten.',
    topicId: 'vertrauen',
    priority: 'P3',
    structuredData: [],
    source: 'app/ueber-elektroplaner/page.tsx',
  },
  {
    path: '/ki-assistent/',
    label: 'Planungshilfe & Werkzeuge',
    kind: 'ansicht',
    indexability: 'noindex',
    h1: 'Planungshilfe & Werkzeuge',
    title: 'Planungshilfe & Werkzeuge',
    description:
      'Direkter Einstieg in Schaltplan-Planer, Elektro-Rechner, Dach-Planer, Heizlast-Rechner und Guides — direkt im Browser ohne Chat-Bot.',
    searchIntent: 'Einstiegsseite für frühere Lesezeichen — verweist direkt auf die Planungswerkzeuge.',
    topicId: 'start',
    priority: 'P3',
    structuredData: [],
    source: 'app/ki-assistent/page.tsx',
  },
];

/**
 * Interne Entwurfs- und Token-Routen, die im Produktions-Export (`out/`)
 * vollständig ausgeschlossen bleiben (`scripts/seo/auditExport.ts` prüft ihre Abwesenheit).
 */
export const EXCLUDED_INTERNAL_ROUTE_PREFIXES: readonly string[] = ['/design-system/', '/visual-lab/'];

/**
 * Technische Ansichten: Fehlerseiten, die absichtlich nicht Teil des SEO-Inventars sind.
 */
export const TECHNICAL_PAGES: readonly string[] = ['/404/', '/_not-found/'];

/** Strukturierte Daten, die jede inhaltsgetriebene Seite trägt. */
function structuredDataOf(
  hasFaq: boolean,
  hasCalculator: boolean,
  isCollection: boolean
): StructuredDataType[] {
  const types: StructuredDataType[] = [isCollection ? 'CollectionPage' : 'WebPage', 'BreadcrumbList'];
  if (!isCollection) types.push('TechArticle');
  if (hasFaq) types.push('FAQPage');
  if (hasCalculator) types.push('WebApplication');
  if (isCollection) types.push('ItemList');
  return types;
}

/** Aus dem Inhalt abgeleiteter Inventareintrag. */
function entryOfContent(page: (typeof CONTENT_PAGES)[number]): PageEntry {
  const calculators = [
    ...new Set(page.sections.flatMap((section) => (section.calculator ? [section.calculator] : []))),
  ];
  const hasCalculator = calculators.length > 0;
  const primaryCalculator = calculators[0];
  const isLadeboosterPage = page.path === '/camper-elektrik/ladebooster/';
  const isCollection = (page.collection?.length ?? 0) > 0;
  const types = structuredDataOf(
    (page.faq?.length ?? 0) > 0,
    hasCalculator || isLadeboosterPage,
    isCollection
  );
  const webApplication = primaryCalculator
    ? webApplicationForCalculator(primaryCalculator)
    : isLadeboosterPage
      ? LADEBOOSTER_WEB_APPLICATION
      : undefined;
  return {
    path: page.path,
    label: page.h1,
    kind: page.kind,
    indexability: 'index',
    h1: page.h1,
    searchIntent: page.lead,
    topicId: page.topicId,
    priority: page.priority,
    targetQueries: queriesForPage(page.path),
    // Die Vergleichsseite zeigt eine Rangliste aus neun Geräten und den
    // Ladestrom-Rechner. Beide Knoten werden aus derselben Datenquelle erzeugt
    // wie das sichtbare HTML; das Inventar muss sie ankündigen, sonst meldet
    // das Gate json-ld-inventar.
    structuredData: isLadeboosterPage ? [...types, 'ItemList' as const] : types,
    sitemap: { changeFrequency: page.changeFrequency, priority: page.sitemapPriority },
    contentRevision: page.contentRevision,
    source: page.path.startsWith('/beispiele/')
      ? `lib/seo/content/beispiele/${page.path === '/beispiele/' ? 'hub' : page.slug}.ts`
      : `lib/seo/content/${page.slug}.ts`,
    title: page.title,
    description: page.description,
    ...(page.absoluteTitle ? { absoluteTitle: true } : {}),
    ...(page.ogImage ? { ogImage: page.ogImage } : {}),
    ...(hasCalculator ? { calculators } : {}),
    ...(webApplication ? { webApplication } : {}),
  };
}

/** Alle Seiten der Auslieferung in Anzeigereihenfolge. */
export const PAGES: readonly PageEntry[] = [
  ...EXISTING_PAGES.map((page) => ({ ...page, targetQueries: queriesForPage(page.path) })),
  ...CONTENT_PAGES.map(entryOfContent),
];

const BY_PATH = new Map(PAGES.map((page) => [page.path, page]));

/** Inventareintrag zu einem Pfad. */
export const pageByPath = (path: string): PageEntry | undefined => BY_PATH.get(path);

/** Alle indexierbaren Seiten. */
export const indexablePages = (): readonly PageEntry[] =>
  PAGES.filter((page) => page.indexability === 'index');

/** Alle Seiten ohne Indexaufnahme. */
export const nonIndexablePages = (): readonly PageEntry[] =>
  PAGES.filter((page) => page.indexability === 'noindex');

/** Kinder eines Themas, die eine Seite haben — Grundlage der Pillar-Raster. */
export const pagesOfTopicChildren = (topicId: string): readonly PageEntry[] =>
  PAGES.filter((page) => {
    const topic = topicOf(page.topicId);
    return topic.parent === topicId;
  });

/** Sitemap-Einträge — abgeleitet, damit Sitemap und Inventar nicht auseinanderlaufen. */
export const SITEMAP_ROUTES = indexablePages()
  .filter(
    (page): page is PageEntry & { sitemap: NonNullable<PageEntry['sitemap']> } => page.sitemap !== undefined
  )
  .map((page) => ({
    path: page.path,
    changeFrequency: page.sitemap.changeFrequency,
    priority: page.sitemap.priority,
    contentRevision: page.contentRevision,
  }));
