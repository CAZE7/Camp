/**
 * lib/seo/staticContent/index.ts — Zentraler Einstieg für die strukturierten
 * Inhalte der fünf Flaggschiff-Statikseiten (`/elektrik-planung/`, `/planer/`,
 * `/guides/ausbau-fahrplan/`, `/guides/camper-ausbauguide/`,
 * `/guides/holzausbau/`).
 */

import type { ContentLink, ContentSection, FaqEntry, RichText } from '../types';

import { ausbauFahrplanLlmsContent } from './ausbauFahrplan';
import { camperAusbauguideLlmsContent } from './camperAusbauguide';
import { elektrikPlanungLlmsContent } from './elektrikPlanung';
import { holzausbauLlmsContent } from './holzausbau';
import { planerLlmsContent } from './planer';

export interface StaticPageLlmsContent {
  readonly lead?: RichText;
  readonly sections: readonly ContentSection[];
  readonly faq?: readonly FaqEntry[];
  readonly related?: readonly ContentLink[];
}

const FLAGSHIP_BUILDERS: Readonly<Record<string, () => StaticPageLlmsContent>> = {
  '/elektrik-planung/': elektrikPlanungLlmsContent,
  '/planer/': planerLlmsContent,
  '/guides/ausbau-fahrplan/': ausbauFahrplanLlmsContent,
  '/guides/camper-ausbauguide/': camperAusbauguideLlmsContent,
  '/guides/holzausbau/': holzausbauLlmsContent,
};

/** Liefert den strukturierten Volltext einer Flaggschiff-Statikseite oder `undefined`. */
export function flagshipStaticContentFor(path: string): StaticPageLlmsContent | undefined {
  const builder = FLAGSHIP_BUILDERS[path];
  return builder ? builder() : undefined;
}
