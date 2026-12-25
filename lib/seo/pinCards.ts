/**
 * lib/seo/pinCards.ts — Typisierter Zugriff auf das deklarative Pinterest-Pin-Manifest.
 *
 * Dieselbe JSON-Quelle (`lib/seo/pins.manifest.json`) steuert sowohl die
 * Python-Erzeugung (`scripts/design/buildPinImages.py` → `public/pins/*.png`)
 * als auch die optionale Vorschau auf den zugeordneten SEO-Seiten
 * (`components/seo/SeoPage.tsx`).
 *
 * Bewusst getrennt von `lib/seo/bildSitemap.ts`: Dort stehen ausschließlich
 * rechtegeklärte Fotografien unter `/bilder/`; hier liegen generierte
 * 1000×1500-Markengrafiken unter `/pins/`.
 *
 * Kein React, keine App-Importe (ARCHITECTURE-RULES Rule A/B).
 */

import manifest from './pins.manifest.json';

export type PinLayout = 'cheatsheet' | 'blueprint' | 'calculator';

export type PinCard = {
  readonly id: string;
  readonly filename: string;
  readonly layout: PinLayout;
  readonly route: string;
  readonly templateId?: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly alt: string;
  readonly caption: string;
  readonly pinDescription: string;
};

export const PIN_WIDTH = manifest.width;
export const PIN_HEIGHT = manifest.height;
export const PIN_DOMAIN = manifest.domain;

export const PIN_CARDS: readonly PinCard[] = manifest.pins.map((entry) => ({
  id: entry.id,
  filename: entry.filename,
  layout: entry.layout as PinLayout,
  route: entry.route,
  ...('templateId' in entry && typeof entry.templateId === 'string' ? { templateId: entry.templateId } : {}),
  eyebrow: entry.eyebrow,
  title: entry.title,
  subtitle: entry.subtitle,
  alt: entry.alt,
  caption: entry.caption,
  pinDescription: entry.pinDescription,
}));

/** Liefert alle generierten Pinterest-Pin-Karten, die einer Route zugeordnet sind. */
export function pinCardsForPath(path: string): readonly PinCard[] {
  return PIN_CARDS.filter((card) => card.route === path);
}
