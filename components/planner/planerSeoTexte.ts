/**
 * components/planner/planerSeoTexte.ts — die Texte unterhalb des Planers
 * auf `/planer/` an genau einer Stelle.
 *
 * Warum es diese Texte gibt: Die Zeichenanwendung lädt erst im Browser.
 * Ohne statischen Text sähe ein Crawler auf `/planer/` nur den Ladezustand
 * („Der 12V-Planer lädt …“) — 27 Wörter, kein Hinweis darauf, welche
 * Bauteile, Berechnungen und Funktionen im Planer stecken („Thin Content“).
 * Diese Abschnitte stehen deshalb als fertiges HTML unter der Anwendung:
 * Der Planer bleibt beim Öffnen sofort sichtbar, wer nach unten scrollt —
 * Mensch wie Crawler — findet Anleitung, Funktionsliste, Vorlagen und
 * Antworten.
 *
 * Eine Quelle für Anzeige und Schema: Die FAQ erscheinen sichtbar als
 * Aufklappliste und maschinenlesbar als `FAQPage` (über `PageStructuredData`
 * in `app/planer/page.tsx`) — aus denselben Zeichenketten, damit beides nie
 * auseinanderläuft.
 */

import type { FaqEntry } from '@/lib/seo/types';

export type { FaqEntry };
export {
  PLANER_FAQ,
  PLANER_FUNKTIONEN,
  PLANER_PRUEFUNG,
  PLANER_SCHRITTE,
  PLANER_WISSENSLINKS,
} from '@/lib/seo/staticContent/planer';
