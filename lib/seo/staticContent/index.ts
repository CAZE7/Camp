/**
 * lib/seo/staticContent/index.ts — Zentraler Einstieg für die strukturierten
 * Inhalte der sieben statischen Flaggschiff- und Hub-Seiten (`/`,
 * `/elektrik-planung/`, `/planer/`, `/guides/`, `/guides/ausbau-fahrplan/`,
 * `/guides/camper-ausbauguide/`, `/guides/holzausbau/`).
 */

import type { ContentLink, ContentSection, FaqEntry, RichText } from '../types';

import { ausbauFahrplanLlmsContent } from './ausbauFahrplan';
import { camperAusbauguideLlmsContent } from './camperAusbauguide';
import { elektrikPlanungLlmsContent } from './elektrikPlanung';
import { guidesOverviewLlmsContent } from './guidesOverview';
import { holzausbauLlmsContent } from './holzausbau';
import { homeLlmsContent } from './home';
import { planerLlmsContent } from './planer';

export interface StaticPageLlmsContent {
  readonly lead?: RichText;
  readonly sections: readonly ContentSection[];
  readonly faq?: readonly FaqEntry[];
  readonly related?: readonly ContentLink[];
}

const FLAGSHIP_BUILDERS: Readonly<Record<string, () => StaticPageLlmsContent>> = {
  '/': homeLlmsContent,
  '/elektrik-planung/': elektrikPlanungLlmsContent,
  '/planer/': planerLlmsContent,
  '/guides/': guidesOverviewLlmsContent,
  '/guides/ausbau-fahrplan/': ausbauFahrplanLlmsContent,
  '/guides/camper-ausbauguide/': camperAusbauguideLlmsContent,
  '/guides/holzausbau/': holzausbauLlmsContent,
};

/** Liefert den strukturierten Volltext einer Flaggschiff-Statikseite oder `undefined`. */
export function flagshipStaticContentFor(path: string): StaticPageLlmsContent | undefined {
  const builder = FLAGSHIP_BUILDERS[path];
  return builder ? builder() : undefined;
}
