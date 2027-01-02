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

import { buildUtmDestinationUrl, resolvePinTarget } from '../pinterest/pinTarget';
import { SITE_BASE_PATH, siteUrl } from '../site';
import manifest from './pins.manifest.json';

export const PINTEREST_CREATE_PIN_BASE_URL = 'https://www.pinterest.com/pin/create/button/';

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

/**
 * Erzeugt eine cookiefreie Pinterest-Save-Intent-URL (`pinterest.com/pin/create/button/`)
 * für eine Pin-Karte ohne externes Skript (`pinit.js`).
 *
 * Die Ziel-URL trägt die kanonischen DACH-UTM-Parameter (`utm_source=pinterest`,
 * `utm_medium=organic`, `utm_campaign=<board_slug>`) sowie bei Vorlagen-Pins
 * konsistent zu `lib/pinterest/batchGenerator.ts` den `template`-Parameter.
 */
export function buildPinterestSaveUrl(pin: PinCard, basePath: string = SITE_BASE_PATH): string {
  const target = resolvePinTarget(pin);
  const params = new URLSearchParams({
    url: buildUtmDestinationUrl(target.routePath, target.board.slug, target.templateId, basePath),
    media: siteUrl(`/pins/${pin.filename}`, basePath),
    description: pin.pinDescription,
  });
  return `${PINTEREST_CREATE_PIN_BASE_URL}?${params.toString()}`;
}
