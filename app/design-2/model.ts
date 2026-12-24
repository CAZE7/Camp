/**
 * DS 2.0 „Werkbank“ — Modell der Prototyprouten.
 *
 * Nur Darstellung, keine Produktlogik: Die Liste beschreibt, welche vier
 * Camp-Aufgaben im Prototyp beurteilt werden, und welche Zustände dort
 * sichtbar gemacht werden. Inhalt und Zahlen kommen aus denselben Quellen wie
 * im Produkt (`lib/seo/content/*`, `lib/cableSizing.ts`, `knownPlans/solar.json`).
 */

export const DESIGN_2_SCREENS = [
  {
    id: 'start',
    label: 'Startseite',
    route: '/design-2/start/',
    purpose: 'Markenauftakt, Werkzeugzugang, redaktioneller Einstieg',
  },
  {
    id: 'ratgeber',
    label: 'Ratgeber',
    route: '/design-2/ratgeber/',
    purpose: 'Lange technische Lektüre mit Formel, Tabellen und Grenzen',
  },
  {
    id: 'rechner',
    label: 'Rechner',
    route: '/design-2/rechner/',
    purpose: 'Eingabe, Ergebnis und alle Zustände eines Werkzeugs',
  },
  {
    id: 'planer',
    label: '12V-Planer',
    route: '/design-2/planer/',
    purpose: 'Anwendungsshell: Bibliothek, Blatt, Inspector, Statusleiste',
  },
] as const;

export type Design2ScreenId = 'system' | (typeof DESIGN_2_SCREENS)[number]['id'];

export function isDesign2Screen(value: string): value is Design2ScreenId {
  return value === 'system' || DESIGN_2_SCREENS.some((screen) => screen.id === value);
}

/** Die vier beurteilbaren Breiten des Berichts. */
export const DESIGN_2_VIEWPORTS = ['1440 × 900', '1024 × 768', '768 × 1024', '390 × 844'] as const;

/** Zahlenkolonne im Kopf der Systemtafel — dieselben Werte wie im Stylesheet. */
export const DESIGN_2_FACTS = [
  { label: 'Grundmaß', value: '4 px' },
  { label: 'Stufen', value: '12·13·14·16·18·20·28·32' },
  { label: 'Akzente', value: '1 (Oxid)' },
  { label: 'Radien', value: '0·2·4 px' },
  { label: 'Schattentypen', value: '1 (Overlay)' },
  { label: 'Textstufen', value: '3' },
] as const;
