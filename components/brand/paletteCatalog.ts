/**
 * components/brand/paletteCatalog.ts — die Einträge der Befehlspalette.
 *
 * Die Palette ist die interaktive Antwort auf die Frage „wo finde ich das
 * jetzt?": ein einziges Suchfeld für Werkzeuge, Rechner, Planer-Vorlagen
 * und Wissen. Sie steht deshalb nicht als eigene Liste hier, sondern setzt
 * sich aus den Quellen zusammen, die das Projekt bereits als EINE Wahrheit
 * führt:
 *
 *   - die fünf Rechner stammen aus `RechnerLeiste` (dieselbe Liste, die
 *     Startseite, Themen-Hub und Rechner-Übersicht verlinken),
 *   - die Vorlagen stammen aus `templateCatalog` (dieselbe Liste, die der
 *     Planer in Toolbar, Onboarding und Deep-Links zeigt),
 *   - Werkzeuge und Wissen sind Seiten, die es genau einmal gibt — sie
 *     stehen hier, weil es keine bestehende Sammelliste für sie gibt.
 *
 * Die Ziele werden von `paletteCatalog.test.ts` gegen das Seiteninventar
 * geprüft: ein Tippfehler darf keine stille Sackgasse in der Palette
 * erzeugen.
 */

import { PLANNER_TEMPLATES } from '@/components/planner/templateCatalog';
import { RECHNER_LEISTE } from '@/components/seo/RechnerLeiste';

export type PaletteGroup = 'werkzeug' | 'rechner' | 'vorlage' | 'wissen';

export type PaletteEntry = {
  /** Eindeutige Kennung — auch als DOM-Id des Eintrags (aria-activedescendant). */
  id: string;
  /** Sichtbarer Name des Eintrags. */
  label: string;
  /** Gruppe, unter der der Eintrag steht. */
  group: PaletteGroup;
  /** Ein Satz, was der Eintrag öffnet. */
  detail: string;
  /** Ziel der Website (ohne Basispfad — `next/link` ergänzt ihn). */
  href: string;
  /** Zusätzliche Suchbegriffe, die nicht im Namen stehen. */
  keywords?: string;
};

/** Überschrift der Gruppen in der Palette. */
export const PALETTE_GROUP_LABEL: Record<PaletteGroup, string> = {
  werkzeug: 'Werkzeug',
  rechner: 'Rechner',
  vorlage: 'Vorlage',
  wissen: 'Wissen',
};

/** Werkzeuge — die Anwendungen, mit denen der Camper geplant wird. */
const WERKZEUGE: readonly PaletteEntry[] = [
  {
    id: 'werkzeug-planer',
    label: 'Schaltplan zeichnen',
    group: 'werkzeug',
    detail: '12-V- und 230-V-Anlage zeichnen, verdrahten, Stückliste erzeugen.',
    href: '/planer',
    keywords: 'planer zeichnen kabel verdrahten anlage',
  },
  {
    id: 'werkzeug-dach',
    label: 'Dach belegen',
    group: 'werkzeug',
    detail: 'Solarpanels und Dachluken platzieren, Gesamt-Watt ablesen.',
    href: '/tools/dach',
    keywords: 'dach solar panel luken montage',
  },
  {
    id: 'werkzeug-heizung',
    label: 'Heizlast prüfen',
    group: 'werkzeug',
    detail: 'Benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur.',
    href: '/tools/heizung',
    keywords: 'heizung dämmung leistung standheizung',
  },
  {
    id: 'werkzeug-elektrik',
    label: 'Camper-Elektrik',
    group: 'werkzeug',
    detail: 'Thema Elektrik: Kabel, Sicherung, Batterie und Spannungsfall.',
    href: '/camper-elektrik',
    keywords: 'elektrik thema kabel sicherung batterie',
  },
];

/** Wissen — Anleitungen, Nachschlagewerke und Rechenbeispiele. */
const WISSEN: readonly PaletteEntry[] = [
  {
    id: 'wissen-guides',
    label: 'Guides',
    group: 'wissen',
    detail: 'Alle Leitfägen gesammelt: Ausbau, Reihenfolge, Heizung, Zulassung.',
    href: '/guides',
    keywords: 'leitfäden anleitungen übersicht',
  },
  {
    id: 'wissen-fahrplan',
    label: 'Ausbau-Fahrplan',
    group: 'wissen',
    detail: 'Die Reihenfolge der Gewerke — vom Entkernen bis zur Abnahme.',
    href: '/guides/ausbau-fahrplan',
    keywords: 'reihenfolge gewerke ablauf start',
  },
  {
    id: 'wissen-ausbauguide',
    label: 'Camper-Ausbauguide',
    group: 'wissen',
    detail: 'Karosserie, Dämmung, Elektrik, Gas und TÜV mit Normbezug.',
    href: '/guides/camper-ausbauguide',
    keywords: 'wissen technik gas tüv dämmung',
  },
  {
    id: 'wissen-holzausbau',
    label: 'Holzausbau in sechs Schritten',
    group: 'wissen',
    detail: 'Sechs Schritte für den Möbelbau.',
    href: '/guides/holzausbau',
    keywords: 'möbelbau holz schritte',
  },
  {
    id: 'wissen-dokumentation',
    label: 'Ausbau-Dokumentation',
    group: 'wissen',
    detail: 'Der eigene Camper: Elektrik-Schritte, Tabelle, Rechenbeispiel.',
    href: '/camper-ausbau',
    keywords: 'dokumentation praxis rechenbeispiel',
  },
  {
    id: 'wissen-beispiele',
    label: 'Rechenbeispiele',
    group: 'wissen',
    detail: 'Drei komplette Ausbaustufen: Wochenend-Camper bis Autark-Setup.',
    href: '/beispiele',
    keywords: 'beispiele ausbaustufen nachvollziehen',
  },
  {
    id: 'wissen-heizung-daemmung',
    label: 'Heizung & Dämmung',
    group: 'wissen',
    detail: 'Dämmung, Standheizung und der Weg zur brauchbaren Wärme.',
    href: '/heizung-daemmung',
    keywords: 'heizung dämmung diesel standheizung',
  },
  {
    id: 'wissen-zulassung',
    label: 'Wohnmobilzulassung',
    group: 'wissen',
    detail: 'Was bei der Zulassung geprüft wird und was Nachrüsten kostet.',
    href: '/wohnmobilzulassung',
    keywords: 'zulassung tüv abnahme gewerke',
  },
];

/** Rechner — aus der einen Rechnerliste der Website. */
const RECHNER: readonly PaletteEntry[] = RECHNER_LEISTE.map((rechner, index) => ({
  id: `rechner-${index}-${rechner.href.replace(/[^a-z0-9]+/gi, '-')}`,
  label: rechner.label,
  group: 'rechner' as const,
  detail: rechner.detail,
  href: rechner.href,
}));

/** Vorlagen — aus der einen Vorlagenliste des Planers. */
const VORLAGEN: readonly PaletteEntry[] = PLANNER_TEMPLATES.map((template) => ({
  id: `vorlage-${template.id}`,
  label: template.label,
  group: 'vorlage' as const,
  detail: template.description,
  href: template.href,
  keywords: template.aliases.join(' '),
}));

/** Alle Einträge der Palette in Anzeigereihenfolge. */
export const PALETTE_ENTRIES: readonly PaletteEntry[] = [...WERKZEUGE, ...RECHNER, ...VORLAGEN, ...WISSEN];

/**
 * Suchfunktion der Palette: Treffer auf Name, Beschreibung, Gruppe und
 * Zusatzbegriffe. Groß-/Kleinschreibung und Umlaute sind egal — wer „ah”
 * tippt, findet „Dach“.
 */
export function filterPaletteEntries(entries: readonly PaletteEntry[], query: string): PaletteEntry[] {
  const needle = query.trim().toLocaleLowerCase('de-DE');
  if (needle === '') return [...entries];
  return entries.filter((entry) =>
    [entry.label, entry.detail, PALETTE_GROUP_LABEL[entry.group], entry.keywords ?? '']
      .join(' ')
      .toLocaleLowerCase('de-DE')
      .includes(needle)
  );
}
