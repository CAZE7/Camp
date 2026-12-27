/**
 * lib/seo/rechnerLeiste.ts — Reine Fachdaten der Schnellzugriffsleiste auf die
 * sieben Einzelrechner (Kabelquerschnitt, Batterie, Solar, Spannungsabfall,
 * Wechselrichter, Heizlast, Dach).
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `components/seo/RechnerLeiste.tsx` (Re-Export) und
 * `lib/seo/staticContent/home.ts`.
 */

export type RechnerEintrag = {
  /** Zielseite des Rechners. */
  href: string;
  /** Anzeigename — kurz genug für eine Zeile auf dem Handy. */
  label: string;
  /** Ein Satz, was der Rechner beantwortet. */
  detail: string;
};

export const RECHNER_LEISTE_HEADING = 'Direkt rechnen';

export const RECHNER_LEISTE_SUBTITLE =
  'Acht Rechner für die Fragen vor dem Plan — kostenlos, ohne Anmeldung.';

/** Die acht Rechner, die den Weg von der Frage zur Zahl abkürzen. */
export const RECHNER_LEISTE: readonly RechnerEintrag[] = [
  {
    href: '/camper-elektrik/kabelquerschnitt/',
    label: 'Kabelquerschnitt',
    detail: 'Querschnitt und Sicherung aus Strom und Leitungslänge bestimmen.',
  },
  {
    href: '/rechner/batteriekapazitaet/',
    label: 'Batteriekapazität',
    detail: 'Tagesbedarf, Autarkietage und Entladetiefe in Ah umrechnen.',
  },
  {
    href: '/rechner/solaranlage/',
    label: 'Solaranlage',
    detail: 'Modulleistung und Panelanzahl aus Bedarf und Jahreszeit.',
  },
  {
    href: '/rechner/spannungsabfall-12v/',
    label: 'Spannungsabfall',
    detail: 'Bewerten, welche Spannung eine vorhandene Leitung verliert.',
  },
  {
    href: '/rechner/wechselrichter/',
    label: 'Wechselrichter',
    detail: 'Dauerleistung, Anlaufspitze und DC-Eingangsstrom bestimmen.',
  },
  {
    href: '/rechner/ladebooster/',
    label: 'Ladebooster',
    detail: 'Ladestrom, Geräteklasse und Lichtmaschinenlast für deine Batterie.',
  },
  {
    href: '/tools/heizung/',
    label: 'Heizlast',
    detail: 'Benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur.',
  },
  {
    href: '/tools/dach/',
    label: 'Dachbelegung',
    detail: 'Panels und Dachluken platzieren, Gesamtleistung ablesen.',
  },
];
