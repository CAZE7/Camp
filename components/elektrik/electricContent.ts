/**
 * components/elektrik/electricContent.ts — Texte und Fachdaten der Seite
 * „Elektrik-Planung" an genau einer Stelle.
 *
 * Warum als Modul und nicht im JSX: Die Fragen und Antworten erscheinen
 * zweimal in unterschiedlicher Form — einmal sichtbar im Akkordeon und
 * einmal maschinenlesbar als `FAQPage`. Zwei getrennte Textquellen würden
 * unweigerlich auseinanderlaufen; hier ist die sichtbare Antwort dieselbe
 * Zeichenkette wie die strukturierte.
 */

import { pageByPath } from '@/lib/seo/inventory';
import type { FaqEntry } from '@/lib/seo/types';

export type { FaqEntry };
export {
  APPLICATION_FEATURES,
  DOD_LABEL,
  ELEKTRIK_FAQ,
  NORMEN,
  PAGE_LEAD,
} from '@/lib/seo/staticContent/elektrikPlanung';

const PLANER_PAGE = pageByPath('/elektrik-planung/');
if (!PLANER_PAGE) throw new Error('Die Elektrik-Planung fehlt im SEO-Inventar.');

/** Beschreibung und H1 kommen aus derselben Inventarzeile wie Metadaten und Schema. */
export const PAGE_DESCRIPTION = PLANER_PAGE.description;
export const PAGE_H1 = PLANER_PAGE.h1;
